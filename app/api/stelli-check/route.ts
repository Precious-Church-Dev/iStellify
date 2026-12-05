import { query, transaction } from '@/lib/db.mjs';
import { churchDate, isAdmin, validDay, weekStart } from '@/lib/domain';
import { audit, HttpError, memberships, requireUser, sameOrigin } from '@/lib/security';
import {
  checkActivitySection, checkSections, type CheckSection,
} from '@/lib/stelli-check';
import {
  activitySnapshot, financeSnapshot, verifyActivity, verifyFinance,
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
    const section = (params.get('section') || sections[0]) as CheckSection;
    if (!sections.includes(section)) throw new HttpError(403, 'You do not have access to this section.');
    const period = periodFor(section, params.get('period'));
    const data = section === 'tithes' ? await financeSnapshot({ query }, user, scope, period)
      : await activitySnapshot({ query }, user, scope, section, period);
    const { rows, ...rest } = data;
    const publicRows = section === 'tithes'
      ? (rows as (Record<string, unknown> & { verifier?: string })[]).map(({ verifier, ...row }) => row)
      : rows;
    return Response.json({ section, period, sections, ...rest, rows: publicRows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const user = await requireUser();
    const body = await request.json();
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
        (stage === 'church' && group !== '') || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature))
        throw new HttpError(400, 'Choose a financial summary to verify.');
      await transaction((db: { query: typeof query }) => verifyFinance(db, user, period, stage, group, signature));
    } else {
      const section = checkActivitySection(body.habit);
      if (!section || body.section !== section || typeof body.member !== 'string' || !body.member)
        throw new HttpError(400, 'Choose an activity to verify.');
      const period = periodFor(section, body.period);
      await transaction((db: { query: typeof query }) =>
        verifyActivity(db, user, section, period, body.member, body.habit));
    }
    return Response.json({ ok: true });
  } catch (error) { return errorResponse(error); }
}
