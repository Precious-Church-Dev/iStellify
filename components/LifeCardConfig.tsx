'use client';
import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import {
  goalRules, mealNames, template, trackerFor, weekdays,
  type Cadence, type ExercisePlan, type IntakeItem, type LifeConfig,
} from '@/lib/stelli-life';

export const ruleLabels = { done: 'Yes / No', minutes: 'Minutes', quantity: 'Quantity with unit', count: 'Count' };
const categories = ['Nutrition', 'Recovery', 'Medication', 'Body tracking', 'Physical activity',
  'Mental wellbeing', 'Hydration', 'Learning', 'Finance', 'Supplements', 'Personal behavior', 'Other'];
const everyDay = [0, 1, 2, 3, 4, 5, 6];
const newItem = (): IntakeItem => ({ name: '', days: everyDay, times: [''], required: true, instructions: '' });
const newExercise = (): ExercisePlan => ({ name: '', load: '', unit: 'kg', sets: '', reps: '' });

export function WeekdayChoices({ value, onChange }: { value: number[]; onChange: (value: number[]) => void }) {
  return <div className="inline-actions">
    {weekdays.map((name, n) => (
      <button type="button" key={name} className={'yes-no ' + (value.includes(n) ? 'yes' : '')}
        aria-pressed={value.includes(n)} onClick={() => onChange(value.includes(n) ? value.filter((d) => d !== n) : [...value, n])}>
        {name.slice(0, 3)}
      </button>
    ))}
  </div>;
}

export function PlannedExercises({ values, onChange }: { values: ExercisePlan[]; onChange: (items: ExercisePlan[]) => void }) {
  const update = (index: number, patch: Partial<ExercisePlan>) =>
    onChange(values.map((item, i) => i === index ? { ...item, ...patch } : item));
  return <fieldset>
    <legend>Planned exercises</legend>
    {values.map((item, i) => <div className="form-grid" key={i}>
      <label>Exercise {i + 1}<input required value={item.name} onChange={(e) => update(i, { name: e.target.value })} /></label>
      <label>Target load<input type="number" min="0.01" step="any" value={item.load} onChange={(e) => update(i, { load: e.target.value })} /></label>
      <label>Unit<select value={item.unit} onChange={(e) => update(i, { unit: e.target.value })}><option>kg</option><option>lb</option></select></label>
      <label>Sets<input type="number" min="1" value={item.sets} onChange={(e) => update(i, { sets: e.target.value })} /></label>
      <label>Reps<input type="number" min="1" value={item.reps} onChange={(e) => update(i, { reps: e.target.value })} /></label>
      <button className="text-button" type="button" onClick={() => onChange(values.filter((_, n) => n !== i))}>Remove exercise {i + 1}</button>
    </div>)}
    <button className="button secondary" type="button" disabled={values.length >= 30}
      onClick={() => onChange([...values, newExercise()])}>Add exercise</button>
  </fieldset>;
}

function IntakePlan({ type, values, onChange }: { type: string; values: IntakeItem[]; onChange: (items: IntakeItem[]) => void }) {
  const update = (index: number, patch: Partial<IntakeItem>) =>
    onChange(values.map((item, i) => i === index ? { ...item, ...patch } : item));
  return <fieldset>
    <legend>{type === 'iMeds' ? 'Medication schedule' : 'Supplement schedule'}</legend>
    {values.map((item, i) => <div className="panel spaced" key={i}>
      <label>Item {i + 1} name<input required maxLength={100} value={item.name} onChange={(e) => update(i, { name: e.target.value })} /></label>
      <label>Personal instructions<textarea maxLength={500} value={item.instructions} onChange={(e) => update(i, { instructions: e.target.value })} /></label>
      <label className="check-card"><input type="checkbox" checked={item.required} onChange={(e) => update(i, { required: e.target.checked })} />Required for completion</label>
      <WeekdayChoices value={item.days} onChange={(days) => update(i, { days })} />
      {item.times.map((time, n) => <div className="inline-actions" key={n}>
        <label>Planned time {n + 1}<input type="time" value={time} onChange={(e) =>
          update(i, { times: item.times.map((old, j) => j === n ? e.target.value : old) })} /></label>
        <button className="text-button" type="button" onClick={() => update(i, { times: item.times.filter((_, j) => j !== n) })}>Remove time</button>
      </div>)}
      <div className="inline-actions">
        <button className="text-button" type="button" disabled={item.times.length >= 12} onClick={() => update(i, { times: [...item.times, ''] })}>Add time</button>
        <button className="text-button" type="button" onClick={() => onChange(values.filter((_, n) => n !== i))}>Remove item {i + 1}</button>
      </div>
    </div>)}
    <button className="button secondary" type="button" disabled={values.length >= 30} onClick={() => onChange([...values, newItem()])}>Add item</button>
  </fieldset>;
}

export type Configure = { type: string; id?: string; revision?: number; request: string; config?: LifeConfig };
export default function LifeCardConfig({
  selected, zone, canSave, needsReason, override, hasBaseline, onBaseline, close, act,
}: {
  selected: Configure; zone: string; canSave: boolean; needsReason: boolean;
  override?: { category?: string; cadences?: Cadence[] };
  hasBaseline: boolean; onBaseline: () => void; close: () => void; act: (body: any) => Promise<any>;
}) {
  const { type, config } = selected;
  const preset = template(type);
  const tracker = trackerFor(type);
  const allowed = tracker === 'weight' ? ['weekly'] :
    ['water', 'calories', 'avoid', 'intake', 'meals', 'sleep', 'nap'].includes(tracker) ? ['daily'] :
      ['daily', 'weekly', 'monthly'];
  const cadences = allowed.filter((value) => !override?.cadences?.length ||
    override.cadences.includes(value as Cadence) || config?.cadence === value);
  const [cadence, setCadence] = useState<Cadence>(config?.cadence ??
    ((cadences.includes(preset?.[2] || 'daily') ? preset?.[2] || 'daily' : cadences[0]) as Cadence));
  const [days, setDays] = useState(config?.days ?? everyDay);
  const [meals, setMeals] = useState(config?.meals ?? mealNames.slice(0, 3));
  const [items, setItems] = useState(config?.items ?? [newItem()]);
  const [exercises, setExercises] = useState(config?.exercises ?? [newExercise()]);
  const [rule, setRule] = useState(config?.rule ?? 'done');
  const [title, setTitle] = useState(config?.title ?? (type === 'custom' ? '' : type));
  const [target, setTarget] = useState(String(config?.target == null ? '' : tracker === 'fast' ? config.target / 60 : config.target));
  const [dueDay, setDueDay] = useState(config && config.cadence === cadence ? config.dueDay : cadence === 'weekly' ? 6 : 1);
  const [time, setTime] = useState(config?.time ?? '');
  const [optional, setOptional] = useState(config?.optional ?? false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const missingBaseline = tracker === 'weight' && !hasBaseline && !config?.baselineId;
  const unit = ({ sleep: 'minutes', nap: 'minutes', fast: 'hours', weight: 'kg', water: 'mL',
    calories: 'kcal', session: 'minutes' } as Record<string, string>)[tracker] || ruleLabels[rule].toLowerCase();
  const showTarget = ['sleep','nap','fast','weight','water','calories','session'].includes(tracker) || (tracker === 'goal' && rule !== 'done');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const draft = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'draft';
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (!draft && needsReason && !String(fields.reason ?? '').trim()) {
      setError('Enter a reason for unlocking this card.');
      return;
    }
    setError(''); setBusy(true);
    try {
      await act({ action: draft ? 'lifeDraft' : 'lifeConfigure', ...selected, reason: fields.reason,
        config: { ...fields, cadence, days, dueDay, time: tracker === 'avoid' ? '' : time,
          meals, items, exercises, rule, optional, healthy: fields.healthy === 'on',
          privateLabel: fields.privateLabel === 'on', target: tracker === 'fast' ? Math.round(Number(target) * 60) : target } });
      close();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <div className="modal-backdrop" onClick={close}>
    <section className="modal standard-stellicard" role="dialog" aria-modal="true" aria-labelledby="life-config-title"
      onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
      <header className="modal-header">
        <div><span className="eyebrow">iBlock</span><h2 id="life-config-title">{type === 'custom' ? 'Custom StelliCard' : 'Configure ' + type}</h2></div>
        <button type="button" className="icon-button" aria-label="Close configuration" onClick={close}><X /></button>
      </header>
      <form className="inline-form" onSubmit={submit}>
        <label>Card title<input name="title" autoFocus required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>Category<input name="category" list="life-categories" required maxLength={80} defaultValue={config?.category || override?.category || preset?.[1] || ''} /></label>
        <datalist id="life-categories">{categories.map((cat) => <option key={cat} value={cat} />)}</datalist>
        <label>Cadence<select value={cadence} onChange={(e) => {
          const next = e.target.value as Cadence; setCadence(next); setDueDay(next === 'weekly' ? 6 : 1);
        }}>{cadences.map((value) => <option key={value}>{value}</option>)}</select></label>
        {cadence === 'daily' ? <fieldset className="wide"><legend>Scheduled weekdays</legend><WeekdayChoices value={days} onChange={setDays} /></fieldset> :
          cadence === 'weekly' ? <label>Due weekday<select value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))}>{weekdays.map((day, i) =>
            <option key={day} value={i}>{day}</option>)}</select></label> :
            <label>Due day of month<input type="number" min="1" max="31" value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))} required />
              <small>Short months use their last day.</small></label>}
        {tracker !== 'avoid' && <label>{tracker === 'sleep' ? 'Planned wake time' : tracker === 'fast' && cadence === 'daily' ?
          'Planned next intake' : cadence === 'daily' ? 'Planned time (optional)' : 'Due time'}
          <input type="time" value={time} required={cadence !== 'daily' || tracker === 'sleep' || tracker === 'fast'} onChange={(e) => setTime(e.target.value)} />
        </label>}
        {['sleep', 'fast'].includes(tracker) && <>
          <label>{tracker === 'sleep' ? 'Planned bedtime' : 'Planned last intake'}<input name="startTime" type="time" required defaultValue={config?.startTime} /></label>
          <label>Timing tolerance (minutes)<input name="tolerance" type="number" min="0" max="1440" required={tracker === 'sleep'} defaultValue={config?.tolerance ?? ''} /></label>
        </>}
        {tracker === 'goal' && <label>Completion rule<select value={rule} onChange={(e) => setRule(e.target.value as typeof rule)}>
          {goalRules.map((item) => <option value={item} key={item}>{ruleLabels[item]}</option>)}</select></label>}
        {showTarget && <label>{type === 'iFit' ? 'Lower target' : 'Target'} ({unit})<input type="number"
          min={['weight', 'fast'].includes(tracker) || rule === 'quantity' ? '0.01' : '1'}
          step={['weight', 'fast'].includes(tracker) || rule === 'quantity' ? 'any' : '1'}
          required value={target} onChange={(e) => setTarget(e.target.value)} /></label>}
        {tracker === 'goal' && rule === 'quantity' && <label>Unit<input name="unit" required maxLength={35} defaultValue={config?.unit} /></label>}
        {type === 'iFit' && <label>Upper target (kg)<input name="maximum" type="number" min="0.01" step="any" required defaultValue={config?.maximum ?? ''} /></label>}
        {tracker === 'weight' && <label>Target date (optional)<input type="date" name="targetDate" defaultValue={config?.targetDate} /></label>}
        {tracker === 'water' && <label>Glass size (mL)<input name="glass" type="number" min="1" defaultValue={config?.glass ?? ''} /></label>}
        {tracker === 'nap' && <label className="check-card"><input type="checkbox" checked={optional} onChange={(e) => setOptional(e.target.checked)} />Unplanned · no missed days</label>}
        {tracker === 'meals' && <fieldset className="wide"><legend>Required meals</legend>
          {mealNames.map((meal) => <label className="check-card" key={meal}><input type="checkbox" checked={meals.includes(meal)}
            onChange={() => setMeals(meals.includes(meal) ? meals.filter((name) => name !== meal) : [...meals, meal])} />{meal}</label>)}
          <label className="check-card"><input type="checkbox" name="healthy" defaultChecked={config?.healthy} />Require my healthy-meal check</label>
        </fieldset>}
        {tracker === 'intake' && <div className="wide"><IntakePlan type={type} values={items} onChange={setItems} /></div>}
        {tracker === 'lift' && <div className="wide"><PlannedExercises values={exercises} onChange={setExercises} /></div>}
        {(tracker === 'lift' || type === 'iStretch' || type === 'iSweat') &&
          <label>Stack with (optional)<input name="stack" maxLength={100} defaultValue={config?.stack} placeholder="Another card or session" /></label>}
        {type === 'iLearn' && <label>Learning resource (optional)<input type="url" name="link" defaultValue={config?.link} /></label>}
        <label className="wide">What counts as success?<textarea name="success" maxLength={500} required defaultValue={config?.success || ''} /></label>
        <label className="check-card wide"><input type="checkbox" name="privateLabel" defaultChecked={config?.privateLabel || tracker === 'avoid'} />Keep this title private</label>
        <p className="fine-print wide">
          {title || 'This card'} · {cadence === 'daily' ? optional ? 'Unplanned' : days.slice().sort().map((i) => weekdays[i].slice(0, 3)).join(', ')
            : cadence === 'weekly' ? 'Due ' + weekdays[dueDay] : 'Due on day ' + dueDay}{time && ' at ' + time}
          {target && showTarget && ' · Target ' + target + ' ' + unit} · {zone}
        </p>
        {missingBaseline && <div className="wide"><p>A StelliBase weight measurement is needed before activating this card.</p>
          <button type="button" className="text-button" onClick={onBaseline}>Open StelliBase</button></div>}
        {error && <p className="error wide" role="alert">{error}</p>}
        {needsReason && <label className="wide">Reason for unlocking this card
          <textarea name="reason" maxLength={500} rows={3} />
        </label>}
        {!canSave && <p className="fine-print wide">Save a draft now and confirm it on Sunday from 1:00 to 3:00 PM ({zone}).</p>}
        <div className="inline-actions wide">
          <button className="button primary" disabled={busy || !canSave || missingBaseline || !cadences.length}>Save commitment</button>
          <button className="button secondary" type="submit" value="draft" disabled={busy}>Save draft</button>
          <button className="text-button" type="button" onClick={close}>Cancel</button>
        </div>
      </form>
    </section>
  </div>;
}
