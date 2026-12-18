import { activeCardGrants, consumeCardGrant } from './card-update-grants';
import { cardChangeOpen } from './card-update-policy';
import { query, transaction } from './db.mjs';
import { addDays, localClock } from './cards';
import { DAILY, validDay, weekStart } from './domain';
import { audit, HttpError, token } from './security';
import {
  lifeConfig, lifeOpen, lifePeriod, lifeResult,
  nextMonth, positive, template, trackerFor, type LifeConfig, type LifeEntry,
} from './stelli-life';
import {
  eventBalance, lifePolicy, lightStreaks, reconcileStreak, syncFragmentTotal, type LifePolicy,
} from './stelli-rewards';
import { configFor, lifeStreak, type ConfigVersion } from './stelli-streaks';
import { lifeResetKey } from './stelli-life-rollout';
import { entryVersion, lifeEntryAccess, normalizeIntakeEntry, occurrenceVersion } from './stelli-life-entry';

export type ManagedCard = {
  id: string; life_type: string; start: string; ends: string | null; paused: boolean;
  archived: boolean;
  pausedFrom: string | null; versions: ConfigVersion[]; logs: LifeEntry[];
  pauses: { start: string; end: string | null }[];
};
type Baseline = { id: string; weight: number; day: string };

function deny(message: string, status = 400): never { throw new HttpError(status, message); }
export async function legacyLifeReset(db = { query }) {
  return Boolean((await db.query('SELECT 1 FROM settings WHERE key=$1', [lifeResetKey])).rows.length);
}
async function getBaselines(db: any, member: string): Promise<Baseline[]> {
  const { rows } = await db.query(
    "SELECT id,data->>'weight' AS weight,data->>'measuredOn' AS day FROM personal_items WHERE member_id=$1 AND kind='assessment' AND data->>'weight' IS NOT NULL ORDER BY data->>'measuredOn' DESC,created_at DESC",
    [member],
  );
  return rows.flatMap((row: any) => {
    const weight = positive(row.weight);
    return weight && validDay(row.day) ? [{ id: row.id, weight, day: row.day }] : [];
  });
}
async function cardVersions(db: any, card: string): Promise<ConfigVersion[]> {
  const { rows } = await db.query(
    'SELECT effective_day::text AS day,revision,config FROM life_configs WHERE card_id=$1 ORDER BY effective_day DESC,revision DESC',
    [card],
  );
  return rows;
}
async function managedLogs(db: any, member: string, card: string): Promise<LifeEntry[]> {
  return (await db.query(
    "SELECT id,habit,period,status,version,data FROM logs WHERE member_id=$1 AND habit=$2 AND data ? 'configDay' ORDER BY period DESC",
    [member, card],
  )).rows;
}
async function managedPauses(db: any, card: string): Promise<ManagedCard['pauses']> {
  return (await db.query('SELECT start_day::text AS start,end_day::text AS "end" FROM life_pauses WHERE card_id=$1', [card])).rows;
}
async function catalogOverrides(db = { query }) {
  return (await db.query("SELECT value FROM settings WHERE key='life-templates'")).rows[0]?.value ?? {};
}
export async function lifeSnapshot(member: string, today: string, privateAllowed: boolean) {
  const db = { query };
  const [policy, streaks, overrides, milestones] = await Promise.all([
    lifePolicy(db), lightStreaks(db, member, today), catalogOverrides(db),
    db.query(
      'SELECT card_id,day::text AS day FROM life_streak_milestones WHERE member_id=$1 AND active AND NOT celebrated ORDER BY day DESC',
      [member],
    ),
  ]);
  const enabled = process.env.STELLI_LIFE_V2 !== 'false';
  const data = {
    enabled, lightStreaks: streaks,
    milestones: milestones.rows.filter((row: any) => privateAllowed || DAILY.includes(row.card_id)),
    policy, overrides, hasHistory: false, legacyReset: await legacyLifeReset(),
    cards: [] as ManagedCard[], baselines: [] as Baseline[],
    drafts: [] as { draft_id: string; spec: any }[],
    legacyArchive: [] as { habit: string; logs: { day: string; status: string }[] }[],
  };
  if (!enabled || !privateAllowed) return data;
  const [cards, baselines, drafts] = await Promise.all([
    db.query(
      'SELECT id,life_type,archived,start_date::text AS start,life_end::text AS ends,life_paused AS paused,life_paused_from::text AS "pausedFrom" FROM commitments WHERE member_id=$1 AND life_type IS NOT NULL ORDER BY start_date DESC,habit',
      [member],
    ),
    getBaselines(db, member),
    db.query('SELECT draft_id,spec FROM life_change_drafts WHERE member_id=$1', [member]),
  ]);
  if (cards.rows.length) {
    const ids = cards.rows.map((card: ManagedCard) => card.id);
    const [versions, logs, pauses] = await Promise.all([
      db.query('SELECT card_id,effective_day::text AS day,revision,config FROM life_configs WHERE card_id=ANY($1::text[]) ORDER BY effective_day DESC,revision DESC', [ids]),
      db.query("SELECT id,habit,period,status,version,data FROM logs WHERE member_id=$1 AND habit=ANY($2::text[]) AND data ? 'configDay' ORDER BY period DESC", [member, ids]),
      db.query('SELECT card_id,start_day::text AS start,end_day::text AS "end" FROM life_pauses WHERE card_id=ANY($1::text[])', [ids]),
    ]);
    data.cards = cards.rows.map((card: ManagedCard) => {
      const history = versions.rows.filter((item: any) => item.card_id === card.id);
      return {
        ...card,
        versions: history,
        logs: logs.rows.filter((item: LifeEntry) => item.habit === card.id)
          .map((entry: LifeEntry) => normalizeIntakeEntry(card.life_type, history, entry)),
        pauses: pauses.rows.filter((item: any) => item.card_id === card.id),
      };
    });
  }
  data.hasHistory = Boolean((await db.query('SELECT 1 FROM commitments WHERE member_id=$1 LIMIT 1', [member])).rows.length);
  data.baselines = baselines;
  data.drafts = drafts.rows.filter((draft: any) => !draft.spec.id ||
    data.cards.some((card) => card.id === draft.spec.id && !card.archived));
  if (data.legacyReset) {
    const legacy = await db.query(
      `SELECT c.id,c.habit,l.period AS day,l.status FROM commitments c
       JOIN logs l ON l.habit=c.id AND l.member_id=c.member_id
       WHERE c.member_id=$1 AND c.life_type IS NULL AND c.archived ORDER BY l.period DESC`,
      [member],
    );
    const byCard = new Map<string, { habit: string; logs: { day: string; status: string }[] }>();
    for (const row of legacy.rows) {
      if (!byCard.has(row.id)) byCard.set(row.id, { habit: row.habit, logs: [] });
      byCard.get(row.id)!.logs.push({ day: row.day, status: row.status });
    }
    data.legacyArchive = [...byCard.values()];
  }
  return data;
}

function validated<T>(fn: () => T): T {
  try { return fn(); } catch (e) { deny((e as Error).message); }
}
const settingsSave = (db: any, key: string, data: unknown) => db.query(
  'INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
  [key, JSON.stringify(data)],
);
function response(message: string, id?: string) { return Response.json({ ok: true, id, message }); }

export async function lifeAction(b: any, actor: any, subject: any, zone: string) {
  if (!['lifeConfigure', 'lifeDraft', 'lifeDiscardDraft', 'lifeRemove', 'lifePause', 'lifeLog',
    'lifePolicy', 'lifeTemplate', 'lifeCelebrate'].includes(b.action)) return null;
  if (b.action === 'lifeCelebrate') {
    await query('UPDATE life_streak_milestones SET celebrated=true WHERE member_id=$1 AND card_id=$2 AND day=$3', [subject.id, b.card, b.day]);
    return response('Streak acknowledged.');
  }
  if (process.env.STELLI_LIFE_V2 === 'false') deny('The updated StelliLife is unavailable.', 403);
  if (actor.id !== subject.id) deny('This section is private.', 403);
  const now = new Date();
  const today = localClock(now, zone).day;
  if (b.action === 'lifePolicy' || b.action === 'lifeTemplate') {
    if (!actor.roles.includes('admin')) deny('Only an administrator can change StelliLife settings.', 403);
    return transaction(async (db: any) => {
      await db.query("INSERT INTO settings(key,value) VALUES('life-admin-lock','{}') ON CONFLICT(key) DO NOTHING");
      await db.query("SELECT key FROM settings WHERE key='life-admin-lock' FOR UPDATE");
      if (b.action === 'lifePolicy') {
        const old = await lifePolicy(db);
        const whole = (value: unknown, max: number) => Number.isSafeInteger(Number(value)) &&
          Number(value) >= 0 && Number(value) <= max;
        if (!whole(b.base, 10000) || !whole(b.streak, 10000) ||
            !whole(b.dailyDays, 1) || !whole(b.periodMinutes, 1440)) deny('Enter valid reward and correction limits.');
        const policy: LifePolicy = { version: (old?.version ?? 0) + 1, effective: today,
          base: Number(b.base), streak: Number(b.streak), calorieReward: b.calorieReward === true,
          dailyDays: Number(b.dailyDays), periodMinutes: Number(b.periodMinutes) };
        await settingsSave(db, 'life-policy:' + policy.version, policy);
        await settingsSave(db, 'life-policy:active', policy);
        await audit(actor.id, 'life.policy', String(policy.version), {}, db);
        return response('StelliLife policy saved.');
      }
      if (!template(b.type)) deny('Choose a library card.');
      const options = await catalogOverrides(db);
      const category = String(b.category || '').trim().slice(0, 80);
      const tracker = trackerFor(b.type);
      const supported = tracker === 'weight' ? ['weekly'] :
        ['water','calories','avoid','intake','meals','sleep','nap'].includes(tracker) ? ['daily'] : ['daily','weekly','monthly'];
      const cadences = Array.isArray(b.cadences) ? supported.filter((value) => b.cadences.includes(value)) : [];
      if (!category || !cadences.length) deny('Enter a category and at least one supported cadence.');
      options[b.type] = { category, cadences, retired: b.retired === true };
      await settingsSave(db, 'life-templates', options);
      await audit(actor.id, 'life.template', b.type, {}, db);
      return response('Library settings saved.');
    });
  }
  if (subject.tag === 'StelliKids') deny('StelliLife commitments are available in iStellify.', 403);
  return transaction(async (db: any) => {
    await db.query('SELECT id FROM members WHERE id=$1 FOR NO KEY UPDATE', [subject.id]);
    const grants = await activeCardGrants(subject.id, db);
    const canChange = cardChangeOpen(grants, 'life', now, zone);
    const ownId = typeof b.id === 'string' ? b.id : '';
    const card = ownId ? (await db.query(
      'SELECT id,life_type,archived,start_date::text AS start,life_end::text AS ends,life_paused AS paused,life_paused_from::text AS "pausedFrom" FROM commitments WHERE id=$1 AND member_id=$2 AND life_type IS NOT NULL',
      [ownId, subject.id],
    )).rows[0] : null;
    if (ownId && !card) deny('This commitment belongs to another member or is unavailable.', 404);
    if (card?.archived && b.action !== 'lifeLog') deny('This archived card is read-only.', 403);
    if (b.action === 'lifeDiscardDraft') {
      await db.query('DELETE FROM life_change_drafts WHERE member_id=$1 AND draft_id=$2', [subject.id, b.draftId]);
      return response('Draft discarded.');
    }
    if (b.action === 'lifeConfigure' || b.action === 'lifeDraft') {
      if (card?.paused || (card?.ends && card.ends < today)) deny('This commitment is no longer active.', 409);
      const type = card?.life_type || String(b.type);
      const request = String(b.request || '');
      if (!/^[a-zA-Z0-9-]{16,80}$/.test(request)) deny('Reopen the configuration before saving.');
      if (!card && b.action === 'lifeConfigure') {
        const prior = (await db.query('SELECT id FROM commitments WHERE member_id=$1 AND life_request=$2', [subject.id, request])).rows[0];
        if (prior) return response('Commitment saved.', prior.id);
      }
      const setting = (await catalogOverrides(db))[type];
      if (!card && setting?.retired) deny('This template has been retired.');
      const versions = card ? await cardVersions(db, card.id) : [];
      const prior = card ? configFor(versions, today) : undefined;
      const baseline = (await getBaselines(db, subject.id))[0];
      const config = validated(() => lifeConfig(type, b.config ?? {}, zone, prior?.baselineId ?? baseline?.id ?? null));
      if (trackerFor(type) === 'weight') {
        const previousBaseline = (prior as (LifeConfig & { baselineWeight?: number }) | undefined)?.baselineWeight;
        if (!previousBaseline && !baseline && b.action === 'lifeConfigure') deny('Save a weight measurement in StelliBase first. You can keep this card as a draft.');
        Object.assign(config, { baselineWeight: previousBaseline ?? baseline?.weight });
      }
      if ((!prior || prior.cadence !== config.cadence) && setting?.cadences?.length &&
          !setting.cadences.includes(config.cadence)) deny('Choose a cadence published for this template.');
      if (b.action === 'lifeDraft') {
        await db.query(
          'INSERT INTO life_change_drafts(member_id,draft_id,spec) VALUES($1,$2,$3) ON CONFLICT(member_id,draft_id) DO UPDATE SET spec=excluded.spec',
          [subject.id, request, JSON.stringify({ id: ownId || undefined, type, config, request, revision: b.revision })],
        );
        return response('Draft saved. Confirm during the Sunday change window.');
      }
      if (!canChange) deny('Changes open Sundays from 1:00 to 3:00 PM (' + zone + ').', 403);
      const reason = typeof b.reason === 'string' ? b.reason.trim().slice(0, 500) : '';
      const revision = (versions[0]?.revision ?? 0) + 1;
      if (card && b.revision !== versions[0]?.revision) deny('This commitment changed. Reopen its configuration.', 409);
      let effective = prior && (prior.cadence === 'monthly' || config.cadence === 'monthly')
        ? nextMonth(today) : prior && (prior.cadence !== config.cadence || prior.zone !== config.zone)
          ? addDays(weekStart(today), 7) : today;
      if (!card && !lifeOpen(config, today, now))
        effective = config.cadence === 'monthly' ? nextMonth(today) : addDays(weekStart(today), 7);
      const id = card?.id ?? token();
      if (!card) await db.query(
        'INSERT INTO commitments(id,member_id,habit,frequency,start_date,lock_until,life_type,life_request) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [id, subject.id, 'StelliLife:' + id, config.cadence, effective, addDays(weekStart(effective), 6), type, request],
      );
      await db.query('INSERT INTO life_configs(card_id,effective_day,revision,config) VALUES($1,$2,$3,$4)',
        [id, effective, revision, JSON.stringify(config)]);
      await db.query('DELETE FROM life_change_drafts WHERE member_id=$1 AND draft_id=$2', [subject.id, request]);
      await audit(actor.id, 'life.configuration', id, { revision, effective, ...(reason ? { reason } : {}) }, db);
      return response('Commitment saved. Effective ' + effective + '.', id);
    }
    if (!card) deny('Choose an active or historical StelliLife commitment.', 404);
    const versions = await cardVersions(db, card.id);
    const active = configFor(versions, today) ?? versions[0]?.config;
    if (!active) deny('This commitment is unavailable.', 404);
    if (b.action === 'lifeRemove' || b.action === 'lifePause') {
      if (b.action === 'lifeRemove') {
        if (!canChange) deny('Changes open Sundays from 1:00 to 3:00 PM (' + zone + ').', 403);
        const reason = typeof b.reason === 'string' ? b.reason.trim().slice(0, 500) : '';
        if (card.ends && card.ends < today) deny('This commitment has already ended.', 409);
        if (b.cancel !== true) {
          await db.query('UPDATE commitments SET archived=true WHERE id=$1', [card.id]);
          await audit(actor.id, 'life.removal', card.id, { archived: true, ...(reason ? { reason } : {}) }, db);
          return response('Card removed. Past entries stay available.');
        }
        const ends = b.cancel === true ? null : active.cadence === 'weekly'
          ? addDays(weekStart(today), 6) : active.cadence === 'monthly'
            ? addDays(nextMonth(today), -1) : addDays(today, -1);
        await db.query('UPDATE commitments SET life_end=$2 WHERE id=$1', [card.id, ends]);
        await audit(actor.id, 'life.removal', card.id, { ends, ...(reason ? { reason } : {}) }, db);
        return response(ends ? 'Removal saved. Past entries stay available.' : 'Scheduled removal canceled.');
      }
      if (!canChange) deny('Changes open Sundays from 1:00 to 3:00 PM (' + zone + ').', 403);
      if (b.resume === true) {
        await db.query('UPDATE life_pauses SET end_day=$2 WHERE card_id=$1 AND end_day IS NULL', [card.id, today]);
      } else if (!card.paused) {
        await db.query('INSERT INTO life_pauses(id,card_id,start_day) VALUES($1,$2,$3)', [token(), card.id, today]);
      } else return response('Commitment already paused.');
      await db.query('UPDATE commitments SET life_paused=$2,life_paused_from=$3 WHERE id=$1',
        [card.id, b.resume !== true, b.resume === true ? null : today]);
      await audit(actor.id, 'life.pause', card.id, { paused: b.resume !== true }, db);
      return response(b.resume === true ? 'Commitment resumed.' : 'Commitment paused.');
    }
    const day = String(b.day);
    if (!validDay(day)) deny('Choose a valid occurrence date.');
    const candidate = occurrenceVersion(versions, day)?.config;
    if (!candidate) deny('This commitment was not active then.');
    const period = lifePeriod(candidate.cadence, day);
    const log = (await db.query('SELECT * FROM logs WHERE member_id=$1 AND habit=$2 AND period=$3 FOR UPDATE',
      [subject.id, card.id, period])).rows[0];
    const version = entryVersion(versions, day, log);
    if (!version) deny('This commitment was not active then.');
    const config = version.config;
    const policy = await lifePolicy(db);
    const pauses = await managedPauses(db, card.id);
    const request = typeof b.request === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(b.request) ? b.request : null;
    if (request && request === log?.data.request) return response('Activity already saved.', log.id);
    const { editable, unlocked } = lifeEntryAccess({ ...card, pauses }, day, config, log, grants, now, zone, policy);
    if (!editable)
      deny('This occurrence is outside its logging window.', 403);
    if (log && Number(b.version) !== log.version) deny('This entry changed. Reopen it before saving.', 409);
    if (log && log.status !== 'draft' && b.draft) deny('A finalized entry can only be corrected.', 409);
    if (!b.values || typeof b.values !== 'object' || Array.isArray(b.values) ||
        JSON.stringify(b.values).length > 30000) deny('Enter a valid activity record.');
    const result = b.draft ? { values: b.values, achieved: false, summary: 'Draft', actualOn: day }
      : validated(() => lifeResult(card.life_type, config, day, b.values, now));
    if (!b.draft && card.life_type === 'iSleep') {
      const duplicateInterval = await db.query(
        `SELECT period FROM logs WHERE member_id=$1 AND habit=$2 AND period<>$3 AND NOT removed AND status='confirmed'
           AND data->'values'->>'startAt'=$4 AND data->'values'->>'endAt'=$5 LIMIT 1`,
        [subject.id, card.id, period, result.values.startAt, result.values.endAt],
      );
      if (duplicateInterval.rows.length)
        deny('This sleep interval is already recorded on ' + duplicateInterval.rows[0].period + '. Open that entry to correct it.', 409);
    }
    const data = { ...result, configDay: version.day, configRevision: version.revision, request };
    const id = log?.id ?? token();
    if (log) {
      await db.query(
        'INSERT INTO log_versions(id,log_id,version,data,status,actor_id) VALUES($1,$2,$3,$4,$5,$6)',
        [token(), id, log.version, JSON.stringify(log.data), log.status, actor.id],
      );
      await db.query('UPDATE logs SET data=$2,status=$3,version=version+1,updated_at=now() WHERE id=$1',
        [id, JSON.stringify(data), b.draft ? 'draft' : 'confirmed']);
    } else await db.query(
      'INSERT INTO logs(id,member_id,entered_by,habit,period,data,status) VALUES($1,$2,$2,$3,$4,$5,$6)',
      [id, subject.id, card.id, period, JSON.stringify(data), b.draft ? 'draft' : 'confirmed'],
    );
    if (!b.draft) {
      if (unlocked) await consumeCardGrant(db, subject.id, 'life');
      const canReward = trackerFor(card.life_type) !== 'calories' || policy?.calorieReward === true;
      const eligible = result.achieved;
      const amount = policy && day >= policy.effective ? Math.max(1, policy.base) : 1;
      const earningKey = card.life_type + ':' + config.title.trim().toLocaleLowerCase();
      const rewardKey = log?.data.earningKey || earningKey;
      await db.query("UPDATE logs SET data=data || jsonb_build_object('earningKey',$2::text) WHERE id=$1", [id, rewardKey]);
      const duplicates = await db.query(
        "SELECT 1 FROM logs WHERE member_id=$1 AND habit<>$2 AND period=$3 AND status='confirmed' AND data->>'earningKey'=$4 AND data->>'achieved'='true' LIMIT 1",
        [subject.id, card.id, period, rewardKey],
      );
      const duplicate = duplicates.rows.length > 0;
      await eventBalance(db, subject.id, card.id, period, 'completion', eligible, duplicate ? 0 : amount, policy?.version ?? 0);
      await eventBalance(db, subject.id, card.id, period, 'on_time',
        eligible && result.values.onTime === true, duplicate ? 0 : 1, policy?.version ?? 0);
      const timeline = await managedLogs(db, subject.id, card.id);
      const streak = lifeStreak(timeline, versions, localClock(now, config.zone).day, pauses);
      await reconcileStreak(db, subject.id, card.id, streak.milestones, policy, canReward && !duplicate);
      await syncFragmentTotal(db, subject.id);
    }
    await audit(actor.id, b.draft ? 'life.log.draft' : 'life.log.finalize', id, { card: card.id, period }, db);
    return response(b.draft ? 'Draft saved.' : result.achieved ? 'Activity completed.' : 'Activity saved. Target not achieved.');
  });
}
