'use client';

import { churchDate } from '@/lib/domain';
import { useState, type FormEvent } from 'react';
import { activeCardGrant, type CardUpdateGrant } from '@/lib/card-update-policy';

type Group = { id: string; code: string; name: string };
export default function CardUnlockControls({ member, groups, grants, act }: {
  member?: { id: string; name: string }; groups: Group[]; grants: CardUpdateGrant[];
  act: (data: Record<string, unknown>) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [includeHistory, setIncludeHistory] = useState(false);
  const today = churchDate();
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState(false);
  const ownGrants = grants.filter((grant) => grant.member_id === member?.id);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const mode = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value === 'lock'
      ? 'lock' : form.get('expiry');
    setFeedback('');
    setError(false);
    setBusy(true);
    try {
      const types = form.getAll('types');
      if (!types.length) throw Error('Select at least one card type.');
      await act({ action: 'cardUpdates', targetKind: member ? 'member' : 'group',
        target: member?.id || form.get('group'), types, mode,
        ...(mode !== 'lock' && includeHistory ? { history: {
          from: form.get('historyFrom'), through: form.get('historyThrough'),
        } } : {}),
      });
      setFeedback(mode === 'lock' ? 'Selected cards locked.' : 'Selected cards unlocked.');
    } catch (failure) {
      setFeedback((failure as Error).message);
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return <section className="panel">
    <h2>Unlock Card Updates</h2>
    {member && <p>{member.name}</p>}
    <form onSubmit={submit}>
      {!member && <label>Group
        <select required name="group" defaultValue="">
          <option value="" disabled>Choose a group</option>
          {groups.map((group) => <option key={group.id} value={group.id}>{group.code} · {group.name}</option>)}
        </select>
      </label>}
      <fieldset>
        <legend>Card types</legend>
        {([['light', 'StelliLight'], ['life', 'StelliLife']] as const).map(([type, label]) => {
          const grant = activeCardGrant(ownGrants, type, new Date());
          return <label className="check-card" key={type}>
            <input type="checkbox" name="types" value={type} />{label}
            {member && (grant ? ' · Unlocked' : ' · Standard schedule')}
            {grant?.history_from && grant.history_through && (
              <small>Past records {grant.history_from} through {grant.history_through}</small>
            )}
          </label>;
        })}
      </fieldset>
      <label className="check-card">
        <input type="checkbox" checked={includeHistory} onChange={(event) => setIncludeHistory(event.target.checked)} />
        Limit past activity updates to a date range
      </label>
      <p className="fine-print">By default, an unlock includes past activity dates through today.</p>
      {includeHistory && <fieldset>
        <legend>Past activity dates</legend>
        <label>From <input type="date" name="historyFrom" max={today} required /></label>
        <label>Through <input type="date" name="historyThrough" max={today} required /></label>
      </fieldset>}
      <label>Unlock ends
        <select name="expiry" defaultValue="manual">
          <option value="manual">When manually locked</option>
          <option value="24h">After 24 hours</option>
          <option value="submission">After the next submission for each card type</option>
        </select>
      </label>
      <div className="inline-actions">
        <button className="button primary" value="unlock" disabled={busy}>Unlock selected types</button>
        <button className="button secondary" value="lock" formNoValidate disabled={busy}>Lock selected types</button>
      </div>
      {feedback && <p className={error ? 'error' : undefined} role="status">{feedback}</p>}
    </form>
  </section>;
}
