'use client';
import { useState } from 'react';
import { BookOpen, ChevronDown, Plus } from 'lucide-react';
import { addDays, localClock } from '@/lib/cards';
import { iBlockWindowOpen } from '@/lib/card-blocks';
import { weekStart } from '@/lib/domain';
import {
  LIFE_CATALOG, lifeDeadline, lifeOpen, lifePeriod, lifeScheduled, template, trackerFor, weekdays,
  legacyLifeLabel,
  type LifeConfig, type LifeEntry,
} from '@/lib/stelli-life';
import { configFor, lifeStreak } from '@/lib/stelli-streaks';
import { lifeAdditionOpen, lifeChangeMode } from '@/lib/stelli-life-rollout';
import type { ManagedCard } from '@/lib/stelli-life-service';
import LifeCardConfig, { type Configure } from './LifeCardConfig';
import LifeActivity from './LifeActivity';

function recordFor(card: ManagedCard, day: string, current: LifeConfig) {
  return card.logs.find((item) => item.period === lifePeriod(current.cadence, day));
}
function entryConfig(card: ManagedCard, entry: LifeEntry | undefined, day: string) {
  return (entry && card.versions.find((item) => item.revision === entry.data.configRevision)?.config) ??
    configFor(card.versions, day);
}

function WeightHistory({ card, config }: { card: ManagedCard; config: LifeConfig }) {
  const points = card.logs.filter((entry) => entry.status !== 'draft' && typeof entry.data.values.kg === 'number')
    .map((entry) => ({ day: entry.data.actualOn, kg: Number(entry.data.values.kg) }));
  const baseline = config.baselineWeight;
  const latest = points[0]?.kg;
  const previous = points[1]?.kg;
  const change = (latest: number, prior: number) => (latest - prior > 0 ? '+' : '') + Number((latest - prior).toFixed(2)) + ' kg';
  if (!points.length) return baseline ? <p className="fine-print">Baseline {baseline} kg</p> : null;
  const plotted = points.slice(0, 8).reverse();
  const min = Math.min(...plotted.map((point) => point.kg));
  const max = Math.max(...plotted.map((point) => point.kg));
  return <details>
    <summary>Weight trend</summary>
    <p>Baseline {baseline ?? '—'} kg · Latest {Number(latest.toFixed(2))} kg</p>
    {baseline !== undefined && <p>Change since baseline {change(latest, baseline)}</p>}
    {previous !== undefined && <p>Change since previous check {change(latest, previous)}</p>}
    <div className="life-trend" role="list" aria-label="Recent weight measurements">
      {plotted.map((point) => <div role="listitem" key={point.day}>
        <small>{point.day} · {Number(point.kg.toFixed(2))} kg</small>
        <progress max={1} value={max === min ? 1 : 0.12 + 0.88 * (point.kg - min) / (max - min)}
          aria-label={'Relative weight trend for ' + point.day} />
      </div>)}
    </div>
  </details>;
}

function reviewLabel(entry: LifeEntry) {
  if (entry.status === 'draft') return 'In progress';
  return entry.data.achieved ? 'Completed' : 'Not achieved';
}
export default function StelliLife({ state, date, now, onBaseline, act }: {
  state: any; date: string; now: Date; onBaseline: () => void; act: (body: any) => Promise<any>;
}) {
  const life = state.life;
  const cards = life.cards as ManagedCard[];
  const [configuring, setConfiguring] = useState<Configure | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [logging, setLogging] = useState<{ card: string; day: string; period?: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const today = state.today as string;
  const zone = state.timezone as string;
  const mode = lifeChangeMode(now);
  const needsReason = mode === 'justification';
  const canAdd = lifeAdditionOpen(now, zone, life.hasHistory);
  const canEdit = mode !== 'previous' || iBlockWindowOpen(now, zone);
  const canResume = mode === 'open' || iBlockWindowOpen(now, zone);
  const active = cards.filter((card) => !card.archived && (!card.ends || card.ends >= today));
  const archived = cards.filter((card) => card.archived || (card.ends && card.ends < today));
  const week = weekStart(date);
  const dayOfWeek = localClock(now, zone).weekday;
  const nextChange = addDays(weekStart(today), dayOfWeek !== 0 || localClock(now, zone).minutes >= 15 * 60 ? 7 : 0);
  const selected = logging && cards.find((card) => card.id === logging.card);
  const selectedEntry = selected && logging ? selected.logs.find((entry) => entry.period === logging.period) : undefined;
  const selectedConfig = selected && logging ? entryConfig(selected, selectedEntry, logging.day) : undefined;
  function canLog(card: ManagedCard, day: string, config: LifeConfig, entry?: LifeEntry) {
    return !card.archived && day >= card.start && (!card.ends || day <= card.ends || Boolean(entry)) &&
      !card.pauses.some((pause) => day >= pause.start && (!pause.end || day < pause.end)) &&
      (lifeScheduled(config, day) || trackerFor(card.life_type) === 'intake' ||
        card.life_type === 'iNap') &&
      lifeOpen(config, day, now, {
        dailyDays: life.policy?.dailyDays,
        periodMinutes: entry ? life.policy?.periodMinutes : 0,
      });
  }
  const guides = selected ? state.resources.filter((resource: any) =>
    !resource.archived && resource.life_cards?.includes(selected.life_type) && (resource.document_url || resource.video_url))
    .map((resource: any) => ({ id: resource.id, title: resource.title, url: resource.document_url || resource.video_url })) : [];
  function openConfig(type: string, card?: ManagedCard) {
    const version = card?.versions[0];
    setConfiguring({ type, id: card?.id, config: version?.config, revision: version?.revision, request: crypto.randomUUID() });
  }
  async function change(card: ManagedCard, action: string, extra = {}) {
    setBusy(card.id); setError('');
    try {
      await act({ action, id: card.id, ...extra });
      if (action === 'lifeRemove') setRemoving(null);
    } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  }
  function showCard(card: ManagedCard) {
    const current = configFor(card.versions, date) ?? card.versions.at(-1)?.config;
    const live = configFor(card.versions, today) ?? current;
    if (!current || !live) return null;
    const version = card.versions[0];
    const period = lifePeriod(current.cadence, date);
    const entry = recordFor(card, date, current);
    const day = entry?.data.actualOn ||
      (period === lifePeriod(current.cadence, today) ? today : date);
    const streak = current.cadence === 'daily' ? lifeStreak(card.logs, card.versions, today, card.pauses) : null;
    return <section key={card.id} className="panel life-commitment">
      <div className="section-heading">
        <div>
          <small className="eyebrow">{card.life_type === 'custom' ? 'Custom' : card.life_type} · {current.category} · {current.cadence}</small>
          <h3>{current.title}</h3>
        </div>
        {card.paused && <span className="badge draft">Paused</span>}
      </div>
      <p>{current.success}</p>
      {card.start > today && <p className="fine-print">Starts {card.start}</p>}
      {current.stack && <p className="fine-print">Stack with {current.stack}</p>}
      {card.ends && card.ends >= today && <p className="fine-print">Scheduled removal after {card.ends}</p>}
      {version.day > today && <p className="fine-print">Configuration effective {version.day}</p>}
      {current.cadence === 'daily' ? <div className="life-week">
        {weekdays.map((name, index) => {
          const occurrence = addDays(week, index);
          const cfg = configFor(card.versions, occurrence);
          const log = card.logs.find((row) => row.period === occurrence);
          const activeDay = Boolean(cfg?.cadence === 'daily' && occurrence >= card.start &&
            (!card.ends || occurrence <= card.ends) && lifeScheduled(cfg, occurrence));
          const editable = Boolean(cfg && canLog(card, occurrence, cfg, log));
          const wasPaused = card.pauses.some((pause) => occurrence >= pause.start && (!pause.end || occurrence < pause.end));
          const status = log ? reviewLabel(log) : wasPaused
            ? 'Paused' : !activeDay ? 'Unscheduled' : occurrence > today ? 'Future' : editable ? 'Incomplete' : 'Missed';
          return <button key={occurrence} type="button" className={'life-day ' + (log?.data.achieved ? 'life-day-complete' : '')}
            disabled={!editable && !log} onClick={() => setLogging({ card: card.id, day: occurrence, period: occurrence })}>
            <strong>{name.slice(0, 3)} {occurrence.slice(-2)}</strong><small>{status}</small>
          </button>;
        })}
      </div> : <div className="life-period">
        <p><strong>{period}</strong> · Due {lifeDeadline(current, date)} at {current.time} · {current.zone}</p>
        <p>{entry ? reviewLabel(entry) + ' · ' + entry.data.summary + ' · Recorded for ' + entry.data.actualOn :
          card.paused ? 'Paused' : day > today || day < card.start ? 'Future' :
            canLog(card, day, current) ? 'Incomplete' : 'Missed'}</p>
        <button className="button secondary" type="button" disabled={!entry && !canLog(card, day, current)}
          onClick={() => setLogging({ card: card.id, day, period })}>{entry ? 'Open activity' : 'Log activity'}</button>
      </div>}
      {streak && <p className="fine-print">
        {current.days.length === 7 && !current.optional ? 'Current streak' : 'Consecutive scheduled completions'} {streak.current} · Longest {streak.longest}
        {current.days.length === 7 && !current.optional && ' · Next milestone in ' + streak.next + ' days'}
      </p>}
      {trackerFor(card.life_type) === 'weight' && <WeightHistory card={card} config={current} />}
      {card.logs.length > 0 && <details>
        <summary>Activity history</summary>
        <ul>{card.logs.map((log) => <li key={log.id}>
          <button className="text-button" type="button" onClick={() => setLogging({
            card: card.id, day: log.data.actualOn, period: log.period,
          })}>{log.period} · {log.data.summary}</button>
        </li>)}</ul>
      </details>}
      {!card.archived && (!card.ends || card.ends >= today) && <div className="inline-actions spaced">
        {!card.paused && <button className="text-button" type="button" onClick={() => openConfig(card.life_type, card)}>
          {needsReason ? 'Unlock and edit' : 'Configure'}
        </button>}
        <button className="text-button" type="button" disabled={Boolean(busy) || (!canResume && card.paused)}
          onClick={() => change(card, 'lifePause', { resume: card.paused })}>{card.paused ? 'Resume' : 'Pause'}</button>
        <button className="text-button" type="button" disabled={Boolean(busy) || !canEdit}
          onClick={() => needsReason ? setRemoving(card.id) : change(card, 'lifeRemove', { cancel: Boolean(card.ends) })}>
          {card.ends ? 'Cancel removal' : 'Remove card'}
        </button>
      </div>}
      {removing === card.id && !card.archived && <form className="panel spaced" onSubmit={(event) => {
        event.preventDefault();
        const reason = String(new FormData(event.currentTarget).get('reason') || '');
        if (!reason.trim()) {
          setError('Enter a reason for changing this locked card.');
          return;
        }
        void change(card, 'lifeRemove', { cancel: Boolean(card.ends), reason });
      }}>
        <label>{card.ends ? 'Reason for canceling removal' : 'Reason for removing this card'}
          <textarea name="reason" required rows={3} maxLength={500} autoFocus />
        </label>
        <div className="inline-actions">
          <button className="button primary" disabled={Boolean(busy)}>{card.ends ? 'Confirm cancellation' : 'Remove card'}</button>
          <button className="text-button" type="button" onClick={() => setRemoving(null)}>Keep card as is</button>
        </div>
      </form>}
    </section>;
  }
  return <>
    <div className="section-heading life-entry-heading">
      <div>
        <h2>Your StelliCards</h2>
        <p className="muted">{mode === 'open' ? 'Add, edit, or remove cards today, November 30, through midnight Taipei time.'
          : needsReason ? 'Add cards on Sundays from 1:00 to 3:00 PM (' + zone + '). Give a reason to unlock and edit or remove a card.'
            : 'Changes open Sundays from 1:00 to 3:00 PM (' + zone + ').'}</p>
        {!canAdd && <p className="fine-print">Next time to add cards is {nextChange} at 1:00 PM.</p>}
      </div>
      <div className="inline-actions life-entry-actions">
        <button type="button" className="button secondary" aria-expanded={libraryOpen}
          aria-controls="stellilife-library" onClick={() => setLibraryOpen((open) => !open)}>
          <BookOpen size={16} />StelliCard Library<ChevronDown size={14} />
        </button>
        <button type="button" className="button primary" onClick={() => openConfig('custom')}>
          <Plus size={16} />Create Custom StelliCard
        </button>
      </div>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    <section id="stellilife-library" hidden={!libraryOpen} className="panel" aria-label="StelliCard Library">
      <div className="life-library">
        {LIFE_CATALOG.filter(([type]) => !life.overrides[type]?.retired).map(([type, category, cadence, , copy]) => (
          <button key={type} className="life-preset" type="button" onClick={() => openConfig(type)} aria-label={'Configure ' + type}>
            <strong>{type}</strong>
            <small>{life.overrides[type]?.category || category} · {cadence}</small>
            <small>{copy}</small>
            <Plus size={16} />
          </button>
        ))}
      </div>
    </section>
    {active.map(showCard)}
    {!active.length && !state.commitments.length && <p className="muted">Choose a library card or create your own commitment.</p>}
    {life.drafts.length > 0 && <section className="panel">
      <h3>Draft changes</h3>
      {life.drafts.map(({ draft_id, spec }: any) => <div className="inline-actions" key={draft_id}>
        <button type="button" className="text-button" onClick={() => setConfiguring(spec)}>{spec.config.title} · Open draft</button>
        <button type="button" className="text-button" onClick={() => act({ action: 'lifeDiscardDraft', draftId: draft_id })
          .catch((e) => setError(e.message))}>Discard</button>
      </div>)}
    </section>}
    {(archived.length > 0 || life.legacyArchive.length > 0) && <details className="panel">
      <summary>Archived commitments</summary>
      {archived.map(showCard)}
      {life.legacyArchive.map((card: { habit: string; logs: { day: string; status: string }[] }, index: number) => <details key={index}>
        <summary>{legacyLifeLabel(card.habit)}</summary>
        <ul>{card.logs.map((log) => <li key={log.day}>{log.day} · {log.status === 'confirmed' ? 'Completed' : log.status}</li>)}</ul>
      </details>)}
    </details>}
    {configuring && <LifeCardConfig key={configuring.request} selected={configuring} zone={zone}
      canSave={configuring.id ? canEdit : canAdd} needsReason={Boolean(configuring.id) && needsReason}
      override={life.overrides[configuring.type]} hasBaseline={life.baselines.length > 0} onBaseline={onBaseline}
      close={() => setConfiguring(null)} act={act} />}
    {logging && selected && selectedConfig && <LifeActivity key={selected.id + ':' + logging.day} type={selected.life_type}
      card={selected.id} day={logging.day} config={selectedConfig} entry={selectedEntry} guides={guides}
      editable={canLog(selected, logging.day, selectedConfig, selectedEntry)} now={now} close={() => setLogging(null)} act={act} />}
  </>;
}

export function StreakCelebration({ state, act }: { state: any; act: (body: any) => Promise<any> }) {
  const next = state.life?.milestones[0];
  const [seen, setSeen] = useState<string[]>([]);
  const [error, setError] = useState('');
  const key = next && next.card_id + ':' + next.day;
  if (!next || seen.includes(key)) return null;
  return <section className="panel life-celebration" aria-live="polite">
    <img src="/assets/mascot/UIUX_BlissFul_Stelli.png" alt="Stelli celebrating" width="92" height="60" />
    <div><h3>Seven days of commitment complete!</h3><p>Congratulations from Stelli.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <button className="button secondary" type="button" onClick={() => {
      act({ action: 'lifeCelebrate', card: next.card_id, day: next.day, subject: state.subject.id })
        .then(() => setSeen((old) => [...old, key])).catch((e) => setError(e.message));
    }}>Got it</button>
  </section>;
}
