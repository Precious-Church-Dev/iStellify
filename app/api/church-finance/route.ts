import { query, transaction } from '@/lib/db.mjs';
import { addDays, reviewPhase } from '@/lib/cards';
import { canAuditCareTithes, cents, churchDate, isChurchTithesAuditor, reviewStages, validDay, weekStart } from '@/lib/domain';
import { driveConfigured, driveToken } from '@/lib/drive-storage';
import { beginDriveUpload, driveUploadProgress } from '@/lib/resumable-drive';
import { audit, digest, HttpError, memberships, requireUser, sameOrigin, token } from '@/lib/security';
import { CHURCH_EXPENSE_UPLOAD, uploadDestinationKey } from '@/lib/upload-destinations';
import { attachmentMime, ATTACHMENT_MAX_BYTES, boundedBody, UploadError } from '@/lib/upload-policy';

type Db = { query: typeof query };
type Giving = {
  id: string; version: number; member_id: string; name: string; pcm: string; habit: string;
  period: string; status: string; timezone: string; group_ids: string[];
  care_tithe_group_id: string | null; care_tithe_group_code: string | null;
  data: { amounts?: Record<string, number> };
  was_flagged: boolean; group_review: string | null; group_reviewer_id: string | null; group_decision: string | null; group_feedback: string | null;
  church_decision: string | null; church_feedback: string | null; own_review_stages: string[];
};
const fields = ['gift', 'offering', 'tithes', 'bob', 'net'];

function reportingWeek(value: unknown) {
  const today = churchDate();
  if (typeof value !== 'string' || !validDay(value) || value > today)
    throw new HttpError(400, 'Choose a current or previous reporting week.');
  return weekStart(value);
}

function amount(value: unknown) {
  let result: number;
  try { result = cents(value); } catch (error) { throw new HttpError(400, (error as Error).message); }
  if (result <= 0) throw new HttpError(400, 'Enter an amount greater than zero.');
  return result;
}

function note(value: unknown) {
  return typeof value === 'string' ? value.trim().slice(0, 2000) : '';
}

function failure(error: unknown) {
  if (error instanceof HttpError || error instanceof UploadError)
    return Response.json({ error: error.message }, { status: error.status });
  console.error('church_finance_failed', { code: (error as { code?: string })?.code });
  return Response.json({ error: 'Unable to complete this finance request.' }, { status: 500 });
}

async function access() {
  const user = await requireUser();
  const scope = await memberships(user.id);
  const admin = user.roles.includes('admin');
  const churchWrite = admin || isChurchTithesAuditor(user, scope);
  const church = churchWrite || user.roles.includes('pastor');
  const careGroups = await query("SELECT id,code FROM groups WHERE kind='care'");
  const local = careGroups.rows.filter((group: { id: string; code: string }) =>
    canAuditCareTithes(user, scope, group.id, group.code)).map((group: { id: string }) => group.id);
  if (!church && !local.length) throw new HttpError(403, 'Auditor access required.');
  return { user, scope, admin, church, churchWrite, local };
}

async function giving(db: Db, period: string, actor: string, ids: string[], includeUnassigned = false, lock = false) {
  return (await db.query(
    `SELECT l.id,l.version,l.member_id,m.name,m.pcm,m.timezone,l.habit,l.period,l.status,l.group_ids,
      l.care_tithe_group_id,(SELECT code FROM groups WHERE id=l.care_tithe_group_id) AS care_tithe_group_code,l.data-'journal'-'notes'-'extraActions' AS data,
      EXISTS(SELECT 1 FROM reviews old WHERE old.log_id=l.id AND old.version<l.version AND old.decision='flagged') AS was_flagged,
      gr.id AS group_review,gr.reviewer_id AS group_reviewer_id,gr.decision AS group_decision,gr.reason AS group_feedback,
      cr.decision AS church_decision,cr.reason AS church_feedback,
      ARRAY(SELECT DISTINCT stage FROM reviews WHERE log_id=l.id AND version=l.version AND reviewer_id=$2 AND stage IS NOT NULL) AS own_review_stages
    FROM logs l JOIN members m ON m.id=l.member_id
    LEFT JOIN LATERAL (SELECT id,reviewer_id,decision,reason FROM reviews WHERE log_id=l.id AND version=l.version
      AND stage='groupAuditor' ORDER BY created_at DESC,id DESC LIMIT 1) gr ON true
    LEFT JOIN LATERAL (SELECT decision,reason FROM reviews WHERE log_id=l.id AND version=l.version
      AND stage='churchAuditor' ORDER BY created_at DESC,id DESC LIMIT 1) cr ON true
    WHERE l.period=$1 AND l.habit='iTithes' AND NOT l.removed AND l.status<>'draft'
      AND (l.care_tithe_group_id=ANY($3::text[]) OR ($4 AND l.care_tithe_group_id IS NULL))
    ORDER BY l.id${lock ? ' FOR UPDATE OF l' : ''}`,
    [period, actor, ids, includeUnassigned],
  )).rows as Giving[];
}

function totals(logs: Giving[]) {
  return Object.fromEntries(fields.map((field) => [
    field, logs.reduce((total, row) => total + (row.data.amounts?.[field] || 0), 0),
  ]));
}

function snapshot(logs: Giving[]) {
  return {
    signature: digest(JSON.stringify(logs.map((log) => [log.id, log.version, log.group_review]))),
    count: logs.length,
    amounts: totals(logs),
  };
}

export async function GET(request: Request) {
  try {
    const ctx = await access();
    const params = new URL(request.url).searchParams;
    const period = reportingWeek(params.get('period') || churchDate());
    const groups = (await query(
      "SELECT id,name FROM groups WHERE kind='care' AND ($1 OR id=ANY($2::text[])) ORDER BY name,id",
      [ctx.church, ctx.local],
    )).rows as { id: string; name: string }[];
    const groupIds = groups.map((group) => group.id);
    const [logs, audits, bob, expenses, folder] = await Promise.all([
      giving({ query }, period, ctx.user.id, groupIds, ctx.church),
      query('SELECT * FROM care_tithe_audits WHERE period=$1 AND group_id=ANY($2::text[])', [period, groupIds]),
      query('SELECT * FROM church_bob_requests WHERE period=$1 AND group_id=ANY($2::text[]) ORDER BY created_at DESC', [period, groupIds]),
      ctx.church ? query(
        `SELECT id,expense_date::text AS expense_date,description,amount_cents,receipt_name,receipt_drive_id
         FROM church_expenses WHERE expense_date BETWEEN $1::date AND $2::date ORDER BY expense_date DESC,created_at DESC`,
        [period, addDays(period, 6)],
      ) : null,
      ctx.church ? query('SELECT value FROM settings WHERE key=$1', [uploadDestinationKey(CHURCH_EXPENSE_UPLOAD)]) : null,
    ]);
    const reports = groups.map((group) => {
      const entries = logs.filter((log) => log.care_tithe_group_id === group.id);
      const report = snapshot(entries);
      const saved = (audits.rows as {
        group_id: string; snapshot: { signature: string; amounts?: Record<string, number>; level2Bob?: number; level2BobReason?: string; careGroupTotal?: number }; status: string;
        group_note: string; church_note: string; group_reviewer: string;
      }[]).find((row) => row.group_id === group.id);
      const current = report.signature === saved?.snapshot.signature &&
        !(saved?.status === 'verified' && entries.some((log) => log.church_decision === 'flagged'));
      return {
        ...group, ...report,
        level2Bob: saved?.snapshot.level2Bob ?? 0,
        level2BobReason: saved?.snapshot.level2BobReason ?? '',
        careGroupTotal: saved?.snapshot.careGroupTotal ?? report.amounts.net,
        canSubmit: ctx.admin || ctx.local.includes(group.id),
        status: saved ? (current || saved.status === 'correction' ? saved.status : 'changed') : 'draft',
        submittedAmounts: saved?.snapshot.amounts ?? null,
        groupNote: saved?.group_note || '', churchNote: saved?.church_note || '',
        differentChurchReviewer: Boolean(saved && saved.group_reviewer !== ctx.user.id &&
          !entries.some((entry) => entry.member_id === ctx.user.id && entry.group_reviewer_id === ctx.user.id)),
        groupVerified: entries.filter((log) => log.group_decision === 'confirmed').length,
        entries: entries.map((log) => ({
          ...log,
          review_stages: reviewStages(ctx.user, ctx.scope, { ...log, care_tithe_group_id: group.id }),
          review_decisions: { groupAuditor: log.group_decision, churchAuditor: log.church_decision },
        })),
        bob: bob.rows.filter((row: { group_id: string }) => row.group_id === group.id),
      };
    });
    return Response.json({
      church: ctx.church, churchWrite: ctx.churchWrite, admin: ctx.admin, period, reports,
      churchReviewOpen: reviewPhase('iTithes', period, 'churchAuditor') === 'open',
      unassigned: logs.filter((row) => !row.care_tithe_group_id).map(({ id, name, pcm, data }) =>
        ({ id, name, pcm, amount: data.amounts?.net ?? 0 })),
      expenses: expenses?.rows ?? [], receiptFolderReady: driveConfigured() && Boolean(folder?.rows[0]?.value?.folderId),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return failure(error); }
}

async function expense(request: Request, ctx: Awaited<ReturnType<typeof access>>) {
  if (!ctx.churchWrite) throw new HttpError(403, 'Church auditor access required.');
  const bytesIn = await boundedBody(request, ATTACHMENT_MAX_BYTES + 32_768);
  let form: FormData;
  try {
    form = await new Response(new Uint8Array(bytesIn), { headers: {
      'Content-Type': request.headers.get('content-type') || '',
    } }).formData();
  } catch {
    throw new HttpError(400, 'Choose a valid receipt file.');
  }
  const date = String(form.get('date') || '');
  const description = note(form.get('description'));
  const paid = amount(form.get('amount'));
  const receipt = form.get('receipt');
  const id = String(form.get('requestId') || '');
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))
    throw new HttpError(400, 'Reload the expense form and try again.');
  if (!validDay(date) || date > churchDate() || !description)
    throw new HttpError(400, 'Enter a past or current expense date and description.');
  const attachment = receipt instanceof File && receipt.size > 0 ? receipt : null;
  if (attachment && attachment.size > ATTACHMENT_MAX_BYTES)
    throw new HttpError(400, 'Choose a receipt image or PDF up to 10 MB.');
  await transaction(async (db: Db) => {
    await db.query('SELECT id FROM members WHERE id=$1 FOR NO KEY UPDATE', [ctx.user.id]);
    if ((await db.query('SELECT 1 FROM church_expenses WHERE id=$1 AND recorded_by=$2', [id, ctx.user.id])).rows.length)
      return;
    let receiptName = '';
    let receiptDriveId = '';
    if (attachment) {
      const bytes = Buffer.from(await attachment.arrayBuffer());
      const mime = attachmentMime(bytes);
      const folder = (await db.query('SELECT value FROM settings WHERE key=$1',
      [uploadDestinationKey(CHURCH_EXPENSE_UPLOAD)])).rows[0]?.value?.folderId;
    if (!folder) throw new HttpError(503, 'Set a Google Drive folder for StelliChurchExpense in StelliAd → Upload destinations.');
      receiptName = attachment.name.replace(/[^a-z0-9._-]/gi, '_').slice(-100) || 'receipt';
    const bearer = await driveToken();
    const location = await beginDriveUpload(bearer, folder, date + '_' + id + '_' + receiptName, mime, bytes.length);
    const progress = await driveUploadProgress(bearer, location, bytes.length, mime, {
      start: 0, end: bytes.length - 1, body: bytes,
    }).catch(() => driveUploadProgress(bearer, location, bytes.length, mime));
    if (!progress.file) throw new HttpError(503, 'Drive did not finish saving the receipt. Try again.');
      receiptDriveId = progress.file.id;
    }
    await db.query(
      `INSERT INTO church_expenses(id,expense_date,description,amount_cents,receipt_name,receipt_drive_id,recorded_by)
       VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [id, date, description, paid, receiptName, receiptDriveId, ctx.user.id],
    );
    await audit(ctx.user.id, 'churchExpense.record', id, { date, amount: paid }, db);
  });
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const ctx = await access();
    if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
      await expense(request, ctx);
      return Response.json({ ok: true });
    }
    if (Number(request.headers.get('content-length') || 0) > 12_000)
      throw new HttpError(413, 'Please shorten the request.');
    const body = await request.json();
    const period = reportingWeek(body.period);
    const group = String(body.group || '');
    const feedback = note(body.note);
    const canSubmit = ctx.admin || ctx.local.includes(group);
    if (!ctx.churchWrite && !canSubmit) throw new HttpError(403, 'This care group is outside your scope.');
    await transaction(async (db: Db) => {
      const exists = await db.query("SELECT id FROM groups WHERE id=$1 AND kind='care' FOR UPDATE", [group]);
      if (!exists.rows.length) throw new HttpError(404, 'Care group not found.');
      if (body.action === 'assignCare') {
        if (!ctx.admin) throw new HttpError(403, 'Administrator access required.');
        const changed = await db.query(
          `UPDATE logs SET care_tithe_group_id=$1 WHERE id=$2 AND period=$3 AND habit='iTithes'
           AND NOT removed AND status<>'draft' AND care_tithe_group_id IS NULL RETURNING id`,
          [group, body.id, period],
        );
        if (!changed.rows.length) throw new HttpError(409, 'This entry is no longer unassigned.');
        await audit(ctx.user.id, 'careTithes.assign', body.id, { period, group }, db);
        return;
      }
      if (body.action === 'requestBob') {
        if (!canSubmit) throw new HttpError(403, 'Assigned group auditor access required.');
        if (!feedback) throw new HttpError(400, 'Explain the Breaking of Bread request.');
        const id = token();
        const inserted = await db.query(
          `INSERT INTO church_bob_requests(id,group_id,period,requested_by,amount_cents,reason)
           VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
          [id, group, period, ctx.user.id, amount(body.amount), feedback],
        );
        if (!inserted.rows.length) throw new HttpError(409, 'This group already has a pending request for the week.');
        await audit(ctx.user.id, 'careTithes.bob.request', id, { period, group }, db);
        return;
      }
      if (body.action === 'reviewBob') {
        if (!ctx.church) throw new HttpError(403, 'Church auditor access required.');
        if (!['approved', 'declined'].includes(body.decision) || (body.decision === 'declined' && !feedback))
          throw new HttpError(400, 'Choose a decision and include a reason when declining.');
        const result = await db.query(
          `UPDATE church_bob_requests SET status=$1,response=$2,reviewed_by=$3,reviewed_at=now()
           WHERE id=$4 AND group_id=$5 AND period=$6 AND status='pending' AND requested_by<>$3 RETURNING id`,
          [body.decision, feedback, ctx.user.id, body.id, group, period],
        );
        if (!result.rows.length) throw new HttpError(409, 'Another auditor must review a pending request.');
        await audit(ctx.user.id, 'careTithes.bob.' + body.decision, body.id, { period, group }, db);
        return;
      }
      const rows = await giving(db, period, ctx.user.id, [group], false, true);
      const report = snapshot(rows);
      if (report.signature !== body.signature)
        throw new HttpError(409, 'The entries changed. Reload the summary before reviewing it.');
      const prior = (await db.query('SELECT * FROM care_tithe_audits WHERE group_id=$1 AND period=$2',
        [group, period])).rows[0];
      if (body.action === 'submitGroup') {
        if (!canSubmit) throw new HttpError(403, 'Assigned group auditor access required.');
        if (!rows.length || rows.some((row) => row.group_decision !== 'confirmed' || row.church_decision === 'flagged'))
          throw new HttpError(409, 'Verify each declaration and resolve all entry corrections before submitting.');
        if (prior?.snapshot.signature === report.signature && ['submitted','verified'].includes(prior.status))
          throw new HttpError(409, 'This summary has already been submitted.');
        let level2Bob: number;
        try { level2Bob = cents(body.level2Bob || '0'); }
        catch (error) { throw new HttpError(400, (error as Error).message); }
        const level2BobReason = note(body.level2BobReason);
        if (level2Bob && !level2BobReason) throw new HttpError(400, 'Enter the reason for the Level 2 BoB expense.');
        const saved = { ...report, level2Bob, level2BobReason, careGroupTotal: report.amounts.net - level2Bob };
        await db.query(
          `INSERT INTO care_tithe_audits(group_id,period,snapshot,status,group_reviewer,group_note)
           VALUES($1,$2,$3,'submitted',$4,$5) ON CONFLICT(group_id,period) DO UPDATE SET
           snapshot=excluded.snapshot,status='submitted',group_reviewer=excluded.group_reviewer,
           group_note=excluded.group_note,church_reviewer=NULL,church_note='',updated_at=now()`,
          [group, period, JSON.stringify(saved), ctx.user.id, feedback],
        );
      } else if (body.action === 'reviewChurch') {
        if (!ctx.churchWrite) throw new HttpError(403, 'Church auditor access required.');
        if (reviewPhase('iTithes', period, 'churchAuditor') !== 'open')
          throw new HttpError(403, 'Church auditor review opens Sunday at 6:00 PM Manila time.');
        if (!prior || prior.status !== 'submitted' || prior.snapshot.signature !== report.signature ||
          prior.group_reviewer === ctx.user.id ||
          rows.some((row) => row.member_id === ctx.user.id && row.group_reviewer_id === ctx.user.id))
          throw new HttpError(409, 'A different auditor must review a current submitted summary.');
        if (!['verified', 'correction'].includes(body.decision) ||
          (body.decision === 'correction' && !feedback))
          throw new HttpError(400, 'Choose a decision and include feedback when requesting corrections.');
        if (body.decision === 'verified' && rows.some((row) => row.church_decision === 'flagged'))
          throw new HttpError(409, 'Resolve all flagged entries before verifying the summary.');
        await db.query(
          `UPDATE care_tithe_audits SET status=$1,church_reviewer=$2,church_note=$3,updated_at=now()
           WHERE group_id=$4 AND period=$5`, [body.decision, ctx.user.id, feedback, group, period],
        );
      } else {
        throw new HttpError(400, 'Choose a finance action.');
      }
      await audit(ctx.user.id, 'careTithes.' + body.action, group,
        { period, snapshot: report, feedback, decision: body.decision ?? null }, db);
    });
    return Response.json({ ok: true });
  } catch (error) { return failure(error); }
}
