'use client';
import StelliBIP from './StelliBIP';
import { canUseBip } from '@/lib/bip';
import { StelliCareBoard, StellAppoint } from './CareGroupActivities';
import StelliCheck from './StelliCheck';
import { CHECK_LABELS, type CheckSection } from '@/lib/stelli-check';
import { CHURCH_MEDIA_FRAGMENTS, churchMediaEmbed } from '@/lib/church-media';
import { useEffect, useState } from 'react';
import {
  Check,
  Plus,
  Shuffle,
  Users,
  ShieldCheck,
  CalendarDays,
  Heart,
  ArrowRight,
  BookOpen,
} from 'lucide-react';
const careTabs = [
  ['home', 'iCareDash'],
  ['icebreaker', 'iCareBreak'],
  ['assignment', 'iCareSet'],
  ['wheel', 'iCareWheel'],
  ['prayer', 'Prayer'],
  ['testimony', 'Testimonies'],
];
const shareTabs = [
  ['home', 'iShareDash'],
  ['strategy', 'Sharing strategy'],
  ['assignment', 'iShareSet'],
  ['wheel', 'Sharing wheel'],
  ['prayer', 'iSharePray'],
  ['testimony', 'Testimonies'],
];
const churchTabs = [
  ['view', 'StelliVid'],
  ['slides', 'StelliSlide'],
  ['song', 'StelliSongs'],
  ['board', 'ChurchBoard'],
  ['dates', 'StelliDates'],
  ['prayer', 'StelliPray'],
  ['counsel', 'StelliCounsel'],
  ['help', 'StelliHelp'],
  ['testimony', 'Testimonies'],
];
export default function MinistryModule({
  module,
  state,
  onReview,
  checkSections,
  onCheck,
  onRefresh,
  churchCalendar,
}: {
  module: 'care' | 'share' | 'church';
  state: any;
  onReview: () => void;
  checkSections: CheckSection[];
  onCheck: (section: CheckSection) => void;
  onRefresh: () => Promise<void>;
  churchCalendar?: React.ReactNode;
}) {
  const [data, setData] = useState<any>(null),
    [group, setGroup] = useState(''),
    [tab, setTab] = useState(module === 'church' ? 'view' : 'home'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [version, setVersion] = useState(0),
    [picked, setPicked] = useState(''),
    [spinning, setSpinning] = useState(false);
  useEffect(() => {
    setGroup('');
    setTab(module === 'church' ? 'view' : 'home');
    setData(null);
    setPicked('');
  }, [module]);
  useEffect(() => {
    let current = true;
    setError('');
    setData(null);
    fetch('/api/ministry?' + new URLSearchParams({ module, ...(group ? { group } : {}) }))
      .then(async (r) => {
        const b = await r.json();
        if (!r.ok) throw new Error(b.error);
        if (current) setData(b);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [module, group, version]);
  async function submit(e: React.FormEvent<HTMLFormElement>, kind: string) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const form = e.currentTarget,
      all: any = Object.fromEntries(new FormData(form)),
      { title, body, visibility, ...fields } = all;
    try {
      const r = await fetch('/api/ministry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          module,
          group: data.selected,
          kind,
          title,
          body,
          visibility,
          data: fields,
        }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      form.reset();
      setVersion((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function changeState(id: string, next: string) {
    try {
      const r = await fetch('/api/ministry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ module, group: data.selected, action: 'state', id, state: next }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      setVersion((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function completeMedia(id: string, completed: boolean) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/ministry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ module: 'church', action: 'completeMedia', id, completed }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setData((current: any) => current && ({
        ...current,
        completedMedia: completed ? [...new Set([...current.completedMedia, id])]
          : current.completedMedia.filter((item: string) => item !== id),
      }));
      await onRefresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function removeMedia(id: string, title: string) {
    if (!window.confirm('Remove “' + title + '” from StelliChurch?')) return;
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/api/ministry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ module: 'church', action: 'removeMedia', id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setData((current: any) => current && ({
        ...current,
        items: current.items.filter((item: { id: string }) => item.id !== id),
        completedMedia: current.completedMedia.filter((item: string) => item !== id),
      }));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const label =
    module === 'care' ? 'StelliCare' : module === 'share' ? 'StelliShare' : 'StelliChurch';
  if (!data)
    return (
      <section className="panel">
        <p className="muted">Opening {label}…</p>
        {error && <p className="error">{error}</p>}
      </section>
    );
  const bip = module === 'church' && canUseBip(state.user.pcm);
  const tabs = module === 'care' ? careTabs : module === 'share' ? shareTabs : churchTabs,
    items = data.items.filter((i: any) => i.kind === tab),
    canPublish = data.publisher;
  const requests = ['prayer', 'counsel', 'help'].includes(tab),
    allowEntry = tab === 'song' ? data.mediaAdmin : requests || canPublish;
  const box = (kind: string) => {
    const entries = data.items.filter((i: any) => i.kind === kind);
    return entries.length ? (
      entries.map((i: any) => {
        const isChurchMedia = module === 'church' && ['view', 'slides', 'song'].includes(kind);
        const embed = isChurchMedia
          ? churchMediaEmbed(i.data.url, kind === 'slides' ? 'slides' : 'view') : null;
        const completed = data.completedMedia.includes(i.id);
        return (
        <article className="ministry-entry" key={i.id}>
          <div>
            <span className="eyebrow">{kind}</span>
            <h3>{i.title}</h3>
            <small>
              {i.author_name} · {new Date(i.updated_at).toLocaleDateString()} ·{' '}
              {i.visibility === 'members'
                ? 'Shared with members'
                : i.visibility === 'private'
                  ? 'Private request'
                  : 'Leader section'}
            </small>
          </div>
          {i.body && <p>{i.body}</p>}
          {i.data.date && (
            <p className="entry-date">
              <CalendarDays size={14} />
              {i.data.date}
            </p>
          )}
          {embed && (
            <div className="church-resource-player">
              <iframe title={i.title} src={embed} loading="lazy" allow="fullscreen; encrypted-media; picture-in-picture"
                referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
              {kind !== 'song' && <>
                <button type="button" className={completed ? 'button secondary' : 'button primary'}
                  disabled={busy} aria-pressed={completed} onClick={() => completeMedia(i.id, !completed)}>
                  {completed ? 'Completed · Mark as incomplete'
                    : kind === 'view' ? 'Mark as watched' : 'Mark as reviewed'}
                </button>
                {!completed && <small>Earn {CHURCH_MEDIA_FRAGMENTS} StelliFrag.</small>}
              </>}
            </div>
          )}
          {i.data.url && /^https?:\/\//i.test(i.data.url) && (
            <a href={i.data.url} target="_blank" rel="noreferrer" className="text-button">
              {kind === 'song' ? 'Open song' : 'Open resource'}
              <ArrowRight size={14} />
            </a>
          )}
          {isChurchMedia && data.mediaAdmin && <button type="button" className="button secondary"
            aria-label={'Remove ' + i.title} disabled={busy} onClick={() => void removeMedia(i.id, i.title)}>
            Remove entry
          </button>}
          {kind === 'assignment' && (
            <dl className="assignment-list">
              {[
                ['facilitator', 'Facilitator'],
                ['firstAnswer', 'First to answer'],
                ['prayer', 'Prayer'],
              ].map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>
                    {data.members.find((m: any) => m.id === i.data[key])?.name || 'Not assigned'}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {['counsel', 'help', 'prayer'].includes(kind) &&
            (i.owner_id === state.user.id || data.leader) && (
              <label>
                Status
                <select value={i.state} onChange={(e) => changeState(i.id, e.target.value)}>
                  <option value="todo">Open</option>
                  <option value="doing">In progress</option>
                  <option value="done">Completed</option>
                </select>
              </label>
            )}
        </article>
        );
      })
    ) : kind === 'song' ? (
      <p className="muted">No songs have been shared yet.</p>
    ) : (
      <p className="muted">
        No{' '}
        {kind === 'board'
          ? 'announcements'
          : kind === 'dates'
            ? 'church dates'
            : kind === 'assignment'
              ? 'session assignments'
              : kind === 'icebreaker'
                ? 'icebreaker questions'
                : kind === 'slides'
                  ? 'message slides'
                  : kind === 'prayer'
                    ? 'prayer entries'
                    : kind === 'strategy'
                      ? 'sharing strategies'
                      : 'entries'}{' '}
        have been shared here yet.
      </p>
    );
  };
  return (
    <div className="ministry-module">
      <section className="module-intro">
        <div>
          <span className="eyebrow">
            {module === 'care'
              ? 'CARING AND BEARING MINISTRY'
              : module === 'share'
                ? 'SHARING AND BEARING MINISTRY'
                : 'OUR CHURCH COMMUNITY'}
          </span>
          <h2>{label}</h2>
          <p className="muted">
            {module === 'church'
              ? 'Church resources, dates, prayer and support.'
              : module === 'care'
                ? 'Care for one another, prepare your sessions, and grow together.'
                : 'Pray, prepare, share, and support one another in outreach.'}
          </p>
        </div>
        {module !== 'church' && (
          <label>
            My {module === 'care' ? 'Care Group' : 'Sharing Huddle'}
            <select
              value={group || data.selected || ''}
              onChange={(e) => {
                setGroup(e.target.value);
                setPicked('');
                if (tab === 'careCheck') setTab('home');
              }}
            >
              {data.groups.map((g: any) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>
      {module === 'church' && checkSections.length > 0 && (
        <details className="panel ministry-task-menu">
          <summary>Ministry Tasks</summary>
          <nav aria-label="Ministry tasks">
            {checkSections.map((section) => <button key={section} type="button" className="button secondary"
              onClick={() => onCheck(section)}>{CHECK_LABELS[section]}</button>)}
          </nav>
        </details>
      )}
      {module !== 'church' && !data.selected ? (
        <section className="panel">
          <Users size={25} />
          <h3>Your group connection</h3>
          <p className="muted">
            Your administrator will assign you to a{' '}
            {module === 'care' ? 'Care Group' : 'Sharing Huddle'}. Its member sections will then
            appear here.
          </p>
        </section>
      ) : (
        <>
          <div className="ministry-level">
            <span>
              <Users size={15} />
              {module === 'church' ? 'Member section' : 'Group member section'}
            </span>
            {data.leader && (
              <span>
                <ShieldCheck size={15} />
                {module === 'care'
                  ? 'Care Servant'
                  : module === 'share'
                    ? 'Sharing Captain'
                    : 'Pastor'}{' '}
                access
              </span>
            )}
          </div>
          <nav className="module-tabs ministry-tabs" aria-label={label + ' sections'}>
            {module === 'care' && <>
              {canPublish && checkSections.includes('care') && <button className={tab === 'careCheck' ? 'active' : ''}
                onClick={() => setTab('careCheck')}>StelliCareCheck</button>}
              <button className={tab === 'careBoard' ? 'active' : ''} onClick={() => setTab('careBoard')}>StelliCareBoard</button>
              <button className={tab === 'appointments' ? 'active' : ''} onClick={() => setTab('appointments')}>StellAppoint</button>
            </>}
            {bip && <button className={tab === 'bip' ? 'active' : ''} onClick={() => setTab('bip')}>StelliBIP</button>}
            {tabs.map(([key, name]) => (
              <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
                {name}
              </button>
            ))}
            {canPublish && (
              <button className={tab === 'task' ? 'active' : ''} onClick={() => setTab('task')}>
                {label}Task
              </button>
            )}
            {module === 'church' && canPublish && (
              <button className={tab === 'goal' ? 'active' : ''} onClick={() => setTab('goal')}>
                Church goals
              </button>
            )}
          </nav>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {tab === 'careCheck' && data.selected && canPublish && checkSections.includes('care') &&
            <StelliCheck admin={state.user.roles.includes('admin')} key={data.selected} section="care" initialGroup={data.selected} />}
          {tab === 'careBoard' && data.selected && <StelliCareBoard key={data.selected} group={data.selected} />}
          {tab === 'appointments' && data.selected && <StellAppoint key={data.selected} group={data.selected}
            editable={data.canAppoint} members={data.members} appointments={data.appointments}
            onSave={() => setVersion((revision) => revision + 1)} />}
          {tab === 'home' && (
            <>
              <div className="ministry-overview-grid">
                <section className="panel">
                  <h2>
                    {module === 'care'
                      ? 'iCareDash'
                      : module === 'share'
                        ? 'iShareDash'
                        : 'StelliVid'}
                  </h2>
                  {module !== 'church' ? (
                    <div className="ministry-member-list">
                      {data.members.map((m: any) => (
                        <div key={m.id}>
                          <span className="avatar soft">{m.name[0]}</span>
                          <div>
                            <strong>{m.nickname || m.name}</strong>
                            <small>
                              {m.pcm} · {m.roles.join(', ')}
                            </small>
                          </div>
                          <span>{m.weekly_entries} weekly entries</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <>
                      {box('view')}
                      {box('board')}
                    </>
                  )}
                </section>
                <section className="panel">
                  <h2>{module === 'church' ? 'StelliDates' : 'Next group session'}</h2>
                  {box(module === 'church' ? 'dates' : 'session')}
                  {canPublish && module !== 'church' && (
                    <form onSubmit={(e) => submit(e, 'session')}>
                      <label>
                        Session title
                        <input name="title" required />
                      </label>
                      <label>
                        Date
                        <input type="date" name="date" required />
                      </label>
                      <label>
                        Notes
                        <textarea name="body" />
                      </label>
                      <button className="button secondary" disabled={busy}>
                        Save session
                      </button>
                    </form>
                  )}
                </section>
              </div>
              {(data.leader || canPublish) && module !== 'church' && (
                <section className="panel spaced leader-workspace">
                  <span className="eyebrow">
                    {module === 'care' ? 'SERVANT ONLY SECTION' : 'CAPTAIN ONLY SECTION'}
                  </span>
                  <h2>{module === 'care' ? 'StelliCareDash' : 'StelliShareDash'}</h2>
                  <p className="muted">
                    Review the submissions in your assigned scope and record follow-up actions.
                  </p>
                  <div className="leader-actions">
                    {module === 'share' && data.leader && (
                      <button className="button primary" onClick={onReview}>
                        iShareCheck
                        <ShieldCheck size={16} />
                      </button>
                    )}
                    <button className="button secondary" onClick={() => setTab('task')}>
                      {label}Task
                    </button>
                  </div>
                </section>
              )}
            </>
          )}
          {tab === 'wheel' && (
            <section className="panel name-wheel">
              <span className="eyebrow">CHOOSE SOMEONE FROM YOUR GROUP</span>
              <h2>{module === 'care' ? 'iCareWheel' : 'Sharing wheel'}</h2>
              <div className={'wheel-display ' + (spinning ? 'spinning' : '')}>
                {picked || 'Who’s next?'}
              </div>
              <button
                className="button primary"
                disabled={!data.members.length || spinning}
                onClick={() => {
                  setSpinning(true);
                  const names = data.members.map((m: any) => m.nickname || m.name);
                  let count = 0;
                  const timer = setInterval(() => {
                    setPicked(names[Math.floor(Math.random() * names.length)]);
                    if (++count >= 12) {
                      clearInterval(timer);
                      setSpinning(false);
                    }
                  }, 85);
                }}
              >
                <Shuffle size={17} />
                Choose a name
              </button>
              <p className="fine-print">
                Save the final session assignment in {module === 'care' ? 'iCareSet' : 'iShareSet'}.
              </p>
            </section>
          )}
          {tab === 'testimony' && (
            <section className="panel">
              <h2>Shared B.E.S.T. testimonies</h2>
              {data.testimonials.length ? (
                data.testimonials.map((t: any) => (
                  <article className="ministry-entry" key={t.id}>
                    <h3>{t.author_name}</h3>
                    {[
                      ['before', 'Before'],
                      ['event', 'Event that Led'],
                      ['salvationDay', 'Salvation Day'],
                      ['today', 'Today'],
                    ].map(([k, l]) => (
                      <div className="shared-testimony-part" key={k}>
                        <strong>{l}</strong>
                        <p>{t.data[k]}</p>
                      </div>
                    ))}
                  </article>
                ))
              ) : (
                <p className="muted">
                  Members’ testimonies appear here when they choose to share them with your group or
                  church.
                </p>
              )}
            </section>
          )}
          {tab === 'task' && (
            <>
              <section className="panel">
                <span className="eyebrow">LEADER SECTION · QUARTERLY REVIEW ACTIONS</span>
                <h2>{label}Task</h2>
                <form className="inline-form" onSubmit={(e) => submit(e, 'task')}>
                  <label>
                    Action
                    <input name="title" required />
                  </label>
                  <label>
                    Due date
                    <input name="date" type="date" />
                  </label>
                  <label className="wide">
                    Next steps
                    <textarea name="body" />
                  </label>
                  <button className="button primary" disabled={busy}>
                    <Plus size={15} />
                    Add action
                  </button>
                </form>
              </section>
              <div className="task-board spaced">
                {[
                  ['todo', 'To do'],
                  ['doing', 'In progress'],
                  ['done', 'Completed'],
                ].map(([key, title]) => (
                  <section className="task-column" key={key}>
                    <h3>{title}</h3>
                    {data.items
                      .filter((i: any) => i.kind === 'task' && i.state === key)
                      .map((i: any) => (
                        <article className="panel" key={i.id}>
                          <h3>{i.title}</h3>
                          <p>{i.body}</p>
                          <small className="muted">{i.data.date}</small>
                          <select
                            aria-label={'Status of ' + i.title}
                            value={i.state}
                            onChange={(e) => changeState(i.id, e.target.value)}
                          >
                            <option value="todo">To do</option>
                            <option value="doing">In progress</option>
                            <option value="done">Completed</option>
                          </select>
                        </article>
                      ))}
                  </section>
                ))}
              </div>
            </>
          )}
          {module === 'church' && tab === 'dates' && <>
            {churchCalendar}
            {items.length > 0 && <section className="panel">
              <h3>Earlier date announcements</h3>
              {box('dates')}
            </section>}
          </>}
          {bip && tab === 'bip' && <StelliBIP key={state.user.id} />}
          {!['bip', 'home', 'wheel', 'testimony', 'task', 'dates', 'careBoard', 'careCheck', 'appointments'].includes(tab) && (
            <>
              <section className="panel">
                <h2>{tabs.find((t) => t[0] === tab)?.[1] || 'Church goals'}</h2>
                {box(tab)}
              </section>
              {allowEntry && (
                <section className="panel spaced">
                  <h2>
                    {tab === 'song' ? 'Add a song' : requests
                      ? 'Add your ' +
                        (tab === 'prayer'
                          ? 'prayer'
                          : tab === 'counsel'
                            ? 'counsel request'
                            : 'help request')
                      : 'Add ' +
                        (tab === 'assignment'
                          ? 'a session assignment'
                          : tab === 'icebreaker'
                            ? 'an icebreaker question'
                            : tab === 'goal'
                              ? 'a church goal'
                              : 'a resource')}
                  </h2>
                  <form onSubmit={(e) => submit(e, tab)}>
                    <label>
                      {tab === 'icebreaker' ? 'Icebreaker question' : 'Title'}
                      <input name="title" required maxLength={140} />
                    </label>
                    {['dates', 'assignment', 'goal'].includes(tab) && (
                      <label>
                        Date
                        <input name="date" type="date" required />
                      </label>
                    )}
                    {tab === 'assignment' && (
                      <div className="form-grid">
                        {[
                          ['facilitator', 'Facilitator'],
                          ['firstAnswer', 'First to answer'],
                          ['prayer', 'Prayer'],
                        ].map(([key, title]) => (
                          <label key={key}>
                            {title}
                            <select name={key}>
                              <option value="">Choose a member</option>
                              {data.members.map((m: any) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    )}
                    {['slides', 'view', 'song'].includes(tab) && (
                      <label>
                        {tab === 'slides' ? 'Google Slides or Google Drive link'
                          : tab === 'view' ? 'YouTube or Google Drive video link' : 'YouTube or Google Drive song link'}
                        <input type="url" name="url" placeholder="https://" required />
                        <small>Set sharing permissions so members can open the resource.</small>
                      </label>
                    )}
                    <label>
                      {tab === 'strategy' ? 'Strategy, questions, and support needed' : 'Details'}
                      <textarea name="body" rows={4} />
                    </label>
                    {tab === 'prayer' && (
                      <label>
                        Visibility
                        <select name="visibility">
                          <option value="private">Me and the responsible ministry leader</option>
                          <option value="members">Share with members in this section</option>
                        </select>
                      </label>
                    )}
                    {['counsel', 'help'].includes(tab) && (
                      <p className="fine-print">This request is private to you and the Pastor.</p>
                    )}
                    <button className="button primary" disabled={busy}>
                      <Check size={16} />
                      {busy ? 'Saving…' : tab === 'song' ? 'Share song' : 'Save entry'}
                    </button>
                  </form>
                </section>
              )}
            </>
          )}
          {module === 'church' && tab === 'view' && data.analytics.length > 0 && (
            <section className="panel spaced">
              <span className="eyebrow">LEADERSHIP SECTION</span>
              <h2>Congregation activity</h2>
              <div className="church-summary-grid">
                {data.analytics.map((row: { habit: string; status: string; count: number }) => (
                  <div key={row.habit + row.status}>
                    <strong>{row.count}</strong>
                    <span>{row.habit}</span>
                    <small>{row.status}</small>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
