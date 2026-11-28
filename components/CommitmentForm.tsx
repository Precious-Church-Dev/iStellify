'use client';
import { useState } from 'react';
export default function CommitmentForm({
  subject,
  act,
}: {
  subject: string;
  act: (b: any) => Promise<any>;
}) {
  const [frequency, setFrequency] = useState('daily'),
    [custom, setCustom] = useState(false),
    [slots, setSlots] = useState<number[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const labels =
    frequency === 'daily'
      ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      : frequency === 'weekly'
        ? ['Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5']
        : ['Month 1', 'Month 2', 'Month 3'];
  return (
    <form
      className="inline-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        if (custom && !slots.length) {
          setError('Choose at least one scheduled period.');
          return;
        }
        setBusy(true);
        try {
          await act({
            action: 'commitment',
            subject,
            ...Object.fromEntries(new FormData(e.currentTarget)),
            frequency,
            schedule: custom ? { slots } : {},
          });
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Habit name
        <input name="name" required maxLength={100} placeholder="For example, a morning walk" />
      </label>
      <label>
        Frequency
        <select
          value={frequency}
          onChange={(e) => {
            setFrequency(e.target.value);
            setSlots([]);
          }}
        >
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>
      </label>
      <label>
        iBlock B · Scheduled start time
        <input type="time" name="time" required />
      </label>
      <label>
        iBlock A · Planned minutes
        <input name="duration" type="number" min={1} max={1440} defaultValue={15} required />
      </label>
      <label className="wide">
        Plan of action
        <input name="plan" maxLength={2000} placeholder="How will you make time for this?" />
      </label>
      <label className="check-card wide">
        <input type="checkbox" checked={custom} onChange={(e) => setCustom(e.target.checked)} />
        Choose a custom schedule
      </label>
      {custom && (
        <fieldset className="wide">
          <legend>
            {frequency === 'daily'
              ? 'Active weekdays'
              : frequency === 'weekly'
                ? 'Active weeks of the month'
                : 'Active months of the quarter'}
          </legend>
          <div className="inline-actions">
            {labels.map((label, i) => (
              <button
                className={'yes-no ' + (slots.includes(i) ? 'yes' : '')}
                key={label}
                type="button"
                aria-pressed={slots.includes(i)}
                onClick={() =>
                  setSlots((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]))
                }
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {error && (
        <p className="error wide" role="alert">
          {error}
        </p>
      )}
      <button className="button primary" disabled={busy}>
        {busy ? 'Creating…' : 'Create habit'}
      </button>
    </form>
  );
}
