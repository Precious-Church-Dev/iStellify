'use client';

import { useEffect, useState } from 'react';
import { addDays } from '@/lib/cards';
import { churchDate, weekStart } from '@/lib/domain';
import { CHECK_LABELS, type CheckGroup, type CheckSection } from '@/lib/stelli-check';
import AttachmentList from './AttachmentList';

type Activity = {
  id: string; pcm: string; name: string; habit: string; familyId: string; family: string;
  submitted: number; progress: number; target: number; canVerify: boolean; attachments: string[];
  answers: string[]; evidenceVersion: number | null;
};
type Finance = {
  signature: string; stage: 'group' | 'church' | null; canVerify: boolean;
  groupVerified: boolean; churchVerified: boolean;
  count: number; reconciled: number; amounts: Record<string, number>;
};
type Snapshot = { section: CheckSection; period: string; groups: CheckGroup[]; group: CheckGroup | null } & (
  { section: 'tithes'; finance: Finance | null } |
  { section: 'care' | 'family' | 'share'; rows: Activity[]; elevatedShare?: boolean }
);
const money = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const financialLabels = { gift: 'Gift', offering: 'Offering', tithes: 'Tithes', bob: 'Breaking of Bread', net: 'Net' };
function indicator(progress: number, target: number, submitted: boolean) {
  if (!submitted) return 'No submission';
  return progress >= target ? progress + '/' + target + ' Verified' : progress + '/' + target + ' Pending';
}

export default function StelliCheck({ sections, section, onSection, onBack, admin }: {
  sections: CheckSection[]; section: CheckSection; onSection: (section: CheckSection) => void;
  onBack: () => void; admin: boolean;
}) {
  const today = churchDate();
  const [week, setWeek] = useState(weekStart(today));
  const [month, setMonth] = useState(today.slice(0, 7));
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [selection, setSelection] = useState<Partial<Record<CheckSection, string>>>({});
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('');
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

  async function update(key: string, action: Record<string, unknown>) {
    setError('');
    setStatus('');
    setBusy(key);
    try {
      const response = await fetch('/api/stelli-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section, period, group: data?.group?.group_id, ...action }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      setStatus(action.action === 'shareAudit' ? 'Audit setting saved.' : 'Verification saved.');
      setRefresh((value) => value + 1);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy('');
    }
  }

  const families = new Map<string, { name: string; rows: Activity[] }>();
  const activityRows = data && data.section !== 'tithes' ? data.rows : [];
  const pendingCount = activityRows.filter((row) => row.canVerify).length;
  const displayedRows = onlyActionable ? activityRows.filter((row) => row.canVerify)
    : [...activityRows].sort((a, b) => Number(b.canVerify) - Number(a.canVerify));
  for (const row of displayedRows) {
    const family = families.get(row.familyId) || { name: row.family, rows: [] };
    family.rows.push(row);
    families.set(row.familyId, family);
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
      <button type="button" className="text-button" onClick={onBack}>Back to StelliChurch</button>
      <h2>StelliCheck</h2>
      <nav className="module-tabs" aria-label="StelliCheck sections">
        {sections.map((item) => <button type="button" key={item} className={item === section ? 'active' : ''}
          aria-pressed={item === section} disabled={Boolean(busy)}
          onClick={() => {
            onSection(item);
            setStatus('');
            setError('');
            setOnlyActionable(false);
          }}>{CHECK_LABELS[item]}</button>)}
      </nav>
      {groups.length > 1 && <label>Group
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
      {groups.length === 1 && <p>Group <strong>{groups[0].name}</strong></p>}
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
    {data?.group && data.section !== 'tithes' && <>
      {!families.size && <p>{onlyActionable ? 'No submissions need your verification for this period.'
        : 'No active members in this group.'}</p>}
      {[...families.entries()].map(([id, family]) => <section className="panel" key={id}>
        <h3>{family.name}</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Member</th><th>Activity</th><th>Submissions</th><th>Verification</th><th>Evidence</th><th>Action</th></tr></thead>
            <tbody>{family.rows.map((row) => {
              const key = row.id + ':' + row.habit;
              return <tr key={key}>
                <td><strong>{row.name}</strong><small>{row.pcm}</small></td>
                <td>{row.habit}</td><td>{row.submitted}</td>
                <td><span className={'badge ' + (row.submitted && row.progress >= row.target ? 'confirmed' : 'pending')}>
                  {indicator(row.progress, row.target, Boolean(row.submitted))}
                </span></td>
                <td>
                  <AttachmentList ids={row.attachments} />
                  {row.answers.length > 0 && <details open>
                    <summary>Read iSpeak answer</summary>
                    {row.answers.map((answer, index) => <p className="review-answer" key={index}>{answer}</p>)}
                  </details>}
                  {row.habit === 'iNote' && row.submitted > 0 && !row.attachments.length && <small>No attachment submitted</small>}
                </td>
                <td>{row.canVerify && <button type="button" className="button secondary" disabled={Boolean(busy)}
                  aria-label={'Verify ' + row.habit + ' for ' + row.name}
                  onClick={() => void update(key, { member: row.id, habit: row.habit, evidenceVersion: row.evidenceVersion })}>
                  {busy === key ? 'Verifying…' : 'Verify'}
                </button>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </section>)}
    </>}
  </div>;
}
