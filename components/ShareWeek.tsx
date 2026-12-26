'use client';
import { useState } from 'react';
import { shareMonth, canEditWeek, type WeekRecord } from '@/lib/ishare';
import './share-month.css';

import { withinBudget } from '@/lib/ishare';
import SharingAttempts from './SharingAttempts';

export function Timing({
  plan,
  minutes,
  done,
}: {
  plan: unknown;
  minutes: unknown;
  done: boolean;
}) {
  const within = withinBudget(plan, minutes, done);
  return <p role="status">Within planned time · {within === null ? '—' : within ? 'Yes' : 'No'}</p>;
}

type Props = {
  date: string;
  today: string;
  subject: string;
  act: (b: any) => Promise<any>;
  onDirty: (dirty: boolean) => void;
};
function monthName(date: string, short = false) {
  return new Date(date + 'T12:00:00Z').toLocaleDateString(
    'en-US',
    short
      ? { month: 'short', timeZone: 'UTC' }
      : { month: 'long', year: 'numeric', timeZone: 'UTC' },
  );
}
export function ShareWeek({
  records,
  goal,
  ...props
}: Props & { records: WeekRecord[]; goal: string | null }) {
  const { date, today, act, subject, onDirty } = props;
  const m = shareMonth(date, today, records);
  const [open, setOpen] = useState(m.weeks.find((w) => w.current)?.start || '');
  const [dirty, mark] = useState(false),
    [saving, setSaving] = useState(false),
    [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [hours, setHours] = useState(goal || '');
  const locked = date.slice(0, 7) !== today.slice(0, 7);
  const updateDirty = (v: boolean) => {
    mark(v);
    onDirty(v);
  };
  return (
    <section className="share-month">
      <h3>Section 1 · Sharing attempts</h3>
      <form
        className="share-goal"
        onSubmit={async (e) => {
          e.preventDefault();
          setErr('');
          setSaving(true);
          try {
            await act({ action: 'shareGoal', date: today, subject, hours });
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setSaving(false);
          }
        }}
      >
        <label>
          iBlock 1 · Hours per week
          <input
            type="number"
            step="0.01"
            min="0.01"
            max="168"
            placeholder="1.5"
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            disabled={locked || saving}
            required
          />
        </label>
        {!locked && (
          <button disabled={saving || hours === goal || loading} className="button secondary">
            {saving ? 'Saving…' : 'Save commitment'}
          </button>
        )}
      </form>
      {err && (
        <p role="alert" className="error">
          {err}
        </p>
      )}
      {!locked && <small>Applies to unsubmitted weeks and carries forward each month.</small>}
      <h4>{monthName(date)}</h4>
      <div className="share-stats">
        {[
          ['Attempts', m.count],
          ['Seeds planted', m.seeds],
          ['Fruits borne', m.fruit],
          ['Time spent', Math.floor(m.minutes / 60) + 'h ' + (m.minutes % 60) + 'm'],
          ['Weeks active', m.active + '/' + m.elapsed],
        ].map(([k, v]) => (
          <span key={k}>
            <strong>{v}</strong>
            {k}
          </span>
        ))}
      </div>
      <p className="muted">
        Totals include submitted weeks. A week counts as active with at least one attempt.
      </p>
      <div className="share-line share-head">
        <span>Week</span>
        <span>Attempts</span>
        <span>Spent / Plan (min)</span>
        <span>Status</span>
      </div>
      {m.weeks.map(({ start, end, current, future, record }) => {
        const plan =
          (record?.submitted || locked ? record?.data.hours : goal) || record?.data.hours || '';
        const d = record?.data;
        const expanded = start === open;
        const status = future
          ? 'Upcoming'
          : record?.submitted
            ? d?.attempted === 'Yes'
              ? 'Completed'
              : 'No attempt'
            : record
              ? 'Draft'
              : current
                ? 'Current'
                : 'Not logged';
        return (
          <div key={start}>
            <button
              type="button"
              aria-expanded={expanded}
              disabled={future || loading}
              className="share-line share-trigger"
              data-current={current}
              onClick={() => {
                if (dirty && !confirm('Discard unsaved changes for this week?')) return;
                updateDirty(false);
                setOpen(expanded ? '' : start);
              }}
            >
              <strong>
                {expanded ? '▾' : '▸'} {monthName(start, true)} {Number(start.slice(-2))}–
                {Number(end.slice(-2))}
              </strong>
              <span>{d?.sharingAttempts.length ?? '—'}</span>
              <span>
                {d?.minutes || (record?.submitted ? '0' : '—')} /{' '}
                {plan ? Math.round(Number(plan) * 60) : '—'}
              </span>
              <span>{status}</span>
            </button>
            {expanded && (
              <WeekEditor
                {...props}
                onDirty={updateDirty}
                date={start}
                record={record}
                hours={plan}
                pending={setLoading}
                blocked={saving || (!record?.submitted && hours !== (goal || ''))}
              />
            )}
          </div>
        );
      })}
    </section>
  );
}
function WeekEditor({
  onDirty,
  record,
  date,
  today,
  subject,
  act,
  hours,
  pending,
  blocked,
}: Props & {
  record?: WeekRecord;
  hours: string;
  pending: (value: boolean) => void;
  blocked: boolean;
}) {
  const d = record?.data || ({} as Partial<WeekRecord['data']>);
  const [minutes, setMinutes] = useState(d.minutes || ''),
    [attempted, setAttempted] = useState(d.attempted || ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const locked = !canEditWeek(date, today);
  return (
    <form
      onChange={() => onDirty(true)}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button[type="button"]')) onDirty(true);
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        const draft =
          ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value === 'draft';
        const rows = JSON.parse(
          String(new FormData(e.currentTarget).get('sharingAttempts') || '[]'),
        );
        if (blocked || (!hours && !draft)) {
          setError('Save your weekly commitment above first.');
          return;
        }
        const journal = String(new FormData(e.currentTarget).get('journal') || '');
        pending(true);
        setBusy(true);
        setError('');
        try {
          await act({
            action: 'shareWeek',
            date,
            subject,
            version: record?.version,
            draft,
            data: { journal, hours, minutes, attempted, sharingAttempts: rows },
          });
          onDirty(false);
        } catch (err) {
          setError((err as Error).message);
        } finally {
          pending(false);
          setBusy(false);
        }
      }}
    >
      <fieldset className="card-form-fields" disabled={locked || busy}>
        <section className="card-phase">
          <aside>iAct 1</aside>
          <div>
            <label>
              Did you attempt to share the Word?
              <select value={attempted} required onChange={(e) => setAttempted(e.target.value)}>
                <option value="">Choose Yes or No</option>
                <option>Yes</option>
                <option>No</option>
              </select>
            </label>
            {attempted === 'Yes' && <SharingAttempts data={d} />}
          </div>
        </section>
        <section className="card-phase">
          <aside>iLog 1</aside>
          <div>
            {attempted === 'Yes' ? (
              <>
                <label>
                  Total minutes spent sharing this week
                  <input
                    type="number"
                    min="1"
                    max="10080"
                    required
                    value={minutes}
                    onChange={(e) => setMinutes(e.target.value)}
                  />
                </label>
                <Timing plan={Number(hours) * 60} minutes={minutes} done />
              </>
            ) : (
              <p>
                {attempted === 'No'
                  ? 'No attempt this week. No time entry needed.'
                  : 'Choose Yes or No above.'}
              </p>
            )}
            <label>
              Journal (optional)
              <textarea name="journal" rows={2} maxLength={4000} defaultValue={d.journal} />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {!locked && (
              <div className="modal-actions">
                {!record?.submitted && (
                  <button className="button secondary" value="draft" formNoValidate>
                    Save weekly draft
                  </button>
                )}
                <button className="button primary">
                  {record?.submitted ? 'Update week' : 'Submit week'}
                </button>
              </div>
            )}
          </div>
        </section>
      </fieldset>
    </form>
  );
}
