import { randomBytes } from 'node:crypto';
import { submissionStars } from '../lib/card-blocks.ts';
import { hashableHabits } from '../lib/domain.ts';
import { entryVersion, normalizeIntakeEntry } from '../lib/stelli-life-entry.ts';
import { recordedLifeOnTime } from '../lib/stelli-life.ts';

export const backfillKey = 'stellifrag:historical-card-credit:v1';

export async function syncBackfillTotal(db, member) {
  await db.query(
    `UPDATE members SET stellar_fragments=
      (SELECT COALESCE(sum(points),0) FROM fragment_credits WHERE member_id=$1)
      + (SELECT COALESCE(sum(delta),0) FROM fragment_events WHERE member_id=$1)
      WHERE id=$1`, [member],
  );
}

export async function backfillStelliFrag(query, transaction) {
  if ((await query('SELECT key FROM settings WHERE key=$1', [backfillKey])).rows.length) return;
  const { rows: members } = await query(
    "SELECT DISTINCT member_id FROM logs WHERE NOT removed AND status<>'draft' ORDER BY member_id",
  );
  const { rows: settings } = await query("SELECT value FROM settings WHERE key ~ '^life-policy:[0-9]+$'");
  const policies = settings.map((row) => row.value)
    .sort((a, b) => b.effective.localeCompare(a.effective) || b.version - a.version);
  const totals = { lightPoints: 0, lifePoints: 0 };
  for (const { member_id: member } of members) {
    const count = await transaction(async (db) => {
      await db.query('SELECT id FROM members WHERE id=$1 FOR NO KEY UPDATE', [member]);
      const { rows: logs } = await db.query(
        `SELECT l.id,l.habit,l.period,l.status,l.data,k.life_type,k.habit AS template,
          f.points AS credited
         FROM logs l LEFT JOIN commitments k ON k.id=l.habit AND k.member_id=l.member_id
         LEFT JOIN fragment_credits f ON f.log_id=l.id
         WHERE l.member_id=$1 AND NOT l.removed AND l.status<>'draft'
         ORDER BY l.created_at,l.id`, [member],
      );
      const { rows: configs } = await db.query(
        `SELECT c.card_id,c.effective_day::text AS day,c.revision,c.config
         FROM life_configs c JOIN commitments k ON k.id=c.card_id
         WHERE k.member_id=$1 ORDER BY c.effective_day DESC,c.revision DESC`, [member],
      );
      const { rows: paid } = await db.query(
        `SELECT card_id,occurrence,reason,sum(delta) AS balance
         FROM fragment_events WHERE member_id=$1 AND reason IN ('completion','on_time')
         GROUP BY card_id,occurrence,reason`, [member],
      );
      const balance = new Map(paid.map((row) => [
        JSON.stringify([row.card_id, row.occurrence, row.reason]), Number(row.balance),
      ]));
      const eventCredit = (log, reason) => balance.get(JSON.stringify([log.habit, log.period, reason])) ?? 0;
      const candidates = new Map();
      const count = { lightPoints: 0, lifePoints: 0 };
      for (const log of logs) {
        if (!log.life_type) {
          if (!log.template && !hashableHabits.includes(log.habit)) continue;
          const wanted = submissionStars(log.habit, log.data);
          const existing = log.credited ?? 0;
          if (wanted <= existing) continue;
          await db.query(
            `INSERT INTO fragment_credits(log_id,member_id,points) VALUES($1,$2,$3)
             ON CONFLICT(log_id) DO UPDATE SET points=excluded.points`, [log.id, member, wanted],
          );
          count[log.template ? 'lifePoints' : 'lightPoints'] += wanted - existing;
          continue;
        }
        if (log.status !== 'confirmed') continue;
        const versions = configs.filter((version) => version.card_id === log.habit);
        const entry = normalizeIntakeEntry(log.life_type, versions, log);
        const day = entry.data.actualOn || entry.period;
        const config = entryVersion(versions, day, entry)?.config;
        if (!entry.data.achieved) {
          const minutes = entry.data.values?.minutes;
          const sleepGoalMet = log.life_type === 'iSleep' && config?.target &&
            typeof minutes === 'number' && minutes >= config.target && entry.data.values?.endedEarly !== true;
          if (!sleepGoalMet) continue;
        }
        const key = JSON.stringify([log.period, entry.data.earningKey ||
          (config ? log.life_type + ':' + config.title.trim().toLocaleLowerCase() : log.habit)]);
        const current = candidates.get(key);
        const alreadyPaid = eventCredit(log, 'completion') > 0 || eventCredit(log, 'on_time') > 0;
        if (!current || (alreadyPaid && !current.alreadyPaid))
          candidates.set(key, { log, day, config, alreadyPaid, values: entry.data.values ?? {} });
      }
      for (const { log, day, config, values } of candidates.values()) {
        const policy = policies.find((item) => item.effective <= day);
        const onTime = typeof values.onTime === 'boolean' ? values.onTime :
          config && recordedLifeOnTime(log.life_type, config, day, values);
        for (const reason of onTime === true ? ['completion', 'on_time'] : ['completion']) {
          const existing = eventCredit(log, reason);
          if (existing > 0) continue;
          const wanted = reason === 'completion' ? Math.max(1, policy?.base ?? 1) : 1;
          const difference = wanted - existing;
          await db.query(
            `INSERT INTO fragment_events(id,member_id,card_id,occurrence,reason,policy_version,delta)
             VALUES($1,$2,$3,$4,$5,$6,$7)`,
            [randomBytes(32).toString('hex'), member, log.habit, log.period, reason, policy?.version ?? 0, difference],
          );
          count.lifePoints += difference;
        }
      }
      if (count.lightPoints || count.lifePoints) await syncBackfillTotal(db, member);
      return count;
    });
    totals.lightPoints += count.lightPoints;
    totals.lifePoints += count.lifePoints;
  }
  await query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING', [backfillKey, JSON.stringify(totals)]);
  console.log('Historical StelliFrag credited.', totals);
}
