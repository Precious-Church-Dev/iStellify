'use client';
import { iBlockUnlockLabel } from '@/lib/card-blocks';
import { REQUIRED_SERVANT_REVIEWS, SERVANT_VERIFIED_CARDS, isFcgCareGroup } from '@/lib/prd223';
import { LIFE_CATALOG } from '@/lib/stelli-life';
import { useEffect, useRef, useState } from 'react';
import { weekStart } from '@/lib/domain';
import {
  Bell,
  BookOpen,
  CalendarDays,
  Plus,
  ShieldCheck,
  LockKeyhole,
  ExternalLink,
} from 'lucide-react';
import {
  LIGHT_SCHEDULE, REVIEW_STAGE_LABELS, addDays, canDecideReview, cardPeriod, lastSunday,
  localClock, reviewPhase, reviewScheduleDescription,
} from '@/lib/cards';
import type { ReviewStage } from '@/lib/domain';

export function NudgePanel({ state, act }: { state: any; act: (b: any) => Promise<any> }) {
  const [open, setOpen] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [habit, setHabit] = useState('iPray');
  const peers = Array.from(new Map(state.peers.map((p: any) => [p.id, p])).values()) as any[];
  return (
    <section className="panel spaced">
      <div className="section-heading">
        <div>
          <h2>StelliNudge</h2>
          <p className="muted">A little encouragement before a card locks.</p>
        </div>
        <button className="button secondary" onClick={() => setOpen(!open)}>
          <Bell size={16} />
          Encourage your group
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {open && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError('');
            setBusy(true);
            try {
              const d = Object.fromEntries(new FormData(e.currentTarget)),
                target = String(d.target);
              await act({
                action: 'nudge',
                habit,
                message: d.message,
                ...(target.startsWith('group:') ? { group: target.slice(6) } : { id: target }),
              });
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="form-grid">
            <label>
              StelliCard
              <select value={habit} onChange={(e) => setHabit(e.target.value)}>
                {[
                  'iRead',
                  'iPray',
                  'iRate',
                  'iTithes',
                  'iPraise',
                  'iCare',
                  'iSpeak',
                  'iNote',
                  'iShare',
                ].map((h) => (
                  <option key={h}>{h}</option>
                ))}
              </select>
            </label>
            <label>
              Audience
              <select name="target" required>
                <option value="">Choose member or group</option>
                {state.scope
                  .filter((g: any) => ['family', 'care', 'share'].includes(g.kind))
                  .map((g: any) => (
                    <option key={g.group_id} value={'group:' + g.group_id}>
                      All pending · {g.name}
                    </option>
                  ))}
                {peers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.pcm} · {p.nickname || p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Encouragement
            <textarea
              name="message"
              maxLength={500}
              defaultValue={`Hey! Remember to log your ${habit}Card before its deadline. We’re cheering you on!`}
              key={habit}
            />
          </label>
          <button className="button primary" disabled={busy}>
            Send StelliNudge
          </button>
          <p className="fine-print">
            One reminder per sender, recipient and StelliCard window. Completed or locked cards are
            skipped.
          </p>
          <div className="check-counts">
            {peers.map((p) => (
              <span key={p.id}>
                {p.nickname || p.name}:{' '}
                {state.peerCards.some(
                  (c: any) =>
                    c.member_id === p.id &&
                    c.habit === habit &&
                    c.period === cardPeriod(habit, state.today),
                )
                  ? 'Submitted'
                  : state.nudgeHistory.some(
                        (n: any) =>
                          n.recipient_church_id === p.id &&
                          n.stellicard_type === habit &&
                          n.period === cardPeriod(habit, state.today),
                      )
                    ? 'Nudged'
                    : 'Pending'}
              </span>
            ))}
          </div>
        </form>
      )}
      {state.nudgeStats.length > 0 && (
        <details className="spaced">
          <summary>Brother’s Keeper · annual impact report · {state.today.slice(0, 4)}</summary>
          <p className="fine-print">
            Jan 1–Dec 31 · 1 point per nudge + 2 points per timely follow-through. The annual winner
            receives the Brother’s Keeper badge after year-end.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Watchmen</th>
                  <th>Sent</th>
                  <th>Completed after nudge</th>
                  <th>Impact score</th>
                </tr>
              </thead>
              <tbody>
                {state.nudgeStats.map((n: any) => (
                  <tr key={n.id}>
                    <td>
                      {n.name} · {n.pcm}
                    </td>
                    <td>{n.sent}</td>
                    <td>{n.followed_through}</td>
                    <td>{n.score}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 className="spaced">Members receiving the most encouragement</h3>
          {state.nudgeReceived.map((n: any) => (
            <p key={n.id}>
              {n.name} · {n.pcm}: {n.received} nudges received
            </p>
          ))}
          <button
            className="button secondary"
            onClick={() => {
              const csv = [
                ['Church Number', 'Member', 'Sent', 'Timely completions', 'Impact score'],
                ...state.nudgeStats.map((n: any) => [
                  n.pcm,
                  n.name,
                  n.sent,
                  n.followed_through,
                  n.score,
                ]),
              ]
                .map((row) =>
                  row
                    .map(
                      (v: unknown) =>
                        '"' +
                        (/^[=+@-]/.test(String(v)) ? "'" + String(v) : String(v)).replaceAll(
                          '"',
                          '""',
                        ) +
                        '"',
                    )
                    .join(','),
                )
                .join('\r\n');
              const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
              const a = document.createElement('a');
              a.href = url;
              a.download = 'StelliNudge_Annual_' + state.today.slice(0, 4) + '.csv';
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            Download annual impact report
          </button>
        </details>
      )}
    </section>
  );
}

export function UnlockQueue({ state, act }: { state: any; act: (b: any) => Promise<any> }) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState('');
  const queue = state.unlocks.filter((r: any) => r.can_review && r.status === 'pending');
  return (
    <section className="panel spaced">
      <h2>Unlock requests</h2>
      <p className="muted">
        Approval opens the selected period for 24 hours, ending when the member submits.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!queue.length && <p>No pending requests in your assigned scope.</p>}
      {queue.map((r: any) => (
        <article className="ministry-entry" key={r.id}>
          <h3>
            {r.name} · {r.pcm}
          </h3>
          <p>
            {iBlockUnlockLabel(r.habit)} · {r.period}
          </p>
          <p>{r.reason}</p>
          <div className="inline-actions">
            {['approved', 'declined'].map((decision) => (
              <button
                key={decision}
                className={'button ' + (decision === 'approved' ? 'primary' : 'secondary')}
                disabled={!!busy}
                onClick={async () => {
                  setBusy(r.id);
                  setError('');
                  try {
                    await act({ action: 'reviewUnlock', id: r.id, decision });
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy('');
                  }
                }}
              >
                {decision === 'approved' ? 'Approve · 24 hours' : 'Decline'}
              </button>
            ))}
          </div>
        </article>
      ))}
    </section>
  );
}
export function ReviewDashboard({
  state,
  date,
  moduleId,
  onReview,
  act,
}: {
  state: any;
  date: string;
  moduleId: string;
  onReview: (l: any) => void;
  act: (b: any) => Promise<any>;
}) {
  const [group, setGroup] = useState(''),
    [error, setError] = useState(''),
    [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const groups = state.reviewGroups.filter((g: any) => g.kind === moduleId);
  const roles = state.user.roles as string[];
  const scoped = (state.roleScope || []).filter((g: any) => g.kind === moduleId);
  const admin = roles.includes('admin');
  const cards: { habit: string; stage: ReviewStage }[] = [];
  if (moduleId === 'finance') {
    if (admin || (!state.churchAuditor && scoped.some((g: any) => g.roles.includes('auditor'))))
      cards.push({ habit: 'iTithes', stage: 'groupAuditor' });
    if (admin || state.churchAuditor)
      cards.push({ habit: 'iTithes', stage: 'churchAuditor' });
  } else if (
    admin || roles.includes('pastor') ||
    scoped.some((g: any) => g.roles.some((r: string) => ['servant', 'captain'].includes(r)))
  ) {
    const habits = moduleId === 'share' ? ['iShare'] : ['iRate', 'iPraise', 'iCare', 'iSpeak', 'iNote'];
    cards.push(...habits.map((habit) => ({ habit, stage: 'leader' as const })));
  }
  if (!cards.length)
    return (
      <section className="panel">
        <h2>iStellCheck</h2>
        <p>This review requires an assigned Servant, Captain, Auditor or administrator.</p>
      </section>
    );
  return (
    <>
      <section className="review-summary">
        <div>
          <h2>iStellCheck</h2>
          <p>Review submissions, act on care requests, and encourage pending members.</p>
        </div>
        <label>
          Group
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">All assigned groups</option>
            {groups.map((g: any) => (
              <option key={g.group_id} value={g.group_id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      </section>
      {error && <p className="error">{error}</p>}
      <div className="check-grid">
        {cards.map(({ habit, stage }) => {
          const period = cardPeriod(habit, date),
            logs = state.review.filter(
              (l: any) =>
                l.habit === habit && l.period === period && l.review_stages.includes(stage) &&
                (!group || l.group_ids.includes(group)),
            ),
            window = LIGHT_SCHEDULE[habit]!.review![stage]!,
            schedule = reviewScheduleDescription(habit, stage)!,
            phase = reviewPhase(habit, period, stage, now, state.timezone);
          const servantReview = stage === 'leader' && SERVANT_VERIFIED_CARDS.includes(habit);
          const stageStatus = (log: any) => servantReview
            ? log.status
            : log.review_decisions?.[stage] ??
              (stage === 'churchAuditor' || log.reviewed_stages.length ? 'pending' : log.status);
          const c = localClock(now, state.timezone),
            target = habit === 'iShare' ? lastSunday(period) : period,
            remaining = Math.max(
              0,
              Math.floor(
                (Date.parse(target + 'T00:00:00Z') - Date.parse(c.day + 'T00:00:00Z')) / 1000,
              ) +
                (window.end ?? 0) * 60 -
                c.minutes * 60 -
                now.getUTCSeconds(),
            );
          const roster = Array.from(
            new Map(
              state.peers
                .filter(
                  (p: any) =>
                    (!group || p.group_id === group) &&
                    groups.some((g: any) =>
                      g.group_id === p.group_id && (!servantReview || isFcgCareGroup(g))),
                )
                .map((p: any) => [p.id, p]),
            ).values(),
          ) as any[];
          return (
            <section key={habit + stage} className="panel check-card">
              <header>
                <h3>{habit}Check</h3>
                <span className={'badge ' + (phase === 'open' ? 'confirmed' : 'draft')}>
                  {phase === 'open' || (phase === 'corrections' && servantReview) ? 'Review open' : phase === 'corrections' ? 'Corrections only' :
                    phase === 'upcoming' ? 'Upcoming' : 'Locked'}
                </span>
              </header>
              <p className="fine-print">
                {REVIEW_STAGE_LABELS[stage]} · {schedule.window} · {schedule.lock === 'No scheduled lock' ? schedule.lock : 'Locks ' + schedule.lock} · {state.timezone}
              </p>
              <p className="review-countdown">
                {phase === 'open' && window.end !== undefined
                  ? `Closes in ${Math.floor(remaining / 3600)}h ${Math.floor((remaining % 3600) / 60)}m ${remaining % 60}s`
                  : phase === 'corrections'
                    ? servantReview ? 'Servant confirmations remain open until the lock.' : 'Existing reviews can be corrected until the lock.'
                    : phase === 'locked' ? 'Read-only' : null}
              </p>
              <div className="check-counts">
                <span>{logs.length} submitted</span>
                <span>{logs.filter((l: any) => stageStatus(l) !== 'pending').length} reviewed</span>
                <span>{logs.filter((l: any) => stageStatus(l) === 'pending').length} pending review</span>
              </div>
              {logs.map((l: any) => (
                <button className="record-row" key={l.id} onClick={() => onReview({ ...l, selected_stage: stage })}>
                  <div>
                    <strong>{l.nickname || l.name}</strong>
                    <small>
                      {l.pcm} · {new Date(l.created_at).toLocaleString()}
                      {servantReview ? ` · ${l.servant_confirmations ?? 0}/${l.servant_review_target ?? REQUIRED_SERVANT_REVIEWS} confirmations` : ''}
                      {canDecideReview(l, stage, now) ? ' · Review available' : ''}
                    </small>
                  </div>
                  <span className={'badge ' + stageStatus(l)}>
                    {stageStatus(l) === 'confirmed'
                      ? 'Verified'
                      : stageStatus(l) === 'flagged'
                        ? 'Flagged'
                        : 'Pending Review'}
                  </span>
                </button>
              ))}
              {(stage === 'leader' ? roster : [])
                .filter((p) => !logs.some((l: any) => l.member_id === p.id))
                .map((p) => (
                  <div className="record-row" key={p.id}>
                    <div>
                      <strong>{p.nickname || p.name}</strong>
                      <small>
                        {p.pcm} ·{' '}
                        {state.unlocks.some(
                          (r: any) =>
                            r.member_id === p.id &&
                            r.habit === habit &&
                            r.period === period &&
                            r.status === 'pending',
                        )
                          ? 'Unlock Requested'
                          : 'No submission'}
                      </small>
                    </div>
                    <button
                      className="text-button"
                      onClick={async () => {
                        try {
                          await act({ action: 'nudge', id: p.id, habit });
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      <Bell size={14} />
                      Nudge
                    </button>
                  </div>
                ))}
              {!logs.length && (stage !== 'leader' || !roster.length) && (
                <p className="muted">No submissions in your assigned scope for this period.</p>
              )}
            </section>
          );
        })}
      </div>
      <UnlockQueue state={state} act={act} />
      <section className="panel spaced">
        <h2>Pastoral care follow-up</h2>
        {!state.pastoralRequests.length && <p className="muted">No requests routed to you.</p>}
        {state.pastoralRequests.map((r: any) => (
          <article className="ministry-entry" key={r.id}>
            <span className="badge pending">Ask for {r.kind}</span>
            <h3>
              {r.name} · {r.pcm}
            </h3>
            <p>
              {r.period} · {r.data.category} · {r.data.level} · {r.data.format}
            </p>
            <p>{r.data.details}</p>
            {r.kind === 'counsel' && <small>Confidential · selected recipient only</small>}
          </article>
        ))}
      </section>
    </>
  );
}
function resourceCover(r: any) {
  if (r.cover_url) return r.cover_url;
  try {
    const u = new URL(r.video_url),
      id =
        u.hostname === 'youtu.be'
          ? u.pathname.slice(1)
          : u.searchParams.get('v') || u.pathname.match(/(?:shorts|embed)\/([\w-]+)/)?.[1];
    return id && /^[\w-]{11}$/.test(id) ? 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' : '';
  } catch {
    return '';
  }
}
export function Coach({ state, act }: { state: any; act: (b: any) => Promise<any> }) {
  const [section, setSection] = useState('StelliApp'),
    [search, setSearch] = useState(''),
    [editing, setEditing] = useState<any>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [cover, setCover] = useState<File | null>(null);
  const admin = state.user.roles.includes('admin');
  return (
    <>
      <div className="module-intro">
        <div>
          <span className="eyebrow">LEARN AND GROW</span>
          <h2>StelliCoach</h2>
          <p>Official platform guides and holistic life learning.</p>
        </div>
        {admin && (
          <button className="button primary" onClick={() => setEditing({ section })}>
            <Plus size={16} />
            Add resource
          </button>
        )}
      </div>
      <nav className="module-tabs">
        {['StelliApp', 'StelliLearn'].map((t) => (
          <button key={t} className={section === t ? 'active' : ''} onClick={() => setSection(t)}>
            {t}
          </button>
        ))}
      </nav>
      <label>
        Search resources
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Title, description or category"
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {editing && (
        <form
          key={editing.id || 'new'}
          className="panel spaced"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            const formData = new FormData(e.currentTarget);
            const data = Object.fromEntries(formData);
            try {
              const saved = await act({
                action: 'resource',
                id: editing.id,
                ...data,
                lifeCards: formData.getAll('lifeCards'),
                archived: data.archived === 'on',
              });
              if (cover) {
                const form = new FormData();
                form.set('kind', 'cover');
                form.set('resourceId', saved.id);
                form.set('file', cover);
                const response = await fetch('/api/media', { method: 'POST', body: form });
                const b = await response.json();
                if (!response.ok) throw Error(b.error);
                await act({ action: 'readNotifications' });
              }
              setCover(null);
              setEditing(null);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <h3>{editing.id ? 'Edit' : 'New'} resource</h3>
          <label>
            Section
            <select name="section" defaultValue={editing.section}>
              <option>StelliApp</option>
              <option>StelliLearn</option>
            </select>
          </label>
          <label>
            Title
            <input name="title" required maxLength={140} defaultValue={editing.title} />
          </label>
          <label>
            Description
            <textarea name="description" maxLength={4000} defaultValue={editing.description} />
          </label>
          <div className="form-grid">
            <label>
              Category
              <input name="category" maxLength={80} defaultValue={editing.category} />
            </label>
            <label>
              Display order
              <input type="number" name="position" defaultValue={editing.position || 0} />
            </label>
          </div>
          <label>
            YouTube or Google Drive video URL
            <input name="videoUrl" type="url" defaultValue={editing.video_url} />
          </label>
          <label>
            Study guide URL (Google Drive or HTTPS for StelliLife cards)
            <input name="documentUrl" type="url" defaultValue={editing.document_url} />
          </label>
          <label>
            StelliLife cards that use this guide
            <select name="lifeCards" multiple defaultValue={editing.life_cards || []}>
              {LIFE_CATALOG.map(([id]) => <option key={id}>{id}</option>)}
            </select>
          </label>
          <label>
            Cover URL (Google Drive)
            <input name="coverUrl" type="url" defaultValue={editing.cover_url} />
          </label>
          <label>
            Custom cover image · JPEG/PNG · up to 5 MB
            <input
              type="file"
              accept="image/jpeg,image/png"
              onChange={(e) => setCover(e.target.files?.[0] || null)}
            />
          </label>
          <label className="check-card">
            <input name="archived" type="checkbox" defaultChecked={editing.archived} />
            Archive resource
          </label>
          <div className="inline-actions">
            <button className="button primary" disabled={busy}>
              Save resource
            </button>
            <button type="button" className="button secondary" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      <div className="resource-grid spaced">
        {state.resources
          .filter(
            (r: any) =>
              r.section === section &&
              [r.title, r.description, r.category]
                .join(' ')
                .toLowerCase()
                .includes(search.toLowerCase()),
          )
          .map((r: any) => (
            <article className="panel resource-card" key={r.id}>
              {(r.has_cover || resourceCover(r)) && (
                <img
                  className="resource-cover"
                  src={r.has_cover ? '/api/media?kind=cover&id=' + r.id : resourceCover(r)}
                  alt=""
                />
              )}
              <span className="eyebrow">
                {r.category || 'Learning resource'}
                {r.archived ? ' · Archived' : ''}
              </span>
              <h3>{r.title}</h3>
              <p>{r.description}</p>
              <div className="inline-actions">
                {r.video_url && (
                  <a
                    className="button secondary"
                    href={r.video_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Watch tutorial
                    <ExternalLink size={14} />
                  </a>
                )}
                {r.document_url && (
                  <a className="text-button" href={r.document_url} target="_blank" rel="noreferrer">
                    Open study guide
                  </a>
                )}
                {admin && (
                  <>
                    <button
                      className="text-button"
                      onClick={() => {
                        setEditing(r);
                        setCover(null);
                      }}
                    >
                      Edit resource
                    </button>
                    <button
                      className="text-button"
                      onClick={async () => {
                        if (!confirm('Delete this resource?')) return;
                        try {
                          await act({ action: 'resource', id: r.id, remove: true });
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      Delete resource
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
      </div>
      {!state.resources.some((r: any) => r.section === section) && (
        <section className="panel spaced">
          <BookOpen />
          <h3>Learning starts here</h3>
          <p className="muted">Your administrator can publish guides and lessons for the church.</p>
        </section>
      )}
    </>
  );
}
const eventFormats: Record<string, string> = {
  online: 'Online', onsite: 'Onsite', hybrid: 'Online and onsite',
};

export function ChurchCalendar({ state, act, onRefresh }: {
  state: any; act: (b: any) => Promise<any>; onRefresh: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<any>(null),
    [error, setError] = useState(''),
    [month, setMonth] = useState(state.today.slice(0, 7)),
    [mode, setMode] = useState('upcoming'),
    [week, setWeek] = useState(weekStart(state.today)),
    [expanded, setExpanded] = useState<number | null>(null),
    [files, setFiles] = useState<File[]>([]),
    [busy, setBusy] = useState(false),
    [eventFormat, setEventFormat] = useState('');
  const savedEvent = useRef<number | null>(null);
  const admin = state.user.roles.includes('admin');
  const dateOf = (e: any) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: state.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(e.starts_at));
  const visibleEvents = state.events.filter((e: any) =>
    mode === 'month'
      ? dateOf(e).slice(0, 7) === month
      : mode === 'week' ? dateOf(e) >= week && dateOf(e) <= addDays(week, 6)
        : dateOf(e) >= state.today,
  );
  return (
    <section className="panel spaced">
      <div className="section-heading">
        <div>
          <h2>StelliDates</h2>
        </div>
        <button
          className="button secondary"
          onClick={() => {
            setEditing({ request: !admin });
            setFiles([]);
            setEventFormat('');
            savedEvent.current = null;
            setError('');
          }}
        >
          <Plus size={16} />
          {admin ? 'Add event' : 'Suggest event'}
        </button>
      </div>
      <div className="inline-actions">
        <button className={'button ' + (mode === 'upcoming' ? 'primary' : 'secondary')}
          aria-pressed={mode === 'upcoming'} onClick={() => setMode('upcoming')}>Upcoming</button>
        <button
          className={'button ' + (mode === 'month' ? 'primary' : 'secondary')}
          aria-pressed={mode === 'month'}
          onClick={() => setMode('month')}
        >
          Month
        </button>
        <button
          className={'button ' + (mode === 'week' ? 'primary' : 'secondary')}
          aria-pressed={mode === 'week'}
          onClick={() => setMode('week')}
        >
          Week
        </button>
      </div>
      {mode === 'month' ? (
        <label>
          Month
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
      ) : mode === 'week' ? (
        <label>
          Week · Sunday to Saturday
          <input type="date" value={week} onChange={(e) => setWeek(weekStart(e.target.value))} />
        </label>
      ) : null}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {editing && (
        <form
          key={editing.id || 'new'}
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            try {
              const d = Object.fromEntries(new FormData(e.currentTarget));
              const startsAt = new Date(String(d.startsAt)).toISOString();
              const r = await act({
                action: editing.request ? 'eventRequest' : 'event',
                id: editing.id ?? savedEvent.current ?? undefined,
                ...d,
                startsAt,
              });
              if (!editing.request) savedEvent.current = r.id;
              for (const file of editing.request ? [] : files) {
                const f = new FormData();
                f.set('kind', 'event');
                f.set('eventId', String(r.id));
                f.set('file', file);
                const response = await fetch('/api/media', { method: 'POST', body: f });
                const b = await response.json();
                if (!response.ok) throw Error(b.error);
                setFiles((remaining) => remaining.slice(1));
              }
              if (!editing.request) {
                await onRefresh();
                setExpanded(r.id);
                const day = dateOf({ starts_at: startsAt });
                if (mode !== 'upcoming' || day < state.today) {
                  setMonth(day.slice(0, 7));
                  setWeek(weekStart(day));
                  if (mode === 'upcoming') setMode('month');
                }
              }
              setEditing(null);
              setFiles([]);
              savedEvent.current = null;
            } catch (e) {
              if (savedEvent.current !== null) {
                await onRefresh();
                setError('Event saved. Retry to upload any remaining pubmats. ' + (e as Error).message);
              } else {
                setError((e as Error).message);
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Event name
            <input name="name" required maxLength={100} defaultValue={editing.name} />
          </label>
          <label>
            Event date and time · your device timezone
            <input
              type="datetime-local"
              name="startsAt"
              required
              defaultValue={
                editing.starts_at
                  ? new Date(
                      new Date(editing.starts_at).getTime() -
                        new Date(editing.starts_at).getTimezoneOffset() * 60000,
                    )
                      .toISOString()
                      .slice(0, 16)
                  : ''
              }
            />
          </label>
          <label>
            Details
            <textarea name="details" maxLength={12000} defaultValue={editing.details} />
          </label>
          {!editing.request && <>
            <label>
              Event format
              <select name="eventFormat" value={eventFormat} required
                onChange={(event) => setEventFormat(event.target.value)}>
                <option value="">Choose a format</option>
                {Object.entries(eventFormats).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            {(eventFormat === 'onsite' || eventFormat === 'hybrid') && <label>
              Venue or address
              <input name="venue" maxLength={240} defaultValue={editing.venue} />
            </label>}
            {(eventFormat === 'online' || eventFormat === 'hybrid') && <label>
              Online meeting link
              <input type="url" name="onlineUrl" maxLength={2048} defaultValue={editing.online_url} />
            </label>}
          </>}
          <label>
            Google Drive / YouTube media URL
            <input type="url" name="mediaUrl" defaultValue={editing.media_url} />
          </label>
          {!editing.request && <label>
            Pubmats · up to 3 JPEG or PNG images · 5 MB each
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png"
              disabled={busy}
              onChange={(e) => {
                const a = Array.from(e.target.files || []);
                const remaining = 3 - (editing.image_ids?.length ?? 0);
                if (a.length > remaining || a.some((f) => !f.size || f.size > 5 * 1024 * 1024)) {
                  setFiles([]);
                  e.currentTarget.value = '';
                  setError('Choose up to three pubmats total, each 5 MB or smaller.');
                  return;
                }
                setError('');
                setFiles(a);
              }}
            />
          </label>}
          <div className="inline-actions">
            <button className="button primary" disabled={busy}>
              {editing.request ? 'Send event request' : 'Save event'}
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      <div className="calendar-feed">
        {visibleEvents.map((e: any) => (
          <article key={e.id} className="calendar-event">
            <button
              className="event-heading"
              type="button"
              aria-expanded={expanded === e.id}
              onClick={() => setExpanded(expanded === e.id ? null : e.id)}
            >
              <span className="event-date">
                <CalendarDays size={20} />
                {new Date(e.starts_at).toLocaleDateString(undefined, {
                  timeZone: state.timezone,
                  month: 'short',
                  day: 'numeric',
                })}
              </span>
              <div>
                <h3>{e.name}</h3>
                <small>
                  {new Date(e.starts_at).toLocaleString(undefined, { timeZone: state.timezone })}
                  {e.event_format && ' · ' + eventFormats[e.event_format]}
                </small>
              </div>
            </button>
            {e.image_ids.length > 0 && (
                <div className="event-gallery">
                  {e.image_ids.map((id: string) => (
                    <div key={id}>
                      <a href={'/api/media?kind=event&id=' + id} target="_blank" rel="noreferrer">
                        <img src={'/api/media?kind=event&id=' + id} alt={'Pubmat for ' + e.name} loading="lazy" />
                      </a>
                      {admin && expanded === e.id && (
                        <button
                          className="text-button"
                          onClick={async () => {
                            if (!confirm('Remove this event image?')) return;
                            try {
                              const r = await fetch('/api/media', {
                                method: 'DELETE',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ id }),
                              });
                              const b = await r.json();
                              if (!r.ok) throw Error(b.error);
                              await onRefresh();
                            } catch (err) {
                              setError((err as Error).message);
                            }
                          }}
                        >
                          Remove image
                        </button>
                      )}
                    </div>
                  ))}
                </div>
            )}
            {expanded === e.id && (
              <div className="event-details">
                {e.details && <p>{e.details}</p>}
                {e.venue && <p><strong>Venue</strong> {e.venue}</p>}
                {e.online_url && (
                  <a className="text-button" href={e.online_url} target="_blank" rel="noreferrer">Join online</a>
                )}
                {e.media_url && (
                  <a className="text-button" href={e.media_url} target="_blank" rel="noreferrer">
                    Watch related media
                  </a>
                )}
                {admin && (
                  <div className="inline-actions">
                    <button
                      className="text-button"
                      onClick={() => {
                        setEditing(e);
                        setFiles([]);
                        setEventFormat(e.event_format ?? '');
                        savedEvent.current = null;
                        setError('');
                      }}
                    >
                      Edit event
                    </button>
                    <button
                      className="text-button"
                      onClick={async () => {
                        if (!confirm('Delete this church event?')) return;
                        try {
                          await act({ action: 'event', id: e.id, remove: true });
                        } catch (err) {
                          setError((err as Error).message);
                        }
                      }}
                    >
                      Delete event
                    </button>
                  </div>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
      {!visibleEvents.length && (
        <p className="muted spaced">No church events scheduled for this period.</p>
      )}
      {state.eventRequests?.length > 0 && (
        <details className="spaced">
          <summary>{admin ? 'Event requests' : 'Your event requests'}</summary>
          {state.eventRequests.map((r: any) => (
            <article key={r.id} className="ministry-entry">
              <h3>{r.name}</h3>
              <p>
                {r.member_name} · {r.pcm} · {new Date(r.starts_at).toLocaleString()}
              </p>
              <p>{r.details}</p>
              <span className="badge draft">{r.status}</span>
              {admin && r.status === 'pending' && (
                <div className="inline-actions">
                  {['published', 'declined'].map((decision) => (
                    <button
                      key={decision}
                      className="button secondary"
                      onClick={async () => {
                        try {
                          await act({ action: 'reviewEventRequest', id: r.id, decision });
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      {decision === 'published' ? 'Publish to calendar' : 'Decline'}
                    </button>
                  ))}
                </div>
              )}
            </article>
          ))}
        </details>
      )}
    </section>
  );
}
