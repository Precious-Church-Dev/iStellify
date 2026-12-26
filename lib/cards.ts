import { weekStart } from './domain.ts';
import { SERVANT_VERIFIED_CARDS } from './prd223.ts';
import type { ReviewStage } from './domain.ts';

export const READ_TYPES = [
  'Read the Bible',
  'Watch Recordings',
  'Review Slides',
  'Listen to Audiobook',
  'Read Book/s',
  'Watch Self-Help Video',
];
export const PRAYER_TYPES = ['Morning Prayer', 'Adhoc Prayer', 'Night Prayer'];
export const LIFE_CARDS = [
  ['iEat', 'Proper Nutrition'],
  ['iDrink', 'Proper Hydration'],
  ['iSleep', 'Proper Sleep'],
  ['iZone', 'Meditation'],
  ['iMeds', 'Medication'],
  ['iHerb', 'Herbs and Supplements'],
  ['iFast', 'Fasting'],
  ['iGain', 'Weekly check weight'],
  ['iLose', 'Weekly check weight'],
  ['iFit', ''],
  ['iStretch', 'Stretching'],
  ['iWeigh', 'Weekly check weight'],
  ['iCount', 'Calorie Count'],
  ['iSweat', ''],
  ['iLearn', ''],
  ['iEarn', ''],
  ['iStop', ''],
] as const;
export function validTimezone(value: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}
export function localClock(now = new Date(), timeZone = 'Asia/Manila') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return {
    day: `${p.year}-${p.month}-${p.day}`,
    minutes: Number(p.hour) * 60 + Number(p.minute),
    weekday: new Date(`${p.year}-${p.month}-${p.day}T12:00:00Z`).getUTCDay(),
  };
}
export function addDays(day: string, n: number) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function lastSunday(month: string) {
  const d = new Date(month + '-01T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return addDays(d.toISOString().slice(0, 10), -d.getUTCDay());
}
export function skippedSpeak(habit: string, period: string) {
  return habit === 'iSpeak' && period === lastSunday(period.slice(0, 7));
}
// Weekly cards belong to the Sunday service, including the preceding Saturday submission window.
export function cardPeriod(habit: string, day: string, frequency?: string) {
  if (['iRead', 'iPray'].includes(habit) || frequency === 'daily') return day;
  if (habit === 'iShare' || frequency === 'monthly') return day.slice(0, 7);
  if (
    frequency === 'weekly' &&
    !['iRate', 'iTithes', 'iPraise', 'iCare', 'iSpeak', 'iNote'].includes(habit)
  )
    return weekStart(day);
  return new Date(day + 'T12:00:00Z').getUTCDay() === 6 ? addDays(day, 1) : weekStart(day);
}
type ReviewWindow = { start: number; end?: number; lock?: number };
type LightSchedule = {
  member: { start: number; end: number; day: 'daily' | 'saturday' | 'sunday' | 'month' };
  review?: Partial<Record<ReviewStage, ReviewWindow>>;
};
const sundayToMondayReview = { start: 840, end: 1440 + 1200, lock: 1440 + 1200 };
const daily = { start: 0, end: 1440, day: 'daily' } as const;
const weekend = { start: 0, end: 1440, day: 'saturday' } as const;
export const LIGHT_SCHEDULE: Readonly<Partial<Record<string, LightSchedule>>> = {
  iRead: { member: daily },
  iPray: { member: daily },
  iRate: {
    member: weekend,
    review: { leader: { start: 480, end: 510, lock: 510 } },
  },
  iTithes: {
    member: weekend,
    review: { groupAuditor: { start: 840, end: 1080, lock: 1080 }, churchAuditor: { start: 1080 } },
  },
  iPraise: { member: { start: 510, end: 1440, day: 'sunday' }, review: { leader: sundayToMondayReview } },
  iCare: { member: { start: 630, end: 1440, day: 'sunday' }, review: { leader: sundayToMondayReview } },
  iNote: { member: { start: 540, end: 1440, day: 'sunday' }, review: { leader: sundayToMondayReview } },
  iSpeak: { member: { start: 630, end: 1440, day: 'sunday' }, review: { leader: sundayToMondayReview } },
  iShare: {
    member: { start: 0, end: 1440, day: 'month' },
    review: { leader: { start: 480, end: 720, lock: 720 } },
  },
};
export const REVIEW_STAGE_LABELS: Record<ReviewStage, string> = {
  leader: 'Servant / Captain',
  groupAuditor: 'Group Auditor',
  churchAuditor: 'Church Auditor',
};
const lightUnlockStart = '2026-11-30';
const lightUnlockEnd = '2026-12-05';

export function lightMemberUnlockActive(now: Date) {
  const day = localClock(now, 'Asia/Taipei').day;
  return day >= lightUnlockStart && day <= lightUnlockEnd;
}

export function hasTemporaryLightAccess(habit: string, day: string, now: Date, zone: string) {
  if (skippedSpeak(habit, cardPeriod(habit, day))) return false;
  return Boolean(LIGHT_SCHEDULE[habit]?.member) &&
    day >= lightUnlockStart && day <= lightUnlockEnd && lightMemberUnlockActive(now) &&
    day <= localClock(now, zone).day;
}

export function memberSubmissionOpen(habit: string, day: string, now: Date, zone: string, frequency?: string) {
  return hasTemporaryLightAccess(habit, day, now, zone) ||
    submissionOpen(habit, cardPeriod(habit, day, frequency), now, zone, frequency);
}
export function submissionOpen(
  habit: string,
  period: string,
  now = new Date(),
  zone = 'Asia/Manila',
  frequency?: string,
) {
  const c = localClock(now, zone);
  if (skippedSpeak(habit, period)) return false;
  const schedule = LIGHT_SCHEDULE[habit]?.member;
  if (schedule?.day === 'daily' || frequency === 'daily') return period === c.day;
  if (schedule) {
    const endDay = schedule.day === 'month' ? lastSunday(period) : period;
    const startDay =
      schedule.day === 'month'
        ? period + '-01'
        : schedule.day === 'saturday'
          ? addDays(period, -1)
          : period;
    return (
      (c.day > startDay || (c.day === startDay && c.minutes >= schedule.start)) &&
      (c.day < endDay || (c.day === endDay && c.minutes < schedule.end))
    );
  }
  if (frequency === 'monthly') return period === c.day.slice(0, 7);
  return period === weekStart(c.day);
}
export function reviewPhase(
  habit: string,
  period: string,
  stage: ReviewStage,
  now = new Date(),
  zone = 'Asia/Manila',
) {
  const window = LIGHT_SCHEDULE[habit]?.review?.[stage];
  if (!window) return 'unavailable';
  const c = localClock(now, zone);
  const day = habit === 'iShare' ? lastSunday(period) : period;
  const reached = (minutes: number) => {
    const boundaryDay = addDays(day, Math.floor(minutes / 1440));
    return c.day > boundaryDay || (c.day === boundaryDay && c.minutes >= minutes % 1440);
  };
  if (!reached(window.start)) return 'upcoming';
  // Reopen the December 13 reporting week until the next Sunday begins locally.
  if (habit === 'iTithes' && stage === 'groupAuditor' && period === '2026-12-13' && c.day < '2026-12-20')
    return 'open';
  if (window.lock === undefined) return 'open';
  if (reached(window.lock)) return 'locked';
  return window.end !== undefined && reached(window.end) ? 'corrections' : 'open';
}
export function reviewOpen(habit: string, period: string, now = new Date(), zone = 'Asia/Manila') {
  return reviewPhase(habit, period, 'leader', now, zone) === 'open';
}
export function canDecideReview(
  log: {
    habit: string;
    period: string;
    status: string;
    timezone?: string;
    grace_expires_at?: string;
    care_tithe_group_id?: string | null;
    reviewed_stages?: ReviewStage[];
    review_decisions?: Partial<Record<ReviewStage, string>>;
    own_review_stages?: ReviewStage[];
  },
  stage: ReviewStage,
  now: Date,
) {
  if (log.status === 'draft') return false;
  if (stage === 'groupAuditor' && log.review_decisions?.churchAuditor) return false;
  if (stage === 'churchAuditor' && (
    log.review_decisions?.groupAuditor !== 'confirmed' || log.own_review_stages?.includes('groupAuditor')
  )) return false;
  const servantReview = stage === 'leader' && SERVANT_VERIFIED_CARDS.includes(log.habit);
  const hasReview = log.own_review_stages?.includes(stage) ?? log.reviewed_stages?.includes(stage) ?? false;
  if (
    log.status !== 'pending' && !hasReview && stage !== 'churchAuditor' &&
    !(servantReview && log.status === 'flagged')
  ) return false;
  const phase = reviewPhase(log.habit, log.period, stage, now, log.timezone || 'Asia/Manila');
  const hasGrace = Date.parse(log.grace_expires_at || '') > now.getTime();
  return (
    phase === 'open' ||
    (phase === 'corrections' && (hasReview || servantReview)) ||
    (stage === 'leader' && hasGrace && phase !== 'unavailable')
  );
}
function timeLabel(minutes: number) {
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}
export function lightScheduleDescription(habit: string) {
  const member = LIGHT_SCHEDULE[habit]?.member;
  if (!member) return;
  if (member.day === 'daily')
    return { window: 'Daily, 12:00 AM–11:59:59 PM', lock: 'Daily at 11:59:59 PM' };
  if (member.day === 'month')
    return {
      window: 'From the 1st through 11:59:59 PM on the last Sunday',
      lock: 'After 11:59:59 PM on the last Sunday',
    };
  const start = (member.day === 'saturday' ? 'Saturday ' : 'Sunday ') + timeLabel(member.start);
  const end = (member.day === 'saturday' ? 'Sunday ' : '') + '11:59:59 PM';
  return { window: start + '–' + end + (habit === 'iSpeak' ? ' except the last Sunday of each month' : ''), lock: 'After 11:59:59 PM on Sunday' };
}
export function reviewScheduleDescription(habit: string, stage: ReviewStage) {
  const schedule = LIGHT_SCHEDULE[habit]?.review?.[stage];
  if (!schedule) return;
  const day = habit === 'iShare' ? 'Last Sunday' : 'Sunday';
  const boundary = (minutes: number, separator = ' ') =>
    (minutes >= 1440 ? 'Monday' : day) + separator + timeLabel(minutes % 1440);
  const start = boundary(schedule.start);
  return {
    window: schedule.end === undefined ? 'From ' + start :
      start + '–' + (schedule.end >= 1440 ? boundary(schedule.end) : timeLabel(schedule.end)),
    lock: schedule.lock === undefined ? 'No scheduled lock' : boundary(schedule.lock, ' at '),
  };
}
export function fragments(habit: string, data: Record<string, any>) {
  if (habit === 'iRead')
    return READ_TYPES.filter((t) =>
      Array.isArray(data.activities) ? data.activities.includes(t) : data.type === t,
    ).length;
  if (habit === 'iPray')
    return ['morning', 'adhoc', 'evening'].filter((k) => data[k] === true).length;
  return data.done === true ? 1 : 0;
}
export function mood(hour: number, completed = false): 'happy' | 'sad' | 'disappointed' {
  return completed || hour < 21 ? 'happy' : hour < 22 ? 'sad' : 'disappointed';
}
export function privileged(roles: string[], scope: { roles: string[] }[] = []) {
  return (
    roles.includes('admin') ||
    roles.includes('auditor') ||
    scope.some((g) => g.roles.includes('auditor'))
  );
}
export function scheduled(day: string, frequency: string, schedule: { slots?: number[] } = {}) {
  if (!schedule.slots?.length) return true;
  const d = new Date(day + 'T12:00:00Z');
  const sunday = weekStart(day);
  const first = sunday.slice(0, 7) + '-01';
  const firstSunday = addDays(first, (7 - new Date(first + 'T12:00:00Z').getUTCDay()) % 7);
  const index =
    frequency === 'daily'
      ? d.getUTCDay()
      : frequency === 'monthly'
        ? d.getUTCMonth() % 3
        : Math.floor((Date.parse(sunday) - Date.parse(firstSunday)) / 604800000);
  return schedule.slots.includes(index);
}
