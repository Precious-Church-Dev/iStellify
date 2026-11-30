'use client';
import { ArrowRight, Leaf, Star, Sun, Users, Target, Activity, ShieldCheck } from 'lucide-react';
import StelliPath from './StelliPath';
import { stelliState } from '@/lib/stellipath';
import { cardPeriod } from '@/lib/cards';
import { hashableHabits } from '@/lib/domain';
import { lifeSummary } from '@/lib/stelli-life-summary';
export default function MemberOverview({
  state,
  onOpen,
  onHabit,
  journeyDay,
  onProfile,
}: {
  state: any;
  onOpen: (view: string) => void;
  onHabit: (habit: string) => void;
  journeyDay: string;
  onProfile: () => void;
}) {
  const s = state,
    kids = s.subject.tag === 'StelliKids',
    person = s.subject,
    prefix = kids ? 'Skidi' : 'Stelli';
  const daily = ['iRead', 'iPray'].filter((h) =>
    s.logs.some((l: any) => l.habit === h && l.status !== 'draft' && l.period === s.date),
  ).length;
  const light = s.logs.filter(
    (l: any) => hashableHabits.includes(l.habit) && l.status !== 'draft' &&
      l.period === cardPeriod(l.habit, s.date),
  );
  const life = lifeSummary(s.life?.cards ?? [], s.commitments, s.logs, s.date, s.today);
  const stateLabel = person.spiritual_state || 'SBG';
  const ownProfile = person.id === s.user.id;
  const journeyProfile = ownProfile ? s.profile : person;
  const goals = s.personalItems?.filter((r: any) => r.kind === 'goal') || [];
  return (
    <div className={'member-overview ' + (kids ? 'kids-overview' : '')}>
      <StelliPath
        day={journeyDay}
        onProfile={ownProfile ? onProfile : undefined}
        member={{
          churchNumber: person.pcm,
          nickname: person.nickname || person.name.split(' ')[0],
          tag: person.tag,
          stellarFragments: journeyProfile.stellar_fragments,
          avatarUrl:
            ownProfile && s.profile.has_avatar
              ? '/api/media?kind=avatar&v=' + s.serverNow
              : undefined,
          gender: journeyProfile.gender,
          stelliState: stelliState(stateLabel),
        }}
      />
      {s.badges.map((b: any) => (
        <div className="fragment-banner" key={b.year}>
          🏅 Brother’s Keeper · {b.year}
          <strong>{b.score} impact points</strong>
        </div>
      ))}
      <div className="overview-scorebar">
        <div>
          <Sun size={19} />
          <span>
            Daily Light<strong>{daily} / 2 submitted {s.date === s.today ? 'today' : 'on ' + s.date}</strong>
          </span>
        </div>
        <div>
          <ShieldCheck size={19} />
          <span>
            {prefix}Stat
            <strong>
              {light.filter((l: any) => l.status === 'confirmed').length} verified Light entries in this view
            </strong>
          </span>
        </div>
        <button onClick={() => onOpen('light')}>
          Open StelliCards <ArrowRight size={16} />
        </button>
      </div>
      <div className="member-panel-grid">
        <section className="panel overview-panel">
          <header>
            <div>
              <span className="section-symbol">
                <Sun size={19} />
              </span>
              <h2>{prefix}Light</h2>
            </div>
            <button className="text-button" onClick={() => onOpen('light')}>
              Open
              <ArrowRight size={14} />
            </button>
          </header>
          <div className="frequency-columns">
            {[
              ['Daily Light', ['iRead', 'iPray']],
              [
                'Weekly Light',
                kids
                  ? ['iPraise', 'iTithes', 'iNote']
                  : ['iPraise', 'iTithes', 'iNote', 'iCare', 'iSpeak', 'iRate'],
              ],
              ...(!kids ? [['Monthly Light', ['iShare']]] : []),
            ].map(([title, habits]: any) => (
              <div key={title}>
                <h3>{title}</h3>
                {habits.map((habit: string) => {
                  const l = light.find((r: any) => r.habit === habit);
                  return (
                    <button key={habit} onClick={() => onHabit(habit)}>
                      <span>{habit}</span>
                      <i className={l && l.status !== 'draft' ? 'done' : ''}>
                        {l && l.status !== 'draft' ? '✓' : '○'}
                      </i>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <footer>
            {prefix}Light Stat{' '}
            <strong>
              {light.length} submitted · {light.filter((r: any) => r.status === 'confirmed').length}{' '}
              verified
            </strong>
          </footer>
        </section>
        <section className="panel overview-panel">
          <header>
            <div>
              <span className="section-symbol life">
                <Leaf size={19} />
              </span>
              <h2>{prefix}Life</h2>
            </div>
            <button className="text-button" onClick={() => onOpen('life')}>
              Open
              <ArrowRight size={14} />
            </button>
          </header>
          <div className="frequency-columns">
            {(['daily', 'weekly', 'monthly'] as const).map((cadence) => {
              const cards = life.filter((item) => item.cadence === cadence);
              return (
                <div key={cadence}>
                  <h3>{cadence[0].toUpperCase() + cadence.slice(1)} Life</h3>
                  {cards.length === 0 && <p className="muted">No {cadence} cards yet.</p>}
                  {cards.slice(0, 4).map((card) => (
                    <button key={card.id} className="life-summary-row" onClick={() => onOpen('life')}>
                      <span>{card.label}</span>
                      <small className={card.completed ? 'complete' : undefined}>{card.status}</small>
                    </button>
                  ))}
                  {cards.length > 4 && <button onClick={() => onOpen('life')}>View {cards.length - 4} more</button>}
                </div>
              );
            })}
          </div>
          <footer>
            {prefix}Life Stat{' '}
            <strong>
              {life.length} active · {life.filter((card) => card.submitted).length} submitted ·{' '}
              {life.filter((card) => card.completed).length} completed
            </strong>
          </footer>
        </section>
        <section className="panel overview-panel link-overview">
          <header>
            <div>
              <span className="section-symbol">
                <Users size={19} />
              </span>
              <h2>{prefix}Link</h2>
            </div>
            <button className="text-button" onClick={() => onOpen('groups')}>
              Open
              <ArrowRight size={14} />
            </button>
          </header>
          <div className="link-group-columns">
            {(kids ? ['family'] : ['family', 'care', 'share']).map((kind) => (
              <div key={kind}>
                <h3>
                  {kind === 'family' ? 'StelliFam' : kind === 'care' ? 'StelliCare' : 'StelliShare'}
                </h3>
                {s.peers
                  .filter((p: any) => p.kind === kind)
                  .slice(0, 3)
                  .map((p: any) => (
                    <div className="mini-peer" key={p.id + p.group_id}>
                      <span>{p.pcm}</span>
                      <strong>{p.nickname || p.name}</strong>
                      <small>{p.daily_count}/2 today</small>
                    </div>
                  ))}
                {!s.peers.some((p: any) => p.kind === kind) && (
                  <p className="muted">Your assigned group appears here.</p>
                )}
              </div>
            ))}
          </div>
        </section>
        <section className="panel overview-panel">
          <header>
            <div>
              <span className="section-symbol">
                <Target size={19} />
              </span>
              <h2>{prefix}Base</h2>
            </div>
            <button className="text-button" onClick={() => onOpen('goals')}>
              Open
              <ArrowRight size={14} />
            </button>
          </header>
          {goals.length ? (
            <ul className="overview-goals">
              {goals.slice(0, 3).map((g: any) => (
                <li key={g.id}>
                  <Star size={13} />
                  {g.title}
                  <small>{g.data.targetDate || 'Ongoing'}</small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              Name a goal, make a plan, and keep track of the small steps along the way.
            </p>
          )}
          {kids && (
            <button className="rating-summary" onClick={() => onOpen('rate')}>
              <Activity size={19} />
              <span>
                <strong>SkidiGrade</strong>
                <small>Private growth checkpoints</small>
              </span>
              <ArrowRight size={16} />
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
