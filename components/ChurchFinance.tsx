'use client';

import { useEffect, useRef, useState } from 'react';
import { addDays } from '@/lib/cards';
import { churchDate } from '@/lib/domain';

type Tab = 'group' | 'groupSummary' | 'church' | 'expense';
type Entry = {
  id: string; name: string; pcm: string; group_decision: string | null; church_decision: string | null;
  review_stages: string[]; was_flagged: boolean; group_feedback: string | null; church_feedback: string | null; data: { amounts?: Record<string, number> };
};
type Bob = { id: string; amount_cents: string; reason: string; status: string; response: string };
type Report = {
  id: string; name: string; signature: string; status: string; canSubmit: boolean;
  differentChurchReviewer: boolean; groupNote: string; churchNote: string;
  submittedAmounts: Record<string, number> | null;
  level2Bob: number; level2BobReason: string; careGroupTotal: number;
  count: number; groupVerified: number; amounts: Record<string, number>; entries: Entry[]; bob: Bob[];
};
type Snapshot = {
  period: string; admin: boolean; church: boolean; churchWrite: boolean; churchReviewOpen: boolean; receiptFolderReady: boolean; reports: Report[];
  unassigned: { id: string; name: string; pcm: string; amount: number }[];
  expenses: { id: string; expense_date: string; description: string; amount_cents: string;
    receipt_name: string; receipt_drive_id: string }[];
};
const tabs: [Tab, string][] = [
  ['group', 'StelliTithesCheck'], ['groupSummary', 'iTithesSummary'],
  ['church', 'StelliTreasure'], ['expense', 'StelliEx'],
];
const amounts = { gift: 'Gift', offering: 'Offering', tithes: 'Tithes', bob: 'Breaking of Bread', net: 'Net giving' };
const statuses: Record<string, string> = {
  draft: 'In group review', submitted: 'Awaiting church audit', correction: 'Correction requested',
  verified: 'Church verified', changed: 'Entries changed · review again',
  confirmed: 'Verified', flagged: 'Correction requested', pending: 'Pending', approved: 'Approved', declined: 'Declined',
};
const currency = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const money = (value: number | string = 0) => currency.format(Number(value) / 100);

function Totals({ values }: { values: Record<string, number> }) {
  return <dl className="amount-breakdown">
    {Object.entries(amounts).map(([field, label]) => <div key={field}>
      <dt>{label}</dt><dd>{money(values[field])}</dd>
    </div>)}
  </dl>;
}

export default function ChurchFinance({ day, groupAudit, churchAudit, revision, onReview }: {
  day: string; groupAudit: boolean; churchAudit: boolean; revision: number;
  onReview: (row: Entry & { selected_stage: 'groupAuditor' | 'churchAuditor' }) => void;
}) {
  const today = churchDate();
  const [tab, setTab] = useState<Tab>(groupAudit ? 'group' : 'church');
  const [date, setDate] = useState(day > today ? today : day);
  const [group, setGroup] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const expenseId = useRef('');
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/church-finance?' + new URLSearchParams({ period: date }), { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw Error(result.error);
        if (!controller.signal.aborted) setSnapshot(result);
      }).catch((failure) => {
        if (!controller.signal.aborted) { setSnapshot(undefined); setError(failure.message); }
      });
    return () => controller.abort();
  }, [date, reload, revision]);

  async function submit(event: React.FormEvent<HTMLFormElement>, action: string, extra: Record<string, unknown> = {}) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const isExpense = action === 'expense';
    if (isExpense) {
      expenseId.current ||= crypto.randomUUID();
      fields.set('requestId', expenseId.current);
    }
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const response = await fetch('/api/church-finance', {
        method: 'POST',
        ...(isExpense ? { body: fields } : {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, period: snapshot?.period, ...Object.fromEntries(fields), ...extra }),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      form.reset();
      if (isExpense) {
        expenseId.current = '';
        setDate(String(fields.get('date')));
      }
      setNotice(isExpense ? 'Expense saved.' : 'Saved.');
      setReload((value) => value + 1);
    } catch (failure) {
      setError((failure as Error).message);
      setReload((value) => value + 1);
    } finally { setBusy(false); }
  }

  const available = snapshot?.reports.filter((report) => tab === 'group' || tab === 'groupSummary'
    ? report.canSubmit || churchAudit : ['submitted', 'verified', 'correction', 'changed'].includes(report.status)) ?? [];
  const active = available.find((report) => report.id === group) ?? available[0];
  const displayedAmounts = tab === 'church' ? active?.submittedAmounts : active?.amounts;
  return <div className="church-finance">
    <section className="panel">
      <nav className="module-tabs" aria-label="StelliTithes audit and finance">
        {tabs.filter(([key]) => key === 'group' || key === 'groupSummary' ? groupAudit || churchAudit : churchAudit).map(([key, label]) =>
          <button type="button" key={key} aria-pressed={tab === key} className={tab === key ? 'active' : ''}
            onClick={() => { setTab(key); setError(''); setNotice(''); }}>{label}</button>)}
      </nav>
      <h2>{tabs.find(([key]) => key === tab)?.[1]}</h2>
      <label>Choose a date in the reporting week
        <input type="date" max={today} value={date} disabled={busy}
          onChange={(event) => {
            if (!event.target.value) return;
            setSnapshot(undefined); setDate(event.target.value); setError(''); setNotice('');
          }} />
      </label>
      {snapshot && <p className="muted">{snapshot.period} – {addDays(snapshot.period, 6)}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="success">{notice}</p>}
    </section>
    {!snapshot && !error && <p role="status">Loading finance records…</p>}
    {snapshot && ['group', 'groupSummary', 'church'].includes(tab) && <>
      {tab === 'church' && <section className="panel">
        <h3>Care group audit queue</h3>
        {!available.length && <p>No care groups are available.</p>}
        <div className="table-wrap"><table>
          <thead><tr><th>Care group</th><th>Entries</th><th>CareGroupTotal</th><th>Status</th><th>BoB requests</th></tr></thead>
          <tbody>{available.map((report) => <tr key={report.id}>
            <td><button type="button" className="text-button" onClick={() => setGroup(report.id)}>{report.name}</button></td>
            <td>{report.count}</td><td>{money(report.careGroupTotal)}</td><td>{statuses[report.status]}</td>
            <td>{report.bob.filter((request) => request.status === 'pending').length} pending</td>
          </tr>)}</tbody>
        </table></div>
      </section>}
      {active ? <section className="panel">
        <label>Care group
          <select value={active.id} onChange={(event) => setGroup(event.target.value)}>
            {available.map((report) => <option key={report.id} value={report.id}>{report.name}</option>)}
          </select>
        </label>
        <h3>{active.name} giving summary</h3>
        <p>{active.groupVerified} of {active.count} declarations group verified · {statuses[active.status]}</p>
        {displayedAmounts && <Totals values={displayedAmounts} />}
        {active.groupNote && <p className="review-answer"><strong>Group notes</strong> {active.groupNote}</p>}
        {active.churchNote && <p className="review-answer"><strong>Church feedback</strong> {active.churchNote}</p>}
        {tab === 'group' && (active.count ? <div className="table-wrap"><table>
          <thead><tr><th>Member</th><th>Declared net</th><th>Group review</th><th>Church entry review</th><th>Action</th></tr></thead>
          <tbody>{active.entries.map((row) => <tr key={row.id}>
            <td><strong>{row.name}</strong><small>{row.pcm}</small></td>
            <td>{money(row.data.amounts?.net)}</td>
            <td>{!row.group_decision && row.was_flagged ? 'Pending Reverification' : statuses[row.group_decision ?? 'pending']}{row.group_feedback && <small>{row.group_feedback}</small>}</td>
            <td>{statuses[row.church_decision ?? 'pending']}{row.church_feedback && <small>{row.church_feedback}</small>}</td>
            <td><button className="button secondary" type="button"
              onClick={() => onReview({ ...row, selected_stage: row.review_stages.includes('groupAuditor') ? 'groupAuditor' : 'churchAuditor' })}>Open iTithesSummary</button></td>
          </tr>)}</tbody>
        </table></div> : <p className="muted">No declarations for this group and week.</p>)}
        {tab !== 'group' && displayedAmounts && <dl className="amount-breakdown">
          <div><dt>Total GoT (Gift, Offering and Tithes)</dt><dd>{money(displayedAmounts.gift + displayedAmounts.offering + displayedAmounts.tithes)}</dd></div>
          <div><dt>Total Level 1 BoB</dt><dd>{money(displayedAmounts.bob)}</dd></div>
          <div><dt>Level 2 BoB Amount</dt><dd>{money(active.level2Bob)}</dd></div>
          {active.level2BobReason && <div><dt>Level 2 BoB Reason</dt><dd>{active.level2BobReason}</dd></div>}
          <div><dt>CareGroupTotal</dt><dd>{money(active.careGroupTotal)}</dd></div>
        </dl>}
        {tab === 'groupSummary' && active.canSubmit && active.count > 0 && ['draft', 'changed', 'correction'].includes(active.status) &&
          <form key={'group:' + active.id} onSubmit={(event) => submit(event, 'submitGroup', { group: active.id, signature: active.signature })}>
            <label>Level 2 BoB Amount (PHP) <input name="level2Bob" type="number" min="0" max="99999999.99" step=".01" defaultValue={(active.level2Bob / 100).toFixed(2)} /></label>
            <label>Level 2 BoB Reason <textarea name="level2BobReason" maxLength={2000} defaultValue={active.level2BobReason} /></label>
            <label>Notes for church auditor <textarea name="note" maxLength={2000} /></label>
            <button className="button primary" disabled={busy || active.groupVerified !== active.count ||
              active.entries.some((row) => row.church_decision === 'flagged')}>Submit to Church-Level Auditor</button>
          </form>}
        {tab === 'church' && snapshot.churchWrite && snapshot.churchReviewOpen && active.differentChurchReviewer && active.status === 'submitted' &&
          <form key={'church:' + active.id} onSubmit={(event) => submit(event, 'reviewChurch', { group: active.id, signature: active.signature })}>
            <label>Decision <select name="decision"><option value="verified">Verify summary</option>
              <option value="correction">Return to group for correction</option></select></label>
            <label>Feedback <textarea name="note" maxLength={2000} placeholder="Required when returning for correction" /></label>
            <button className="button primary" disabled={busy}>Save church audit</button>
          </form>}
        {tab === 'church' && snapshot.churchWrite && active.status === 'submitted' && !snapshot.churchReviewOpen &&
          <p>Church auditor review opens Sunday at 6:00 PM Manila time.</p>}
        {tab === 'church' && snapshot.churchWrite && active.status === 'submitted' && !active.differentChurchReviewer &&
          <p>A different church auditor must review this summary.</p>}
      </section> : tab === 'group' && <p>No care groups have been assigned to you for audit.</p>}
      {active && tab !== 'group' && <section className="panel">
        <h3>Breaking of Bread requests · {active.name}</h3>
        {active.bob.length === 0 && <p className="muted">No requests for this week.</p>}
        {active.bob.map((item) => <article className="ministry-entry" key={item.id}>
          <strong>{money(item.amount_cents)} · {statuses[item.status]}</strong>
          <p>{item.reason}</p>{item.response && <p>{item.response}</p>}
          {tab === 'church' && snapshot.churchWrite && item.status === 'pending' &&
            <form onSubmit={(event) => submit(event, 'reviewBob', { group: active.id, id: item.id })}>
              <label>Decision <select name="decision"><option value="approved">Approve</option>
                <option value="declined">Decline</option></select></label>
              <label>Response <textarea name="note" maxLength={2000} placeholder="Required when declining" /></label>
              <button className="button secondary" disabled={busy}>Record decision</button>
            </form>}
        </article>)}
        {tab === 'groupSummary' && active.canSubmit && !active.bob.some((item) => item.status === 'pending') &&
          <form key={'bob:' + active.id} onSubmit={(event) => submit(event, 'requestBob', { group: active.id })}>
            <label>Amount requested (PHP) <input name="amount" type="number" step=".01" min=".01" required /></label>
            <label>Reason <textarea name="note" maxLength={2000} required /></label>
            <button className="button secondary" disabled={busy}>Request BoB from church</button>
          </form>}
      </section>}
      {tab === 'church' && snapshot.unassigned.length > 0 && <section className="panel">
        <h3>Unassigned declarations</h3>
        <p>Assign these declarations to a care group before group review.</p>
        {snapshot.unassigned.map((row) => <article className="ministry-entry" key={row.id}>
          <strong>{row.name} · {row.pcm} · {money(row.amount)}</strong>
          {snapshot.admin && available.length > 0 && <form onSubmit={(event) => submit(event, 'assignCare', { id: row.id })}>
            <label>Care group <select name="group" required defaultValue=""><option value="">Choose a care group</option>
              {available.map((report) => <option key={report.id} value={report.id}>{report.name}</option>)}</select></label>
            <button className="button secondary" disabled={busy}>Assign declaration</button>
          </form>}
        </article>)}
      </section>}
    </>}
    {snapshot?.churchWrite && tab === 'expense' && <section className="panel">
      <h3>Record a church expense</h3>
      <form key={snapshot.period} onSubmit={(event) => submit(event, 'expense')}>
        <label>Expense date <input name="date" type="date" max={today} defaultValue={date} required /></label>
        <label>Description <input name="description" maxLength={2000} required /></label>
        <label>Amount (PHP) <input name="amount" type="number" step=".01" min=".01" max="99999999.99" required /></label>
        {snapshot.receiptFolderReady && <label>Optional receipt image or PDF (up to 10 MB)
          <input name="receipt" type="file" accept=".png,.jpg,.jpeg,.webp,.heic,.pdf" />
        </label>}
        <button className="button primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save expense'}
        </button>
      </form>
    </section>}
    {snapshot && tab === 'expense' && <section className="panel">
      <h3>Expense register</h3>
      {snapshot.expenses.length ? <div className="table-wrap"><table>
        <thead><tr><th>Date</th><th>Expense</th><th>Amount</th><th>Receipt</th></tr></thead>
        <tbody>{snapshot.expenses.map((row) => <tr key={row.id}>
          <td>{row.expense_date}</td><td>{row.description}</td><td>{money(row.amount_cents)}</td>
          <td>{row.receipt_drive_id && <a href={'https://drive.google.com/file/d/' + encodeURIComponent(row.receipt_drive_id) + '/view'}
            target="_blank" rel="noreferrer">{row.receipt_name}</a>}</td>
        </tr>)}</tbody>
      </table></div> : <p className="muted">No expenses recorded for this week.</p>}
    </section>}
  </div>;
}
