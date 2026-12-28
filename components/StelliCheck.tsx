'use client';

import { useEffect, useState } from 'react';
import { addDays, LIGHT_SCHEDULE, REVIEW_STAGE_LABELS, lightScheduleDescription, reviewScheduleDescription } from '@/lib/cards';
import { churchDate, weekStart, type ReviewStage } from '@/lib/domain';
import { CHECK_LABELS, type CheckGroup, type CheckSection } from '@/lib/stelli-check';
import AttachmentList from './AttachmentList';

type Activity = {
  id: string; pcm: string; name: string; habit: string; familyId: string; family: string;
  submitted: number; progress: number; target: number; canVerify: boolean; reviewWindowClosed: boolean; attachments: string[];
  rejected: boolean; screenshots: string[]; rating?: number; comment?: string; attendance?: string; support?: string;
  notes: { label: string; text: string }[]; answers: string[]; evidenceVersion: number | null;
};
type Finance = {
  signature: string; stage: 'group' | 'church' | null; canVerify: boolean;
  groupVerified: boolean; churchVerified: boolean;
  count: number; reconciled: number; amounts: Record<string, number>;
};
type Snapshot = {
  servants?: {id:string; name:string; pcm:string; expires_at:string|null}[];
  extension?: string|null; section: CheckSection; period: string; groups: CheckGroup[]; group: CheckGroup | null } & (
  { section: 'tithes'; finance: Finance | null } |
  { section: 'care' | 'family' | 'share'; rows: Activity[]; elevatedShare?: boolean }
);
const money = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const financialLabels = { gift: 'Gift', offering: 'Offering', tithes: 'Tithes', bob: 'Breaking of Bread', net: 'Net' };
function indicator(progress: number, target: number, submitted: boolean) {
  if (!submitted) return 'No submission';
  return progress >= target ? progress + '/' + target + ' Verified' : progress + '/' + target + ' Pending';
}

export default function StelliCheck({ sections = [], section, onSection, onBack, admin = false, initialGroup }: {
  sections?: CheckSection[]; section: CheckSection; onSection?: (section: CheckSection) => void;
  onBack?: () => void; admin?: boolean; initialGroup?: string;
}) {
  const today = churchDate();
  const [week, setWeek] = useState(weekStart(today));
  const [month, setMonth] = useState(today.slice(0, 7));
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [selection, setSelection] = useState<Partial<Record<CheckSection, string>>>(() => ({ [section]: initialGroup }));
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('');
  const [screenshots, setScreenshots] = useState<Record<string, File>>({});
  const [hours,setHours] = useState(24);
  const [onlyActionable, setOnlyActionable] = useState(false);
  const period = section === 'share' ? month : week;
  const chosenGroup = selection[section];
  const data = snapshot?.section === section && snapshot.period === period &&
    (!chosenGroup || snapshot.group?.group_id === chosenGroup) ? snapshot : undefined;
  const groups = snapshot?.section === section ? snapshot.groups : [];
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/stelli-check?' + new URLSearchParams({ section, period,
      ...(chosenGroup ? { group: chosenGroup } : {}) }), { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw Error(result.error);
        if (!controller.signal.aborted) setSnapshot(result);
      }).catch((failure) => {
        if (!controller.signal.aborted) {
          setSnapshot(undefined);
          setError(failure.message);
        }
      });
    return () => controller.abort();
  }, [section, period, chosenGroup, refresh]);

  async function update(key: string, action: Record<string, unknown>, screenshot?: File) {
    setError('');
    setStatus('');
    setBusy(key);
    try {
      const fields = { section, period, group: data?.group?.group_id, ...action };
      const form = new FormData();
      if (screenshot) {
        for (const [name, value] of Object.entries(fields)) if (value != null) form.set(name, String(value));
        form.set('screenshot', screenshot);
      }
      const response = await fetch('/api/stelli-check', {
        method: 'POST',
        ...(screenshot ? { body: form } : {
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      if (screenshot) setScreenshots((previous) => {
        const next = { ...previous };
        delete next[key];
        return next;
      });
      setStatus(action.action === 'careWindow' ? (action.hours ? 'Extra verification time granted.' : 'Extra verification time closed.') : action.action === 'shareAudit' ? 'Audit setting saved.' : 'Verification saved.');
      setRefresh((value) => value + 1);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy('');
    }
  }

  const isCare = section === 'care';
  const activityRows = data && data.section !== 'tithes' ? data.rows : [];
  const pendingCount = activityRows.filter((row) => row.canVerify).length;
  const displayedRows = isCare ? activityRows : onlyActionable ? activityRows.filter((row) => row.canVerify)
    : [...activityRows].sort((a, b) => Number(b.canVerify) - Number(a.canVerify));
  const buckets = new Map<string, { name: string; rows: Activity[] }>();
  for (const row of displayedRows) {
    const key = isCare ? row.id : row.familyId;
    const bucket = buckets.get(key);
    if (bucket) bucket.rows.push(row);
    else buckets.set(key, { name: isCare ? row.name : row.family, rows: [row] });
  }
  const activityGroups = [...buckets.entries()];
  const careMembers = isCare ? activityGroups.map(([id, member]) => ({
    id, ...member,
    submitted: member.rows.filter((row) => row.submitted > 0).length,
    verified: member.rows.filter((row) => row.submitted > 0 && row.progress >= row.target).length,
    actionable: member.rows.filter((row) => row.canVerify).length,
  })).filter((member) => !onlyActionable || member.actionable > 0)
    .sort((a, b) => Number(b.actionable > 0) - Number(a.actionable > 0)) : [];
  function cardEvidence(row: Activity) {
    return <>
      <AttachmentList ids={row.attachments} />
      {row.rating != null && <p>Rating {row.rating}/5</p>}
      {row.comment && <p className="review-answer">{row.comment}</p>}
      {row.support === 'prayer' && <p>Request Prayer</p>}
      {row.support === 'counsel' && <p>Request Counselling</p>}
      {row.attendance && <p>{row.attendance}</p>}
      {row.screenshots.map((id) => <p key={id}>
        <a href={'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view'}
          target="_blank" rel="noreferrer">Open UnSeen screenshot</a>
      </p>)}
      {row.answers.length > 0 && <details open>
        <summary>Read iSpeak answer</summary>
        {row.answers.map((answer, index) => <p className="review-answer" key={index}>{answer}</p>)}
      </details>}
      {row.notes.length > 0 && <details><summary>Read iNote</summary>
        {row.notes.map(({ label, text }) => <p className="review-answer" key={label}><strong>{label}</strong> {text}</p>)}
      </details>}
      {row.habit === 'iNote' && isCare && row.submitted > 0 && !row.attachments.length && !row.notes.length &&
        <small>No note evidence submitted</small>}
    </>;
  }

  function cardActions(row: Activity, key: string) {
    return <>
      {row.reviewWindowClosed && <span>Review window closed</span>}
      {row.rejected && <span>{row.habit === 'iPraise' ? 'UnSeen' : 'Not-Verified'}</span>}
      {row.canVerify && <button type="button" className="button secondary" disabled={Boolean(busy)}
        aria-label={'Verify ' + row.habit + ' for ' + row.name}
        onClick={() => void update(key, { member: row.id, habit: row.habit, evidenceVersion: row.evidenceVersion })}>
        {row.habit === 'iRate' ? 'Mark Reviewed' : row.habit === 'iPraise' ? 'StelliSeen' : isCare ? 'Verified' : 'Verify'}
      </button>}
      {row.canVerify && row.habit === 'iPraise' && <label>Optional UnSeen screenshot
        <input type="file" accept="image/png,image/jpeg,image/webp,image/heic" disabled={Boolean(busy)}
          onChange={(event) => {
            const file = event.target.files?.[0];
            setScreenshots((previous) => {
              const next = { ...previous };
              if (file) next[key] = file;
              else delete next[key];
              return next;
            });
          }} />
      </label>}
      {row.canVerify && isCare && row.habit !== 'iRate' &&
        <button type="button" className="button secondary" disabled={Boolean(busy)}
          onClick={() => void update(key, { member: row.id, habit: row.habit,
            evidenceVersion: row.evidenceVersion, approved: false }, screenshots[key])}>
          {row.habit === 'iPraise' ? 'UnSeen' : 'Not-Verified'}
        </button>}
    </>;
  }

  function financial(row: Finance, group: CheckGroup) {
    const stage = row.stage;
    const key = 'tithes:' + group.group_id;
    return <section key={key} className="panel">
      <div className="section-heading">
        <h3>{group.name}</h3>
        {row.count > 0 && <div className="inline-actions">
          <span className={'badge ' + (row.groupVerified ? 'confirmed' : 'pending')}>
            Group verification {row.groupVerified ? 'complete' : 'pending'}
          </span>
          <span className={'badge ' + (row.churchVerified ? 'confirmed' : 'pending')}>
            Church audit {row.churchVerified ? 'complete' : 'pending'}
          </span>
        </div>}
      </div>
      <p>{row.count} {row.count === 1 ? 'declaration' : 'declarations'} · {row.reconciled} reconciled</p>
      {row.count > 0 && <dl className="amount-breakdown">
        {Object.entries(financialLabels).map(([field, label]) => <div key={field}>
          <dt>{label}</dt><dd>{money.format(row.amounts[field] / 100)}</dd>
        </div>)}
      </dl>}
      {stage === 'church' && row.count > 0 && !row.groupVerified && <p>Awaiting group verification.</p>}
      {row.canVerify && <button type="button" className="button secondary" disabled={Boolean(busy)}
        onClick={() => void update(key, { stage, signature: row.signature })}>
        {busy === key ? 'Verifying…' : stage === 'church' ? 'Audit this group' : 'Verify group summary'}
      </button>}
    </section>;
  }

  return <div className="ministry">
    <section className="panel">
      {onBack && <button type="button" className="text-button" onClick={onBack}>
        {section === 'tithes' ? 'Back to StelliTithes' : 'Back to StelliChurch'}
      </button>}
      <h2>{CHECK_LABELS[section]}</h2>
      {section === 'care' && <details className="stelli-reference schedule">
        <summary>StelliLight schedule</summary>
        <p>Times follow each member’s time zone.</p>
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">StelliCard</th><th scope="col">Member iAct</th><th scope="col">StelliCheck</th></tr></thead>
          <tbody>{Object.keys(LIGHT_SCHEDULE).map((habit) => {
            const member = lightScheduleDescription(habit)!;
            const stages = Object.keys(LIGHT_SCHEDULE[habit]?.review ?? {}) as ReviewStage[];
            return <tr key={habit}>
              <th scope="row">{habit}</th>
              <td>{member.window}<small>Lock {member.lock}</small></td>
              <td>{stages.length ? stages.map((stage) => {
                const review = reviewScheduleDescription(habit, stage)!;
                return <div key={stage}><strong>{REVIEW_STAGE_LABELS[stage]}</strong> · {review.window}
                  <small>{review.lock === 'No scheduled lock' ? review.lock : 'Lock ' + review.lock}</small>
                </div>;
              }) : '—'}</td>
            </tr>;
          })}</tbody>
        </table></div>
      </details>}
      {sections.length > 1 && <nav className="module-tabs" aria-label="StelliCheck sections">
        {sections.map((item) => <button type="button" key={item} className={item === section ? 'active' : ''}
          aria-pressed={item === section} disabled={Boolean(busy)}
          onClick={() => {
            onSection?.(item);
            setStatus('');
            setError('');
            setOnlyActionable(false);
          }}>{CHECK_LABELS[item]}</button>)}
      </nav>}
      {onBack && groups.length > 1 && <label>Group
        <select value={chosenGroup ?? data?.group?.group_id ?? groups[0].group_id} disabled={Boolean(busy)}
          onChange={(event) => {
            setSelection((previous) => ({ ...previous, [section]: event.target.value }));
            setOnlyActionable(false);
            setError('');
            setStatus('');
          }}>
          {groups.map((group) => <option key={group.group_id} value={group.group_id}>
            {group.name} · {group.code}
          </option>)}
        </select>
      </label>}
      {onBack && groups.length === 1 && <p>Group <strong>{groups[0].name}</strong></p>}
      <label>{section === 'share' ? 'Reporting month' : 'Choose a date in the reporting week'}
        <input type={section === 'share' ? 'month' : 'date'} value={period}
          max={section === 'share' ? today.slice(0, 7) : today} disabled={Boolean(busy)}
          onChange={(event) => {
            if (!event.target.value) return;
            setError('');
            setStatus('');
            if (section === 'share') setMonth(event.target.value);
            else setWeek(weekStart(event.target.value));
          }} />
      </label>
      {section !== 'share' && <p className="fine-print">{week} – {addDays(week, 6)}</p>}
      {(pendingCount > 0 || onlyActionable) && section !== 'tithes' && (
        <label className="check-card">
          <input type="checkbox" checked={onlyActionable}
            onChange={(event) => setOnlyActionable(event.target.checked)} />
          Needs my verification ({pendingCount})
        </label>
      )}
      {data?.section === 'care' && data.group && <>
        <button type="button" className="button secondary" disabled={!!busy}
          onClick={()=>setRefresh(value=>value+1)}>Refresh verification</button>
        {data.extension && <p role="status">Extra verification time until {new Date(data.extension).toLocaleString()}.</p>}
        {admin && data.servants && <details key={data.group.group_id+period} className="panel">
          <summary style={{cursor:'pointer'}}><strong>Reopen verification for servants</strong></summary>
          <p>{data.group.name} · {week} – {addDays(week,6)}</p>
          <p>Only missed reviews whose deadlines have passed can reopen. Existing decisions stay in place.</p>
          <label>Extra time from now
            <select value={hours} disabled={!!busy} onChange={e=>setHours(Number(e.target.value))}>
              {[1,6,24,48].map(h=><option key={h} value={h}>{h} {h===1?'hour':'hours'}</option>)}
            </select>
          </label>
          {!data.servants.length && <p>No active servants assigned to this Care Group.</p>}
          {data.servants.map(person=><div key={person.id} style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:10,padding:'12px 0',borderTop:'1px solid var(--line)'}}>
            <div style={{flex:'1 1 190px'}}><strong>{person.name}</strong> · {person.pcm}
              {person.expires_at&&<div>Open until {new Date(person.expires_at).toLocaleString()}</div>}
            </div>
            <button type="button" className="button primary" disabled={!!busy} onClick={()=>{
              if(confirm('Set extra verification time for '+person.name+' in '+data.group?.name+' for the week of '+week+' to '+hours+' hours from now?'))
                void update(person.id,{action:'careWindow',servant:person.id,hours});
            }}>{person.expires_at?'Reset duration':'Reopen verification'}</button>
            {person.expires_at&&<button type="button" className="button secondary" disabled={!!busy}
              onClick={()=>void update(person.id,{action:'careWindow',servant:person.id,hours:0})}>Close early</button>}
          </div>)}
        </details>}
      </>}
      {admin && data?.section === 'share' && <label className="check-card">
        <input type="checkbox" checked={data.elevatedShare} disabled={Boolean(busy)}
          onChange={(event) => void update('share-audit', { action: 'shareAudit', enabled: event.target.checked })} />
        Allow assigned Group Auditors and Church-Level Auditors to verify iShare
      </label>}
      {status && <p role="status">{status}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
    {!data && !error && <p role="status">Loading {CHECK_LABELS[section]}…</p>}
    {data && !data.group && <p>No groups are available for this check.</p>}
    {data?.section === 'tithes' && data.group && data.finance && financial(data.finance, data.group)}
    {data?.group && data.section === 'care' && <section className="panel">
      <h3>{data.group.name}</h3>
      {!careMembers.length && <p>{onlyActionable ? 'No submissions need your verification for this period.'
        : 'No active members in this group.'}</p>}
      {careMembers.map((member) => (
        <details className="care-review-member" key={member.id}>
          <summary>
            <span className="care-review-summary">
              <span><strong>{member.name}</strong> <small>{member.rows[0].pcm}</small></span>
              <span className="care-review-counts">
                <span>{member.submitted}/{member.rows.length} submitted</span>
                <span>{member.verified} verified</span>
                {member.actionable > 0 && <span className="badge pending">{member.actionable} to review</span>}
              </span>
            </span>
          </summary>
          <div className="care-review-cards">
            {member.rows.map((row) => {
              const key = [data.group?.group_id, period, row.id, row.habit].join(':');
              return <article className="ministry-entry care-review-card" key={row.habit}>
                <header className="section-heading">
                  <h4>{row.habit}</h4>
                  <span className={'badge ' + (row.submitted && row.progress >= row.target ? 'confirmed' : 'pending')}>
                    {indicator(row.progress, row.target, Boolean(row.submitted))}
                  </span>
                </header>
                {cardEvidence(row)}
                {(row.canVerify || row.rejected || row.reviewWindowClosed) && <div className="care-review-actions">{cardActions(row, key)}</div>}
              </article>;
            })}
          </div>
        </details>
      ))}
    </section>}
    {data?.group && (data.section === 'family' || data.section === 'share') && <>
      {!activityGroups.length && <p>{onlyActionable ? 'No submissions need your verification for this period.'
        : 'No active members in this group.'}</p>}
      {activityGroups.map(([id, family]) => <section className="panel" key={id}>
        <h3>{family.name}</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Member</th><th>Activity</th><th>Submissions</th><th>Verification</th><th>Evidence</th><th>Action</th></tr></thead>
            <tbody>{family.rows.map((row) => {
              const key = [data.group?.group_id, period, row.id, row.habit].join(':');
              return <tr key={key}>
                <td><strong>{row.name}</strong><small>{row.pcm}</small></td>
                <td>{row.habit}</td><td>{row.submitted}</td>
                <td><span className={'badge ' + (row.submitted && row.progress >= row.target ? 'confirmed' : 'pending')}>
                  {indicator(row.progress, row.target, Boolean(row.submitted))}
                </span></td>
                <td>{cardEvidence(row)}</td>
                <td>{cardActions(row, key)}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </section>)}
    </>}
  </div>;
}
