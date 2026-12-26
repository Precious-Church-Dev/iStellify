import { randomUUID } from 'node:crypto';
import { addDays, scheduled } from '../lib/cards.ts';
import { lifePeriod, lifeScheduled } from '../lib/stelli-life.ts';

const key = 'life.adjustment.20261226.01';
const first = '2026-11-29';
const last = '2026-12-26';

export async function applyLifeAdjustment(db) {
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
  if (
    !(
      await rows(
        "INSERT INTO settings(key,value) VALUES($1,'{}') ON CONFLICT DO NOTHING RETURNING key",
        [key],
      )
    ).length
  )
    return;
  const [member] = await rows("SELECT id FROM members WHERE pcm='PCM0004' FOR UPDATE");
  const [admin] = await rows("SELECT id FROM members WHERE pcm='PCM0001' AND 'admin'=ANY(roles)");
  if (!member || !admin) throw Error('Adjustment account missing');
  const cards = await rows(
    `SELECT id,life_type,frequency,schedule,start_date::text AS start
     FROM commitments WHERE member_id=$1 AND NOT archived AND NOT life_paused
     AND start_date <= $2 AND (life_end IS NULL OR life_end >= $2) FOR UPDATE`,
    [member.id, last],
  );
  const stats = { cards: cards.length, added: 0, updated: 0, already: 0 };
  for (const card of cards) {
    const versions = await rows(
      'SELECT effective_day::text AS day,revision,config FROM life_configs WHERE card_id=$1 ORDER BY effective_day DESC,revision DESC',
      [card.id],
    );
    const pauses = await rows(
      'SELECT start_day::text AS start,end_day::text AS stop FROM life_pauses WHERE card_id=$1',
      [card.id],
    );
    const seen = new Set();
    for (let day = first; day <= last; day = addDays(day, 1)) {
      if (day < card.start || pauses.some((p) => day >= p.start && (!p.stop || day < p.stop)))
        continue;
      const version = versions.find((v) => v.day <= day);
      if (
        card.life_type
          ? !version || !lifeScheduled(version.config, day)
          : !scheduled(day, card.frequency, card.schedule)
      )
        continue;
      const period = lifePeriod(card.life_type ? version.config.cadence : card.frequency, day);
      if (seen.has(period)) continue;
      seen.add(period);
      const [prior] = await rows(
        'SELECT id,data,status,version,removed FROM logs WHERE member_id=$1 AND habit=$2 AND period=$3 FOR UPDATE',
        [member.id, card.id, period],
      );
      if (prior?.removed) continue;
      if (prior?.status === 'confirmed' && (!card.life_type || prior.data.achieved === true)) {
        stats.already++;
        continue;
      }
      const data = {
        ...prior?.data,
        adjustment: key,
        summary: 'Completed by administrative adjustment',
        achieved: true,
      };
      if (card.life_type) {
        data.configDay ??= version.day;
        data.configRevision ??= version.revision;
        data.values ??= {};
        data.actualOn ??= day;
      } else data.done = true;
      const id = prior?.id ?? randomUUID();
      if (prior) {
        await rows(
          'INSERT INTO log_versions(id,log_id,version,data,status,actor_id) VALUES($1,$2,$3,$4,$5,$6)',
          [randomUUID(), id, prior.version, JSON.stringify(prior.data), prior.status, admin.id],
        );
        await rows(
          "UPDATE logs SET data=$1,status='confirmed',version=version+1,updated_at=now() WHERE id=$2 AND member_id=$3",
          [JSON.stringify(data), id, member.id],
        );
        stats.updated++;
      } else {
        await rows(
          "INSERT INTO logs(id,member_id,entered_by,habit,period,data,status) VALUES($1,$2,$3,$4,$5,$6,'confirmed')",
          [id, member.id, admin.id, card.id, period, JSON.stringify(data)],
        );
        stats.added++;
      }
      await rows(
        "INSERT INTO audit_events(id,action,target,detail) VALUES($1,'life.admin.complete',$2,$3)",
        [randomUUID(), id, JSON.stringify({ key, period, prior: prior?.status ?? 'missing' })],
      );
    }
  }
  const [check] = await rows(
    "SELECT count(*)::integer AS n FROM logs WHERE member_id=$1 AND data->>'adjustment'=$2 AND status='confirmed' AND data->>'achieved'='true'",
    [member.id, key],
  );
  if (check.n !== stats.added + stats.updated || (!check.n && !stats.already))
    throw Error('Unverified adjustment');
  await rows('UPDATE settings SET value=$1 WHERE key=$2', [JSON.stringify(stats), key]);
  return stats;
}
