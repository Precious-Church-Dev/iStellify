import { iBlockWindowOpen } from './card-blocks.ts';
import { skippedSpeak, cardPeriod, localClock, memberSubmissionOpen, scheduled } from './cards.ts';

export const CARD_TYPES = ['light', 'life'] as const;
export type CardType = typeof CARD_TYPES[number];
export type CardUpdateGrant = {
  member_id: string;
  card_type: CardType;
  expires_at: string | null;
  until_submission: boolean;
  record_access?: 'current' | 'range' | null;
  history_from?: string | null;
  history_through?: string | null;
};

export function activeCardGrant(grants: CardUpdateGrant[] | undefined, type: CardType, now: Date) {
  return grants?.find((grant) => grant.card_type === type &&
    (!grant.expires_at || Date.parse(grant.expires_at) > now.getTime()));
}

export function cardUpdateOpen(grants: CardUpdateGrant[] | undefined, type: CardType, now: Date) {
  return Boolean(activeCardGrant(grants, type, now));
}

export function cardChangeOpen(grants: CardUpdateGrant[] | undefined, type: CardType, now: Date, zone: string) {
  return iBlockWindowOpen(now, zone) || cardUpdateOpen(grants, type, now);
}

export function activityRecordGrantOpen(
  grants: CardUpdateGrant[] | undefined, type: CardType, day: string, today: string, currentPeriod: boolean, now: Date,
) {
  const grant = activeCardGrant(grants, type, now);
  if (!grant || day > today) return false;
  if (currentPeriod || grant.record_access !== 'range') return true;
  return grant.record_access === 'range' && Boolean(grant.history_from && grant.history_through &&
    day >= grant.history_from && day <= grant.history_through);
}

export function activityRecordChangeOpen(
  grants: CardUpdateGrant[] | undefined, type: CardType, day: string, today: string, currentPeriod: boolean,
  now: Date, zone: string,
) {
  return day <= today && ((currentPeriod && iBlockWindowOpen(now, zone)) ||
    activityRecordGrantOpen(grants, type, day, today, currentPeriod, now));
}

export function cardEntryChangeOpen(
  grants: CardUpdateGrant[] | undefined, type: CardType, habit: string, day: string, now: Date,
  zone: string, frequency?: string,
) {
  if (skippedSpeak(habit, cardPeriod(habit, day))) return false;
  const today = localClock(now, zone).day;
  const currentPeriod = cardPeriod(habit, day, frequency) === cardPeriod(habit, today, frequency);
  return activityRecordChangeOpen(grants, type, day, today, currentPeriod, now, zone);
}

export function cardEntryGrantOpen(
  grants: CardUpdateGrant[] | undefined, type: CardType, habit: string, day: string, now: Date,
  zone: string, frequency?: string,
) {
  if (skippedSpeak(habit, cardPeriod(habit, day))) return false;
  const today = localClock(now, zone).day;
  return activityRecordGrantOpen(grants, type, day, today,
    cardPeriod(habit, day, frequency) === cardPeriod(habit, today, frequency), now);
}

export function commitmentOccurrence(
  commitment: { id: string; start_date: string; frequency: string; schedule?: { slots?: number[] } },
  day: string,
) {
  const start = String(commitment.start_date).slice(0, 10);
  return scheduled(day, commitment.frequency, commitment.schedule) &&
    (day >= start || cardPeriod(commitment.id, day, commitment.frequency) ===
      cardPeriod(commitment.id, start, commitment.frequency));
}

export function cardLogOpen(
  grants: CardUpdateGrant[] | undefined, type: CardType, habit: string, day: string, now: Date,
  zone: string, frequency?: string,
) {
  return cardEntryChangeOpen(grants, type, habit, day, now, zone, frequency) ||
    (day <= localClock(now, zone).day && memberSubmissionOpen(habit, day, now, zone, frequency));
}
