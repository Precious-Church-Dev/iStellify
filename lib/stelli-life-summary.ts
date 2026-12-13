import { scheduled } from './cards.ts';
import { legacyLifeLabel, lifePeriod, lifeScheduled, type Cadence, type LifeConfig } from './stelli-life.ts';
import { configFor } from './stelli-streaks.ts';
import { occurrenceVersion } from './stelli-life-entry.ts';
import type { ManagedCard } from './stelli-life-service.ts';

type LegacyCard = { id: string; habit: string; frequency: Cadence; start_date: string; schedule?: { slots?: number[] } };
type SummaryLog = { habit: string; period: string; status: string };

export function lifeSummaryLabel(config: LifeConfig) {
  return config.privateLabel ? 'Private StelliCard' : config.title;
}

export function lifeSummary(
  cards: ManagedCard[], legacy: LegacyCard[], legacyLogs: SummaryLog[], day: string, today: string,
) {
  const active = cards
    .filter((card) => !card.archived && (!card.ends || card.ends >= today))
    .flatMap((card) => {
      const config = configFor(card.versions, day);
      const effective = config ?? occurrenceVersion(card.versions, day)?.config;
      if (!effective) return [];
      const entry = card.logs.find((log) => log.period === lifePeriod(effective.cadence, day));
      const submitted = Boolean(entry && entry.status !== 'draft');
      const completed = submitted && entry?.data.achieved === true;
      const paused = card.pauses.some((pause) => day >= pause.start && (!pause.end || day < pause.end));
      const status = submitted ? (completed ? 'Completed' : 'Not achieved')
        : entry ? 'Draft'
          : paused ? 'Paused'
            : !config || day < card.start ? 'Not started'
              : !lifeScheduled(config, day) ? 'Not scheduled'
                : 'Not logged';
      return [{ id: card.id, label: lifeSummaryLabel(effective), cadence: effective.cadence, status, submitted, completed }];
    });
  for (const card of legacy) {
    const entry = legacyLogs.find((log) => log.habit === card.id && log.period === lifePeriod(card.frequency, day));
    const submitted = Boolean(entry && entry.status !== 'draft');
    const completed = entry?.status === 'confirmed';
    const status = completed ? 'Completed' : entry?.status === 'draft' ? 'Draft' : submitted ? 'Submitted'
      : day < card.start_date ? 'Not started' : scheduled(day, card.frequency, card.schedule) ? 'Not logged' : 'Not scheduled';
    active.push({ id: card.id, label: legacyLifeLabel(card.habit), cadence: card.frequency, status, submitted, completed });
  }
  return active;
}
