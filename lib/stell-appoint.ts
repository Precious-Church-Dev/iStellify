import { addDays } from './cards.ts';

export const appointmentTasks = [
  ['facilitator', 'Facilitator'], ['openingPrayer', 'Opening Prayer'],
  ['iceBreaker', 'Answer the Ice Breaker'], ['sessionAnswer', 'Answer Care Group Session'],
  ['closingPrayer', 'Closing Prayer'],
] as const;

export function monthSundays(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return [];
  const first = month + '-01';
  const offset = (7 - new Date(first + 'T12:00:00Z').getUTCDay()) % 7;
  const dates: string[] = [];
  for (let day = addDays(first, offset); day.startsWith(month); day = addDays(day, 7)) dates.push(day);
  return dates;
}
