'use client';
import { cardEntryChangeOpen, cardEntryGrantOpen, cardLogOpen, commitmentOccurrence } from '@/lib/card-update-policy';
import { cardAttachmentIds } from '@/lib/card-attachments';
import StelliLightSchedule from './StelliLightSchedule';
import { useEffect, useState } from 'react';
import { X, ChevronLeft, ChevronRight, LockKeyhole, Download, Bell } from 'lucide-react';
import {
  READ_TYPES,
  PRAYER_TYPES,
  addDays,
  cardPeriod,
  fragments,
  hasTemporaryLightAccess,
} from '@/lib/cards';
import { weekStart } from '@/lib/domain';
import IBlockPanel from './IBlockPanel';
import CardAttachment from './CardAttachment';
import { acceptsAttachment } from '@/lib/upload-destinations';
import {
  cardIBlock,
  completionInIBlock,
  displayBlockTime,
  displayIBlock,
  logIBlock,
  readIBlock,
  wasOnTime,
} from '@/lib/card-blocks';

async function loadHistory(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { signal });
  const body = await response.json();
  if (!response.ok) throw Error(body.error);
  return body.logs as any[];
}

export default function WeeklyCard({
  habit,
  title,
  date,
  state,
  act,
  onClose,
  onSaved,
}: {
  habit: string;
  title?: string;
  date: string;
  state: any;
  act: (b: any) => Promise<any>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const commitment = state.commitments.find((c: any) => c.id === habit);
  const frequency = commitment?.frequency || 'daily';
  const [week, setWeek] = useState(frequency === 'monthly' ? date : weekStart(date)),
    [history, setHistory] = useState<{ url: string; logs: any[] }>(),
    [focusedDate, setSelected] = useState(date),
    [drafts, setDrafts] = useState<Record<string, any>>({}),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [clock, setClock] = useState(new Date());
  const [unlock, setUnlock] = useState(false),
    [reason, setReason] = useState('');
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  const days =
    frequency === 'monthly'
      ? Array.from({ length: 3 }, (_, i) => {
          const d = new Date(week + 'T12:00:00Z');
          d.setUTCMonth(Math.floor(d.getUTCMonth() / 3) * 3 + i, 1);
          return d.toISOString().slice(0, 10);
        })
      : frequency === 'weekly'
        ? (() => {
            const first = week.slice(0, 7) + '-01',
              last = new Date(week + 'T12:00:00Z');
            last.setUTCMonth(last.getUTCMonth() + 1, 0);
            const list = [];
            for (
              let d = weekStart(first);
              d <= last.toISOString().slice(0, 10);
              d = addDays(d, 7)
            )
              list.push(d);
            return list;
          })()
        : Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const keyFor = (day: string) => cardPeriod(habit, day, frequency);
  const selected = days.some((day) => keyFor(day) === keyFor(focusedDate)) ? focusedDate : days[0];
  const historyUrl = '/api/app?' + new URLSearchParams({
    subject: state.subject.id, cardHistory: habit, date: days[0], through: days[days.length - 1],
  });
  const loaded = history?.url === historyUrl;
  const logs = loaded ? history.logs : [];
  useEffect(() => {
    const controller = new AbortController();
    loadHistory(historyUrl, controller.signal)
      .then((logs) => setHistory({ url: historyUrl, logs }))
      .catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [historyUrl]);
  function shift(direction: number) {
    if (busy || uploading) return;
    if (frequency === 'daily') setWeek(addDays(week, direction * 7));
    else {
      const d = new Date(week + 'T12:00:00Z');
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() + direction * (frequency === 'monthly' ? 3 : 1));
      setWeek(d.toISOString().slice(0, 10));
    }
    setDrafts({});
    setError('');
  }
  const labels = habit === 'iRead' ? READ_TYPES : habit === 'iPray' ? PRAYER_TYPES : ['iAct Done'];
  const existing = (day: string) =>
    logs.find((l: any) => l.habit === habit && l.period === keyFor(day));
  const values = (day: string) => drafts[day] || existing(day)?.data || {};
  const blockFor = (day: string) => {
    const saved = existing(day);
    return (
      (saved?.status !== 'draft' ? logIBlock(saved?.data) : null) ??
      cardIBlock(state.iBlocks || [], habit, day, commitment) ??
      cardIBlock(state.iBlocks || [], habit, state.today, commitment)
    );
  };
  const grace = (day: string) =>
    state.unlocks?.find(
      (r: any) =>
        r.member_id === state.subject.id &&
        r.habit === habit &&
        r.period === keyFor(day) &&
        r.status === 'approved' &&
        Date.parse(r.expires_at) > clock.getTime(),
    );
  const open = (day: string) =>
    loaded && (Boolean(grace(day)) ||
    ((!commitment || commitmentOccurrence(commitment, day) ||
      cardEntryGrantOpen(state.cardGrants, 'life', habit, day, clock, state.timezone, frequency)) &&
      cardLogOpen(state.cardGrants, commitment ? 'life' : 'light', habit, day, clock,
        state.timezone, frequency)));
  const update = (day: string, k: string, v: any) => {
    setDrafts((d) => ({ ...d, [day]: { ...values(day), [k]: v } }));
    setSelected(day);
    setNotice('');
  };
  const checked = (day: string, label: string) => {
    const d = values(day);
    return habit === 'iRead'
      ? (d.activities || [d.type]).includes(label)
      : habit === 'iPray'
        ? d[
            (
              {
                'Morning Prayer': 'morning',
                'Adhoc Prayer': 'adhoc',
                'Night Prayer': 'evening',
              } as any
            )[label]
          ] === true
        : d.done === true;
  };
  const toggle = (day: string, label: string) => {
    const d = values(day);
    if (habit === 'iRead') {
      const a = Array.isArray(d.activities) ? d.activities : d.type ? [d.type] : [];
      update(
        day,
        'activities',
        a.includes(label) ? a.filter((x: string) => x !== label) : [...a, label],
      );
    } else
      update(
        day,
        habit === 'iPray'
          ? (
              {
                'Morning Prayer': 'morning',
                'Adhoc Prayer': 'adhoc',
                'Night Prayer': 'evening',
              } as any
            )[label]
          : 'done',
        !checked(day, label),
      );
  };
  async function submit(draft = false) {
    setBusy(true);
    setError('');
    try {
      const d = { ...values(selected) };
      if (habit === 'iRead') d.type = d.activities?.[0] || d.type;
      const block = blockFor(selected);
      if (!draft) {
        if (!fragments(habit, d)) throw Error('Select at least one completed iAct.');
        if (!block) throw Error('Save your iBlock schedule before submitting.');
        if (!readIBlock(d.duration, block.plannedTime)) throw Error('Enter actual minutes.');
        if (block.windowMinutes && completionInIBlock(block, d.actualCompletionTime) === undefined)
          throw Error('Enter the actual completion time.');
        if (!block.windowMinutes && typeof d.completedOnTime !== 'boolean')
          throw Error('Enter actual minutes and answer Yes or No for timing.');
      }
      if (block) {
        d.plannedTime = block.plannedTime;
        d.plannedDuration = block.duration;
        d.plannedWindowMinutes = block.windowMinutes ?? null;
      }
      await act({
        action: 'log',
        cardVersion: 2,
        habit,
        subject: state.subject.id,
        date: selected,
        version: existing(selected)?.version,
        data: d,
        draft,
      });
      setNotice(draft ? 'Draft saved.' : 'Submission saved. StelliFrag updated.');
      setDrafts({});
      setHistory({ url: historyUrl, logs: await loadHistory(historyUrl) });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const dayOnTime = (day: string) => {
    const block = blockFor(day);
    const data = values(day);
    return block?.windowMinutes ? completionInIBlock(block, data.actualCompletionTime) : wasOnTime(data);
  };
  const timingText = (onTime: boolean | undefined) => {
    return onTime === undefined ? '' : onTime ? 'Yes' : 'No';
  };
  function report() {
    if (!loaded) return;
    const rows = [
      ['StelliCard', 'Date', 'Status', ...labels, 'Actual minutes', 'On time'],
      ...days.map((day) => [
        title || habit,
        day,
        existing(day)?.status || (day < state.today ? 'No Submission / Absent' : 'Pending'),
        ...labels.map((l) => (checked(day, l) ? 1 : 0)),
        existing(day)?.data.duration ?? '',
        timingText(wasOnTime(existing(day)?.data || {})),
      ]),
    ];
    const csv = rows
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              (/^[=+@-]/.test(String(v)) ? "'" + String(v) : String(v)).replaceAll('"', '""') +
              '"',
          )
          .join(','),
      )
      .join('\r\n');
    const a = document.createElement('a');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.href = url;
    a.download = `${title || habit}_${week}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  const total = days.reduce((sum, day) => {
    const log = existing(day);
    return sum + (log?.frag_points ?? 0);
  }, 0);
  const active = values(selected),
    editable = open(selected);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="modal weekly-card-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="weekly-card-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-header">
          <div>
            <span className="eyebrow">{frequency.toUpperCase()} HABIT · STELLICARD</span>
            <h2 id="weekly-card-title">
              {title || habit}
              {commitment ? '' : 'Card'}
            </h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close card">
            <X />
          </button>
        </header>
        <StelliLightSchedule habit={habit} zone={state.timezone}
          temporaryUnlock={hasTemporaryLightAccess(habit, selected, clock, state.timezone)} />
        <div className="card-controls">
          <button className="icon-button" aria-label="Previous week" onClick={() => shift(-1)}>
            <ChevronLeft />
          </button>
          <strong>
            {days[0]} — {days[days.length - 1]}
          </strong>
          <button className="icon-button" aria-label="Next week" onClick={() => shift(1)}>
            <ChevronRight />
          </button>
          <button className="text-button" onClick={report} disabled={!loaded}>
            <Download size={15} />
            Report Generator
          </button>
        </div>
        <IBlockPanel habit={habit} state={state} clock={clock} act={act} commitment={commitment} />
        <div className="card-phase">
          <aside>
            <span>✦</span>iAct
          </aside>
          <div className="weekly-table-wrap">
            <p className="mobile-matrix-hint">Swipe sideways to view all periods.</p>
            <table className="weekly-matrix">
              <thead>
                <tr>
                  <th>Activity</th>
                  {days.map((day, i) => (
                    <th key={day}>
                      <button
                        className={keyFor(selected) === keyFor(day) ? 'day-selected' : ''}
                        onClick={() => setSelected(day)}
                      >
                        {frequency === 'monthly'
                          ? 'Month ' + (i + 1)
                          : frequency === 'weekly'
                            ? 'Week ' + (i + 1)
                            : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][i]}
                        <small>{day.slice(5)}</small>
                        {!open(day) && <LockKeyhole size={12} />}
                      </button>
                    </th>
                  ))}
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {labels.map((label) => (
                  <tr key={label}>
                    <th>{label}</th>
                    {days.map((day) => (
                      <td key={day}>
                        <button
                          type="button"
                          aria-label={`${label} ${day}`}
                          aria-pressed={checked(day, label)}
                          disabled={!open(day)}
                          className={'yes-no ' + (checked(day, label) ? 'yes' : '')}
                          onClick={() => toggle(day, label)}
                        >
                          {checked(day, label) ? 'Yes' : 'No'}
                        </button>
                      </td>
                    ))}
                    <td className="matrix-total">{days.filter((d) => checked(d, label)).length}</td>
                  </tr>
                ))}
                <tr>
                  <th>Submission status</th>
                  {days.map((day) => (
                    <td key={day}>
                      <small>
                        {!loaded ? 'Loading…' : existing(day)
                          ? existing(day).status === 'draft'
                            ? 'Draft'
                            : 'Submitted'
                          : keyFor(day) < keyFor(state.today)
                            ? 'No Submission / Absent'
                            : open(day)
                              ? 'Pending'
                              : 'Not open'}
                      </small>
                    </td>
                  ))}
                  <td>—</td>
                </tr>
                <tr>
                  <th>iAct Done</th>
                  {days.map((day) => (
                    <td key={day}>{fragments(habit, values(day)) > 0 ? '✓' : '—'}</td>
                  ))}
                  <td>{days.filter((d) => fragments(habit, values(d)) > 0).length}</td>
                </tr>
              </tbody>
            </table>
            <div className="fragment-banner">
              ✦ StelliFrag earned <strong>{total}</strong>
            </div>
          </div>
        </div>
        <div className="card-phase">
          <aside>
            <span>▤</span>iLog
          </aside>
          <div>
            <div className="weekly-table-wrap">
              <table className={'weekly-matrix' + (days.some((day) => blockFor(day)?.windowMinutes) ? ' has-time-range' : '')}>
                <tbody>
                  <tr>
                    <th>iBlock B · Completion timing</th>
                    {days.map((day) => {
                      const block = blockFor(day);
                      const plannedTime = block && displayBlockTime(block.plannedTime);
                      const result = dayOnTime(day);
                      return (
                        <td key={day}>
                          {block?.windowMinutes ? <>
                            <input aria-label={'Actual completion time ' + day} type="time"
                              value={values(day).actualCompletionTime || ''} disabled={!open(day)}
                              onChange={(e) => update(day, 'actualCompletionTime', e.target.value)} />
                            <small>{displayIBlock(block)}{result === undefined ? '' :
                              result ? ' · On time' : ' · Outside the window'}</small>
                          </> : <>
                            <select
                            aria-label={
                              plannedTime
                                ? 'Did you start at ' + plannedTime + ' on ' + day + '?'
                                : 'On time for ' + day
                            }
                            value={timingText(result)}
                            disabled={!open(day) || !block}
                            onChange={(e) =>
                              update(
                                day,
                                'completedOnTime',
                                e.target.value ? e.target.value === 'Yes' : undefined,
                              )
                            }
                          >
                            <option value="">—</option>
                            <option>Yes</option>
                            <option>No</option>
                          </select>
                            {plannedTime && <small>{plannedTime}</small>}
                          </>}
                        </td>
                      );
                    })}
                    <td>{days.filter((day) => dayOnTime(day) === true).length}</td>
                  </tr>
                  <tr>
                    <th>iBlock A · Actual minutes</th>
                    {days.map((day) => (
                      <td key={day}>
                        <input
                          aria-label={`Actual minutes ${day}`}
                          type="number"
                          min={1}
                          max={1440}
                          value={values(day).duration || ''}
                          disabled={!open(day)}
                          onChange={(e) => update(day, 'duration', e.target.value)}
                        />
                      </td>
                    ))}
                    <td>{days.reduce((n, d) => n + Number(values(d).duration || 0), 0)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            {acceptsAttachment(habit) && <label>
              Additional iAct actions · one per line
              <textarea
                rows={2}
                maxLength={1000}
                value={active.extraActions || ''}
                disabled={!editable}
                onChange={(e) => update(selected, 'extraActions', e.target.value)}
              />
            </label>}
            <label>
              {habit === 'iRead' ? 'Devotional Journal' : 'Journal'} · {selected} · private
              <textarea
                rows={3}
                maxLength={12000}
                value={active.notes || ''}
                disabled={!editable}
                onChange={(e) => update(selected, 'notes', e.target.value)}
              />
            </label>
            {acceptsAttachment(habit) && <CardAttachment
              habit={habit}
              subject={state.subject.id}
              disabled={!editable || busy}
              attachments={cardAttachmentIds(active)}
              onUploading={setUploading}
              onChange={(value) =>
                setDrafts((prior) => ({
                  ...prior,
                  [selected]: { ...values(selected), ...prior[selected], attachmentIds: value },
                }))
              }
            />}
            {existing(selected) && <button type="button" className="text-button"
              disabled={busy || uploading || !cardEntryChangeOpen(state.cardGrants, commitment ? 'life' : 'light', habit, selected, clock, state.timezone, frequency)}
              onClick={async () => {
                if (!window.confirm('Remove this card entry?')) return;
                setBusy(true);
                try {
                  await act({ action: 'removeCardEntry', subject: state.subject.id, habit, date: selected,
                    version: existing(selected).version });
                  const removedId = existing(selected).id;
                  setHistory({ url: historyUrl, logs: logs.filter((entry) => entry.id !== removedId) });
                  setDrafts({});
                  setNotice('Card entry removed.');
                } catch (failure) { setError((failure as Error).message); }
                finally { setBusy(false); }
              }}>Remove card entry</button>}
            <p className="fine-print">
              {state.timezone} · Choose a date to view its activity. An administrator can unlock past dates.
            </p>
          </div>
        </div>
        {existing(selected)?.correction_feedback && (
          <p className="review-answer"><strong>Auditor feedback</strong> {existing(selected).correction_feedback}</p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="success" role="status">
            {notice}
          </p>
        )}
        {existing(selected) && (
          <p className="fine-print">
            Last saved {new Date(existing(selected).updated_at).toLocaleString()} · Revision{' '}
            {existing(selected).version}
          </p>
        )}
        <div className="modal-actions">
          <button className="button secondary" onClick={() => setUnlock(!unlock)}>
            Request Unlock
          </button>
          {(!existing(selected) || existing(selected).status === 'draft') && <button
            className="button secondary"
            disabled={busy || uploading || !editable}
            onClick={() => submit(true)}
          >
            Save draft
          </button>}
          <button
            className="button primary"
            disabled={busy || uploading || !editable}
            onClick={() => submit(false)}
          >
            {busy ? 'Saving…' : `Submit ${selected}`}
          </button>
        </div>
        {unlock && (
          <form
            className="unlock-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              setBusy(true);
              try {
                await act({
                  action: 'requestUnlock',
                  subject: state.subject.id,
                  habit,
                  date: selected,
                  reason,
                });
                setNotice('Unlock request submitted.');
                setUnlock(false);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <h3>Request access to a locked period</h3>
            <label>
              Date
              <input
                type="date"
                max={state.today}
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                required
              />
            </label>
            <label>
              Justification · at least 20 words
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                maxLength={4000}
              />
            </label>
            <button className="button primary" disabled={busy}>
              Send request
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
