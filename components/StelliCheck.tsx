'use client';

import { useEffect, useState } from 'react';
import { addDays } from '@/lib/cards';
import { churchDate, weekStart } from '@/lib/domain';
import { CHECK_LABELS, type CheckSection } from '@/lib/stelli-check';
import AttachmentList from './AttachmentList';

type Activity = {
  id: string; pcm: string; name: string; habit: string; familyId: string; family: string;
  submitted: number; progress: number; target: number; canVerify: boolean; attachments: string[];
};
type Finance = {
  id?: string; name?: string; signature: string; verified: boolean; canVerify: boolean;
  count: number; reconciled: number; amounts: Record<string, number>; groupReady?: boolean;
};
type Snapshot = { section: CheckSection; period: string; sections: CheckSection[] } & (
  { section: 'tithes'; rows: Finance[]; consolidated: Finance | null } |
  { section: 'care' | 'family' | 'share'; rows: Activity[]; elevatedShare: boolean }
);
const money = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const financialLabels = { gift: 'Gift', offering: 'Offering', tithes: 'Tithes', bob: 'Breaking of Bread', net: 'Net' };
function indicator(progress: number, target: number, submitted: boolean) {
  if (!submitted) return 'No submission';
  return progress >= target ? progress + '/' + target + ' Verified' : progress + '/' + target + ' Pending';
}

export default function StelliCheck({ sections, section, onSection, admin }: {
  sections: CheckSection[]; section: CheckSection; onSection: (section: CheckSection) => void; admin: boolean;
}) {
  const today = churchDate();
  const [week, setWeek] = useState(weekStart(today));
  const [month, setMonth] = useState(today.slice(0, 7));
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('');
  const [onlyActionable, setOnlyActionable] = useState(false);
  const period = section === 'share' ? month : week;
  const data = snapshot?.section === section && snapshot.period === period ? snapshot : undefined;
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/stelli-check?' + new URLSearchParams({ section, period }), { signal: controller.signal })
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
  }, [section, period, refresh]);

  async function update(key: string, action: Record<string, unknown>) {
    setError('');
    setStatus('');
    setBusy(key);
    try {
      const response = await fetch('/api/stelli-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section, period, ...action }),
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

  function financial(row: Finance, stage: 'group' | 'church') {
    const id = row.id || '';
    const key = stage + ':' + id;
    return <section key={key} className="panel">
      <div className="section-heading">
        <h3>{row.name || 'Church-wide summary'}</h3>
        <span className={'badge ' + (row.verified ? 'confirmed' : 'pending')}>
          {indicator(Number(row.verified), 1, Boolean(row.count))}
        </span>
      </div>
      <p>{row.count} {row.count === 1 ? 'declaration' : 'declarations'} · {row.reconciled} reconciled</p>
      {row.count > 0 && <dl className="amount-breakdown">
        {Object.entries(financialLabels).map(([field, label]) => <div key={field}>
          <dt>{label}</dt><dd>{money.format(row.amounts[field] / 100)}</dd>
        </div>)}
      </dl>}
      {stage === 'church' && row.count > 0 && !row.groupReady && <p>Awaiting group verification.</p>}
      {row.canVerify && <button type="button" className="button secondary" disabled={Boolean(busy)}
        onClick={() => void update(key, { stage, group: id, signature: row.signature })}>
        {busy === key ? 'Verifying…' : stage === 'church' ? 'Verify church summary' : 'Verify group summary'}
      </button>}
    </section>;
  }

  return <div className="ministry">
    <section className="panel">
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
    {data?.section === 'tithes' && <>
      {data.consolidated && financial(data.consolidated, 'church')}
      {data.rows.map((row) => financial(row, 'group'))}
      {!data.rows.length && <p>No finance groups assigned for this view.</p>}
    </>}
    {data && data.section !== 'tithes' && <>
      {!families.size && <p>{onlyActionable ? 'No submissions need your verification for this period.'
        : 'No members in your assigned scope.'}</p>}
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
                <td><AttachmentList ids={row.attachments} /></td>
                <td>{row.canVerify && <button type="button" className="button secondary" disabled={Boolean(busy)}
                  aria-label={'Verify ' + row.habit + ' for ' + row.name}
                  onClick={() => void update(key, { member: row.id, habit: row.habit })}>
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
