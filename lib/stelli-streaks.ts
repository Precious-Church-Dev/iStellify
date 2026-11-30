import { addDays } from './cards.ts';
import { lifeScheduled, type LifeConfig } from './stelli-life.ts';

export function dailyStreak(
  entries: { day: string; success: boolean }[],
  today: string,
  scheduled: (day: string) => boolean = () => true,
  eligible: (day: string) => boolean = () => true,
) {
  const completed = new Set(entries.filter((entry) => entry.success).map((entry) => entry.day));
  const missed = new Set(entries.filter((entry) => !entry.success).map((entry) => entry.day));
  let current = 0, longest = 0, rewardRun = 0;
  const milestones: string[] = [];
  const first = entries.map((entry) => entry.day).sort()[0];
  if (first) for (let day = first; day <= today; day = addDays(day, 1)) {
    if (!scheduled(day)) { rewardRun = 0; continue; }
    if (completed.has(day)) {
      current++;
      longest = Math.max(current, longest);
      rewardRun = eligible(day) ? rewardRun + 1 : 0;
      if (rewardRun > 0 && rewardRun % 7 === 0) milestones.push(day);
    } else if (day < today || missed.has(day)) {
      current = 0;
      rewardRun = 0;
    }
  }
  return { current, longest, milestones, next: 7 - rewardRun % 7 };
}

export type ConfigVersion = { day: string; revision: number; config: LifeConfig };
export function configFor(versions: ConfigVersion[], day: string) {
  return versions.find((item) => item.day <= day)?.config;
}
export function lifeStreak(
  rows: { period: string; status: string; data: { achieved?: boolean } }[],
  versions: ConfigVersion[],
  today: string,
  pauses: { start: string; end: string | null }[] = [],
) {
  return dailyStreak(
    rows.filter((row) => row.period.length === 10 && row.status !== 'draft')
      .map((row) => ({ day: row.period, success: row.data.achieved === true })),
    today,
    (day) => {
      const config = configFor(versions, day);
      return Boolean(config && config.cadence === 'daily' && lifeScheduled(config, day) &&
        !pauses.some((pause) => day >= pause.start && (!pause.end || day < pause.end)));
    },
    (day) => {
      const config = configFor(versions, day);
      return Boolean(config?.days.length === 7 && !config.optional &&
        (!config.items.length || [0, 1, 2, 3, 4, 5, 6].every((weekday) =>
          config.items.some((item) => item.required && item.days.includes(weekday)))));
    },
  );
}
