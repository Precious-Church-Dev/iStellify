import { includesScreenshotImage } from '@/lib/upload-destinations';
import { shareStart, canEditWeek, weeklyError, monthlyTimingError, withinBudget, huddleError, huddleRelease, visibleHuddle } from '@/lib/ishare';
import { activeCardGrants, changeCardGrants, consumeCardGrant } from '@/lib/card-update-grants';
import { activityRecordGrantOpen, cardChangeOpen, cardEntryChangeOpen, cardEntryGrantOpen, cardLogOpen, commitmentOccurrence } from '@/lib/card-update-policy';
import { cardAttachmentIds, MAX_CARD_ATTACHMENTS } from '@/lib/card-attachments';
import { v21Action, v21State } from '@/lib/v21';
import { memberDailyProgress } from '@/lib/stelli-progress';
import { legacyLifeReset, lifeAction, lifeSnapshot } from '@/lib/stelli-life-service';
import { lifePolicy, lightStreaks, reconcileStreak, stelliFragLeaderboard, syncFragmentTotal } from '@/lib/stelli-rewards';
import { driveConfigured, validateDriveFolder } from '@/lib/drive-storage';
import { uploadLimit, UPLOAD_SIZE_OPTIONS } from '@/lib/upload-policy';
import {
  BSM_FIELDS,
  FCG_CARE_CODE_PATTERN,
  FLEXIBLE_PHYSICAL_CARDS,
  PRAISE_ABSENCE_REASONS,
  PRAISE_ATTENDANCE,
  REQUIRED_PEER_SERVANT_REVIEWS,
  REQUIRED_SERVANT_REVIEWS,
  SERVANT_VERIFIED_CARDS,
  isFcgCareGroup,
  servantReviewStatus,
} from '@/lib/prd223';
import {
  acceptsAttachment,
  attachmentRequirement,
  parseDriveFolder,
  UPLOAD_CARDS,
  uploadDestinationKey,
} from '@/lib/upload-destinations';
import { builtInCard, childCard, loadIBlocks } from '@/lib/card-block-storage';
import {
  additionalActions,
  cardIBlock,
  cardWasAbsent,
  clockMinute,
  completionInIBlock,
  fixedIBlock,
  iBlockCompletionDay,
  iBlockUnlockHabit,
  logIBlock,
  readIBlock,
  submissionStars,
} from '@/lib/card-blocks';
import {
  addDays,
  skippedSpeak, cardPeriod,
  localClock,
  submissionOpen,
  canDecideReview,
  READ_TYPES,
} from '@/lib/cards';
import { query, transaction } from '@/lib/db.mjs';
import {
  audit,
  digest,
  HttpError,
  memberships,
  requireUser,
  sameOrigin,
  token,
  passwordHash,
} from '@/lib/security';
import {
  canFinance,
  reviewStages,
  churchDate,
  DAILY,
  isAdmin,
  lockEnd,
  MONTHLY,
  periodFor,
  tithe,
  validDay,
  WEEKLY,
  weekStart,
} from '@/lib/domain';
export const dynamic = 'force-dynamic';
const run = async (sql: string, p: unknown[] = []) => (await query(sql, p)).rows as any[];
function fail(message: string, status = 400): never {
  throw new HttpError(status, message);
}
function outError(e: unknown) {
  const duplicate = (e as any)?.code === '23505';
  if (!(e instanceof HttpError) && !duplicate)
    console.error('pilot_request_failed', { code: (e as any)?.code || 'unknown' });
  return Response.json(
    {
      error:
        e instanceof HttpError
          ? e.message
          : duplicate
            ? 'This record already exists. Reload to see its latest version.'
            : 'The request could not be saved. Please try again or contact your administrator.',
    },
    { status: e instanceof HttpError ? e.status : duplicate ? 409 : 500 },
  );
}
async function subjectFor(u: any, id: string) {
  if (!id || id === u.id) return u;
  const child = await run(
    'SELECT m.id,m.pcm,m.name,m.nickname,m.tag,m.roles,m.spiritual_state,m.gender,m.stellar_fragments FROM guardian_links gl JOIN members m ON m.id=gl.child_id WHERE gl.guardian_id=$1 AND gl.child_id=$2 AND m.active=true',
    [u.id, id],
  );
  if (!child.length) fail('This member is not linked to your account.', 403);
  return child[0];
}
// Entries submitted before this release have no stored target.
const fcgCareGroup = `g.kind='care' AND g.code ~* '${FCG_CARE_CODE_PATTERN}'`;
const servantReviewTarget = `CASE WHEN EXISTS (
  SELECT 1 FROM groups g WHERE g.id=ANY(l.group_ids) AND ${fcgCareGroup}
) THEN COALESCE(l.required_servant_reviews, CASE WHEN EXISTS (
  SELECT 1 FROM memberships a JOIN groups g ON g.id=a.group_id
  WHERE a.member_id=l.member_id AND a.group_id=ANY(l.group_ids)
    AND ${fcgCareGroup} AND 'servant'=ANY(a.roles)
) THEN ${REQUIRED_PEER_SERVANT_REVIEWS} ELSE ${REQUIRED_SERVANT_REVIEWS} END) END`;

export async function GET(req: Request) {
  try {
    const user = await requireUser(),
      url = new URL(req.url),
      subject = await subjectFor(user, url.searchParams.get('subject') || user.id);
    const historyCard = url.searchParams.get('cardHistory');
    if (historyCard) {
      const from = url.searchParams.get('date') ?? '';
      const through = url.searchParams.get('through') ?? '';
      if (!validDay(from) || !validDay(through) || through < from || through > addDays(from, 93))
        fail('Choose a valid activity history range.');
      const commitment = !builtInCard(historyCard) && (await run(
        'SELECT frequency FROM commitments WHERE id=$1 AND member_id=$2 AND life_type IS NULL AND NOT archived',
        [historyCard, subject.id],
      ))[0];
      if (!commitment && !builtInCard(historyCard)) fail('This card is unavailable.', 404);
      const periods = new Set<string>();
      for (let date = from; date <= through; date = addDays(date, 1))
        periods.add(cardPeriod(historyCard, date, commitment?.frequency));
      const logs = await run(
        `SELECT l.*, COALESCE(c.points,0) AS frag_points FROM logs l
         LEFT JOIN fragment_credits c ON c.log_id=l.id
         WHERE l.member_id=$1 AND l.habit=$2 AND NOT l.removed AND l.period=ANY($3::text[])`,
        [subject.id, historyCard, [...periods]],
      );
      return Response.json({ logs }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const scope = await memberships(user.id),
      subjectScope = subject.id === user.id ? scope : await memberships(subject.id);
    const memberTimezone =
      (await run('SELECT timezone FROM members WHERE id=$1', [subject.id]))[0]?.timezone ||
      'Asia/Manila';
    const today = localClock(new Date(), memberTimezone).day,
      day = url.searchParams.get('date') || today;
    if (!validDay(day)) fail('Invalid date.');
    const periods = [day, weekStart(day), cardPeriod('iRate', day), day.slice(0, 7)];
    const own = await run(
      'SELECT * FROM logs WHERE member_id=$1 AND NOT removed AND period=ANY($2::text[]) ORDER BY updated_at DESC',
      [subject.id, periods],
    );
    const all = await run(
      `SELECT l.*,m.name,m.nickname,m.pcm,m.timezone,
        (SELECT code FROM groups WHERE id=l.care_tithe_group_id) AS care_tithe_group_code,
        ${servantReviewTarget} AS servant_review_target,
        (SELECT max(expires_at) FROM unlock_requests r WHERE r.member_id=l.member_id AND r.habit=l.habit AND r.period=l.period AND r.status='used' AND r.expires_at>now()) AS grace_expires_at,
        (SELECT a.drive_web_view_link FROM attachments a WHERE a.id=l.data->>'attachmentId' AND a.owner_id=l.member_id) AS attachment_drive_url,
        (SELECT jsonb_object_agg(stage, decision) FROM (
          SELECT DISTINCT ON (stage) stage, decision FROM reviews r
          WHERE r.log_id=l.id AND r.version=l.version AND stage IS NOT NULL
          ORDER BY stage, created_at DESC
        ) latest) AS review_decisions,
        ARRAY(SELECT DISTINCT stage FROM reviews WHERE log_id=l.id AND version=l.version AND reviewer_id=$2 AND stage IS NOT NULL) AS own_review_stages,
        (SELECT count(*)::int FROM (
          SELECT DISTINCT ON (reviewer_id) decision FROM reviews
          WHERE log_id=l.id AND version=l.version AND stage='leader'
            AND EXISTS (
              SELECT 1 FROM memberships a JOIN groups g ON g.id=a.group_id
              WHERE a.member_id=reviewer_id AND a.group_id=ANY(l.group_ids)
                AND ${fcgCareGroup} AND 'servant'=ANY(a.roles)
            )
          ORDER BY reviewer_id,created_at DESC,id DESC
        ) votes WHERE decision='confirmed') AS servant_confirmations
      FROM logs l JOIN members m ON m.id=l.member_id
      WHERE l.period=ANY($1::text[]) AND l.status<>'draft' AND l.member_id<>$2
        AND (l.group_ids && $3::text[] OR $4::boolean OR ($5::boolean AND l.habit='iTithes'))
        AND (l.habit<>'iTithes' OR $5::boolean OR l.group_ids && $6::text[])
      ORDER BY l.updated_at DESC LIMIT 300`,
      [
        periods,
        user.id,
        scope.map((s) => s.group_id),
        user.roles.some((r) => ['admin', 'pastor'].includes(r)),
        isAdmin(user),
        scope.filter((s) => s.kind === 'finance' && s.roles.includes('auditor')).map((s) => s.group_id),
      ],
    );
    const entries = all.map((l) => ({
      ...l,
      review_stages: reviewStages(user, scope, l),
      reviewed_stages: Object.keys(l.review_decisions || {}),
    }));
    const review = entries
      .filter((l) => l.review_stages.length > 0)
      .map((l) => {
        const { journal, extraActions, ...reviewData } = l.data;
        return DAILY.includes(l.habit)
          ? {
              ...l,
              data: {
                type: l.data.type,
                duration: l.data.duration,
                completedOnTime: l.data.completedOnTime,
                plannedTime: l.data.plannedTime,
                plannedDuration: l.data.plannedDuration,
                morning: l.data.morning,
                adhoc: l.data.adhoc,
                evening: l.data.evening,
                privacy: 'Private journal content is hidden. Review completion metadata only.',
              },
            }
          : { ...l, data: reviewData };
      });
    const peers = await run(
      `SELECT DISTINCT m.id,m.name,m.nickname,m.pcm,g.id AS group_id,g.name AS group_name,g.kind,
 (SELECT count(*)::int FROM logs l WHERE l.member_id=m.id AND l.period=$2 AND l.status<>'draft' AND l.habit IN ('iRead','iPray')) AS daily_count
 FROM memberships mg JOIN memberships mine ON mine.group_id=mg.group_id JOIN members m ON m.id=mg.member_id JOIN groups g ON g.id=mg.group_id
 WHERE (mine.member_id=$1 OR $4::boolean) AND m.id<>$1 AND m.active=true AND m.tag<>'StelliKids' AND g.kind IN ('family','care','share') AND ($3::boolean=false OR g.kind='family') ORDER BY g.kind,m.name`,
      [
        subject.id,
        day,
        subject.tag === 'StelliKids',
        user.roles.some((r) => ['admin', 'pastor'].includes(r)),
      ],
    );
    const notes = await run(
      'SELECT id,message,created_at,read_at FROM notifications WHERE recipient_id=$1 ORDER BY created_at DESC LIMIT 30',
      [user.id],
    );
    const children = await run(
      'SELECT m.id,m.pcm,m.name,m.nickname,m.tag FROM guardian_links gl JOIN members m ON m.id=gl.child_id WHERE gl.guardian_id=$1 AND m.active=true',
      [user.id],
    );
    const commitments = await run(
      'SELECT c.*,c.start_date::text AS start_date,c.lock_until::text AS lock_until FROM commitments c WHERE c.member_id=$1 AND c.archived=false AND c.life_type IS NULL ORDER BY c.start_date',
      [subject.id],
    );
    const question =
      (
        await run('SELECT value FROM settings WHERE key=$1', [
          'question:' + cardPeriod('iSpeak', day),
        ])
      )[0]?.value || null;
    const monthStart=day.slice(0,7)+'-01';
    const shareWeeks=await run("SELECT to_char(week_start,'YYYY-MM-DD') AS start,data,submitted,version FROM ishare_weeks WHERE member_id=$1 AND week_start >= $2::date AND week_start < $2::date + interval '1 month' ORDER BY week_start",[subject.id,monthStart]);
    const shareGoal=(await run(`SELECT COALESCE(
      (SELECT hours FROM ishare_goals WHERE member_id=$1 AND month_start <= $2::date ORDER BY month_start DESC LIMIT 1),
      (SELECT data->>'hours' FROM ishare_weeks WHERE member_id=$1 AND week_start < $2::date + interval '1 month' AND data->>'hours' <> '' ORDER BY week_start DESC LIMIT 1)
    ) AS hours`,[subject.id,monthStart]))[0].hours;
    const scheduledHuddle = (await run('SELECT value FROM settings WHERE key=$1', [
      'huddle:' + cardPeriod('iShare', day),
    ]))[0]?.value || null;
    const admin = isAdmin(user)
      ? {
          members: await run(
            'SELECT id,pcm,name,nickname,tag,email,roles,active,spiritual_state,digital_inote,password_hash IS NOT NULL AS activated FROM members ORDER BY pcm',
          ),
          groups: await run('SELECT * FROM groups ORDER BY kind,code'),
          fragBoard: await stelliFragLeaderboard(),
          cardGrants: await run('SELECT member_id,card_type,expires_at,until_submission,record_access,history_from::text,history_through::text FROM card_update_grants WHERE expires_at IS NULL OR expires_at>clock_timestamp()'),
          memberships: await run('SELECT * FROM memberships'),
          guardians: await run('SELECT guardian_id,child_id,consent_at FROM guardian_links'),
          audit: await run(
            `SELECT a.action,a.target,a.created_at,m.pcm,
              CASE WHEN a.action IN ('life.configuration','life.removal','life.rollout.archive')
                THEN a.detail->>'reason' END AS reason
              FROM audit_events a LEFT JOIN members m ON m.id=a.actor_id ORDER BY a.created_at DESC LIMIT 30`,
          ),
        }
      : null;
    const finance = entries
      .filter((l) => l.habit === 'iTithes' && canFinance(user, scope, l))
      .map(({ data: { journal, extraActions, ...data }, ...log }) => ({ ...log, data }));
    const memberState = await v21State(user, scope, subject, day);
    return Response.json({
      subject,
      cardGrants: await activeCardGrants(subject.id),
      dailyProgress: await memberDailyProgress(user.id, memberState.profile.timezone),
      date: day,
      scope: subjectScope,
      review,
      peers,
      notifications: notes,
      children,
      commitments,
      life: await lifeSnapshot(subject.id, today, subject.id === user.id && subject.tag !== 'StelliKids'),
      iBlocks: await loadIBlocks(subject.id),
      question,
      shareWeeks, shareGoal, shareWeek: shareWeeks.find(row=>row.start===shareStart(day))??null,
      huddleQuestion: visibleHuddle(scheduledHuddle, day.slice(0, 7), churchDate()),
      digitalINote: Boolean((await run('SELECT digital_inote FROM members WHERE id=$1', [subject.id]))[0]?.digital_inote),
      admin: admin
        ? {
            ...admin,
            driveReady: driveConfigured(),
            uploadDestinations: Object.fromEntries(
              (
                await run('SELECT key,value FROM settings WHERE key=ANY($1::text[])', [
                  UPLOAD_CARDS.map(uploadDestinationKey),
                ])
              ).map(({ key, value }) => [
                key.slice(uploadDestinationKey('').length),
                {
                  folderId: value.folderId,
                  maxFileBytes: uploadLimit(
                    key.slice(uploadDestinationKey('').length),
                    value.maxFileBytes,
                  ),
                },
              ]),
            ),
          }
        : null,
      finance,
      roleScope: scope,
      ...memberState,
      personalItems: await run(
        'SELECT id,kind,title,data,created_at,updated_at FROM personal_items WHERE member_id=$1 ORDER BY updated_at DESC LIMIT 200',
        [subject.id],
      ),
    });
  } catch (e) {
    return outError(e);
  }
}
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    if (Number(req.headers.get('content-length') || 0) > 150000) fail('Request is too large.', 413);
    const u = await requireUser(),
      b = await req.json(),
      scope = await memberships(u.id),
      today = churchDate();
    if (b.action === 'cardUpdates') {
      if (!isAdmin(u)) fail('Administrator permission required.', 403);
      const count = await changeCardGrants(u.id, b);
      return Response.json({ ok: true, message: `Card access updated for ${count} ${count === 1 ? 'member' : 'members'}.` });
    }
    const subject = await subjectFor(u, b.subject || u.id);
    const result = await v21Action(b, u, scope, subject);
    if (result) return result;
    const zone =
      (await run('SELECT timezone FROM members WHERE id=$1', [subject.id]))[0]?.timezone ||
      'Asia/Manila';
    const localToday = localClock(new Date(), zone).day;
    if(b.action==='shareGoal'){
      if(subject.tag==='StelliKids'||!validDay(b.date)||!canEditWeek(b.date,localToday))fail('Choose the current month.')
      const error=weeklyError({hours:b.hours,attempted:'No',sharingAttempts:[]},false)
      if(error)fail(error)
      await query('INSERT INTO ishare_goals(member_id,month_start,hours) VALUES($1,$2,$3) ON CONFLICT(member_id,month_start) DO UPDATE SET hours=excluded.hours',[subject.id,localToday.slice(0,7)+'-01',b.hours])
      return Response.json({ok:true,message:'Weekly commitment saved.'})
    }
    if(b.action==='shareWeek'){
      if(subject.tag==='StelliKids'||!validDay(b.date)||!canEditWeek(b.date,localToday))fail('Choose a week that has started this month.')
      const data=b.data
      if(!data||typeof data!=='object'||Array.isArray(data))fail('Invalid attempt.')
      const error=weeklyError(data,!!b.draft)
      if(error)fail(error)
      if(data.attempted!=='Yes')delete data.minutes
      data.within=withinBudget(Number(data.hours)*60,data.minutes,data.attempted==='Yes')
      const args=[subject.id,shareStart(b.date),JSON.stringify(data),!b.draft]
      const saved=await run(b.version?
        'UPDATE ishare_weeks SET data=$3, submitted=$4, version=version+1 WHERE member_id=$1 AND week_start=$2 AND version=$5 AND (NOT submitted OR $4) RETURNING version':
        'INSERT INTO ishare_weeks(member_id,week_start,data,submitted) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING version',
        b.version?[...args,b.version]:args)
      if(!saved.length)fail('Weekly record changed. Refresh before saving.',409)
      return Response.json({ok:true,message:b.draft?'Weekly draft saved.':'Weekly activity submitted.'})
    }
    const life = await lifeAction(b, u, subject, zone);
    if (life) return life;
    if (b.action === 'uploadDestination') {
      if (!isAdmin(u)) fail('Administrator access required.', 403);
      if (!UPLOAD_CARDS.includes(b.card)) fail('Choose a supported upload card.');
      if (typeof b.link !== 'string' || b.link.length > 1000)
        fail('Enter a valid Drive folder link.');
      const link = b.link.trim();
      const folderId = link ? parseDriveFolder(link) : undefined;
      if (link && !folderId) fail('Enter a Google Drive folder link.');
      if (folderId && driveConfigured()) await validateDriveFolder(folderId);
      const key = uploadDestinationKey(b.card);
      if (
        b.maxFileBytes !== undefined &&
        !UPLOAD_SIZE_OPTIONS.some((option) => option.bytes === b.maxFileBytes)
      )
        fail('Choose a file size limit between 10 MB and 10 GB.');
      await transaction(async (db: any) => {
        const previous = (await db.query('SELECT value FROM settings WHERE key=$1', [key])).rows[0]
          ?.value;
        const maxFileBytes = uploadLimit(b.card, b.maxFileBytes ?? previous?.maxFileBytes);
        await db.query(
          'INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
          [key, JSON.stringify({ folderId, maxFileBytes })],
        );
        await audit(
          u.id,
          'upload.destination',
          b.card,
          { configured: Boolean(folderId), maxFileBytes },
          db,
        );
      });
      return Response.json({
        ok: true,
        message: folderId
          ? 'Upload settings saved.'
          : 'Upload settings saved. Default storage applies.',
      });
    }
    if (b.action === 'saveIBlock' || b.action === 'requestIBlockUnlock') {
      const habit = String(b.habit);
      if (builtInCard(habit) && subject.tag === 'StelliKids' && !childCard(habit))
        fail('This activity is not enabled for children in the pilot.', 403);
      if (fixedIBlock(habit)) fail('The ' + habit + ' iBlock has fixed timing.', 403);
      const isRequest = b.action === 'requestIBlockUnlock';
      if (!isRequest && b.timingMode !== undefined && !['fixed', 'range'].includes(b.timingMode))
        fail('Choose fixed time or a time range.');
      const window = b.timingMode === 'range' ? b.windowMinutes ?? '' : undefined;
      const block = readIBlock(b.duration, b.plannedTime, window);
      const plannedDay = habit === 'iTithes' ? b.plannedDay : null;
      const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
      if (isRequest && (!reason || reason.length > 4000))
        fail('Explain why the iBlock needs to change (maximum 4,000 characters).');
      if (!isRequest && !block)
        fail(b.timingMode === 'range' ? 'Enter planned minutes and a time range that ends before midnight.' :
          'Enter 1 to 1440 planned minutes and a valid start time.');
      if (!isRequest && habit === 'iTithes' && (
        !['Saturday', 'Sunday'].includes(plannedDay) ||
        (plannedDay === 'Sunday' && block!.plannedTime >= '08:00')
      )) fail('Schedule giving for Saturday or before Sunday 8:00 AM.');

      await transaction(async (db: any) => {
        await db.query('SELECT id FROM members WHERE id=$1 FOR NO KEY UPDATE', [subject.id]);
        const commitment = !builtInCard(habit)
          ? (
              await db.query(
                'SELECT habit,duration,planned_time FROM commitments WHERE id=$1 AND member_id=$2 AND archived=false AND life_type IS NULL',
                [habit, subject.id],
              )
            ).rows[0]
          : undefined;
        if (!builtInCard(habit) && !commitment) fail('Habit is unavailable.', 404);
        if (commitment && FLEXIBLE_PHYSICAL_CARDS.includes(commitment.habit))
          fail('This physical card uses flexible timing.', 403);
        const now = new Date();
        const day = localClock(now, zone).day;
        const prior = cardIBlock(await loadIBlocks(subject.id, db), habit, day, commitment);
        const canEdit = !prior || cardChangeOpen(await activeCardGrants(subject.id, db),
          builtInCard(habit) ? 'light' : 'life', now, zone);
        const unlockHabit = iBlockUnlockHabit(habit);
        if (isRequest) {
          if (canEdit) fail('This iBlock is already editable.', 409);
          const active = await db.query(
            "SELECT id FROM unlock_requests WHERE member_id=$1 AND habit=$2 AND (status='pending' OR (status='approved' AND expires_at>now()))",
            [subject.id, unlockHabit],
          );
          if (active.rows.length) fail('An iBlock unlock is already pending or approved.', 409);
          await db.query(
            'INSERT INTO unlock_requests(id,member_id,habit,period,reason) VALUES($1,$2,$3,$4,$5)',
            [token(), subject.id, unlockHabit, weekStart(day), reason],
          );
          await audit(u.id, 'iblock.unlock.request', subject.id, { habit }, db);
          return;
        }
        if (!block) fail('Enter 1 to 1440 planned minutes and a valid start time.');
        if (prior?.duration === block.duration && prior.plannedTime === block.plannedTime &&
          (prior.plannedDay || null) === plannedDay &&
          (prior.windowMinutes ?? null) === (block.windowMinutes ?? null)) return;
        const grace = (
          await db.query(
            "SELECT id FROM unlock_requests WHERE member_id=$1 AND habit=$2 AND status='approved' AND expires_at>now() ORDER BY reviewed_at DESC LIMIT 1 FOR UPDATE",
            [subject.id, unlockHabit],
          )
        ).rows[0];
        if (!canEdit && !grace)
          fail('iBlock is locked. Edit on Sunday from 1:00–3:00 PM or request an unlock.', 403);
        await db.query(
          `INSERT INTO card_iblocks(member_id,habit,effective_day,duration,planned_time,planned_day,window_minutes)
           VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(member_id,habit,effective_day) DO UPDATE SET
           duration=excluded.duration,planned_time=excluded.planned_time,planned_day=excluded.planned_day,window_minutes=excluded.window_minutes`,
          [subject.id, habit, day, block.duration, block.plannedTime, plannedDay, block.windowMinutes ?? null],
        );
        if (grace)
          await db.query("UPDATE unlock_requests SET status='used' WHERE id=$1", [grace.id]);
        await audit(u.id, 'iblock.save', subject.id, { habit, effectiveDay: day }, db);
      });
      return Response.json({
        ok: true,
        message: isRequest ? 'iBlock unlock requested.' : 'iBlock schedule saved.',
      });
    }
    if (b.action === 'log') {
      const habit = String(b.habit),
        day = String(b.date || localToday),
        data = b.data || {};
      if (typeof data !== 'object' || Array.isArray(data)) fail('Enter valid card details.');
      if (builtInCard(habit)) delete data.extraActions;
      if (acceptsAttachment(habit) && data.attachmentIds !== undefined &&
          (!Array.isArray(data.attachmentIds) || data.attachmentIds.some((id: unknown) =>
            typeof id !== 'string' || !id || id.length > 128)))
        fail('Choose valid card attachments.');
      const attachmentIds = acceptsAttachment(habit) ? cardAttachmentIds(data) : [];
      if (attachmentIds.length > MAX_CARD_ATTACHMENTS || new Set(attachmentIds).size !== attachmentIds.length)
        fail('Choose up to ' + MAX_CARD_ATTACHMENTS + ' distinct files per card.');
      delete data.attachmentId;
      delete data.attachmentIds;
      if (habit === 'iNote') {
        data.noteMode ??= data.digitalNotes === true ? 'digital' : 'written';
        if (!['written', 'digital'].includes(data.noteMode)) fail('Choose a note format.');
        if (data.noteMode === 'digital' && !(await run(
          'SELECT digital_inote FROM members WHERE id=$1', [subject.id],
        ))[0]?.digital_inote) fail('Digital iNote requires an administrator exemption.', 403);
        for (const [index, field] of BSM_FIELDS.entries()) {
          const key = 'bsm' + (index + 1);
          const value = data[key] ?? data[field.legacy];
          if (value !== undefined && (typeof value !== 'string' || value.length > 2000))
            fail('Keep each BSM field under 2,000 characters.');
          if (data.noteMode === 'digital' && value !== undefined) data[key] = value;
          else delete data[key];
        }
        for (const key of Object.keys(data)) {
          if (/^bsf\d+$/.test(key) || (/^bsm\d+$/.test(key) && !/^bsm[1-7]$/.test(key)))
            delete data[key];
        }
        delete data.bup;
        delete data.notes;
        data.digitalNotes = data.noteMode === 'digital';
        if (data.digitalNotes) attachmentIds.length = 0;
      }
      if (attachmentIds.length) {
        data.attachmentIds = attachmentIds;
        data.attachmentId = attachmentIds[0];
      }
      if (!validDay(day) || day > localToday) fail('Choose today or an earlier date.');
      let frequency = DAILY.includes(habit)
        ? 'daily'
        : MONTHLY.includes(habit)
          ? 'monthly'
          : 'weekly';
      let commitment: any;
      let physicalCard = '';
      if (!builtInCard(habit)) {
        const c = await run(
          'SELECT c.*,c.start_date::text AS start_date FROM commitments c WHERE c.id=$1 AND c.member_id=$2 AND c.archived=false AND c.life_type IS NULL',
          [habit, subject.id],
        );
        if (!c.length) fail('Habit is unavailable.');
        commitment = c[0];
        if (FLEXIBLE_PHYSICAL_CARDS.includes(commitment.habit)) physicalCard = commitment.habit;
        frequency = commitment.frequency;
      }
      const period = cardPeriod(habit, day, frequency);
      if (skippedSpeak(habit, period)) fail('iSpeak is closed on the last Sunday of each month.');
      const grace = (
        await run(
          "SELECT * FROM unlock_requests WHERE member_id=$1 AND habit=$2 AND period=$3 AND status='approved' AND expires_at>now()",
          [subject.id, habit, period],
        )
      )[0];
      if (habit === 'iShare') {
        const scheduled = (await run('SELECT value FROM settings WHERE key=$1', ['huddle:' + period]))[0]?.value;
        const question = visibleHuddle(scheduled, period, today);
        if (data.questionVersion !== question?.publishedAt)
          fail('The Sharing Huddle question changed. Copy your answer and reload the card.', 409);
        delete data.questionVersion;
        delete data.huddleQuestion;
        if (question) data.huddleQuestion = question;
        const timingError=monthlyTimingError(data,Boolean(question),!!b.draft)
        if(timingError)fail(timingError)
        if(data.answered!=='Yes'){
          delete data.answerMode
          delete data.reflection
          if(attachmentIds.length)fail('Choose Yes to submit a reflection photo.')
        }
        const error = huddleError(data, period, localToday, Boolean(question) && data.answered==='Yes', attachmentIds.length, Boolean(b.draft));
        if (error) fail(error);
        if (!question) delete data.answerMode;
        if (data.answerMode === 'written') delete data.reflection;
        if (data.attendance !== 'Absent') delete data.reason;
        if (data.reason !== 'Other') delete data.absenceDetails;
      }
      if (subject.tag === 'StelliKids' && !childCard(habit) && builtInCard(habit))
        fail('This activity is not enabled for children in the pilot.');
      if (!b.draft) {
        if (habit === 'iRead' && Array.isArray(data.activities)) {
          data.activities = READ_TYPES.filter((action) => data.activities.includes(action));
          if (!data.activities.length && READ_TYPES.includes(String(data.type)))
            data.activities = [data.type];
        }
        if (
          habit === 'iRead' &&
          (!(
            READ_TYPES.includes(String(data.type)) ||
            (Array.isArray(data.activities) &&
              data.activities.some((t: string) => READ_TYPES.includes(t)))
          ) ||
            !Number.isInteger(Number(data.duration)) ||
            Number(data.duration) < 1 ||
            Number(data.duration) > 1440)
        )
          fail('Choose a reading type and duration from 1 to 1440 minutes.');
        if (habit === 'iPray' && ![data.morning, data.adhoc, data.evening].some((v) => v === true))
          fail('Log at least one prayer activity before submitting.');
        if (habit === 'iPraise') {
          if (!PRAISE_ATTENDANCE.includes(data.attendance)) fail('Select your attendance.');
          if (data.attendance === 'Absent' && !PRAISE_ABSENCE_REASONS.includes(data.reason))
            fail('Select a reason for missing worship.');
          if (data.attendance !== 'Absent' && data.completedOnTime === false &&
            !String(data.lateReason || '').trim()) fail('Explain why you joined late.');
          if (String(data.lateReason || '').length > 4000) fail('Keep the late reason under 4,000 characters.');
        }
        if (
          habit === 'iCare' &&
          (!['Yes', 'No'].includes(data.attendance) || (data.attendance === 'No' && !data.reason))
        )
          fail('Select attendance and a reason when absent.');
        const requiredAttachment = attachmentRequirement(habit, data);
        if (requiredAttachment && !attachmentIds.length)
          fail(requiredAttachment);
        if (
          habit === 'iNote' &&
          data.noteMode !== 'written' &&
          !BSM_FIELDS.some((_, index) => String(data['bsm' + (index + 1)] || '').trim())
        )
          fail('Add your digital notes before submitting.');
        if (
          habit === 'iSpeak' &&
          data.answerMode !== 'written' &&
          !String(data.answer || '').trim() &&
          !(data.answerMode === undefined && attachmentIds.length)
        )
          fail('Add your digital answer before submitting.');
        if (habit === 'iSpeak') {
          const q = await run('SELECT value FROM settings WHERE key=$1', ['question:' + period]);
          if (!q.length) fail('A leader has not published this week’s question yet.');
          data.question = q[0].value;
        }
        if (
          habit === 'iRate' &&
          (!Number.isInteger(Number(data.rating)) ||
            Number(data.rating) < 1 ||
            Number(data.rating) > 5)
        )
          fail('Choose a rating from 1 to 5.');

        if (habit === 'iTithes') {
          try {
            data.amounts = tithe(data);
          } catch (e) {
            fail((e as Error).message);
          }
        }
        if (
          !DAILY.concat(WEEKLY, MONTHLY).includes(habit) &&
          !physicalCard && (!data.done ||
            !Number.isInteger(Number(data.duration)) ||
            Number(data.duration) < 1 ||
            Number(data.duration) > 1440)
        )
          fail('Confirm completion and enter actual minutes.');
        if (physicalCard === 'iEat' && !['Healthy', 'Somewhat healthy', 'Unhealthy'].includes(data.foodQuality))
          fail('Choose how healthy your food was today.');
        if (physicalCard === 'iDrink' && (!Number.isInteger(data.intakeMl) ||
          data.intakeMl < 0 || data.intakeMl > 20000)) fail('Log water intake in mL.');
        if (physicalCard) {
          data.done = physicalCard === 'iEat' || data.intakeMl >= commitment.water_target_ml;
          if (physicalCard === 'iDrink') data.targetMl = commitment.water_target_ml;
        }
      }
      if (typeof data.extraActions === 'string' && data.extraActions.length > 1000)
        fail('Keep additional actions under 1,000 characters.');
      if (data.notes?.length > 12000 || data.answer?.length > 12000 || data.journal?.length > 12000)
        fail('Please keep notes under 12,000 characters.');
      const groups = await memberships(subject.id);
      const memberCareGroups = groups.filter((group) => group.kind === 'care' &&
        group.roles.some((role) => role !== 'auditor'));
      const titheCareGroups = memberCareGroups.length ? memberCareGroups :
        groups.filter((group) => group.kind === 'care');
      const titheCareGroup = habit === 'iTithes' && titheCareGroups.length === 1
        ? titheCareGroups[0].group_id : null;
      const groupsForHabit = groups.filter((s) =>
        habit === 'iShare'
          ? s.kind === 'share'
          : habit === 'iTithes'
            ? s.kind === 'finance'
            : s.kind === 'care',
      );
      const savedStatus = await transaction(async (db: any) => {
        await db.query('SELECT id FROM members WHERE id=$1 FOR NO KEY UPDATE', [subject.id]);
        const type = builtInCard(habit) ? 'light' : 'life';
        const grants = await activeCardGrants(subject.id, db);
        const now = new Date();
        if (grace) {
          const g = (
            await db.query(
              "SELECT id FROM unlock_requests WHERE id=$1 AND status='approved' AND expires_at>now() FOR UPDATE",
              [grace.id],
            )
          ).rows[0];
          if (!g) fail('This unlock has expired or was already used.', 409);
        }
        const prior = await db.query(
          'SELECT * FROM logs WHERE member_id=$1 AND habit=$2 AND period=$3 FOR UPDATE',
          [subject.id, habit, period],
        );
        const log = prior.rows[0];
        if (commitment && !commitmentOccurrence(commitment, day) && !grace &&
            !cardEntryGrantOpen(grants, type, habit, day, now, zone, frequency))
          fail('This habit is outside its schedule. Ask for a card unlock to log that date.', 403);
        const titheCorrection = habit === 'iTithes' && log?.care_tithe_group_id &&
          !log.removed && log.status === 'flagged' && !b.draft;
        if (!titheCorrection && !grace && !cardLogOpen(grants, type, habit, day, now, zone, frequency))
          fail('This card is locked. Request an unlock to submit or correct a closed period.', 403);
        if (log && !log.removed && Number(b.version) !== log.version)
          fail('This entry changed. Reload before submitting again.', 409);
        if (log && !log.removed && log.status !== 'draft' && b.draft)
          fail('Save the correction as a submission.', 409);
        const groupIds: string[] = log?.group_ids ?? groupsForHabit.map((group) => group.group_id);
        const reviewCard = SERVANT_VERIFIED_CARDS.includes(habit);
        const assignedFcg = reviewCard && log
          ? (await db.query(
              `SELECT EXISTS(SELECT 1 FROM groups g WHERE g.id=ANY($1::text[]) AND ${fcgCareGroup}) AS assigned`,
              [groupIds],
            )).rows[0].assigned
          : groupsForHabit.some(isFcgCareGroup);
        const requiredServantReviews = reviewCard && assignedFcg
          ? groupsForHabit.some((group) =>
              groupIds.includes(group.group_id) && isFcgCareGroup(group) && group.roles.includes('servant'))
            ? REQUIRED_PEER_SERVANT_REVIEWS
            : REQUIRED_SERVANT_REVIEWS
          : null;
        const fixed = fixedIBlock(habit, data.attendance);
        const absent = cardWasAbsent(habit, data);
        const hasTiming = b.cardVersion === 2 || data.completedOnTime !== undefined ||
          ['iNote', 'iSpeak', 'iRate', 'iPraise'].includes(habit);
        const draft = b.draft || (physicalCard === 'iDrink' && !data.done);
        const status = draft
          ? 'draft'
          : (reviewCard && requiredServantReviews === null) ||
              DAILY.includes(habit) || !builtInCard(habit)
            ? 'confirmed'
            : 'pending';
        let rangePlanned = false;
        if (physicalCard) {
          delete data.duration;
          delete data.plannedDuration;
          delete data.plannedTime;
          delete data.completedOnTime;
        } else if (habit === 'iShare') {
          // Preserve legacy monthly attempts while new weekly entries live separately.
          data.sharingAttempts = log?.data?.sharingAttempts ?? [];
          data.attempts = data.sharingAttempts.length;
        } else if (fixed) {
          if (!b.draft && !absent && hasTiming && typeof data.completedOnTime !== 'boolean')
            fail('Answer Yes or No for ' + habit + ' timing.');
          if (fixed.plannedTime) data.plannedTime = fixed.plannedTime;
          else delete data.plannedTime;
          if (fixed.targetEndTime) data.targetEndTime = fixed.targetEndTime;
          delete data.plannedDuration;
          delete data.duration;
        } else {
          const blocks = await loadIBlocks(subject.id, db);
          const block =
            (log?.status !== 'draft' ? logIBlock(log?.data) : null) ??
            cardIBlock(blocks, habit, day, commitment) ??
            cardIBlock(blocks, habit, localToday, commitment);
          if (!b.draft && !absent && (block || hasTiming)) {
            if (!block) fail('Save your iBlock schedule before submitting the activity.');
            if (
              b.cardVersion === 2 &&
              (data.plannedTime !== block.plannedTime ||
                Number(data.plannedDuration) !== block.duration ||
                Number(data.plannedWindowMinutes ?? 0) !== (block.windowMinutes ?? 0))
            )
              fail('Your iBlock changed. Reopen the card before submitting.', 409);
            const actual = readIBlock(data.duration, block.plannedTime);
            if (!actual) fail('Enter actual minutes.');
            if (!block.windowMinutes && typeof data.completedOnTime !== 'boolean')
              fail('Enter actual minutes and answer Yes or No for timing.');
            data.duration = actual.duration;
          }
          if (block) {
            data.plannedTime = block.plannedTime;
            data.plannedDuration = block.duration;
            if (habit === 'iTithes') data.plannedDay = block.plannedDay || 'Sunday';
            if (block.windowMinutes) {
              rangePlanned = true;
              data.plannedWindowMinutes = block.windowMinutes;
              const savedDay = log?.status !== 'draft' && log?.data.actualCompletionDate;
              const completionDay = typeof savedDay === 'string' && validDay(savedDay)
                ? savedDay : iBlockCompletionDay(habit, day, block);
              const result = completionInIBlock(block, data.actualCompletionTime);
              if (b.draft) {
                delete data.completedOnTime;
                if (result === undefined) delete data.actualCompletionTime;
              } else {
                if (result === undefined) fail('Enter the actual completion time.');
                const current = localClock(now, zone);
                if (completionDay > current.day || (completionDay === current.day &&
                  clockMinute(data.actualCompletionTime)! > current.minutes))
                  fail('Enter a completion time that has already occurred.');
                data.completedOnTime = result;
              }
              data.actualCompletionDate = completionDay;
            }
          } else if (b.cardVersion === 2) {
            delete data.plannedTime;
            delete data.plannedDuration;
          }
        }
        if (absent) {
          delete data.completedOnTime;
          delete data.duration;
        }
        if (!rangePlanned || absent) {
          delete data.plannedWindowMinutes;
          delete data.actualCompletionDate;
          delete data.actualCompletionTime;
        }
        if (data.extraActions !== undefined)
          data.extraActions = additionalActions(data.extraActions).join('\n');
        const id = log?.id || token();
        const fileTypes: string[] = [];
        for (const attachmentId of [...attachmentIds].sort()) {
          const attachment = (
            await db.query(
              'SELECT log_id,upload_habit,mime FROM attachments WHERE id=$1 AND owner_id=$2 FOR UPDATE',
              [attachmentId, subject.id],
            )
          ).rows[0];
          if (
            !attachment ||
            (attachment.log_id && attachment.log_id !== id) ||
            (attachment.upload_habit && attachment.upload_habit !== habit)
          )
            fail('Attachment is unavailable for this card.');
          fileTypes.push(attachment.mime);
          if (habit === 'iShare' && !['image/jpeg','image/png','image/webp','image/heic'].includes(attachment.mime))
            fail('Upload a picture of your written reflection.');
          if (
            !b.draft &&
            attachmentRequirement(habit, data) &&
            attachment.upload_habit !== habit &&
            attachment.log_id !== id
          )
            fail('Upload the required file from this card.');
        }
        if (!b.draft && habit === 'iTithes' && attachmentRequirement(habit, data) && !includesScreenshotImage(fileTypes))
          fail('Upload a transaction screenshot. A PDF alone cannot be used.');
        if (log) {
          await db.query(
            'INSERT INTO log_versions(id,log_id,version,data,status,actor_id) VALUES($1,$2,$3,$4,$5,$6)',
            [token(), id, log.version, JSON.stringify(log.data), log.status, u.id],
          );
          await db.query(
            'UPDATE logs SET data=$1,status=$4,removed=false,required_servant_reviews=$5,version=version+1,updated_at=now(),entered_by=$2 WHERE id=$3',
            [
              JSON.stringify(data),
              u.id,
              id,
              status,
              requiredServantReviews,
            ],
          );
        } else
          await db.query(
            'INSERT INTO logs(id,member_id,entered_by,habit,period,data,group_ids,status,required_servant_reviews,care_tithe_group_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
            [
              id,
              subject.id,
              u.id,
              habit,
              period,
              JSON.stringify(data),
              groupIds,
              status,
              requiredServantReviews,
              titheCareGroup,
            ],
          );
        if (draft && log && log.status !== 'draft') {
          await db.query('DELETE FROM fragment_credits WHERE log_id=$1', [id]);
          if (DAILY.includes(habit)) {
            const streaks = await lightStreaks(db, subject.id, localToday);
            await reconcileStreak(db, subject.id, habit, streaks[habit].milestones, await lifePolicy(db));
          }
          await syncFragmentTotal(db, subject.id);
        }
        if (!draft) {
          const currentPeriod = period === cardPeriod(habit, localToday, frequency);
          if (activityRecordGrantOpen(grants, type, day, localToday, currentPeriod, now))
            await consumeCardGrant(db, subject.id, type);
          const points = submissionStars(habit, data);
          await db.query(
            'INSERT INTO fragment_credits(log_id,member_id,points) VALUES($1,$2,$3) ON CONFLICT(log_id) DO UPDATE SET points=excluded.points',
            [id, subject.id, points],
          );
          if (DAILY.includes(habit)) {
            const streaks = await lightStreaks(db, subject.id, localToday);
            await reconcileStreak(db, subject.id, habit, streaks[habit].milestones, await lifePolicy(db));
          }
          await syncFragmentTotal(db, subject.id);
          if (grace)
            await db.query("UPDATE unlock_requests SET status='used' WHERE id=$1", [grace.id]);
          if (submissionOpen(habit, period, new Date(), zone, frequency))
            await db.query(
              'UPDATE stellinudge_logs SET recipient_completed_after_nudge=true WHERE recipient_church_id=$1 AND stellicard_type=$2 AND period=$3 AND created_at<now()',
              [subject.id, habit, period],
            );
        }
        if (attachmentIds.length)
          await db.query('UPDATE attachments SET log_id=$1 WHERE id=ANY($2::text[])', [id, attachmentIds]);
        await audit(
          u.id,
          log ? 'log.correct' : 'log.submit',
          id,
          { habit, period, version: log ? log.version + 1 : 1 },
          db,
        );
        return status;
      });
      return Response.json({
        ok: true,
        message: savedStatus === 'draft'
          ? 'Progress saved. Return when you’re ready to complete it.'
          : savedStatus === 'confirmed' ? 'Activity saved.' : 'Activity saved for review.',
      });
    }
    if (b.action === 'removeCardEntry') {
      const habit = String(b.habit);
      const day = String(b.date || '');
      if (!validDay(day) || day > localToday) fail('Choose an existing card entry.');
      await transaction(async (db: any) => {
        await db.query('SELECT id FROM members WHERE id=$1 FOR NO KEY UPDATE', [subject.id]);
        const commitment = !builtInCard(habit) && (await db.query(
          'SELECT frequency FROM commitments WHERE id=$1 AND member_id=$2 AND life_type IS NULL AND NOT archived',
          [habit, subject.id],
        )).rows[0];
        if (!builtInCard(habit) && !commitment) fail('This card is unavailable.', 404);
        if (!cardEntryChangeOpen(await activeCardGrants(subject.id, db), commitment ? 'life' : 'light',
          habit, day, new Date(), zone, commitment?.frequency))
          fail('This card entry is locked for the selected date.', 403);
        const period = cardPeriod(habit, day, commitment?.frequency);
        const log = (await db.query(
          'SELECT * FROM logs WHERE member_id=$1 AND habit=$2 AND period=$3 AND NOT removed FOR UPDATE',
          [subject.id, habit, period],
        )).rows[0];
        if (!log || Number(b.version) !== log.version) fail('This entry changed. Reload and try again.', 409);
        await db.query(
          'INSERT INTO log_versions(id,log_id,version,data,status,actor_id) VALUES($1,$2,$3,$4,$5,$6)',
          [token(), log.id, log.version, JSON.stringify(log.data), log.status, u.id],
        );
        await db.query("UPDATE logs SET removed=true,status='draft',data='{}',version=version+1,updated_at=now() WHERE id=$1", [log.id]);
        await db.query('DELETE FROM fragment_credits WHERE log_id=$1', [log.id]);
        if (DAILY.includes(habit)) {
          const streaks = await lightStreaks(db, subject.id, localToday);
          await reconcileStreak(db, subject.id, habit, streaks[habit].milestones, await lifePolicy(db));
        }
        await syncFragmentTotal(db, subject.id);
        await audit(u.id, 'log.remove', log.id, { habit, period, version: log.version }, db);
      });
      return Response.json({ ok: true, message: 'Card entry removed.' });
    }
    if (b.action === 'review') {
      if (!['confirmed', 'flagged'].includes(b.decision)) fail('Choose confirm or flag.');
      if (b.decision === 'flagged' && !String(b.reason || '').trim())
        fail('A flag needs a reason.');
      await transaction(async (db: any) => {
        const r = await db.query(
          `SELECT l.*, ${servantReviewTarget} AS servant_review_target,
            (SELECT code FROM groups WHERE id=l.care_tithe_group_id) AS care_tithe_group_code
            FROM logs l WHERE l.id=$1 AND NOT l.removed FOR UPDATE OF l`,
          [b.id],
        );
        const log = r.rows[0];
        const stages = log ? reviewStages(u, scope, log) : [];
        if (!stages.length || (b.stage && !stages.includes(b.stage)))
          fail('You cannot review this entry at this level.', 403);
        if (log.version !== Number(b.version) || log.status === 'draft')
          fail('This entry has already changed. Reload the queue.', 409);
        const memberZone =
          (await db.query('SELECT timezone FROM members WHERE id=$1', [log.member_id])).rows[0]
            ?.timezone || 'Asia/Manila';
        const graceReview = (
          await db.query(
            "SELECT max(expires_at) AS expires_at FROM unlock_requests WHERE member_id=$1 AND habit=$2 AND period=$3 AND status='used' AND expires_at>now()",
            [log.member_id, log.habit, log.period],
          )
        ).rows[0]?.expires_at;
        const reviewed = await db.query(
          `SELECT * FROM (
            SELECT DISTINCT ON (stage,reviewer_id) stage,reviewer_id,decision,created_at,id
            FROM reviews WHERE log_id=$1 AND version=$2 AND stage IS NOT NULL
            ORDER BY stage,reviewer_id,created_at DESC,id DESC
          ) latest ORDER BY created_at,id`,
          [log.id, log.version],
        );
        const entry = {
          ...log,
          timezone: memberZone,
          grace_expires_at: graceReview,
          reviewed_stages: reviewed.rows.map((r: any) => r.stage),
          own_review_stages: reviewed.rows.filter((r: any) => r.reviewer_id === u.id).map((r: any) => r.stage),
          review_decisions: Object.fromEntries(reviewed.rows.map((r: any) => [r.stage, r.decision])),
        };
        const now = new Date();
        const stage = stages.find(
          (s) => (!b.stage || s === b.stage) && canDecideReview(entry, s, now),
        );
        if (!stage) fail('This review window is closed. The record is read-only.', 403);
        let received = null;
        if (log.habit === 'iTithes' && b.decision === 'confirmed') {
          const { cents } = await import('@/lib/domain');
          received = cents(b.received);
          if (received !== log.data.amounts.net)
            fail('Received amount must equal the declared net. Flag discrepancies for resolution.');
        }
        await db.query(
          'INSERT INTO reviews(id,log_id,version,reviewer_id,decision,reason,received_cents,stage,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp())',
          [
            token(),
            log.id,
            log.version,
            u.id,
            b.decision,
            String(b.reason || '').slice(0, 2000),
            received,
            stage,
          ],
        );
        const status = stage === 'leader' && SERVANT_VERIFIED_CARDS.includes(log.habit)
          ? servantReviewStatus((await db.query(
              `SELECT DISTINCT ON (r.reviewer_id) r.decision FROM reviews r
               WHERE r.log_id=$1 AND r.version=$2 AND r.stage='leader'
                 AND EXISTS (
                   SELECT 1 FROM memberships a JOIN groups g ON g.id=a.group_id
                   WHERE a.member_id=r.reviewer_id AND a.group_id=ANY($3::text[])
                     AND ${fcgCareGroup} AND 'servant'=ANY(a.roles)
                 )
               ORDER BY r.reviewer_id,r.created_at DESC,r.id DESC`,
              [log.id, log.version, log.group_ids],
            )).rows.map((vote: { decision: string }) => vote.decision), log.servant_review_target)
          : stage === 'groupAuditor' && b.decision === 'confirmed'
            ? 'pending'
            : b.decision;
        await db.query('UPDATE logs SET status=$1,updated_at=now() WHERE id=$2', [status, log.id]);
        await audit(u.id, 'review.' + b.decision, log.id, { version: log.version, stage }, db);
      });
      return Response.json({ ok: true, message: 'Review saved.' });
    }
    if (b.action === 'saveWaterGoal') {
      const target = Number(b.target);
      if (!Number.isInteger(target) || target < 250 || target > 20000)
        fail('Enter a daily goal from 250 to 20,000 mL.');
      await transaction(async (db: any) => {
        await db.query('SELECT id FROM members WHERE id=$1 FOR NO KEY UPDATE', [subject.id]);
        if (!cardChangeOpen(await activeCardGrants(subject.id, db), 'life', new Date(), zone))
          fail('StelliLife changes are open Sundays from 1:00 to 3:00 PM.', 403);
        const saved = await db.query(
          "UPDATE commitments SET water_target_ml=$1 WHERE id=$2 AND member_id=$3 AND habit='iDrink' AND archived=false RETURNING id",
          [target, b.habit, subject.id],
        );
        if (!saved.rows.length) fail('Hydration commitment is unavailable.', 404);
        await audit(u.id, 'hydration.goal', b.habit, {}, db);
      });
      return Response.json({ ok: true, message: 'Daily water goal saved.' });
    }
    if (b.action === 'commitment') {
      const name = String(b.name || '').trim();
      if (!name || name.length > 100 || !['daily', 'weekly', 'monthly'].includes(b.frequency))
        fail('Enter a habit name and valid frequency.');
      const duration = Number(b.duration);
      if (!Number.isInteger(duration) || duration < 1 || duration > 1440)
        fail('Duration must be 1 to 1440 minutes.');
      const time = String(b.time || '');
      if (time && !readIBlock(duration, time)) fail('Choose a valid start time.');
      const schedule = b.schedule || {};
      if (
        schedule.slots &&
        (!Array.isArray(schedule.slots) ||
          !schedule.slots.length ||
          schedule.slots.some(
            (n: unknown) =>
              !Number.isInteger(n) ||
              Number(n) < 0 ||
              Number(n) > (b.frequency === 'daily' ? 6 : b.frequency === 'weekly' ? 4 : 2),
          ))
      )
        fail('Choose a valid custom schedule.');
      await transaction(async (db: any) => {
        await db.query('SELECT id FROM members WHERE id=$1 FOR NO KEY UPDATE', [subject.id]);
        if (await legacyLifeReset(db)) fail('Use the new StelliCard Library or Create Custom StelliCard.', 403);
        if (!cardChangeOpen(await activeCardGrants(subject.id, db), 'life', new Date(), zone))
          fail('StelliLife changes are open Sundays from 1:00 to 3:00 PM.', 403);
        await db.query(
          'INSERT INTO commitments(id,member_id,habit,frequency,planned_time,duration,plan,start_date,lock_until,schedule) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [token(), subject.id, name, b.frequency, time, duration, String(b.plan || '').slice(0, 2000),
            localToday, lockEnd(localToday, b.frequency), JSON.stringify(schedule)],
        );
      });
      return Response.json({
        ok: true,
        message: 'Habit committed. Its schedule is locked for this commitment window.',
      });
    }
    if (b.action === 'archiveCommitment') {
      await transaction(async (db: any) => {
        await db.query('SELECT id FROM members WHERE id=$1 FOR NO KEY UPDATE', [subject.id]);
        if (!cardChangeOpen(await activeCardGrants(subject.id, db), 'life', new Date(), zone))
          fail('StelliLife changes are open Sundays from 1:00 to 3:00 PM.', 403);
        const result = await db.query(
          'UPDATE commitments SET archived=true WHERE id=$1 AND member_id=$2 AND life_type IS NULL AND NOT archived RETURNING id',
          [b.id, subject.id],
        );
        if (!result.rows.length) fail('Habit not found.', 404);
        await audit(u.id, 'commitment.archive', b.id, {}, db);
      });
      return Response.json({ ok: true });
    }
    if (b.action === 'nudge') {
      const peer = await run(
        `SELECT DISTINCT m.id FROM memberships a JOIN memberships z ON a.group_id=z.group_id JOIN members m ON m.id=z.member_id WHERE a.member_id=$1 AND z.member_id=$2 AND m.tag<>'StelliKids' AND m.active=true`,
        [u.id, b.id],
      );
      if (!peer.length || b.id === u.id)
        fail('You can only encourage an adult linked to your groups.', 403);
      await transaction(async (db: any) => {
        await db.query('SELECT id FROM members WHERE id=$1 FOR UPDATE', [b.id]);
        const done = await db.query(
          "SELECT count(*)::int AS n FROM logs WHERE member_id=$1 AND period=$2 AND status<>'draft' AND habit IN ('iRead','iPray')",
          [b.id, today],
        );
        if (done.rows[0].n >= 2) fail('They have already completed today’s daily activities.');
        const duplicate = await db.query(
          'SELECT id FROM notifications WHERE sender_id=$1 AND recipient_id=$2 AND day=$3',
          [u.id, b.id, today],
        );
        if (duplicate.rows.length) fail('You have already encouraged this member today.');
        const n = await db.query(
          'SELECT count(*)::int AS n FROM notifications WHERE recipient_id=$1 AND day=$2',
          [b.id, today],
        );
        if (n.rows[0].n >= 3) fail('This member has received enough encouragement today.');
        await db.query(
          'INSERT INTO notifications(id,sender_id,recipient_id,message,day) VALUES($1,$2,$3,$4,$5)',
          [
            token(),
            u.id,
            b.id,
            `${u.nickname || u.name} is cheering you on. Take a moment for your growth today.`,
            today,
          ],
        );
        await audit(u.id, 'nudge.send', b.id, {}, db);
      });
      return Response.json({ ok: true, message: 'Encouragement sent.' });
    }
    if (b.action === 'profile') {
      await query('UPDATE members SET nickname=$1 WHERE id=$2', [
        String(b.nickname || '')
          .trim()
          .slice(0, 50),
        u.id,
      ]);
      return Response.json({ ok: true, message: 'Profile updated.' });
    }
    if (b.action === 'readNotifications') {
      await query('UPDATE notifications SET read_at=now() WHERE recipient_id=$1', [u.id]);
      return Response.json({ ok: true });
    }
    if (b.action === 'question') {
      if (!isAdmin(u)) fail('Administrator permission required.', 403);
      const day = String(b.date || today);
      const card = b.card === 'iShare' ? 'iShare' : 'iSpeak';
      const question = String(b.question || '').trim();
      if (!validDay(day) || !question || question.length > 4000) fail('Enter a date and a question up to 4,000 characters.');
      const period = cardPeriod(card, day);
      const release = card === 'iShare' ? huddleRelease(period) : null;
      if (skippedSpeak(card, period)) fail('iSpeak is closed on the last Sunday of each month.');
      await query(
        'INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
        [
          (card === 'iShare' ? 'huddle:' : 'question:') + period,
          JSON.stringify({
            text: question,
            publishedAt: new Date().toISOString(),
          }),
        ],
      );
      await audit(u.id, 'question.publish', period, { card });
      return Response.json({ ok: true, message: release && today < release
        ? 'Question scheduled for ' + release + ' at midnight (Manila time).'
        : 'Question published.' });
    }
    if (!isAdmin(u)) fail('Administrator permission required.', 403);
    if (b.action === 'unlockPeriod') {
      if (
        !validDay(String(b.date)) ||
        b.date > today ||
        !DAILY.concat(WEEKLY, MONTHLY).includes(String(b.habit))
      )
        fail('Choose an existing spiritual habit and past or current date.');
      if (!String(b.reason || '').trim()) fail('A reason is required for this exception.');
      const period = periodFor(b.habit, b.date),
        key = 'unlock:' + b.id + ':' + b.habit + ':' + period;
      const value = {
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
        reason: String(b.reason).slice(0, 2000),
      };
      await query(
        'INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
        [key, JSON.stringify(value)],
      );
      await audit(u.id, 'period.unlock', b.id, { habit: b.habit, period, reason: value.reason });
      return Response.json({
        ok: true,
        message: 'This member may correct the selected period for the next 24 hours.',
      });
    }
    if (b.action === 'removeGuardian') {
      await query('DELETE FROM guardian_links WHERE guardian_id=$1 AND child_id=$2', [
        b.guardian,
        b.child,
      ]);
      await audit(u.id, 'guardian.revoke', b.child, { guardian: b.guardian });
      return Response.json({ ok: true, message: 'Guardian access revoked.' });
    }
    if (b.action === 'createMember') {
      const name = String(b.name || '').trim();
      if (!name || name.length > 100) fail('Enter a name.');
      const id = token();
      let pcm = '';
      await transaction(async (db: any) => {
        await db.query('SELECT pg_advisory_xact_lock(88242)');
        const r = await db.query(
          'SELECT COALESCE(max(substring(pcm from 4)::int),0)+1 AS next FROM members',
        );
        const n = Number(r.rows[0].next);
        if (n > 9999) fail('Church-number range exhausted.');
        pcm = 'PCM' + String(n).padStart(4, '0');
        await db.query('INSERT INTO members(id,pcm,name,tag) VALUES($1,$2,$3,$4)', [
          id,
          pcm,
          name,
          b.tag === 'StelliKids' ? 'StelliKids' : 'iStellify',
        ]);
        await audit(u.id, 'member.create', id, { pcm }, db);
      });
      return Response.json({
        ok: true,
        message: `${pcm} created. Issue an activation code from Members.`,
      });
    }
    if (b.action === 'bulkTestingPassword') {
      if (!isAdmin(u)) fail('Administrator access required.', 403);
      if (b.confirm !== 'yes') fail('Confirm that existing non-admin passwords will be replaced.');
      const password = String(b.password || '');
      if (password.length < 12 || password.length > 128)
        fail('Use a temporary password between 12 and 128 characters.');
      const hash = await passwordHash(password);
      let count = 0;
      await transaction(async (db: any) => {
        const changed = await db.query(
          "UPDATE members SET password_hash=$1,password_change_required=false WHERE pcm<>'PCM0001' AND NOT ('admin'=ANY(roles)) RETURNING id",
          [hash],
        );
        const ids = changed.rows.map((m: any) => m.id);
        count = ids.length;
        await db.query('DELETE FROM sessions WHERE member_id=ANY($1::text[])', [ids]);
        await db.query(
          'UPDATE activation_tokens SET used_at=now() WHERE member_id=ANY($1::text[]) AND used_at IS NULL',
          [ids],
        );
        await audit(
          u.id,
          'account.bulk_testing_password',
          'non-admin-members',
          { count, purpose: 'Nov 15–18 familiarity testing; admin ends testing manually' },
          db,
        );
      });
      return Response.json({
        ok: true,
        count,
        message: `Testing password set for ${count} non-admin members. They can sign in normally until you trigger End testing. Admin accounts were excluded.`,
      });
    }
    if (b.action === 'bulkRequirePersonalPasswords') {
      if (!isAdmin(u)) fail('Administrator access required.', 403);
      if (b.confirm !== 'yes') fail('Confirm that testing is complete.');
      let count = 0;
      await transaction(async (db: any) => {
        const changed = await db.query(
          "UPDATE members SET password_change_required=true WHERE pcm<>'PCM0001' AND NOT ('admin'=ANY(roles)) RETURNING id",
        );
        const ids = changed.rows.map((m: any) => m.id);
        count = ids.length;
        await db.query('DELETE FROM sessions WHERE member_id=ANY($1::text[])', [ids]);
        await db.query(
          'UPDATE activation_tokens SET used_at=now() WHERE member_id=ANY($1::text[]) AND used_at IS NULL',
          [ids],
        );
        await audit(
          u.id,
          'account.bulk_require_personal_passwords',
          'non-admin-members',
          { count },
          db,
        );
      });
      return Response.json({
        ok: true,
        count,
        message: `Testing ended for ${count} non-admin members. At their next sign-in they must replace their current password with a different personal password. Admin accounts were excluded.`,
      });
    }
    if (b.action === 'reset') {
      const raw = token();
      const member = await transaction(async (db: any) => {
        const target = (await db.query(
          'SELECT pcm,password_hash IS NOT NULL AS activated FROM members WHERE id=$1 AND active FOR NO KEY UPDATE',
          [b.id],
        )).rows[0];
        if (!target) fail('Active member not found.', 404);
        await db.query(
          'UPDATE activation_tokens SET used_at=now() WHERE member_id=$1 AND used_at IS NULL',
          [b.id],
        );
        await db.query('UPDATE password_resets SET used_at=now() WHERE member_id=$1 AND used_at IS NULL', [b.id]);
        if (target.activated) {
          await db.query(
            "INSERT INTO password_resets(token_hash,member_id,expires_at) VALUES($1,$2,now()+interval '24 hours')",
            [digest(raw), b.id],
          );
        } else {
          await db.query(
            "INSERT INTO activation_tokens(token_hash,member_id,expires_at) VALUES($1,$2,now()+interval '24 hours')",
            [digest(raw), b.id],
          );
        }
        await audit(u.id, target.activated ? 'account.password_reset_issue' : 'account.activation_issue', b.id, {}, db);
        return target;
      });
      return Response.json({
        ok: true,
        activationToken: raw,
        purpose: member.activated ? 'reset' : 'activation',
        pcm: member.pcm,
        message: 'Deliver this one-use code privately. It expires in 24 hours.',
      });
    }
    if (b.action === 'memberAccess') {
      if (b.id === u.id) fail('Use a second administrator to change your own access.');
      const target = (await run('SELECT * FROM members WHERE id=$1', [b.id]))[0];
      if (!target) fail('Member not found.');
      if (!Array.isArray(b.roles) || b.roles.some((r: string) => !['admin', 'pastor', 'auditor'].includes(r)))
        fail('Invalid role.');
      if (b.roles.includes('pastor') && target.pcm !== 'PCM0002')
        fail('The pilot reserves the Pastor role for PCM0002.');
      if (b.tag && !['iStellify', 'StelliKids'].includes(b.tag))
        fail('Choose iStellify or StelliKids.');
      if (b.spiritualState && !['SBG', 'P2S', 'sP2S', 'AOS'].includes(b.spiritualState))
        fail('Choose a valid spiritual state.');
      await transaction(async (db: any) => {
        await db.query(
          'UPDATE members SET active=$1,roles=$2,tag=COALESCE($4,tag),spiritual_state=COALESCE($5,spiritual_state),digital_inote=COALESCE($6,digital_inote) WHERE id=$3',
          [Boolean(b.active), b.roles, b.id, b.tag || null, b.spiritualState || null,
            typeof b.digitalINote === 'boolean' ? b.digitalINote : null],
        );
        await db.query('DELETE FROM sessions WHERE member_id=$1', [b.id]);
        await audit(
          u.id,
          'member.access',
          b.id,
          { roles: b.roles, active: b.active, tag: b.tag, spiritualState: b.spiritualState, digitalINote: b.digitalINote },
          db,
        );
      });
      return Response.json({ ok: true, message: 'Access updated.' });
    }
    if (b.action === 'group') {
      const code = String(b.code || '')
          .trim()
          .toUpperCase(),
        kind = String(b.kind);
      if (!code || !['family', 'care', 'share', 'finance'].includes(kind))
        fail('Enter a code and group type.');
      const id = token();
      await query('INSERT INTO groups(id,code,name,kind) VALUES($1,$2,$3,$4)', [
        id,
        code,
        String(b.name || code).slice(0, 100),
        kind,
      ]);
      await audit(u.id, 'group.create', id);
      return Response.json({ ok: true, message: 'Group created.' });
    }
    if (b.action === 'assignTithesScope') {
      if (!isAdmin(u)) fail('Administrator permission required.', 403);
      if (b.id === u.id) fail('Use a second administrator to change your own access.');
      const church = b.scope === 'church';
      if ((!church && b.scope !== 'group') || typeof b.id !== 'string' || !Array.isArray(b.groups) ||
          b.groups.some((id: unknown) => typeof id !== 'string') || (!church && b.groups.length === 0))
        fail('Choose a member and an audit scope.');
      const groups = [...new Set(b.groups as string[])];
      await transaction(async (db: { query: typeof query }) => {
        const member = await db.query('SELECT id FROM members WHERE id=$1 AND active FOR UPDATE', [b.id]);
        if (!member.rows.length) fail('Choose an active member.');
        const valid = await db.query(
          "SELECT f.id FROM groups f WHERE f.id=ANY($1::text[]) AND f.kind='finance' AND EXISTS(" +
          "SELECT 1 FROM groups c WHERE c.kind='care' AND upper(regexp_replace(c.code,'^care:','','i'))=upper(regexp_replace(f.code,'^finance:','','i')))",
          [groups],
        );
        if (valid.rows.length !== groups.length) fail('Each finance group must have a matching Care Group.');
        await db.query("UPDATE memberships SET roles=array_remove(roles,'groupAuditor') WHERE member_id=$1 AND 'groupAuditor'=ANY(roles)", [b.id]);
        await db.query("UPDATE memberships SET roles=array_remove(roles,'ownTithesAuditor') WHERE member_id=$1 AND 'ownTithesAuditor'=ANY(roles)", [b.id]);
        if (church) {
          await db.query("UPDATE members SET roles=array_append(roles,'auditor') WHERE id=$1 AND NOT 'auditor'=ANY(roles)", [b.id]);
        }
        if (groups.length) {
          await db.query("INSERT INTO memberships(member_id,group_id,roles) " +
            "SELECT $1,id,$3::text[] FROM unnest($2::text[]) AS target(id) " +
            "ON CONFLICT(member_id,group_id) DO UPDATE SET roles=ARRAY(SELECT DISTINCT unnest(memberships.roles || excluded.roles))",
            [b.id, groups, church ? ['ownTithesAuditor'] : ['auditor','groupAuditor']]);
        }
        await audit(u.id, 'finance.auditScope.assign', b.id, { groups, church }, db);
      });
      return Response.json({ ok: true, message: 'StelliTithes access saved.' });
    }
    if (b.action === 'membership') {
      const role = String(b.role || 'member');
      if (!['member', 'leader', 'servant', 'captain', 'auditor'].includes(role))
        fail('Invalid group role.');
      const g = (await run('SELECT * FROM groups WHERE id=$1', [b.group]))[0];
      if (!g) fail('Group not found.');
      if (
        (role === 'servant' && g.kind !== 'care') ||
        (role === 'captain' && g.kind !== 'share')
      )
        fail('This role does not match the group type.');
      await query(
        'INSERT INTO memberships(member_id,group_id,roles) VALUES($1,$2,$3) ON CONFLICT(member_id,group_id) DO UPDATE SET roles=excluded.roles',
        [b.id, b.group, [role]],
      );
      await audit(u.id, 'membership.assign', b.id, { group: b.group, role });
      return Response.json({ ok: true, message: 'Group assignment saved.' });
    }
    if (b.action === 'removeMembership') {
      await query('DELETE FROM memberships WHERE member_id=$1 AND group_id=$2', [b.id, b.group]);
      await audit(u.id, 'membership.remove', b.id, { group: b.group });
      return Response.json({ ok: true });
    }
    if (b.action === 'guardian') {
      if (!b.consent) fail('Record guardian consent before linking accounts.');
      const target = (await run('SELECT tag FROM members WHERE id=$1', [b.child]))[0];
      if (!target || target.tag !== 'StelliKids' || b.guardian === b.child)
        fail('Choose a child and a separate guardian.');
      await query(
        'INSERT INTO guardian_links(guardian_id,child_id,consent_at) VALUES($1,$2,now()) ON CONFLICT DO NOTHING',
        [b.guardian, b.child],
      );
      await audit(u.id, 'guardian.link', b.child, { guardian: b.guardian });
      return Response.json({ ok: true, message: 'Guardian linked with recorded consent.' });
    }
    fail('Unknown operation.');
  } catch (e) {
    return outError(e);
  }
}
