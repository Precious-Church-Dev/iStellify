import { cardAttachmentIds } from './card-attachments';
import { addDays } from './cards';
import { query } from './db.mjs';
import { type Membership, type Person } from './domain';
import { audit, digest, HttpError } from './security';
import { activityCheckAccess, CHECK_ACTIVITIES, churchAudit, type ActivitySection } from './stelli-check';

type Db = { query: typeof query };
type CheckLog = {
  id: string; member_id: string; habit: string; period: string; version: number; status: string;
  group_ids: string[];
  data: { attachmentIds?: unknown; attachmentId?: unknown; amounts?: Record<string, unknown> };
};
type CheckMember = { id: string; pcm: string; name: string; groups: Membership[] };

export async function checkMemberships(db: Db, ids?: string[]) {
  const result = await db.query(
    `SELECT s.member_id,s.group_id,s.roles,g.kind,g.code,g.name
     FROM memberships s JOIN groups g ON g.id=s.group_id
     WHERE ($1::text[] IS NULL OR s.member_id=ANY($1::text[])) ORDER BY g.code`,
    [ids ?? null],
  );
  const grouped = new Map<string, Membership[]>();
  for (const { member_id, ...group } of result.rows) {
    const existing = grouped.get(member_id) ?? [];
    existing.push(group);
    grouped.set(member_id, existing);
  }
  return grouped;
}

export async function shareAuditEnabled(db: Db) {
  const result = await db.query("SELECT value FROM settings WHERE key='stelli-check:share-auditors'");
  return result.rows[0]?.value?.enabled === true;
}

async function checkLogs(db: Db, section: ActivitySection, period: string, members: string[]) {
  if (!members.length) return [] as CheckLog[];
  const end = section === 'family' ? addDays(period, 6) : period;
  const result = await db.query(
    `SELECT id,member_id,habit,period,version,status,group_ids,
        jsonb_build_object('attachmentIds',data->'attachmentIds','attachmentId',data->>'attachmentId') AS data
     FROM logs WHERE habit=ANY($1::text[]) AND period BETWEEN $2 AND $3
       AND member_id=ANY($4::text[]) AND status<>'draft' AND NOT removed ORDER BY period,id`,
    [CHECK_ACTIVITIES[section], period, end, members],
  );
  return result.rows as CheckLog[];
}

function itemKey(member: string, habit: string) { return member + ':' + habit; }

export async function activitySnapshot(db: Db, user: Person, scope: Membership[], section: ActivitySection, period: string) {
  const [roster, groups, elevatedShare] = await Promise.all([
    db.query('SELECT id,pcm,name FROM members WHERE active ORDER BY name,pcm'),
    checkMemberships(db),
    shareAuditEnabled(db),
  ]);
  const members = (roster.rows as Omit<CheckMember, 'groups'>[]).map((person) => {
    const memberships = groups.get(person.id) ?? [];
    return { ...person, access: activityCheckAccess(user, scope, person.id, memberships, section, elevatedShare) };
  }).filter((person) => person.access.view);
  const ids = members.map((person) => person.id);
  const [logs, votes] = await Promise.all([
    checkLogs(db, section, period, ids),
    db.query(`SELECT member_id,habit,count(*)::int AS total,bool_or(verifier_id=$3) AS voted
      FROM stelli_check_votes WHERE period=$1 AND member_id=ANY($2::text[]) AND habit=ANY($4::text[])
      GROUP BY member_id,habit`, [period, ids, user.id, CHECK_ACTIVITIES[section]]),
  ]);
  const entriesByItem = new Map<string, CheckLog[]>();
  for (const log of logs) {
    const key = itemKey(log.member_id, log.habit);
    const existing = entriesByItem.get(key) ?? [];
    existing.push(log);
    entriesByItem.set(key, existing);
  }
  const votesByItem = new Map<string, { total: number; voted: boolean }>(votes.rows.map((vote: { member_id: string; habit: string; total: number; voted: boolean }) =>
    [itemKey(vote.member_id, vote.habit), vote] as const));
  const rows = members.flatMap(({ id, pcm, name, access }) =>
    CHECK_ACTIVITIES[section].map((habit) => {
      const key = itemKey(id, habit);
      const entries = entriesByItem.get(key) ?? [];
      const vote = votesByItem.get(key);
      const progress = entries.length ? vote?.total ?? 0 : 0;
      return {
        id, pcm, name, habit, familyId: access.family?.group_id ?? '',
        family: access.family?.name ?? 'Unassigned family',
        submitted: entries.length, progress, target: access.target,
        canVerify: access.verify && Boolean(entries.length) && !vote?.voted && progress < access.target,
        attachments: entries.flatMap((log) => cardAttachmentIds(log.data)),
      };
    }));
  return { rows, elevatedShare };
}

export async function verifyActivity(
  db: Db, user: Person, section: ActivitySection, period: string, member: string, habit: string,
) {
  const result = await db.query('SELECT id FROM members WHERE id=$1 AND active FOR NO KEY UPDATE', [member]);
  if (!result.rows.length) throw new HttpError(404, 'This member is unavailable.');
  const groups = await checkMemberships(db, [user.id, member]);
  const access = activityCheckAccess(user, groups.get(user.id) ?? [], member, groups.get(member) ?? [],
    section, await shareAuditEnabled(db));
  if (!access.verify) throw new HttpError(403, 'You cannot verify this activity.');
  const logs = await checkLogs(db, section, period, [member]);
  if (!logs.some((log) => log.habit === habit)) throw new HttpError(409, 'There is no submission to verify.');
  const votes = await db.query(
    'SELECT verifier_id FROM stelli_check_votes WHERE member_id=$1 AND habit=$2 AND period=$3', [member, habit, period],
  );
  if (votes.rows.some((vote: { verifier_id: string }) => vote.verifier_id === user.id))
    throw new HttpError(409, 'You already verified this item for the selected period.');
  if (votes.rows.length >= access.target) throw new HttpError(409, 'This item is already verified.');
  await db.query('INSERT INTO stelli_check_votes(member_id,habit,period,verifier_id) VALUES($1,$2,$3,$4)',
    [member, habit, period, user.id]);
  await audit(user.id, 'stelliCheck.verify', member, { habit, period }, db);
}

const financialKeys = ['gift', 'offering', 'tithes', 'bob', 'net'] as const;
function summary(logs: CheckLog[]) {
  const amounts = { gift: 0, offering: 0, tithes: 0, bob: 0, net: 0 };
  let reconciled = 0;
  for (const log of logs) {
    for (const key of financialKeys) {
      const value = Number(log.data.amounts?.[key]);
      if (Number.isSafeInteger(value) && value >= 0) amounts[key] += value;
    }
    if (log.status === 'confirmed') reconciled++;
  }
  return { amounts, reconciled, count: logs.length };
}

export async function financeSnapshot(db: Db, user: Person, scope: Membership[], period: string) {
  const churchWide = user.roles.some((role) => ['admin', 'pastor', 'auditor'].includes(role));
  const groupAudits = scope.filter((group) => group.kind === 'finance' && group.roles.includes('auditor'))
    .map((group) => group.group_id);
  const [groups, declarations, approvals] = await Promise.all([
    db.query("SELECT id,name FROM groups WHERE kind='finance' AND ($1 OR id=ANY($2::text[])) ORDER BY code",
      [churchWide, groupAudits]),
    db.query(`SELECT id,version,status,group_ids,jsonb_build_object('amounts',data->'amounts') AS data
      FROM logs WHERE habit='iTithes' AND period=$1 AND status<>'draft' AND NOT removed
        AND ($2 OR group_ids && $3::text[]) ORDER BY id`, [period, churchWide, groupAudits]),
    db.query('SELECT stage,group_id,signature,verifier_id FROM stelli_check_tithe_votes WHERE period=$1', [period]),
  ]);
  const logs = declarations.rows as CheckLog[];
  const signature = (entries: CheckLog[]) => digest(JSON.stringify(entries.map((log) =>
    [log.id, log.version, log.status, [...log.group_ids].sort()])));
  const collections = groups.rows.map(({ id, name }: { id: string; name: string }) =>
    ({ id, name, entries: logs.filter((log) => log.group_ids.includes(id)) }));
  if (churchWide) {
    const unassigned = logs.filter((log) => !collections.some(({ id }: { id: string }) => log.group_ids.includes(id)));
    if (unassigned.length) collections.push({ id: '', name: 'Unassigned finance group', entries: unassigned });
  }
  const rows = collections.map(({ id, name, entries }: { id: string; name: string; entries: CheckLog[] }) => {
    const key = signature(entries);
    const vote = approvals.rows.find((item: any) =>
      item.stage === 'group' && item.group_id === id && item.signature === key);
    return { id, name, ...summary(entries), signature: key, verified: Boolean(vote),
      verifier: vote?.verifier_id, canVerify: Boolean(id && entries.length && !vote && groupAudits.includes(id)) };
  });
  const key = signature(logs);
  const reviewed = approvals.rows.some((item: any) => item.stage === 'church' && item.signature === key);
  const groupReady = rows.every((group: { id: string; count: number; verified: boolean }) =>
    !group.id || !group.count || group.verified);
  const consolidated = churchWide ? { ...summary(logs), signature: key, verified: reviewed, groupReady,
    canVerify: churchAudit(user) && Boolean(logs.length) && !reviewed && groupReady &&
      !rows.some((row: { verifier?: string }) => row.verifier === user.id) } : null;
  return { rows, consolidated };
}

export async function verifyFinance(
  db: Db, user: Person, period: string, stage: 'group' | 'church', group: string, signature: string,
) {
  const scope = (await checkMemberships(db, [user.id])).get(user.id) ?? [];
  if (stage === 'group'
    ? !scope.some((item) => item.kind === 'finance' && item.group_id === group && item.roles.includes('auditor'))
    : !churchAudit(user)) throw new HttpError(403, 'You cannot verify this financial summary.');
  const snapshot = await financeSnapshot(db, user, scope, period);
  const row = stage === 'church' ? snapshot.consolidated : snapshot.rows.find((item: { id: string }) => item.id === group);
  if (!row?.canVerify || row.signature !== signature)
    throw new HttpError(409, 'The summary changed, was already verified, or is awaiting group verification.');
  const result = await db.query(
    `INSERT INTO stelli_check_tithe_votes(period,stage,group_id,signature,verifier_id)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING signature`,
    [period, stage, group, signature, user.id],
  );
  if (!result.rows.length) throw new HttpError(409, 'This summary has already been verified.');
  await audit(user.id, 'stelliCheck.tithes.verify', group || 'church', { period, stage }, db);
}
