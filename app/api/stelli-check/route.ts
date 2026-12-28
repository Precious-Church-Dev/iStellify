import { query, transaction } from '@/lib/db.mjs';
import { ATTACHMENT_MAX_BYTES, boundedBody, UploadError } from '@/lib/upload-policy';
import { churchDate, isAdmin, validDay, weekStart } from '@/lib/domain';
import { audit, HttpError, memberships, requireUser, sameOrigin } from '@/lib/security';
import {
  checkActivitySection, checkOversight, checkSections, type CheckSection,
} from '@/lib/stelli-check';
import {
  changeReviewWindow, activitySnapshot, availableCheckGroups, financeSnapshot, verifyActivity, verifyFinance,
} from '@/lib/stelli-check-service';

function periodFor(section: CheckSection, input: unknown) {
  const today = churchDate();
  if (section === 'share') {
    const month = input ?? today.slice(0, 7);
    if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > today.slice(0, 7))
      throw new HttpError(400, 'Choose a current or previous month.');
    return month;
  }
  const day = input ?? today;
  if (typeof day !== 'string' || !validDay(day) || day > today)
    throw new HttpError(400, 'Choose a current or previous week.');
  return weekStart(day);
}

function errorResponse(error: unknown) {
  if (error instanceof UploadError) return Response.json({ error: error.message }, { status: error.status });
  if (!(error instanceof HttpError)) console.error('stelli_check_failed', { code: (error as { code?: string })?.code });
  return Response.json({ error: error instanceof HttpError ? error.message : 'StelliCheck is temporarily unavailable.' },
    { status: error instanceof HttpError ? error.status : 500 });
}

export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const scope = await memberships(user.id);
    const sections = checkSections(user, scope);
    const params = new URL(request.url).searchParams;
    if (params.get('view') === 'careBoard') {
      const groupId = params.get('group');
      const group = (await query("SELECT id AS group_id,kind,code,name FROM groups WHERE id=$1 AND kind='care'", [groupId])).rows[0];
      if (!group || (!checkOversight(user) && !scope.some((item) => item.group_id === groupId)))
        throw new HttpError(403, 'You do not have access to this Care Group.');
      const period = periodFor('care', params.get('period'));
      const [snapshot, tithes] = await Promise.all([
        activitySnapshot({ query }, user, scope, 'care', period, group, true),
        query("SELECT l.member_id, (SELECT r.decision FROM reviews r WHERE r.log_id=l.id AND r.version=l.version AND r.stage='groupAuditor' ORDER BY r.created_at DESC,r.id DESC LIMIT 1) AS decision FROM logs l WHERE l.habit='iTithes' AND l.period=$1 AND l.care_tithe_group_id=$2 AND l.status<>'draft' AND NOT l.removed", [period, groupId]),
      ]);
      return Response.json({ period, rows: snapshot.rows.map(({ id, name, habit, submitted, progress, target }) =>
        ({ id, name, habit, submitted, progress, target })), tithes: tithes.rows }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const section = (params.get('section') || sections[0]) as CheckSection;
    if (!sections.includes(section)) throw new HttpError(403, 'You do not have access to this section.');
    const period = periodFor(section, params.get('period'));
    const groups = await availableCheckGroups({ query }, user, scope, section);
    const requestedGroup = params.get('group');
    const group = requestedGroup === null ? groups[0] : groups.find((item) => item.group_id === requestedGroup);
    if (requestedGroup !== null && !group) throw new HttpError(403, 'You do not have access to this group.');
    const data = section === 'tithes'
      ? { finance: group ? await financeSnapshot({ query }, user, scope, period, group) : null }
      : group ? await activitySnapshot({ query }, user, scope, section, period, group) : { rows: [] };
    return Response.json({ section, period, sections, group: group ?? null, groups, ...data },
      { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await requireUser();
    const multipart = request.headers.get('content-type')?.startsWith('multipart/form-data');
    let body;
    let screenshot: File | undefined;
    if (multipart) {
      const bytes = await boundedBody(request, ATTACHMENT_MAX_BYTES + 32_768);
      try {
        const form = await new Response(new Uint8Array(bytes), { headers: {
          'Content-Type': request.headers.get('content-type') || '',
        } }).formData();
        const file = form.get('screenshot');
        if (!(file instanceof File) || !file.size || file.size > ATTACHMENT_MAX_BYTES)
          throw Error('Invalid screenshot');
        screenshot = file;
        body = { section: form.get('section'), habit: form.get('habit'), member: form.get('member'),
          group: form.get('group'), period: form.get('period'), approved: false,
          evidenceVersion: Number(form.get('evidenceVersion')) };
      } catch {
        throw new HttpError(400, 'Choose an image screenshot up to 10 MB.');
      }
      if (body.section !== 'care' || body.habit !== 'iPraise')
        throw new HttpError(400, 'Screenshots are available for UnSeen iPraise decisions.');
    } else {
      body = await request.json();
    }
    if(body.action==='careWindow'){
      if(!isAdmin(user))throw new HttpError(403,'Administrator access required.');
      if(body.section!=='care'||typeof body.period!=='string'||typeof body.group!=='string'||typeof body.servant!=='string')
        throw new HttpError(400,'Choose a Care Group, week and servant.');
      const period=periodFor('care',body.period);
      await transaction((db:{query:typeof query})=>changeReviewWindow(db,user,body.group,period,body.servant,body.hours));
      return Response.json({ok:true});
    }
    if (body.action === 'shareAudit') {
      if (!isAdmin(user)) throw new HttpError(403, 'Administrator access required.');
      if (typeof body.enabled !== 'boolean') throw new HttpError(400, 'Choose an audit setting.');
      await transaction(async (db: { query: typeof query }) => {
        await db.query(`INSERT INTO settings(key,value) VALUES('stelli-check:share-auditors',$1)
          ON CONFLICT(key) DO UPDATE SET value=excluded.value`, [JSON.stringify({ enabled: body.enabled })]);
        await audit(user.id, 'stelliCheck.share.auditPolicy', 'share', { enabled: body.enabled }, db);
      });
    } else if (body.section === 'tithes') {
      const period = periodFor('tithes', body.period);
      const { stage, group, signature } = body;
      if ((stage !== 'group' && stage !== 'church') || typeof group !== 'string' ||
        !group || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature))
        throw new HttpError(400, 'Choose a financial summary to verify.');
      await transaction((db: { query: typeof query }) => verifyFinance(db, user, period, stage, group, signature));
    } else {
      const section = checkActivitySection(body.habit);
      if (!section || body.section !== section || typeof body.member !== 'string' || !body.member ||
          typeof body.group !== 'string' || !body.group)
        throw new HttpError(400, 'Choose an activity to verify.');
      const period = periodFor(section, body.period);
      await transaction((db: { query: typeof query }) =>
        verifyActivity(db, user, section, period, body.member, body.habit, body.group,
          Number.isInteger(body.evidenceVersion) ? body.evidenceVersion : undefined, body.approved !== false, screenshot));
    }
    return Response.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
