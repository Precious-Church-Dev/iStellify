'use client';
import StelliWheel from './StelliWheel';
import { useEffect, useState } from 'react';
import {
  priorities,
  projectNames,
  colors,
  levels,
  stages,
  ministers,
  type Bip,
  type Card,
  type Note,
} from '@/lib/bip';
import { churchDate } from '@/lib/domain';
import './bip.css';
type Workspace = Bip & { names: Record<string, string> };
const blank: Card = {
  id: '',
  title: '',
  description: '',
  assignee: '',
  level: levels[0],
  parent: '',
  checklist: [],
  comments: [],
  version: 0,
  status: stages[0],
};
function Palette({ value, onChange }: { value: string; onChange: (color: Note['color']) => void }) {
  return (
    <div className="bip-row">
      {(Object.keys(colors) as Note['color'][]).map((c) => (
        <button
          key={c}
          type="button"
          title={c}
          aria-label={c}
          aria-pressed={value === c}
          className="bip-dot"
          style={{ background: colors[c] }}
          onClick={() => onChange(c)}
        >
          {value === c ? '✓' : ''}
        </button>
      ))}
    </div>
  );
}
export default function StelliBIP() {
  const [data, setData] = useState<Workspace>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [editing, setEditing] = useState<Note & { original: string }>(),
    [fromIdea, setFromIdea] = useState(false),
    [previous, setPrevious] = useState<boolean>(),
    [wheel, setWheel] = useState(false),
    [plan, setPlan] = useState(false),
    [selected, select] = useState(''),
    [color, setColor] = useState<Note['color']>('Honey'),
    [draft, edit] = useState<Card>(),
    [filter, filterBy] = useState('');
  async function send(action?: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(
        '/api/bip',
        action
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(action),
            }
          : { cache: 'no-store' },
      );
      if ([401, 403].includes(res.status)) {
        setData(undefined);
        edit(undefined);
        setFromIdea(false);
      }
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      setData(result);
      if (action?.action === 'board') select(result.boards.at(-1).id);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void send();
  }, []);
  const board = data?.boards.find((b) => b.id === selected) ?? data?.boards[0];
  const cards = data?.cards ?? [];
  const name = (pcm: string) => data?.names[pcm] || pcm || 'Unassigned';
  const parentLevel = draft && levels[levels.indexOf(draft.level) - 1];
  const current = cards.find((c) => c.id === draft?.id);
  function patch(changes: Partial<Card>) {
    if (draft) edit({ ...draft, ...changes });
  }
  function switchBoard(next: boolean) {
    setWheel(false);
    if (next === plan) return;
    setPrevious(plan);
    setPlan(next);
    setError('');
  }
  function back() {
    if (draft) {
      if (!confirm('Leave this card and discard unsaved edits?')) return;
      edit(undefined);
      if (fromIdea) setPlan(false);
      setFromIdea(false);
    } else if (previous !== undefined) switchBoard(previous);
    setError('');
  }
  function move(card: Card, status: string) {
    if (!busy && status !== card.status)
      void send({ action: 'status', id: card.id, version: card.version, status });
  }
  return (
    <section className="panel bip">
      <fieldset disabled={busy}>
        <div className="bip-row">
          <div style={{ marginRight: 'auto' }}>
            <small>MINISTERS / StelliBIP</small>
            <h2>{wheel ? 'StelliWheel' : plan ? 'StelliPlan' : 'Stelli Brainstorming Ideas'}</h2>
          </div>
          {!wheel && (draft || previous !== undefined) && (
            <button className="button secondary" onClick={back}>
              ← Back to{' '}
              {draft ? (fromIdea ? 'StelliBI' : 'StelliP') : previous ? 'StelliP' : 'StelliBI'}
            </button>
          )}
          {!draft && (
            <>
              <button
                className={'button ' + (wheel || plan ? 'secondary' : '')}
                onClick={() => switchBoard(false)}
              >
                StelliBI
              </button>
              <button
                className={'button ' + (wheel || !plan ? 'secondary' : '')}
                onClick={() => switchBoard(true)}
              >
                StelliP · StelliPlan
              </button>
              <button
                className={'button ' + (wheel ? '' : 'secondary')}
                onClick={() => {
                  setWheel(true);
                  void send();
                }}
              >
                StelliWheel
              </button>
            </>
          )}
          <button className="button secondary" onClick={() => send()}>
            Refresh
          </button>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {busy && <small role="status">Syncing…</small>}
        {data && wheel && (
          <StelliWheel
            draw={data.draw}
            names={data.names}
            spin={() => send({ action: 'spin', previous: data.draw?.id ?? '' })}
          />
        )}
        {data && !wheel && !plan && (
          <>
            <div className="bip-row">
              {data.boards.map((b) => (
                <button
                  key={b.id}
                  className={'button ' + (board === b ? '' : 'secondary')}
                  onClick={() => select(b.id)}
                >
                  {b.title} ({b.notes.length})
                </button>
              ))}
              <form
                className="bip-row"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = e.currentTarget;
                  if (await send({ action: 'board', title: new FormData(f).get('title') }))
                    f.reset();
                }}
              >
                <input
                  name="title"
                  required
                  maxLength={100}
                  aria-label="New board title"
                  placeholder="New board title"
                />
                <button className="button">+ Whiteboard</button>
              </form>
            </div>
            {!board ? (
              <p>Create a whiteboard for your first discussion.</p>
            ) : (
              <div key={board.id} className="bip-paper">
                <form
                  className="bip-row"
                  key={board.title}
                  onSubmit={(e) => {
                    e.preventDefault();
                    send({
                      action: 'rename',
                      board: board.id,
                      previous: board.title,
                      title: new FormData(e.currentTarget).get('title'),
                    });
                  }}
                >
                  <input
                    aria-label="Board title"
                    name="title"
                    defaultValue={board.title}
                    required
                    maxLength={100}
                  />
                  <button className="button secondary">Rename</button>
                </form>
                <div className="bip-notes">
                  <form
                    style={{ background: colors[color] }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const f = e.currentTarget;
                      if (
                        await send({
                          action: 'note',
                          board: board.id,
                          body: new FormData(f).get('body'),
                          color,
                        })
                      )
                        f.reset();
                    }}
                  >
                    <textarea
                      name="body"
                      required
                      maxLength={1500}
                      rows={4}
                      placeholder="What should we discuss?"
                      aria-label="Idea"
                    />
                    <Palette value={color} onChange={setColor} />
                    <button className="button">+ Add idea</button>
                  </form>
                  {board.notes.map((n) => (
                    <article key={n.id} style={{ background: colors[n.color] }}>
                      <small>{name(n.author)}</small>
                      {editing?.id === n.id ? (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (
                              await send({
                                action: 'editIdea',
                                board: board.id,
                                id: n.id,
                                previous: editing.original,
                                body: new FormData(e.currentTarget).get('body'),
                              })
                            )
                              setEditing(undefined);
                          }}
                        >
                          <textarea
                            required
                            name="body"
                            aria-label="Edit idea"
                            rows={5}
                            maxLength={1500}
                            value={editing.body}
                            onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                          />
                          <div className="bip-row">
                            <button className="button">Save idea</button>
                            <button type="button" onClick={() => setEditing(undefined)}>
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <p>{n.body}</p>
                          <button
                            className="button secondary"
                            onClick={() => setEditing({ ...n, original: n.body })}
                          >
                            Edit idea
                          </button>
                        </>
                      )}
                      <div className="bip-row">
                        {(['reviewed', 'planned'] as const).map((key) => (
                          <button
                            key={key}
                            type="button"
                            className="bip-toggle"
                            role="switch"
                            aria-label={key === 'reviewed' ? 'Reviewed' : 'Planned'}
                            aria-checked={!!n[key]}
                            onClick={() =>
                              send({ action: key, id: n.id, board: board.id, value: !n[key] })
                            }
                          >
                            {key === 'reviewed'
                              ? n.reviewed
                                ? 'Reviewed'
                                : 'To Review'
                              : n.planned
                                ? 'Planned'
                                : 'Ideation'}
                          </button>
                        ))}
                      </div>
                      <Palette
                        value={n.color}
                        onChange={(color) =>
                          send({ action: 'color', board: board.id, id: n.id, color })
                        }
                      />
                      <div className="bip-row">
                        <button
                          onClick={() => {
                            setFromIdea(true);
                            switchBoard(true);
                            filterBy('');
                            edit({
                              ...blank,
                              title: n.body.split('\n')[0].slice(0, 140),
                              description: n.body,
                            });
                          }}
                        >
                          Plan idea →
                        </button>
                        <button
                          onClick={() => {
                            if (confirm('Remove this idea?'))
                              send({ action: 'remove', board: board.id, id: n.id });
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        {data && !wheel && plan && !draft && (
          <>
            <div className="bip-row">
              <button className="button" onClick={() => edit({ ...blank, assignee: filter })}>
                + StelliBIPCard
              </button>
              <select
                aria-label="Filter by assignee"
                value={filter}
                onChange={(e) => filterBy(e.target.value)}
              >
                <option value="">All ministers</option>
                {ministers.map((m) => (
                  <option key={m} value={m}>
                    {name(m)}
                  </option>
                ))}
              </select>
            </div>
            <div className="bip-lanes">
              {stages.map((status, i) => {
                const lane = cards.filter(
                  (c) => c.status === status && (!filter || filter === c.assignee),
                );
                return (
                  <section
                    key={status}
                    style={{ borderTopColor: ['#809bb5', '#5088d1', '#438979', '#d19c44'][i] }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const card = cards.find((c) => c.id === e.dataTransfer.getData('text/plain'));
                      if (card) move(card, status);
                    }}
                  >
                    <strong>
                      {status} · {lane.length}
                    </strong>
                    {lane.map((c) => (
                      <article
                        key={c.id}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData('text/plain', c.id)}
                      >
                        <button className="bip-open" onClick={() => edit(c)}>
                          <small>
                            <b>{c.reference}</b> · {c.level}{' '}
                            {c.parent && ' / ' + cards.find((p) => p.id === c.parent)?.title}
                          </small>
                          <strong>{c.title}</strong>
                          <span className="bip-priority" data-priority={c.priority ?? 'Medium'}>
                            {c.priority ?? 'Medium'} priority
                          </span>
                          {c.plannedCompletion && <span>Planned · {c.plannedCompletion}</span>}
                          {c.actualCompletion && <span>Completed · {c.actualCompletion}</span>}
                          {c.hours != null && <span>{c.hours} h worked</span>}
                          {c.checklist.length > 0 && (
                            <span>
                              ✓ {c.checklist.filter((t) => t.done).length}/{c.checklist.length}{' '}
                              complete
                            </span>
                          )}
                          <small>
                            {name(c.assignee)} · {c.comments.length} comments
                          </small>
                        </button>
                        <select
                          aria-label={'Move ' + c.title}
                          value={status}
                          onChange={(e) => move(c, e.target.value)}
                        >
                          {stages.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </article>
                    ))}
                    {!lane.length && <p>No cards</p>}
                  </section>
                );
              })}
            </div>
          </>
        )}
        {data && !wheel && plan && draft && (
          <div className="bip-editor">
            <h3>{draft.id ? 'Edit' : 'New'} StelliBIPCard</h3>
            <p>
              <strong>{current?.reference || 'Reference assigned on save'}</strong> ·{' '}
              {projectNames[levels.indexOf(draft.level)]}
            </p>
            {current && current.parent !== draft.parent && (
              <p role="status">
                Changing the parent will assign a new reference and update any verses under this
                card.
              </p>
            )}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const { comments, ...fields } = draft;
                if (await send({ action: 'save', ...fields })) {
                  edit(undefined);
                  setFromIdea(false);
                  filterBy('');
                }
              }}
            >
              <label>
                Title
                <input
                  required
                  maxLength={140}
                  value={draft.title}
                  onChange={(e) => patch({ title: e.target.value })}
                />
              </label>
              <div className="bip-row">
                <label>
                  Level
                  <select
                    disabled={!!draft.id}
                    value={draft.level}
                    onChange={(e) => patch({ level: e.target.value, parent: '' })}
                  >
                    {levels.map((l, i) => (
                      <option value={l} key={l}>
                        {l} · {['Epic', 'Task', 'Sub-task'][i]}
                      </option>
                    ))}
                  </select>
                </label>
                {parentLevel && (
                  <label>
                    Parent {parentLevel}
                    <select
                      required
                      value={draft.parent}
                      onChange={(e) => patch({ parent: e.target.value })}
                    >
                      <option value="">Choose a {parentLevel}</option>
                      {cards
                        .filter((c) => c.level === parentLevel)
                        .map((c) => (
                          <option value={c.id} key={c.id}>
                            {c.reference} · {c.title}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <label>
                  Assignee
                  <select
                    value={draft.assignee}
                    onChange={(e) => patch({ assignee: e.target.value })}
                  >
                    <option value="">Unassigned</option>
                    {ministers.map((m) => (
                      <option key={m} value={m}>
                        {data.names[m] ? name(m) + ' · ' : ''}
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Priority
                  <select
                    value={draft.priority ?? 'Medium'}
                    onChange={(e) => patch({ priority: e.target.value })}
                  >
                    {priorities.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {' '}
                  Status
                  <select
                    value={draft.status}
                    onChange={(e) =>
                      patch({
                        status: e.target.value,
                        actualCompletion:
                          e.target.value === 'Done'
                            ? current?.actualCompletion || churchDate()
                            : '',
                      })
                    }
                  >
                    {stages.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Planned completion
                <input
                  type="date"
                  value={draft.plannedCompletion || ''}
                  onChange={(e) => patch({ plannedCompletion: e.target.value })}
                />
              </label>
              <label>
                Actual completion
                <input
                  type="date"
                  max={churchDate()}
                  value={draft.actualCompletion || ''}
                  onChange={(e) =>
                    patch({
                      actualCompletion: e.target.value,
                      ...(e.target.value ? { status: 'Done' } : {}),
                    })
                  }
                />
                <small>
                  Entering a date marks this card Done. Reopening it clears the actual date.
                </small>
              </label>
              {draft.level !== levels[0] && (
                <label>
                  Hours worked
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="e.g. 1.5"
                    value={draft.hours ?? ''}
                    onChange={(e) =>
                      patch({ hours: e.target.value === '' ? null : e.target.valueAsNumber })
                    }
                  />
                </label>
              )}
              <label>
                Description
                <textarea
                  rows={4}
                  maxLength={5000}
                  value={draft.description}
                  onChange={(e) => patch({ description: e.target.value })}
                />
              </label>
              <strong>Checklist</strong>
              {draft.checklist.map((t, i) => {
                function change(diff: Partial<typeof t>) {
                  patch({
                    checklist: draft!.checklist.map((item, j) =>
                      i === j ? { ...item, ...diff } : item,
                    ),
                  });
                }
                return (
                  <div key={i} className="bip-row">
                    <input
                      aria-label={'Complete item ' + (i + 1)}
                      type="checkbox"
                      checked={t.done}
                      onChange={(e) => change({ done: e.target.checked })}
                    />
                    <input
                      required
                      maxLength={250}
                      aria-label={'Item ' + (i + 1)}
                      value={t.text}
                      onChange={(e) => change({ text: e.target.value })}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        patch({ checklist: draft.checklist.filter((_, j) => j !== i) })
                      }
                    >
                      Remove
                    </button>
                  </div>
                );
              })}
              <div className="bip-row">
                <button
                  className="button secondary"
                  disabled={draft.checklist.length >= 100}
                  type="button"
                  onClick={() =>
                    patch({ checklist: [...draft.checklist, { text: '', done: false }] })
                  }
                >
                  + Checklist item
                </button>
              </div>
              <div className="bip-row">
                <button className="button">Save card</button>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    edit(undefined);
                    setFromIdea(false);
                    setError('');
                  }}
                >
                  Cancel
                </button>
              </div>
              {current && current.version !== draft.version && (
                <p role="alert">
                  Another minister edited this card.{' '}
                  <button type="button" onClick={() => edit(current)}>
                    Discard draft and load latest
                  </button>
                </p>
              )}
            </form>
            {current && (
              <>
                <h3>Comments</h3>
                {current.comments.map((c, i) => (
                  <article key={i}>
                    <small>
                      {name(c.author)} · {new Date(c.at).toLocaleString()}
                    </small>
                    <p>{c.body}</p>
                  </article>
                ))}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const f = e.currentTarget;
                    if (
                      await send({
                        action: 'comment',
                        id: current.id,
                        body: new FormData(f).get('body'),
                      })
                    )
                      f.reset();
                  }}
                >
                  <label>
                    New comment
                    <textarea name="body" required maxLength={2000} />
                  </label>
                  <button className="button secondary">Post comment</button>
                </form>
              </>
            )}
          </div>
        )}
      </fieldset>
    </section>
  );
}
