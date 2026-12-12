'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { churchDate, weekStart } from '@/lib/domain';
import { appointmentTasks, monthSundays } from '@/lib/stell-appoint';

const cards = ['iRate', 'iPraise', 'iCare', 'iNote', 'iSpeak', 'iTithes'] as const;
type Row = { id: string; name: string; habit: string; submitted: number; progress: number; target: number };
type Board = { period: string; rows: Row[]; tithes: { member_id: string; decision: string | null }[] };
type Tasks = Record<string, string | null>;
type Member = { id: string; name: string; nickname?: string };

export function StelliCareBoard({ group }: { group: string }) {
  const [day, setDay] = useState(churchDate);
  const [board, setBoard] = useState<Board>();
  const [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    const params = new URLSearchParams({ view: 'careBoard', group, period: day });
    fetch('/api/stelli-check?' + params, { signal: abort.signal }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      if (!abort.signal.aborted) setBoard(result);
    }).catch((failure) => { if (!abort.signal.aborted) setError(failure.message); });
    return () => abort.abort();
  }, [group, day]);
  const rows = board?.period === weekStart(day) ? board.rows : undefined;
  const people = new Map(rows?.map(({ id, name }) => [id, name]));
  const status = new Map(rows?.map((row) => [row.id + ':' + row.habit, row]));
  const giving = new Map(board?.tithes.map((row) => [row.member_id, row.decision]));

  return <section className="panel">
    <h2>StelliCareBoard</h2>
    <label>Choose a date in the reporting week
      <input type="date" max={churchDate()} value={day} onChange={(event) => {
        if (!event.target.value) return;
        setError('');
        setDay(event.target.value);
      }} />
    </label>
    {error && <p role="alert" className="error">{error}</p>}
    {!rows && !error && <p role="status">Loading weekly progress…</p>}
    {rows && !people.size && <p>No active members in this Care Group.</p>}
    {people.size > 0 && <div className="table-wrap"><table>
      <thead><tr><th scope="col">Member</th>{cards.map((card) => <th scope="col" key={card}>{card}</th>)}</tr></thead>
      <tbody>{[...people].map(([id, name]) => <tr key={id}>
        <th scope="row">{name}</th>
        {cards.map((card) => {
          if (card === 'iTithes') return <td key={card}>{giving.has(id) ? <>
            Submitted<small>{giving.get(id) === 'confirmed' ? 'Group Auditor verified' :
              giving.get(id) === 'flagged' ? 'Correction requested' : 'Awaiting Group Auditor'}</small>
          </> : 'Awaiting submission'}</td>;
          const row = status.get(id + ':' + card);
          return <td key={card}>{row?.submitted ? <>
            Submitted<small>{row.progress}/{row.target} {card === 'iRate' ? 'reviewed' : 'verified'}</small>
          </> : 'Awaiting submission'}</td>;
        })}
      </tr>)}</tbody>
    </table></div>}
  </section>;
}

export function StellAppoint({ group, editable, members, appointments, onSave }: {
  group: string; editable: boolean; members: Member[]; appointments: [string, Tasks][]; onSave: () => void;
}) {
  const [month, setMonth] = useState(() => churchDate().slice(0, 7));
  const saved = new Map(appointments);
  return <section className="panel">
    <h2>StellAppoint</h2>
    <label>Schedule month <input type="month" value={month} onChange={(event) => {
      if (event.target.value) setMonth(event.target.value);
    }} /></label>
    {monthSundays(month).map((day) => <SundayAssignments key={day} day={day} tasks={saved.get(day) ?? {}}
      group={group} editable={editable} members={members} onSave={onSave} />)}
  </section>;
}

function SundayAssignments({ day, tasks, group, editable, members, onSave }: {
  day: string; tasks: Tasks; group: string; editable: boolean; members: Member[]; onSave: () => void;
}) {
  const [draft, setDraft] = useState(tasks);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const values = Object.fromEntries(appointmentTasks.map(([id]) => [id, draft[id] === null ? null : draft[id] || '']));
      const response = await fetch('/api/ministry', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ module: 'care', action: 'appoint', group, day, tasks: values }),
      });
      if (!response.ok) throw Error((await response.json()).error);
      setNotice('Assignments saved.');
      onSave();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <details className="ministry-entry">
    <summary>{new Intl.DateTimeFormat('en', { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'))}</summary>
    {editable ? <form onSubmit={save}>
      <fieldset disabled={busy}>
        {appointmentTasks.map(([id, label]) => <div key={id}>
          <label className="check-card"><input type="checkbox" checked={draft[id] !== null}
            onChange={(event) => setDraft({ ...draft, [id]: event.target.checked ? '' : null })} /> {label}</label>
          {draft[id] !== null && <select aria-label={'Assign ' + label} value={draft[id] || ''}
            onChange={(event) => setDraft({ ...draft, [id]: event.target.value })}>
            <option value="">Unassigned</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.nickname || member.name}</option>)}
          </select>}
        </div>)}
        <button className="button secondary">Save assignments</button>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </form> : <dl>{appointmentTasks.map(([id, label]) => {
      if (tasks[id] === null) return null;
      const member = members.find((person) => person.id === tasks[id]);
      return <div key={id}><dt>{label}</dt><dd>{member?.nickname || member?.name || 'Unassigned'}</dd></div>;
    })}</dl>}
  </details>;
}
