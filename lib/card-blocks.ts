import { addDays, cardPeriod, fragments, localClock, PRAYER_TYPES, READ_TYPES } from './cards.ts';
import { DAILY, MONTHLY, WEEKLY } from './domain.ts';
import { praiseDeadline } from './prd223.ts';

export type IBlock = {
  duration: number; plannedTime: string; plannedDay?: 'Saturday' | 'Sunday'; windowMinutes?: number | null;
};
export type SavedIBlock = IBlock & { habit: string; effectiveDay: string };
export type CommitmentBlock = { duration: number; planned_time?: string };

export function iBlockWindowOpen(now: Date, zone: string) {
  const { weekday, minutes } = localClock(now, zone);
  return weekday === 0 && minutes >= 13 * 60 && minutes < 15 * 60;
}

export function iBlockUnlockHabit(habit: string) {
  return 'iblock:' + habit;
}

export function iBlockUnlockLabel(habit: string) {
  return habit.startsWith('iblock:') ? habit.slice(7) + ' iBlock schedule' : habit;
}

export function clockMinute(time: unknown) {
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

export function readIBlock(duration: unknown, plannedTime: unknown, window?: unknown): IBlock | null {
  const minutes = Number(duration);
  if ((typeof duration !== 'number' && typeof duration !== 'string') ||
      !Number.isInteger(minutes) || minutes < 1 || minutes > 1440 || typeof plannedTime !== 'string') return null;
  const start = clockMinute(plannedTime);
  if (start === null) return null;
  if (window == null) return { duration: minutes, plannedTime };
  const windowMinutes = Number(window);
  if ((typeof window !== 'number' && typeof window !== 'string') || !Number.isInteger(windowMinutes) ||
      windowMinutes < 1 || start + windowMinutes >= 1440) return null;
  return { duration: minutes, plannedTime, windowMinutes };
}

export function completionInIBlock(block: IBlock, time: unknown) {
  const actual = clockMinute(time);
  const start = clockMinute(block.plannedTime);
  if (start === null || actual === null || !block.windowMinutes) return undefined;
  return actual >= start && actual <= start + block.windowMinutes;
}

export function iBlockCompletionDay(habit: string, day: string, block: IBlock) {
  if (habit !== 'iTithes') return day;
  const sunday = cardPeriod(habit, day);
  return block.plannedDay === 'Saturday' ? addDays(sunday, -1) : sunday;
}

export function fixedIBlock(habit: string, attendance?: unknown): {
  timingLabel: string;
  timingQuestion: string;
  plannedTime?: string;
  targetEndTime?: string;
} | undefined {
  if (habit === 'iPraise') {
    const plannedTime = praiseDeadline(attendance);
    const time = displayBlockTime(plannedTime);
    return {
      plannedTime,
      timingLabel: attendance ? time : '8:30 AM online · 9:00 AM onsite / ODOW',
      timingQuestion: 'Did you join on or before ' + time + '?',
    };
  }
  if (habit === 'iCare') {
    return {
      timingLabel: 'After Worship',
      timingQuestion: 'Did you join Care Group after worship?',
      targetEndTime: '12:00',
    };
  }
}

export function timingQuestion(habit: string, attendance?: unknown) {
  if (habit === 'iNote') return 'Did you complete logging of biblical notes (iNote) before 5:00 PM?';
  if (habit === 'iSpeak') return 'Did you complete your iSpeak answer before Sunday 5:00 PM?';
  if (habit === 'iRate') return 'Did you submit your iRate before Sunday 8:00 AM?';
  return fixedIBlock(habit, attendance)?.timingQuestion;
}

export function cardIBlock(
  blocks: SavedIBlock[],
  habit: string,
  day: string,
  commitment?: CommitmentBlock,
) {
  return (
    blocks.find((block) => block.habit === habit && block.effectiveDay <= day) ??
    readIBlock(commitment?.duration, commitment?.planned_time)
  );
}

export function logIBlock(data: Record<string, unknown> | undefined) {
  const saved = readIBlock(data?.plannedDuration, data?.plannedTime, data?.plannedWindowMinutes);
  return saved && (data?.plannedDay === 'Saturday' || data?.plannedDay === 'Sunday')
    ? { ...saved, plannedDay: data.plannedDay } as IBlock
    : saved;
}

export function wasOnTime(data: Record<string, unknown>): boolean | undefined {
  return typeof data.completedOnTime === 'boolean'
    ? data.completedOnTime
    : data.blockDone === true
      ? true
      : undefined;
}

export function displayBlockTime(time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

export function displayIBlock(block: IBlock) {
  const start = displayBlockTime(block.plannedTime);
  if (!block.windowMinutes) return start;
  const end = clockMinute(block.plannedTime)! + block.windowMinutes;
  const endTime = String(Math.floor(end / 60)).padStart(2, '0') + ':' + String(end % 60).padStart(2, '0');
  return start + '–' + displayBlockTime(endTime);
}

export function cardWasAbsent(habit: string, data: Record<string, unknown>) {
  return (
    (habit === 'iPraise' && data.attendance === 'Absent') ||
    (habit === 'iCare' && data.attendance === 'No')
  );
}

export function additionalActions(value: unknown) {
  if (typeof value !== 'string') return [];
  const seen = new Set<string>();
  return value
    .slice(0, 1000)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      const key = line.toLowerCase().replace(/\s+/g, ' ');
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function submissionStars(habit: string, data: Record<string, unknown>) {
  if (cardWasAbsent(habit, data)) return 0;
  const base =
    habit !== 'iRead' &&
    habit !== 'iPray' &&
    (DAILY.includes(habit) || WEEKLY.includes(habit) || MONTHLY.includes(habit))
      ? 1
      : fragments(habit, data);
  if (!base) return 0;
  const knownActions =
    habit === 'iRead'
      ? READ_TYPES.filter((action) =>
          Array.isArray(data.activities) ? data.activities.includes(action) : data.type === action,
        )
      : habit === 'iPray'
        ? PRAYER_TYPES.filter((_, index) => data[['morning', 'adhoc', 'evening'][index]] === true)
        : [];
  const known = new Set(knownActions.map((action) => action.toLowerCase()));
  return (
    base +
    (wasOnTime(data) === true ? 1 : 0) +
    additionalActions(data.extraActions).filter(
      (action) => !known.has(action.toLowerCase().replace(/\s+/g, ' ')),
    ).length
  );
}
