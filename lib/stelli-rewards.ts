import { query } from './db.mjs';
import { DAILY, hashableHabits } from './domain';
import { dailyStreak } from './stelli-streaks';
import { token } from './security';

export type LifePolicy = {
  version: number;
  effective: string;
  base: number;
  streak: number;
  calorieReward: boolean;
  dailyDays: number;
  periodMinutes: number;
};
export async function lifePolicy(db = { query }): Promise<LifePolicy | null> {
  const result = await db.query("SELECT value FROM settings WHERE key='life-policy:active'");
  return result.rows[0]?.value ?? null;
}

export async function eventBalance(
  db: any, member: string, card: string, occurrence: string, reason: 'completion' | 'streak' | 'on_time',
  eligible: boolean, amount: number, policyVersion: number,
) {
  const { rows } = await db.query(
    'SELECT COALESCE(sum(delta),0) AS balance,max(delta) FILTER (WHERE delta>0) AS original FROM fragment_events WHERE member_id=$1 AND card_id=$2 AND occurrence=$3 AND reason=$4',
    [member, card, occurrence, reason],
  );
  const existing = Number(rows[0].balance);
  const wanted = eligible ? existing || Number(rows[0].original) || amount : 0;
  if (wanted !== existing) await db.query(
    'INSERT INTO fragment_events(id,member_id,card_id,occurrence,reason,policy_version,delta) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [token(), member, card, occurrence, reason, policyVersion, wanted - existing],
  );
}

export async function reconcileStreak(
  db: any, member: string, card: string, days: string[], policy: LifePolicy | null, allowRewards = true,
) {
  const active = new Set(days);
  const result = await db.query(
    'SELECT day::text AS day,active FROM life_streak_milestones WHERE member_id=$1 AND card_id=$2',
    [member, card],
  );
  for (const old of result.rows) {
    if (!old.active || active.has(old.day)) continue;
    await db.query('UPDATE life_streak_milestones SET active=false WHERE member_id=$1 AND card_id=$2 AND day=$3', [member, card, old.day]);
    await eventBalance(db, member, card, old.day, 'streak', false, 0, policy?.version ?? 0);
  }
  const seen = new Map(result.rows.map((row: { day: string; active: boolean }) => [row.day, row.active]));
  for (const day of active) {
    if (seen.get(day) === true) continue;
    await db.query(
      'INSERT INTO life_streak_milestones(member_id,card_id,day,active) VALUES($1,$2,$3,true) ON CONFLICT(member_id,card_id,day) DO UPDATE SET active=true',
      [member, card, day],
    );
    const amount = allowRewards && policy && day >= policy.effective ? policy.streak : 0;
    await eventBalance(db, member, card, day, 'streak', true, amount, policy?.version ?? 0);
  }
}

export async function lightStreaks(db: any, member: string, today: string) {
  const { rows } = await db.query(
    "SELECT habit,period FROM logs WHERE member_id=$1 AND habit=ANY($2::text[]) AND status='confirmed' ORDER BY period",
    [member, DAILY],
  );
  return Object.fromEntries(DAILY.map((habit) => [habit, dailyStreak(
    rows.filter((row: { habit: string }) => row.habit === habit)
      .map((row: { period: string }) => ({ day: row.period, success: true })),
    today,
  )]));
}

export async function syncFragmentTotal(db: any, member: string) {
  await db.query(
    'UPDATE members SET stellar_fragments=COALESCE((SELECT sum(points) FROM fragment_credits WHERE member_id=$1),0)+COALESCE((SELECT sum(delta) FROM fragment_events WHERE member_id=$1),0) WHERE id=$1',
    [member],
  );
}

export async function stelliFragLeaderboard() {
  const { rows } = await query(
    `WITH card_points AS (
      SELECT c.member_id, l.habit=ANY($1::text[]) AS light, c.points AS points
      FROM fragment_credits c JOIN logs l ON l.id=c.log_id
      WHERE NOT l.removed AND (l.habit=ANY($1::text[]) OR EXISTS (
        SELECT 1 FROM commitments k WHERE k.id=l.habit AND k.member_id=c.member_id
      ))
      UNION ALL
      SELECT e.member_id, e.card_id=ANY($1::text[]), e.delta
      FROM fragment_events e WHERE e.card_id=ANY($1::text[]) OR EXISTS (
        SELECT 1 FROM commitments k WHERE k.id=e.card_id AND k.member_id=e.member_id
      )
    ), totals AS (
      SELECT member_id, sum(points) FILTER (WHERE light) AS light,
        sum(points) FILTER (WHERE NOT light) AS life FROM card_points GROUP BY member_id
    )
    SELECT m.pcm, COALESCE(t.light,0)::integer AS light, COALESCE(t.life,0)::integer AS life
    FROM members m LEFT JOIN totals t ON t.member_id=m.id WHERE m.active ORDER BY m.pcm`,
    [hashableHabits],
  );
  return rows as { pcm: string; light: number; life: number }[];
}
