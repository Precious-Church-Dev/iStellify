import { query } from './db.mjs';
import { localClock, scheduled } from './cards';
import { DAILY } from './domain';
import { lifeScheduled, type LifeConfig } from './stelli-life';

export async function memberDailyProgress(memberId: string, timezone: string, now = new Date()) {
  const { day, minutes } = localClock(now, timezone);
  const [commitments, logs, managed] = await Promise.all([
    query(
      "SELECT id,schedule FROM commitments WHERE member_id=$1 AND archived=false AND life_type IS NULL AND frequency='daily' AND start_date<=$2",
      [memberId, day],
    ),
    query(
      "SELECT habit,updated_at FROM logs WHERE member_id=$1 AND period=$2 AND status<>'draft' AND (NOT (data ? 'configDay') OR data->>'achieved'='true') ORDER BY updated_at DESC",
      [memberId, day],
    ),
    query(
      `SELECT c.id, plan.config FROM commitments c
       JOIN LATERAL (SELECT config FROM life_configs WHERE card_id=c.id AND effective_day<=$2
         ORDER BY effective_day DESC,revision DESC LIMIT 1) plan ON true
       WHERE c.member_id=$1 AND c.life_type IS NOT NULL AND c.archived=false AND c.start_date<=$2
         AND (c.life_end IS NULL OR c.life_end>=$2)
         AND NOT EXISTS(SELECT 1 FROM life_pauses p WHERE p.card_id=c.id AND p.start_day<=$2 AND (p.end_day IS NULL OR p.end_day>$2))`,
      [memberId, day],
    ),
  ]);
  const dailyCommitments = commitments.rows as { id: string; schedule: { slots?: number[] } }[];
  const dailyLogs = logs.rows as { habit: string; updated_at: string | Date }[];
  const required = [
    ...DAILY,
    ...dailyCommitments.filter((row) => scheduled(day, 'daily', row.schedule)).map((row) => row.id),
    ...(process.env.STELLI_LIFE_V2 === 'false' ? [] :
      (managed.rows as { id: string; config: LifeConfig }[])
        .filter((row) => row.config.cadence === 'daily' && lifeScheduled(row.config, day))
        .map((row) => row.id)),
  ];
  const completed = new Set(dailyLogs.map((row) => row.habit));
  return {
    day,
    hour: Math.floor(minutes / 60),
    hasCompletedHabitsToday: required.every((habit) => completed.has(habit)),
    lastProgressTimestamp: dailyLogs[0]?.updated_at,
  };
}
