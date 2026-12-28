import { BSM_FIELDS } from './prd223';
import { cardAttachmentIds } from './card-attachments';
import { skippedSpeak, addDays, reviewPhase } from './cards';
import { saveDriveAttachment } from './drive-storage';
import { STELLI_SEEN_UPLOAD, uploadDestinationKey } from './upload-destinations';
import { attachmentMime } from './upload-policy';
import { query } from './db.mjs';
import { isAdmin, type Membership, type Person } from './domain';
import { audit, digest, HttpError } from './security';
import {
  activityCheckAccess, assignedCheckGroups, checkOversight, CHECK_ACTIVITIES, inActivityGroup, tithesStage,
  type ActivitySection, type CheckGroup, type CheckSection,
} from './stelli-check';

type Db = { query: typeof query };
type CheckLog = {
  id: string; member_id: string; habit: string; period: string; version: number; status: string;
  group_ids: string[];
  timezone?: string; grace_expires_at?: string;
  data: { attachmentIds?: unknown; attachmentId?: unknown; answer?: unknown; rating?: number; journal?: string; attendance?: string; supportRequested?: string; note?: Record<string, unknown>; amounts?: Record<string, unknown> };
};
type CheckMember = { id: string; pcm: string; name: string; groups: Membership[] };

export async function availableCheckGroups(db: Db, user: Person, scope: Membership[], section: CheckSection): Promise<CheckGroup[]> {
  const groups = checkOversight(user)
    ? (await db.query("SELECT id AS group_id,kind,code,name FROM groups WHERE ($1 <> 'tithes' OR kind='finance') AND ($1 <> 'care' OR kind='care') ORDER BY name,code",
      [section])).rows as CheckGroup[]
    : assignedCheckGroups(scope, section);
  return groups.map(({ group_id, kind, code, name }) => ({ group_id, kind, code, name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
}

export async function checkMemberships(db: Db, ids: string[], lock = false) {
  const result = await db.query(
    `SELECT s.member_id,s.group_id,s.roles,g.kind,g.code,g.name
     FROM memberships s JOIN groups g ON g.id=s.group_id
     WHERE s.member_id=ANY($1::text[]) ORDER BY g.code,s.member_id${lock ? ' FOR SHARE OF s' : ''}`,
    [ids],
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

async function checkLogs(db: Db, section: ActivitySection, period: string, members: string[], group: CheckGroup) {
  if (!members.length) return [] as CheckLog[];
  const end = section === 'family' ? addDays(period, 6) : period;
  const result = await db.query(
    `SELECT id,member_id,habit,period,version,status,group_ids,
        (SELECT timezone FROM members WHERE id=l.member_id) AS timezone,
        (SELECT max(r.expires_at) FROM unlock_requests r WHERE r.member_id=l.member_id
          AND r.habit=l.habit AND r.period=l.period AND r.status='used' AND r.expires_at>now()) AS grace_expires_at,
        jsonb_build_object('attachmentIds',data->'attachmentIds','attachmentId',data->>'attachmentId',
          'answer',CASE WHEN habit='iSpeak' THEN data->>'answer' END,
          'rating',CASE WHEN habit='iRate' THEN data->'rating' END,
          'journal',CASE WHEN habit='iRate' THEN COALESCE(NULLIF(data->>'notes',''),data->>'journal') END,
          'supportRequested',CASE WHEN habit='iRate' THEN data->>'supportRequested' END,
          'attendance',CASE WHEN habit IN ('iPraise','iCare') THEN data->>'attendance' END,
          'note',CASE WHEN habit='iNote' THEN data END) AS data
     FROM logs l WHERE habit=ANY($1::text[]) AND period BETWEEN $2 AND $3
       AND member_id=ANY($4::text[]) AND status<>'draft' AND NOT removed ORDER BY period,id`,
    [CHECK_ACTIVITIES[section], period, end, members],
  );
  return (result.rows as CheckLog[]).filter((log) => inActivityGroup(group, section, log.group_ids));
}

function itemKey(member: string, habit: string) { return member + ':' + habit; }

async function reviewExtension(db: Db, servant:string, group:string, period:string, lock=false) {
  const result=await db.query(
    "SELECT expires_at FROM care_review_windows WHERE servant_id=$1 AND group_id=$2 AND period=$3 AND expires_at>clock_timestamp()" + (lock?' FOR SHARE':''),
    [servant,group,period]);
  return result.rows[0]?.expires_at ?? null;
}

export async function changeReviewWindow(db:Db,user:Person,group:string,period:string,servant:string,hours:number) {
  if(!isAdmin(user))throw new HttpError(403,'Administrator access required.');
  if(![0,1,6,24,48].includes(hours))throw new HttpError(400,'Choose a review duration.');
  const assigned=await db.query(
    "SELECT m.id FROM members m JOIN memberships s ON s.member_id=m.id JOIN groups g ON g.id=s.group_id WHERE m.active AND m.id=$1 AND s.group_id=$2 AND g.kind='care' AND 'servant'=ANY(s.roles) FOR SHARE OF s",
    [servant,group]);
  if(!assigned.rows.length)throw new HttpError(403,'Choose an active servant assigned to this Care Group.');
  if(hours)await db.query(`INSERT INTO care_review_windows(servant_id,group_id,period,expires_at,opened_by)
    VALUES($1,$2,$3,clock_timestamp()+make_interval(hours=>$4::int),$5)
    ON CONFLICT(servant_id,group_id,period) DO UPDATE SET expires_at=excluded.expires_at,opened_by=excluded.opened_by`,
    [servant,group,period,hours,user.id]);
  else await db.query('DELETE FROM care_review_windows WHERE servant_id=$1 AND group_id=$2 AND period=$3',[servant,group,period]);
  await audit(user.id,hours?'care.review.reopen':'care.review.close',servant,{group,period,hours},db);
}

function activityReviewOpen(entry: CheckLog, now: Date, extension?:string) {
  const phase = reviewPhase(entry.habit, entry.period, 'leader', now, entry.timezone);
  if (phase === 'locked' && extension && new Date(extension)>now) return true;
  return phase === 'open' || phase === 'corrections' ||
    (phase !== 'unavailable' && Date.parse(String(entry.grace_expires_at ?? '')) > now.getTime());
}

export async function activitySnapshot(
  db: Db, user: Person, scope: Membership[], section: ActivitySection, period: string, group: CheckGroup,
  board = false,
) {
  const [roster, elevatedShare] = await Promise.all([
    db.query(`SELECT m.id,m.pcm,m.name FROM members m JOIN memberships s ON s.member_id=m.id
      WHERE s.group_id=$1 AND m.active ORDER BY m.name,m.pcm`, [group.group_id]),
    shareAuditEnabled(db),
  ]);
  const care = !board && section==='care';
  const extension=care ? await reviewExtension(db,user.id,group.group_id,period):null;
  const servants=care && isAdmin(user) ? (await db.query(`
    SELECT m.id,m.name,m.pcm,w.expires_at FROM memberships s JOIN members m ON m.id=s.member_id
    LEFT JOIN care_review_windows w ON w.servant_id=s.member_id AND w.group_id=s.group_id AND w.period=$2 AND w.expires_at>now()
    WHERE s.group_id=$1 AND m.active AND 'servant'=ANY(s.roles) ORDER BY m.name,m.pcm`,[group.group_id,period])).rows : undefined;
  const people = roster.rows as Omit<CheckMember, 'groups'>[];
  const ids = people.map((person) => person.id);
  const [groups, logs, votes] = await Promise.all([
    checkMemberships(db, ids),
    checkLogs(db, section, period, ids, group),
    db.query(`SELECT member_id,habit,count(*) FILTER (WHERE group_id=$5 AND approved)::int AS total,
      bool_or(verifier_id=$3 AND group_id=$5 AND NOT approved) AS rejected,
      array_agg(screenshot_drive_id ORDER BY verifier_id) FILTER (WHERE group_id=$5 AND screenshot_drive_id IS NOT NULL) AS screenshots,
      bool_or(verifier_id=$3 AND group_id IS NOT NULL) AS voted
      FROM stelli_check_votes v WHERE period=$1 AND member_id=ANY($2::text[]) AND habit=ANY($4::text[])
        AND (group_id=$5 OR verifier_id=$3)
        AND (v.evidence_version IS NULL OR EXISTS (
          SELECT 1 FROM logs l WHERE l.member_id=v.member_id AND l.habit=v.habit AND l.period=v.period
          AND NOT l.removed AND l.version=v.evidence_version
        ))
      GROUP BY member_id,habit`, [period, ids, user.id, CHECK_ACTIVITIES[section], group.group_id]),
  ]);
  const members = people.map((person) => ({
    ...person, access: activityCheckAccess(user, scope, person.id, groups.get(person.id) ?? [], section, group, elevatedShare),
  })).filter(({ access }) => board || access.view);
  const entriesByItem = new Map<string, CheckLog[]>();
  for (const log of logs) {
    const key = itemKey(log.member_id, log.habit);
    const existing = entriesByItem.get(key) ?? [];
    existing.push(log);
    entriesByItem.set(key, existing);
  }
  const votesByItem = new Map<string, { total: number; voted: boolean; rejected: boolean; screenshots?: string[] }>(votes.rows.map((vote: { member_id: string; habit: string; total: number; voted: boolean; rejected: boolean; screenshots?: string[] }) =>
    [itemKey(vote.member_id, vote.habit), vote] as const));
  const now = new Date();
  const rows = members.flatMap(({ id, pcm, name, access }) =>
    CHECK_ACTIVITIES[section].filter(habit => !skippedSpeak(habit, period) || entriesByItem.has(itemKey(id, habit))).map((habit) => {
      const key = itemKey(id, habit);
      const entries = entriesByItem.get(key) ?? [];
      const vote = votesByItem.get(key);
      const progress = entries.length ? vote?.total ?? 0 : 0;
      const eligible = !board && access.verify && Boolean(entries.length) && !vote?.voted && progress < access.target;
      const open = eligible && activityReviewOpen(entries[0], now, extension);
      const details = !board && (access.verify || checkOversight(user)) ? entries[0]?.data : undefined;
      const digitalNote = details?.note;
      const notes = digitalNote ? BSM_FIELDS.flatMap(({ label, legacy }, index) => {
        const text = digitalNote['bsm' + (index + 1)] ?? digitalNote[legacy];
        return typeof text === 'string' && text.trim() ? [{ label, text }] : [];
      }) : [];
      return {
        id, pcm, name, habit, familyId: section === 'care' ? group.group_id : access.family?.group_id ?? '',
        family: section === 'care' ? group.name : access.family?.name ?? 'Unassigned family',
        submitted: entries.length, progress, target: access.target,
        canVerify: open,
        reviewWindowClosed: eligible && !open,
        rejected: !board && vote?.rejected === true,
        screenshots: board ? [] : vote?.screenshots ?? [],
        notes,
        rating: details?.rating, comment: details?.journal, attendance: details?.attendance, support: details?.supportRequested,
        attachments: board ? [] : entries.flatMap((log) => cardAttachmentIds(log.data)),
        answers: !board && habit === 'iSpeak' && (access.verify || user.id === id || checkOversight(user))
          ? entries.flatMap((log) => typeof log.data.answer === 'string' && log.data.answer.trim()
            ? [log.data.answer] : []) : [],
        evidenceVersion: entries.length === 1 ? entries[0].version : null,
      };
    }));
  return { rows, elevatedShare, servants, extension };
}

export async function verifyActivity(
  db: Db, user: Person, section: ActivitySection, period: string, member: string, habit: string, groupId: string,
  evidenceVersion?: number, approved = true, screenshot?: File,
) {
  const groups = await checkMemberships(db, [user.id, member], true);
  const scope = groups.get(user.id) ?? [];
  const group = assignedCheckGroups(scope, section).find((item) => item.group_id === groupId);
  const memberGroups = groups.get(member) ?? [];
  const access = group && activityCheckAccess(user, scope, member, memberGroups, section, group,
    await shareAuditEnabled(db));
  if (!group || !access?.verify) throw new HttpError(403, 'You cannot verify this activity for the selected group.');
  const result = await db.query('SELECT id FROM members WHERE id=$1 AND active FOR NO KEY UPDATE', [member]);
  if (!result.rows.length) throw new HttpError(404, 'This member is unavailable.');
  const logs = await checkLogs(db, section, period, [member], group);
  const entry = logs.find((log) => log.habit === habit);
  if (!entry) throw new HttpError(409, 'There is no submission to verify in this group.');
  const extension=section==='care'?await reviewExtension(db,user.id,groupId,period,true):null;
  if (!activityReviewOpen(entry, new Date(),extension)) throw new HttpError(403, 'This review window is closed.');
  if (evidenceVersion !== undefined && evidenceVersion !== entry.version)
    throw new HttpError(409, 'The submission changed. Reload and review the current evidence.');
  if (!approved && (section !== 'care' || habit === 'iRate'))
    throw new HttpError(400, 'Choose an available review decision.');
  const version = section === 'care' ? entry.version : null;
  if (section === 'care') {
    const current = await db.query('SELECT id FROM logs WHERE id=$1 AND version=$2 AND NOT removed FOR UPDATE', [entry.id, version]);
    if (!current.rows.length) throw new HttpError(409, 'The submission changed. Reload and review it again.');
  }
  const votes = await db.query(
    `SELECT verifier_id,group_id,approved FROM stelli_check_votes WHERE member_id=$1 AND habit=$2 AND period=$3
       AND (group_id=$4 OR verifier_id=$5) AND ($6::integer IS NULL OR evidence_version IS NULL OR evidence_version=$6)`,
    [member, habit, period, groupId, user.id, version],
  );
  const typedVotes = votes.rows as { verifier_id: string; group_id: string | null; approved: boolean }[];
  if (typedVotes.some((vote) => vote.verifier_id === user.id && vote.group_id !== null))
    throw new HttpError(409, 'You already verified this item for the selected period.');
  const approvalCount = typedVotes.filter((vote) => vote.group_id === groupId && vote.approved).length;
  if (approvalCount >= access.target)
    throw new HttpError(409, 'This item is already verified for the selected group.');
  let driveId: string | null = null;
  if (screenshot) {
    const bytes = Buffer.from(await screenshot.arrayBuffer());
    const mime = attachmentMime(bytes);
    if (!mime.startsWith('image/')) throw new HttpError(400, 'Choose an image screenshot.');
    const folder = (await db.query('SELECT value FROM settings WHERE key=$1',
      [uploadDestinationKey(STELLI_SEEN_UPLOAD)])).rows[0]?.value?.folderId;
    if (!folder) throw new HttpError(503, 'Ask your admin to configure the StelliSeenEvidence Drive folder.');
    const name = screenshot.name.replace(/[^a-z0-9._-]/gi, '_').slice(-100) || 'screenshot';
    driveId = (await saveDriveAttachment(bytes, mime, 'StelliSeen_' + entry.id + '_' + user.id + '_' + name, folder)).id;
  }
  await db.query(`INSERT INTO stelli_check_votes(member_id,habit,period,verifier_id,group_id,evidence_version,approved,screenshot_drive_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT(member_id,habit,period,verifier_id) DO UPDATE SET
    group_id=excluded.group_id,evidence_version=excluded.evidence_version,approved=excluded.approved,screenshot_drive_id=excluded.screenshot_drive_id
    WHERE stelli_check_votes.group_id IS NULL OR stelli_check_votes.evidence_version IS DISTINCT FROM excluded.evidence_version`,
    [member, habit, period, user.id, groupId, version, approved, driveId]);
  if (section === 'care' && approved && approvalCount + 1 >= access.target) {
    const changed = await db.query("UPDATE logs SET status='confirmed',updated_at=now() WHERE id=$1 AND version=$2 AND NOT removed RETURNING id", [entry.id, entry.version]);
    if (!changed.rows.length) throw new HttpError(409, 'The submission changed. Reload and review it again.');
  }
  await audit(user.id, 'stelliCheck.verify', member, { habit, period, group: groupId, evidenceVersion: version, approved }, db);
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

export async function financeSnapshot(db: Db, user: Person, scope: Membership[], period: string, group: CheckGroup) {
  const [declarations, approvals] = await Promise.all([
    db.query(`SELECT id,version,status,group_ids,jsonb_build_object('amounts',data->'amounts') AS data
      FROM logs WHERE habit='iTithes' AND period=$1 AND status<>'draft' AND NOT removed
        AND $2=ANY(group_ids) ORDER BY id`, [period, group.group_id]),
    db.query('SELECT stage,signature,verifier_id FROM stelli_check_tithe_votes WHERE period=$1 AND group_id=$2',
      [period, group.group_id]),
  ]);
  const logs = declarations.rows as CheckLog[];
  const signature = digest(JSON.stringify(logs.map((log) => [log.id, log.version, log.status, [...log.group_ids].sort()])));
  const votes = approvals.rows as { stage: 'group' | 'church'; signature: string; verifier_id: string }[];
  const groupVote = votes.find((vote) => vote.stage === 'group' && vote.signature === signature);
  const churchVote = votes.find((vote) => vote.stage === 'church' && vote.signature === signature);
  const stage = tithesStage(user, scope, group.group_id);
  const canVerify = Boolean(logs.length && (stage === 'group' ? !groupVote :
    stage === 'church' && groupVote && groupVote.verifier_id !== user.id && !churchVote));
  return {
    ...summary(logs), signature, stage, canVerify,
    groupVerified: Boolean(groupVote), churchVerified: Boolean(churchVote),
  };
}

export async function verifyFinance(
  db: Db, user: Person, period: string, stage: 'group' | 'church', group: string, signature: string,
) {
  const scope = (await checkMemberships(db, [user.id], true)).get(user.id) ?? [];
  const assignment = scope.find((item) => item.group_id === group);
  if (!assignment || stage !== tithesStage(user, scope, group))
    throw new HttpError(403, 'You cannot verify this financial summary.');
  const row = await financeSnapshot(db, user, scope, period, assignment);
  if (!row.canVerify || row.signature !== signature)
    throw new HttpError(409, 'The summary changed, was already verified, or is awaiting group verification.');
  const result = await db.query(
    `INSERT INTO stelli_check_tithe_votes(period,stage,group_id,signature,verifier_id)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING signature`,
    [period, stage, group, signature, user.id],
  );
  if (!result.rows.length) throw new HttpError(409, 'This summary has already been verified.');
  await audit(user.id, 'stelliCheck.tithes.verify', group, { period, stage }, db);
}
