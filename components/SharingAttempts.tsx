'use client';

import { useState } from 'react';

type Attempt = {
  sharee: string;
  age: string;
  gender: string;
  type: string;
  strategy: string;
  concern: string;
  outcome: string;
};
const blank: Attempt = {
  sharee: '',
  age: '',
  gender: '',
  type: '',
  strategy: '',
  concern: '',
  outcome: '',
};

export default function SharingAttempts({ data }: { data: Record<string, any> }) {
  const [attempts, setAttempts] = useState<{ id: number; details: Attempt }[]>(() => {
    const existing = Array.isArray(data.sharingAttempts)
      ? data.sharingAttempts
      : data.sharee
        ? [
            {
              sharee: data.sharee,
              age: data.shareeAge ?? '',
              gender: data.shareeGender ?? '',
              type: data.attemptType ?? '',
              strategy: data.strategy ?? '',
              concern: data.concern ?? data.results ?? '',
              outcome: data.outcome ?? (data.bear ? 'Bear' : data.seeded ? 'Seeded' : ''),
            },
          ]
        : [];
    return existing.map((details, id) => ({ id, details }));
  });
  const [initialCount] = useState(attempts.length);
  const [nextId, setNextId] = useState(attempts.length);
  const update = (id: number, field: keyof Attempt, value: string) =>
    setAttempts((rows) =>
      rows.map((row) =>
        row.id === id ? { ...row, details: { ...row.details, [field]: value } } : row,
      ),
    );

  return (
    <>
      <p>
        Optional. Log each attempt to share the Word of God. Use an alias when a full name is
        unnecessary.
      </p>
      {!attempts.length && <p>No attempts this month? Continue to iAct 2 and iLog.</p>}
      <p role="status">
        {attempts.length} sharing {attempts.length === 1 ? 'attempt' : 'attempts'}
      </p>
      <input
        name="sharingAttempts"
        type="hidden"
        value={JSON.stringify(attempts.map((row) => row.details))}
      />
      {attempts.map(({ id, details }, index) => (
        <details
          key={id}
          open={id >= initialCount}
          onInvalidCapture={(e) => {
            e.currentTarget.open = true;
          }}
        >
          <summary style={{ cursor: 'pointer', padding: '12px 0' }}>
            <strong>
              Attempt {index + 1} · {details.sharee || 'New attempt'}
            </strong>{' '}
            — View / Edit
          </summary>
          <div className="form-grid">
            <label>
              Name or alias{' '}
              <input
                value={details.sharee}
                maxLength={150}
                required
                onChange={(event) => update(id, 'sharee', event.target.value)}
              />
            </label>
            <label>
              Age{' '}
              <input
                type="number"
                value={details.age}
                min={0}
                max={130}
                step={1}
                required
                onChange={(event) => update(id, 'age', event.target.value)}
              />
            </label>
            <label>
              Gender{' '}
              <input
                value={details.gender}
                maxLength={100}
                required
                onChange={(event) => update(id, 'gender', event.target.value)}
              />
            </label>
            <label>
              Sharing attempt type{' '}
              <select
                value={details.type}
                required
                onChange={(event) => update(id, 'type', event.target.value)}
              >
                <option value="">Choose type</option>
                <option>Online</option>
                <option>In-Person</option>
              </select>
            </label>
            <label>
              Outcome{' '}
              <select
                value={details.outcome}
                required
                onChange={(event) => update(id, 'outcome', event.target.value)}
              >
                <option value="">Choose outcome</option>
                <option>Seeded</option>
                <option>Bear</option>
              </select>
            </label>
          </div>
          <label>
            Sharing strategy{' '}
            <textarea
              value={details.strategy}
              maxLength={4000}
              required
              onChange={(event) => update(id, 'strategy', event.target.value)}
            />
          </label>
          <label>
            Specific question or concern{' '}
            <textarea
              value={details.concern}
              maxLength={4000}
              onChange={(event) => update(id, 'concern', event.target.value)}
            />
          </label>
          <button
            type="button"
            className="text-button"
            onClick={() => setAttempts((rows) => rows.filter((row) => row.id !== id))}
          >
            Remove attempt {index + 1}
          </button>
        </details>
      ))}
      <button
        type="button"
        className="button secondary"
        disabled={attempts.length >= 50}
        onClick={() => {
          setAttempts((rows) => [...rows, { id: nextId, details: { ...blank } }]);
          setNextId(nextId + 1);
        }}
      >
        Add sharing attempt
      </button>
      <p className="muted">Save a draft or submit iShare to keep your changes.</p>
    </>
  );
}
