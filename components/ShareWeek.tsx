'use client';
import { useState } from 'react';
import { weekStart } from '@/lib/domain';
import { addDays } from '@/lib/cards';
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
export function ShareWeek({
  onDirty,
  record,
  date,
  today,
  subject,
  act,
}: {
  onDirty: (value:boolean)=>void;
  record: any;
  date: string;
  today: string;
  subject: string;
  act: (b: any) => Promise<any>;
}) {
  const d = record?.data || {};
  const [hours, setHours] = useState(d.hours || ''),
    [minutes, setMinutes] = useState(d.minutes || ''),
    [attempted, setAttempted] = useState(d.attempted || ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const start = weekStart(date),
    locked = start !== weekStart(today);
  return (
    <form
      onChange={()=>onDirty(true)}
      onClick={e=>{if((e.target as HTMLElement).closest('button[type="button"]'))onDirty(true)}}
      onSubmit={async (e) => {
        e.preventDefault();
        const draft =
          ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value === 'draft';
        const rows = JSON.parse(
          String(new FormData(e.currentTarget).get('sharingAttempts') || '[]'),
        );
        setBusy(true);
        setError('');
        try {
          await act({
            action: 'shareWeek',
            date,
            subject,
            version: record?.version,
            draft,
            data: { hours, minutes, attempted, sharingAttempts: rows },
          });
          onDirty(false);
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>Section 1 · Weekly sharing</h3>
      <p>
        {start} – {addDays(start, 6)} ·{' '}
        {record?.submitted ? 'Submitted' : record ? 'Draft' : 'Not started'}
      </p>
      <fieldset className="card-form-fields" disabled={locked || busy}>
        <section className="card-phase">
          <aside>iBlock 1</aside>
          <div>
            <label>
              Hours planned for sharing this week
              <input
                type="number"
                min="0.01"
                step="0.01"
                max="168"
                placeholder="e.g. 1.5"
                required
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            </label>
          </div>
        </section>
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
