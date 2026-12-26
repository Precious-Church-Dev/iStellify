import { applyLifeAdjustment } from './life-adjustment-20261226.mjs';
import { applyHuddles } from './huddles-dec2026.mjs';
import { migrate, database, query, transaction } from '../lib/db.mjs';
import { submissionStars } from '../lib/card-blocks.ts';
import { FCG_CARE_CODE_PATTERN, SERVANT_VERIFIED_CARDS } from '../lib/prd223.ts';
import { lifeResetKey } from '../lib/stelli-life-rollout.ts';
import { backfillStelliFrag, syncBackfillTotal } from './backfill-stellifrag.mjs';

await migrate();
await transaction(async (db) => {
  const marker = await db.query(
    "INSERT INTO settings(key,value) VALUES($1,'{}') ON CONFLICT(key) DO NOTHING RETURNING key",
    [lifeResetKey],
  );
  if (!marker.rows.length) return;

  const result = await db.query(
    'UPDATE commitments SET archived=true WHERE archived=false RETURNING life_type',
  );
  const managed = result.rows.filter((row) => row.life_type !== null).length;
  await db.query(
    'UPDATE settings SET value=$2 WHERE key=$1',
    [lifeResetKey, JSON.stringify({ managed, legacy: result.rows.length - managed })],
  );
  await db.query(
    "INSERT INTO audit_events(id,action,target,detail) VALUES($1,'life.rollout.archive','StelliLife',$2)",
    [lifeResetKey, JSON.stringify({ reason: 'Archived ' + result.rows.length + ' cards for the November 30 rollout.' })],
  );
  console.log('Archived existing StelliLife cards for the new library.');
});
await query(
  `UPDATE logs l SET status='confirmed'
   WHERE l.status='pending' AND l.habit=ANY($1::text[])
     AND NOT EXISTS (
       SELECT 1 FROM groups g
       WHERE g.id=ANY(l.group_ids) AND g.kind='care' AND g.code ~* $2
     )`,
  [SERVANT_VERIFIED_CARDS, FCG_CARE_CODE_PATTERN],
);
await backfillStelliFrag(query, transaction);
const { rows: affected } = await query(`
  SELECT m.id FROM members m
  WHERE m.stellar_fragments <>
    (SELECT COALESCE(sum(points),0) FROM fragment_credits WHERE member_id=m.id)
    + (SELECT COALESCE(sum(delta),0) FROM fragment_events WHERE member_id=m.id)
    OR EXISTS (
      SELECT 1 FROM logs l LEFT JOIN fragment_credits f ON f.log_id=l.id
      WHERE l.member_id=m.id AND NOT EXISTS (
        SELECT 1 FROM commitments c WHERE c.id=l.habit AND c.member_id=l.member_id AND c.life_type IS NOT NULL
      ) AND (
        (l.status<>'draft' AND NOT l.removed AND f.log_id IS NULL)
        OR ((l.status='draft' OR l.removed) AND f.log_id IS NOT NULL)
      )
    )
`);
for (const { id } of affected) {
  await transaction(async (db) => {
    await db.query('SELECT id FROM members WHERE id=$1 FOR NO KEY UPDATE', [id]);
    await db.query(
      "DELETE FROM fragment_credits WHERE member_id=$1 AND log_id IN (SELECT id FROM logs WHERE member_id=$1 AND (status='draft' OR removed))",
      [id],
    );
    const { rows: missing } = await db.query(`
      SELECT l.id,l.habit,l.data FROM logs l
      LEFT JOIN fragment_credits f ON f.log_id=l.id
      WHERE l.member_id=$1 AND l.status<>'draft' AND NOT l.removed AND f.log_id IS NULL AND NOT EXISTS (
        SELECT 1 FROM commitments c WHERE c.id=l.habit AND c.member_id=l.member_id AND c.life_type IS NOT NULL
      )
    `, [id]);
    for (const log of missing) {
      await db.query(
        'INSERT INTO fragment_credits(log_id,member_id,points) VALUES($1,$2,$3) ON CONFLICT(log_id) DO NOTHING',
        [log.id, id, submissionStars(log.habit, log.data)],
      );
    }
    await syncBackfillTotal(db, id);
  });
}
await transaction(applyHuddles);
if (process.env.RENDER && process.env.DATABASE_URL) {
  await transaction(applyLifeAdjustment);
}
console.log('Database schema ready.');
const db = await database();
if (db.end) await db.end();
else await db.close();
