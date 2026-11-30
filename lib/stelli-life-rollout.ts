import { localClock } from './cards.ts';
import { iBlockWindowOpen } from './card-blocks.ts';

const rolloverDay = '2026-11-30';
export const lifeResetKey = 'life:card-reset:2026-11-30';

export function lifeChangeMode(now: Date) {
  const day = localClock(now, 'Asia/Taipei').day;
  return day < rolloverDay ? 'previous' : day === rolloverDay ? 'open' : 'justification';
}

export function lifeAdditionOpen(now: Date, zone: string, hasHistory: boolean) {
  const mode = lifeChangeMode(now);
  return mode === 'open' || (mode === 'previous' && !hasHistory) || iBlockWindowOpen(now, zone);
}
