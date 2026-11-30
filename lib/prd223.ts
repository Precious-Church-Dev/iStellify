export const SERVANT_VERIFIED_CARDS = ['iRate', 'iSpeak', 'iNote', 'iPraise'];
export const REQUIRED_SERVANT_REVIEWS = 3;
export const REQUIRED_PEER_SERVANT_REVIEWS = 2;
export const FCG_CARE_CODE_PATTERN = '^(care:)?FCG[0-9]+$';
const fcgCareCode = new RegExp(FCG_CARE_CODE_PATTERN, 'i');

export function isFcgCareGroup(group: { kind: string; code: string }) {
  return group.kind === 'care' && fcgCareCode.test(group.code);
}
export const FLEXIBLE_PHYSICAL_CARDS = ['iEat', 'iDrink'];
export const RESTRICTED_ATTACHMENT_CARDS = ['iRead', 'iPray', 'iPraise', 'iCare', 'iRate'];
export const PRAISE_ATTENDANCE = ['Online', 'Onsite', 'ODOW', 'Absent'];
export const PRAISE_ABSENCE_REASONS = ['Medical Reason', 'Academic Reason', 'Invalid Reason'];
export const BSM_FIELDS = [
  { label: 'Context', legacy: 'bsf1' },
  { label: 'Source', legacy: 'bsf2' },
  { label: 'Receiver', legacy: 'bsf3' },
  { label: 'Topic', legacy: 'bsf5' },
  { label: 'Relation', legacy: 'bsf4' },
  { label: 'Outline', legacy: 'bsf6' },
  { label: 'Application', legacy: 'bsf8' },
] as const;

export function praiseDeadline(attendance: unknown) {
  return attendance === 'Onsite' || attendance === 'ODOW' ? '09:00' : '08:30';
}

export function servantReviewStatus(decisions: string[], required: number) {
  if (decisions.includes('flagged')) return 'flagged';
  return decisions.filter((decision) => decision === 'confirmed').length >= required
    ? 'confirmed'
    : 'pending';
}
