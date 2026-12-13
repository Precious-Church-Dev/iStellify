import { activityRecordChangeOpen, activityRecordGrantOpen, type CardUpdateGrant } from './card-update-policy.ts';
import { localClock } from './cards.ts';
import { dueIntakes, intakeOutcome, lifeOpen, lifePeriod, lifeScheduled, trackerFor, type LifeConfig, type LifeData, type LifeEntry } from './stelli-life.ts';
import type { ConfigVersion } from './stelli-streaks.ts';

export function occurrenceVersion(versions: ConfigVersion[], day: string) {
  const firstDay = versions.at(-1)?.day;
  return versions.find((version) => version.day <= day) ?? versions.find((version) => version.day === firstDay);
}

export function entryVersion(versions: ConfigVersion[], day: string, entry?: LifeEntry) {
  return (entry && (versions.find((version) => version.revision === entry.data.configRevision) ??
    versions.find((version) => version.day === entry.data.configDay))) ?? occurrenceVersion(versions, day);
}

export function lifeEntryAccess(
  card: { life_type: string; start: string; ends: string | null; archived: boolean; pauses: { start: string; end: string | null }[] },
  day: string, config: LifeConfig, entry: LifeEntry | undefined, grants: CardUpdateGrant[] | undefined,
  now: Date, zone: string, policy?: { dailyDays?: number; periodMinutes?: number } | null,
) {
  const today = localClock(now, config.zone).day;
  const currentPeriod = lifePeriod(config.cadence, day) === lifePeriod(config.cadence, today);
  const unlocked = activityRecordGrantOpen(grants, 'life', day, today, currentPeriod, now);
  const tracker = trackerFor(card.life_type);
  const inSchedule = day >= card.start && (!card.ends || day <= card.ends) &&
    !card.pauses.some((pause) => day >= pause.start && (!pause.end || day < pause.end));
  const scheduled = inSchedule && lifeScheduled(config, day);
  if (day > today || (card.archived && !(unlocked && entry)) || (card.ends && day > card.ends && !entry) ||
      (tracker === 'intake' && !entry && dueIntakes(config, day).length === 0))
    return { editable: false, unlocked, scheduled };
  if (unlocked) return { editable: true, unlocked, scheduled };
  const overnightSleep = tracker === 'sleep' && config.startTime > config.time;
  const ordinary = (scheduled || (inSchedule && ['nap', 'intake'].includes(tracker))) &&
    (activityRecordChangeOpen(grants, 'life', day, today, currentPeriod, now, zone) ||
      (entry?.status !== 'confirmed' && lifeOpen(config, day, now, {
        dailyDays: Math.max(policy?.dailyDays ?? 0, overnightSleep ? 1 : 0),
        periodMinutes: entry ? policy?.periodMinutes : 0,
      })));
  return { editable: ordinary, unlocked, scheduled };
}

// Older optional-only intakes were marked unachieved even when a dose was taken.
export function normalizeIntakeEntry(type: string, versions: ConfigVersion[], entry: LifeEntry) {
  if (trackerFor(type) !== 'intake' || entry.status !== 'confirmed' || entry.data.achieved ||
      !entry.data.values?.doses) return entry;
  const day = entry.period;
  const config = entryVersion(versions, day, entry)?.config;
  if (!config) return entry;
  const due = dueIntakes(config, day);
  const result = intakeOutcome(due, entry.data.values.doses as Record<string, LifeData>);
  return result.required === 0 && result.achieved
    ? { ...entry, data: { ...entry.data, achieved: true, summary: result.summary } }
    : entry;
}
