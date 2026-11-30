'use client';
import { useState, type FormEvent } from 'react';
import { LIFE_CATALOG, trackerFor } from '@/lib/stelli-life';

export default function LifeAdmin({ state, act }: { state: any; act: (body: any) => Promise<any> }) {
  const [type, setType] = useState<string>('iEat');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const policy = state.life.policy;
  const settings = state.life.overrides[type] || {};
  const fallback = LIFE_CATALOG.find(([id]) => id === type);
  const tracker = trackerFor(type);
  const allowed = tracker === 'weight' ? ['weekly'] :
    ['water', 'calories', 'avoid', 'intake', 'meals', 'sleep', 'nap'].includes(tracker)
      ? ['daily'] : ['daily', 'weekly', 'monthly'];
  async function save(event: FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault();
    setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    try {
      await act({ ...Object.fromEntries(form), action, type, cadences: form.getAll('cadences'),
        calorieReward: form.get('calorieReward') === 'on', retired: form.get('retired') === 'on' });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <>
    {error && <p className="error" role="alert">{error}</p>}
    <section className="panel">
      <h2>StelliLife and daily streak policy</h2>
      <p className="muted">Use approved fragment amounts. A zero amount records completion and streaks without awarding new fragments.</p>
      {policy && <p className="fine-print">Policy version {policy.version} · Effective {policy.effective}</p>}
      <form key={policy?.version || 0} className="inline-form" onSubmit={(e) => save(e, 'lifePolicy')}>
        <label>StelliLife fragments per completion<input name="base" type="number" min="0" max="10000" required defaultValue={policy?.base ?? 0} /></label>
        <label>Fragments per daily streak milestone<input name="streak" type="number" min="0" max="10000" required defaultValue={policy?.streak ?? 0} /></label>
        <label>StelliLife daily correction days<input name="dailyDays" type="number" min="0" max="1" required defaultValue={policy?.dailyDays ?? 0} /></label>
        <label>StelliLife weekly/monthly correction minutes<input name="periodMinutes" type="number" min="0" max="1440" required defaultValue={policy?.periodMinutes ?? 0} /></label>
        <label className="check-card wide"><input name="calorieReward" type="checkbox" defaultChecked={policy?.calorieReward} />Approved iCCount completion rewards</label>
        <button className="button primary" disabled={busy}>Save policy</button>
      </form>
    </section>
    <section className="panel spaced">
      <h2>StelliCard library settings</h2>
      <label>Card<select value={type} onChange={(e) => setType(e.target.value)}>
        {LIFE_CATALOG.map(([id]) => <option key={id}>{id}</option>)}
      </select></label>
      <form key={type} className="inline-form" onSubmit={(e) => save(e, 'lifeTemplate')}>
        <label>Category<input name="category" maxLength={80} defaultValue={settings.category || fallback?.[1]} required /></label>
        <fieldset className="wide">
          <legend>Published cadence</legend>
          {allowed.map((value) => <label className="check-card" key={value}>
            <input type="checkbox" name="cadences" value={value} defaultChecked={!settings.cadences?.length || settings.cadences.includes(value)} />{value}
          </label>)}
        </fieldset>
        <label className="check-card wide"><input type="checkbox" name="retired" defaultChecked={settings.retired} />Retire for new commitments</label>
        <button className="button primary" disabled={busy}>Save library settings</button>
      </form>
    </section>
  </>;
}
