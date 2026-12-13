'use client';

import { cardChangeOpen, cardEntryChangeOpen, cardEntryGrantOpen, cardLogOpen, commitmentOccurrence, type CardUpdateGrant } from '@/lib/card-update-policy';
import { useState } from 'react';
import { X } from 'lucide-react';

export default function PhysicalCard({
  commitment,
  existing,
  day,
  zone,
  grants,
  now,
  subject,
  act,
  onClose,
}: {
  commitment: { id: string; habit: string; water_target_ml: number; start_date: string; frequency: string; schedule?: { slots?: number[] } };
  existing?: { version: number; status: string; data: { intakeMl?: number; foodQuality?: string } };
  day: string;
  zone: string;
  grants: CardUpdateGrant[];
  now: Date;
  subject: string;
  act: (data: Record<string, unknown>) => Promise<unknown>;
  onClose: () => void;
}) {
  const drink = commitment.habit === 'iDrink';
  const canChange = cardChangeOpen(grants, 'life', now, zone);
  const open = (commitmentOccurrence(commitment, day) ||
    cardEntryGrantOpen(grants, 'life', commitment.id, day, now, zone, commitment.frequency)) &&
    cardLogOpen(grants, 'life', commitment.id, day, now, zone,
      Boolean(existing && existing.status !== 'draft'), commitment.frequency);
  const intake = existing?.data.intakeMl ?? 0;
  const [goal, setGoal] = useState(String(commitment.water_target_ml));
  const [quality, setQuality] = useState(existing?.data.foodQuality ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(payload: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      await act({ habit: commitment.id, subject, ...payload });
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function log(data: Record<string, unknown>) {
    return save({ action: 'log', date: day, version: existing?.version, data });
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal standard-stellicard" role="dialog" aria-modal="true"
        aria-labelledby="physical-card-title" onClick={(event) => event.stopPropagation()}>
        <header className="modal-header">
          <div>
            <span className="eyebrow">Physical · {day}</span>
            <h2 id="physical-card-title">{commitment.habit}</h2>
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X /></button>
        </header>
        {drink ? (
          <>
            <form onSubmit={(event) => {
              event.preventDefault();
              void save({ action: 'saveWaterGoal', target: Number(goal) });
            }}>
              <label>Daily water goal (mL)
                <input type="number" min={250} max={20000} step={1} value={goal} required disabled={busy || !canChange}
                  onChange={(event) => setGoal(event.target.value)} />
              </label>
              <button className="button secondary" disabled={busy || !canChange}>Save water goal</button>
            </form>
            <p role="status">{intake.toLocaleString()} / {commitment.water_target_ml.toLocaleString()} mL</p>
            <progress aria-label="Daily water intake" max={commitment.water_target_ml} value={intake} />
            {open && <div className="inline-actions">
              <button className="button secondary" disabled={busy || intake < 250}
                onClick={() => void log({ intakeMl: intake - 250 })}>Remove 250 mL</button>
              <button className="button primary" disabled={busy || intake > 19750}
                onClick={() => void log({ intakeMl: intake + 250 })}>Add 1 glass (250 mL)</button>
            </div>}
          </>
        ) : (
          <form onSubmit={(event) => {
            event.preventDefault();
            void log({ foodQuality: quality });
          }}>
            <label>How healthy was your food today?
              <select value={quality} required disabled={!open || busy}
                onChange={(event) => setQuality(event.target.value)}>
                <option value="">Choose an answer</option>
                <option>Healthy</option><option>Somewhat healthy</option><option>Unhealthy</option>
              </select>
            </label>
            {open && <button className="button primary" disabled={busy}>Save nutrition log</button>}
          </form>
        )}
        {existing && <button type="button" className="text-button" disabled={busy ||
          !cardEntryChangeOpen(grants, 'life', commitment.id, day, now, zone, 'daily')}
          onClick={() => {
            if (window.confirm('Remove this card entry?'))
              void save({ action: 'removeCardEntry', date: day, version: existing.version });
          }}>Remove card entry</button>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </div>
  );
}
