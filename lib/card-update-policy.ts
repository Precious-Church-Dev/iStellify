import { iBlockWindowOpen } from './card-blocks.ts';
import { localClock, memberSubmissionOpen } from './cards.ts';

export const CARD_TYPES = ['light', 'life'] as const;
export type CardType = typeof CARD_TYPES[number];
export type CardUpdateGrant = {
  member_id: string;
  card_type: CardType;
  expires_at: string | null;
  until_submission: boolean;
};

export function cardUpdateOpen(grants: CardUpdateGrant[] | undefined, type: CardType, now: Date) {
  return Boolean(grants?.some((grant) => grant.card_type === type &&
    (!grant.expires_at || Date.parse(grant.expires_at) > now.getTime())));
}

export function cardChangeOpen(grants: CardUpdateGrant[] | undefined, type: CardType, now: Date, zone: string) {
  return iBlockWindowOpen(now, zone) || cardUpdateOpen(grants, type, now);
}

export function cardLogOpen(
  grants: CardUpdateGrant[] | undefined, type: CardType, habit: string, day: string, now: Date,
  zone: string, finalized: boolean, frequency?: string,
) {
  return day <= localClock(now, zone).day && (cardChangeOpen(grants, type, now, zone) ||
    (!finalized && memberSubmissionOpen(habit, day, now, zone, frequency)));
}
