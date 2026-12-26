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
