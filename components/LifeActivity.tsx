'use client';
import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { activityLocalTime, dueIntakes, lifeDeadline, localInstant, mealNames, trackerFor, type LifeConfig, type LifeEntry } from '@/lib/stelli-life';

type AmountRow = { label: string; amount: string | number };
type Meal = { name: string; eaten?: boolean; healthy?: boolean | null };
type Dose = { taken?: boolean; time?: string; takenAt?: string; notes?: string };
type Exercise = { name: string; load?: string | number; unit: string; sets?: string | number; reps?: string | number; done?: boolean };
const pick = (value: unknown) => value === true ? 'yes' : value === false ? 'no' : '';
const answer = (value: string) => value === 'yes' ? true : value === 'no' ? false : undefined;
function YesNo({ value, onChange, label }: { value: unknown; onChange: (value?: boolean) => void; label: string }) {
  return <label>{label}<select value={pick(value)} onChange={(e) => onChange(answer(e.target.value))}>
    <option value="">Choose</option><option value="yes">Yes</option><option value="no">No</option>
  </select></label>;
}

export default function LifeActivity({ type, card, day, config, entry, editable, guides, now, close, act }: {
  type: string; card: string; day: string; config: LifeConfig; entry?: LifeEntry; editable: boolean;
  guides: { id: string; title: string; url: string }[]; now: Date; close: () => void; act: (body: any) => Promise<any>;
}) {
  const tracker = trackerFor(type);
  const values = entry?.data.values ?? {};
  const [request] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [done, setDone] = useState<boolean | undefined>(values.done as boolean | undefined);
  const [fullLog, setFullLog] = useState(values.fullLog === true);
  const [endedEarly, setEndedEarly] = useState(values.endedEarly === true);
  const [start, setStart] = useState(() => activityLocalTime(values.start, values.startAt, config.zone));
  const [end, setEnd] = useState(() => activityLocalTime(values.end, values.endAt, config.zone));
  const [entries, setEntries] = useState<AmountRow[]>((values.entries as AmountRow[] | undefined) ?? []);
  const [meals, setMeals] = useState<Meal[]>(() => {
    const saved = values.meals as Meal[] | undefined;
    return [...mealNames.slice(0, 3).map((name) => saved?.find((meal) => meal.name === name) ?? { name }),
      ...(saved ?? []).filter((meal) => meal.name === 'Snack')];
  });
  const [doses, setDoses] = useState<Record<string, Dose>>(() => Object.fromEntries(
    Object.entries((values.doses as Record<string, Dose> | undefined) ?? {}).map(([key, dose]) =>
      [key, { ...dose, time: activityLocalTime(dose.time, dose.takenAt, config.zone) }]),
  ));
  const [exercises, setExercises] = useState<Exercise[]>((values.exercises as Exercise[] | undefined) ??
    config.exercises?.map(({ name, unit }) => ({ name, unit })) ?? []);
  const [napInterval, setNapInterval] = useState(Boolean(start));
  const elapsedStart = localInstant(start, config.zone);
  const elapsedEnd = localInstant(end, config.zone);
  const elapsed = elapsedStart && elapsedEnd && elapsedEnd > elapsedStart
    ? Math.round((+elapsedEnd - +elapsedStart) / 60000) : null;
  const aggregate = tracker === 'water' || tracker === 'calories';
  const total = aggregate ? entries.reduce((sum, row) => sum + (Number(row.amount) || 0), 0) : 0;
  const quantityUnit = tracker === 'water' ? 'mL' : 'kcal';
  const updateMeal = (index: number, patch: Partial<Meal>) => setMeals((rows) =>
    rows.map((row, i) => index === i ? { ...row, ...patch } : row));
  const updateExercise = (index: number, patch: Partial<Exercise>) => setExercises((rows) =>
    rows.map((row, i) => index === i ? { ...row, ...patch } : row));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError('');
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const draft = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'draft';
    try {
      await act({ action: 'lifeLog', id: card, day, request, version: entry?.version, draft,
        values: { ...fields, ...((tracker === 'nap' && !napInterval) ? {} : { start, end }),
          done, entries, fullLog, meals: meals.filter((meal) => meal.eaten !== undefined), doses, exercises, endedEarly } });
      close();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const interval = tracker === 'sleep' || tracker === 'fast' || (tracker === 'nap' && napInterval);
  const requiresActual = ['weight', 'lift', 'session'].includes(tracker) || (tracker === 'goal' && config.rule !== 'done');
  const needsActual = !interval && (requiresActual || tracker === 'goal' || (Boolean(config.time) && tracker !== 'intake'));
  return <div className="modal-backdrop" onClick={close}>
    <section className="modal standard-stellicard" role="dialog" aria-modal="true" aria-labelledby="life-log-title"
      onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
      <header className="modal-header">
        <div><span className="eyebrow">iAct · {day}</span><h2 id="life-log-title">{config.title}</h2></div>
        <button type="button" className="icon-button" aria-label="Close activity" onClick={close}><X /></button>
      </header>
      <p>{config.success}</p>
      <p className="fine-print">
        {config.cadence === 'daily' ? config.time && (tracker === 'sleep' ? 'Planned wake time ' : 'Planned time ') + config.time + ' · ' : 'Timing target ' + lifeDeadline(config, day) + ' at ' + config.time + ' · '}
        {config.startTime && (tracker === 'sleep' ? 'Planned bedtime ' : 'Planned start ') + config.startTime + ' · '}{config.zone}
      </p>
      {guides.length > 0 && <div className="inline-actions" aria-label="StelliCoach guides">
        {guides.map((guide) => <a className="text-button" key={guide.id} href={guide.url} target="_blank" rel="noreferrer">{guide.title}</a>)}
      </div>}
      {config.link && <a className="text-button" href={config.link} target="_blank" rel="noreferrer">Open learning resource</a>}
      {!editable && <p className="fine-print">This occurrence is read-only.</p>}
      <form onSubmit={submit}>
        <fieldset disabled={!editable || busy}>
          {needsActual && <label>Actual date and time ({config.zone})<input type="datetime-local" name="actualAt"
            required={requiresActual}
            defaultValue={activityLocalTime(values.actualLocal, values.actualAt, config.zone)} /></label>}
          {tracker === 'nap' && <label className="check-card"><input type="checkbox" checked={napInterval}
            onChange={(e) => setNapInterval(e.target.checked)} />Record start and end times</label>}
          {interval && <>
            <div className="form-grid">
              <label>{tracker === 'fast' ? 'Actual last intake' : 'Actual start'}<input type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} /></label>
              <label>{tracker === 'fast' ? 'Actual next intake' : 'Actual end'}<input type="datetime-local" required value={end} onChange={(e) => setEnd(e.target.value)} /></label>
            </div>
            {elapsed !== null && <p className="fine-print">Elapsed {elapsed} minutes</p>}
            {elapsedEnd && elapsedEnd > now && <p className="fine-print">Save a draft now and finalize after the activity ends.</p>}
            {tracker === 'fast' && elapsedStart && !end && elapsedStart <= now &&
              <p className="fine-print">Running interval · {Math.floor((+now - +elapsedStart) / 60000)} minutes</p>}
            {tracker === 'fast' && <label className="check-card"><input type="checkbox" checked={endedEarly} onChange={(e) => setEndedEarly(e.target.checked)} />Ended early</label>}
          </>}
          {(tracker === 'sleep' || tracker === 'session' || (tracker === 'nap' && !napInterval) || tracker === 'lift') &&
            <label>{tracker === 'sleep' ? 'Actual minutes asleep' : 'Actual minutes'}<input name="minutes" type="number" min="1"
              required={tracker !== 'lift'} defaultValue={String(values.minutes ?? '')} /></label>}
          {tracker === 'session' && <>
            <label>Activity<input name="activity" required defaultValue={String(values.activity || type)} /></label>
            {type === 'iSweat' && <label>Distance (km, optional)<input name="distance" type="number" min="0.01" step="any" defaultValue={String(values.distance ?? '')} /></label>}
          </>}
          {(tracker === 'avoid' || tracker === 'session' || (tracker === 'nap' && !napInterval) ||
            (tracker === 'goal' && config.rule === 'done')) &&
            <YesNo value={done} onChange={setDone} label={tracker === 'avoid' ? 'Did you avoid the behavior?' : 'Did you complete it?'} />}
          {tracker === 'goal' && <>
            {config.rule !== 'done' && <label>Actual {config.rule === 'quantity' ? config.unit : config.rule}
              <input name="amount" required type="number" min={config.rule === 'quantity' ? '0.01' : '1'} step={config.rule === 'quantity' ? 'any' : 1} defaultValue={String(values.amount ?? '')} /></label>}
            <label>Result or deliverable (optional)<textarea name="result" maxLength={4000} defaultValue={String(values.result ?? '')} /></label>
          </>}
          {tracker === 'weight' && <div className="form-grid">
            <label>Weight<input name="weight" required type="number" min="0.01" step="any" defaultValue={String(values.weight ?? '')} /></label>
            <label>Unit<select name="weightUnit" defaultValue={String(values.weightUnit || 'kg')}><option>kg</option><option>lb</option></select></label>
          </div>}
          {aggregate && <>
            {entries.map((row, i) => <div className="form-grid" key={i}>
              <label>{tracker === 'water' ? 'Intake' : 'Meal'} {i + 1} label
                <input value={row.label} onChange={(e) => setEntries(entries.map((old, n) => n === i ? { ...old, label: e.target.value } : old))} /></label>
              <label>Amount ({quantityUnit})<input required min="1" type="number" value={row.amount}
                onChange={(e) => setEntries(entries.map((old, n) => n === i ? { ...old, amount: e.target.value } : old))} /></label>
              <button className="text-button" type="button" onClick={() => setEntries(entries.filter((_, n) => n !== i))}>Remove entry {i + 1}</button>
            </div>)}
            <div className="inline-actions">
              <button type="button" className="button secondary" disabled={entries.length >= 100}
                onClick={() => setEntries([...entries, { label: '', amount: '' }])}>Add {tracker === 'water' ? 'intake' : 'meal'}</button>
              {tracker === 'water' && config.glass && <button type="button" className="text-button" disabled={entries.length >= 100}
                onClick={() => setEntries([...entries, { label: 'Glass', amount: config.glass! }])}>Add glass ({config.glass} mL)</button>}
            </div>
            <p aria-live="polite"><strong>{total} {quantityUnit}</strong> · {entries.length} entries · Target {config.target} {quantityUnit}
              {tracker === 'calories' && config.target !== null && ' · Difference ' + (total - config.target) + ' kcal'}</p>
            {tracker === 'calories' && <label className="check-card"><input type="checkbox" checked={fullLog} onChange={(e) => setFullLog(e.target.checked)} />I recorded all my intake for this day</label>}
          </>}
          {tracker === 'meals' && <>
            {meals.map((meal, i) => <div className="form-grid" key={i}>
              <YesNo label={'Did you eat ' + (meal.name === 'Snack' ? 'snack ' + (i - 2) : meal.name.toLowerCase()) + '?'} value={meal.eaten}
                onChange={(eaten) => updateMeal(i, { eaten, healthy: eaten ? meal.healthy : null })} />
              {meal.eaten && <YesNo label={meal.name + ' · Was it a healthy choice?'} value={meal.healthy} onChange={(healthy) => updateMeal(i, { healthy })} />}
              {meal.name === 'Snack' && <button className="text-button" type="button" onClick={() => setMeals(meals.filter((_, n) => n !== i))}>Remove snack</button>}
            </div>)}
            <button className="text-button" type="button" disabled={meals.length >= 60} onClick={() => setMeals([...meals, { name: 'Snack' }])}>Add snack</button>
            <p aria-live="polite">{meals.filter((meal) => meal.eaten === true).length} eating occasions</p>
          </>}
          {tracker === 'intake' && dueIntakes(config, day).map((dose) => {
            const value = doses[dose.key] ?? {};
            const update = (patch: Partial<Dose>) => setDoses((old) => ({ ...old, [dose.key]: { ...value, ...patch } }));
            return <div className="panel spaced" key={dose.key}>
              <h3>{dose.name} · {dose.time || 'As needed'}{!dose.required && ' · Optional'}</h3>
              {dose.instructions && <p>{dose.instructions}</p>}
              <YesNo label="Taken?" value={value.taken} onChange={(taken) => update({ taken })} />
              {value.taken && <label>Actual time ({config.zone})<input type="datetime-local" required value={value.time || ''} onChange={(e) => update({ time: e.target.value })} /></label>}
              <label>Intake note (optional)<textarea maxLength={500} value={value.notes || ''} onChange={(e) => update({ notes: e.target.value })} /></label>
            </div>;
          })}
          {tracker === 'lift' && exercises.map((exercise, i) => <div className="form-grid" key={i}>
            <label>Exercise<input required value={exercise.name} onChange={(e) => updateExercise(i, { name: e.target.value })} /></label>
            <YesNo label="Completed?" value={exercise.done} onChange={(done) => updateExercise(i, { done })} />
            <label>Actual load<input type="number" min="0.01" step="any" value={exercise.load ?? ''} onChange={(e) => updateExercise(i, { load: e.target.value })} /></label>
            <label>Unit<select value={exercise.unit} onChange={(e) => updateExercise(i, { unit: e.target.value })}><option>kg</option><option>lb</option></select></label>
            <label>Sets<input type="number" min="1" value={exercise.sets ?? ''} onChange={(e) => updateExercise(i, { sets: e.target.value })} /></label>
            <label>Reps<input type="number" min="1" value={exercise.reps ?? ''} onChange={(e) => updateExercise(i, { reps: e.target.value })} /></label>
          </div>)}
          {tracker === 'lift' && <button className="text-button" type="button" disabled={exercises.length >= 50}
            onClick={() => setExercises([...exercises, { name: '', unit: 'kg' }])}>Add exercise</button>}
          <label>Notes (optional)<textarea name="notes" maxLength={4000} defaultValue={String(values.notes || '')} /></label>
        </fieldset>
        <section className="panel spaced">
          <h3>iLog</h3>
          {entry && <p>{entry.data.summary}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="inline-actions">
            {editable && <button className="button primary" disabled={busy}>{entry && entry.status !== 'draft' ? 'Save correction' : 'Finalize activity'}</button>}
            {editable && (!entry || entry.status === 'draft') && <button className="button secondary" type="submit" value="draft" formNoValidate disabled={busy}>Save draft</button>}
            <button className="text-button" type="button" onClick={close}>Close</button>
          </div>
        </section>
      </form>
    </section>
  </div>;
}
