import { weekStart } from './domain.ts';
import { addDays, lastSunday } from './cards.ts';

export const huddleAttendance = ['Attended Online', 'Attended On-Site', 'Absent'];
export const huddleReasons = ['Medical', 'Academic', 'Crisis', 'Other'];

export function huddleError(
  data: Record<string, unknown>,
  period: string,
  today: string,
  posted: boolean,
  files: number,
  draft: boolean,
) {
  if (data.attendance && today < lastSunday(period))
    return 'Record attendance on the last Sunday of the month.';
  if (!draft || data.attendance) {
    if (!huddleAttendance.includes(String(data.attendance)) || typeof data.attendance !== 'string')
      return 'Select Sharing Huddle attendance.';
    if (data.attendance === 'Absent' && !draft) {
      if (typeof data.reason !== 'string' || !huddleReasons.includes(data.reason))
        return 'Select the reason for your absence.';
      if (
        data.reason === 'Other' &&
        (typeof data.absenceDetails !== 'string' ||
          !data.absenceDetails.trim() ||
          data.absenceDetails.length > 500)
      )
        return 'Specify the other reason in up to 500 characters.';
    }
  }
  if (!posted)
    return data.reflection || files
      ? 'Wait for the monthly Sharing Huddle question before answering.'
      : undefined;
  if (data.answerMode === 'written') {
    if (!draft && !files) return 'Upload a picture of your written reflection.';
    return;
  }
  if (data.answerMode !== 'digital' || files)
    return 'Choose digital text or a picture of your written reflection.';
  if (
    typeof data.reflection !== 'string' ||
    data.reflection.length > 12000 ||
    (!draft && !data.reflection.trim())
  )
    return 'Enter a reflection of up to 12,000 characters.';
}

export function huddleRelease(month: string) {
  return addDays(lastSunday(month), -1);
}

export function visibleHuddle<T>(question: T, month: string, today: string) {
  return today >= huddleRelease(month) ? question : null;
}

export function withinBudget(plan: unknown, spent: unknown, done: boolean) {
  if (!done || !Number(plan) || !Number(spent)) return null;
  return Number(spent) <= Number(plan);
}
function minutes(value: unknown, max = 1440) {
  return (
    typeof value === 'string' && /^\d+$/.test(value) && Number(value) > 0 && Number(value) <= max
  );
}
export function weeklyError(data: Record<string, any>, draft: boolean) {
  if (
    data.journal !== undefined &&
    (typeof data.journal !== 'string' || data.journal.length > 4000)
  )
    return 'Keep the journal under 4,000 characters.';
  const rows = data.sharingAttempts;
  if (!Array.isArray(rows) || rows.length > 50) return 'Record up to 50 attempts.';
  if (!draft || data.hours) {
    if (
      typeof data.hours !== 'string' ||
      !/^\d+(\.\d{1,2})?$/.test(data.hours) ||
      Number(data.hours) <= 0 ||
      Number(data.hours) > 168
    )
      return 'Plan up to 168 hours per week.';
  }
  if (
    rows.some(
      (a) =>
        !a ||
        typeof a !== 'object' ||
        ['sharee', 'age', 'gender', 'type', 'strategy', 'concern', 'outcome'].some(
          (k) => typeof a[k] !== 'string' || a[k].length > 4000,
        ),
    )
  )
    return 'Check attempt fields.';
  if (draft) return;
  if (!['Yes', 'No'].includes(data.attempted)) return 'Indicate whether you attempted to share.';
  if (data.attempted === 'No') return rows.length ? 'Remove attempts or choose Yes.' : undefined;
  if (!rows.length || !minutes(data.minutes, 10080))
    return 'Add an attempt and enter the actual minutes spent.';
  for (const a of rows) {
    if (
      !a ||
      !String(a.sharee || '').trim() ||
      !String(a.age ?? '').trim() ||
      !Number.isInteger(Number(a.age)) ||
      Number(a.age) < 0 ||
      Number(a.age) > 130 ||
      !String(a.gender || '').trim() ||
      !['Online', 'In-Person'].includes(a.type) ||
      !String(a.strategy || '').trim() ||
      !['Seeded', 'Bear'].includes(a.outcome)
    )
      return 'Complete the details of each sharing attempt.';
  }
}
export function monthlyTimingError(d: Record<string, any>, posted: boolean, draft: boolean) {
  if (!posted && d.answered) return 'Wait for the question to be posted.';
  if (!draft && (!minutes(d.reflectionPlan) || !minutes(d.sessionPlan)))
    return 'Plan minutes for both the question and the huddle.';
  if (!draft && posted && !['Yes', 'No'].includes(d.answered))
    return 'Indicate whether you answered the question.';
  const answered = posted && d.answered === 'Yes';
  const attended = huddleAttendance.slice(0, 2).includes(d.attendance);
  if (!draft && answered && !minutes(d.reflectionMinutes)) return 'Enter minutes spent answering.';
  if (!draft && attended && !minutes(d.sessionMinutes)) return 'Enter minutes spent attending.';
  if (!answered) delete d.reflectionMinutes;
  if (!attended) delete d.sessionMinutes;
  d.reflectionWithin = withinBudget(d.reflectionPlan, d.reflectionMinutes, answered);
  d.sessionWithin = withinBudget(d.sessionPlan, d.sessionMinutes, attended);
  d.duration = Number(d.reflectionMinutes || 0) + Number(d.sessionMinutes || 0);
  d.completedOnTime = (!posted || d.reflectionWithin === true) && d.sessionWithin === true;
}

export type WeekRecord = {
  start: string;
  submitted: boolean;
  version: number;
  data: {
    hours: string;
    minutes?: string;
    attempted?: string;
    journal?: string;
    sharingAttempts: { outcome: string }[];
  };
};
export function shareStart(day: string) {
  const sunday = weekStart(day);
  return sunday.slice(0, 7) === day.slice(0, 7) ? sunday : day.slice(0, 7) + '-01';
}
export function canEditWeek(day: string, today: string) {
  return day <= today && day.slice(0, 7) === today.slice(0, 7);
}
export function shareMonth(day: string, today: string, records: WeekRecord[]) {
  const month = day.slice(0, 7);
  const weeks = [];
  for (let start = month + '-01'; start.startsWith(month); ) {
    const next = addDays(weekStart(start), 7);
    let end = addDays(next, -1);
    while (!end.startsWith(month)) end = addDays(end, -1);
    const record = records.find((r) => r.start === start);
    weeks.push({
      start,
      end,
      record,
      current: start <= today && today <= end,
      future: start > today,
    });
    start = next;
  }
  const submitted = weeks.filter((w) => w.record?.submitted && !w.future);
  const attempts = submitted.flatMap((w) => w.record!.data.sharingAttempts);
  return {
    weeks,
    count: attempts.length,
    seeds: attempts.filter((a) => a.outcome === 'Seeded').length,
    fruit: attempts.filter((a) => a.outcome === 'Bear').length,
    minutes: submitted.reduce((sum, w) => sum + Number(w.record!.data.minutes || 0), 0),
    active: submitted.filter((w) => w.record!.data.attempted === 'Yes').length,
    elapsed: weeks.filter((w) => !w.future).length,
  };
}
