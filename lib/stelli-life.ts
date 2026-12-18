import { addDays, localClock } from './cards.ts';
import { validDay, weekStart } from './domain.ts';

export type Cadence = 'daily' | 'weekly' | 'monthly';
export type Tracker = 'meals' | 'sleep' | 'nap' | 'intake' | 'fast' | 'weight' | 'lift' | 'session' | 'water' | 'calories' | 'goal' | 'avoid';
export const LIFE_CATALOG = [
  ['iEat', 'Nutrition', 'daily', 'meals', 'Track meals, snacks, and your own healthy choices.'],
  ['iSleep', 'Recovery', 'daily', 'sleep', 'Record sleep timing and actual minutes.'],
  ['iNap', 'Recovery', 'daily', 'nap', 'Track planned or unplanned naps.'],
  ['iMeds', 'Medication', 'daily', 'intake', 'Track each scheduled medication intake.'],
  ['iFast', 'Nutrition', 'daily', 'fast', 'Record the elapsed time between intakes.'],
  ['iLose', 'Body tracking', 'weekly', 'weight', 'Measure your weight and compare it with your baseline.'],
  ['iGain', 'Body tracking', 'weekly', 'weight', 'Track weekly weight measurements over time.'],
  ['iFit', 'Body tracking', 'weekly', 'weight', 'Track your weight alongside a maintenance range.'],
  ['iLift', 'Physical activity', 'daily', 'lift', 'Track exercises, loads, sets, and reps.'],
  ['iStretch', 'Physical activity', 'daily', 'session', 'Track your stretching sessions.'],
  ['iSweat', 'Physical activity', 'daily', 'session', 'Track cardio sessions and duration.'],
  ['iZone', 'Mental wellbeing', 'daily', 'session', 'Plan and track meditation.'],
  ['iDrink', 'Hydration', 'daily', 'water', 'Add intake entries toward your water target.'],
  ['iCCount', 'Nutrition', 'daily', 'calories', 'Record meals and their energy in kcal.'],
  ['iLearn', 'Learning', 'daily', 'goal', 'Set a learning goal and record your progress.'],
  ['iEarn', 'Finance', 'weekly', 'goal', 'Track time or progress on a side-income activity.'],
  ['iHerb', 'Supplements', 'daily', 'intake', 'Track scheduled supplement intake.'],
  ['iStop', 'Personal behavior', 'daily', 'avoid', 'Record whether you avoided a behavior.'],
] as const satisfies readonly (readonly [string, string, Cadence, Tracker, string])[];

export const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const mealNames = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
export const goalRules = ['done', 'minutes', 'quantity', 'count'] as const;
export type GoalRule = typeof goalRules[number];
export type IntakeItem = { name: string; days: number[]; times: string[]; required: boolean; instructions: string };
export type ExercisePlan = { name: string; load: string; unit: string; sets: string; reps: string };
export type LifeConfig = {
  title: string; category: string; cadence: Cadence; days: number[]; dueDay: number;
  time: string; startTime: string; tolerance: number | null; target: number | null;
  maximum: number | null; unit: string; rule: GoalRule; success: string; privateLabel: boolean;
  optional: boolean; healthy: boolean; meals: string[]; items: IntakeItem[];
  glass: number | null; link: string; stack: string; targetDate: string;
  zone: string; baselineId: string | null; baselineWeight?: number; exercises?: ExercisePlan[];
};
export type LifeData = Record<string, unknown>;
export type LifeEntry = {
  id: string; habit: string; period: string; status: string; version: number;
  data: { achieved: boolean; actualOn: string; values: LifeData; summary: string; configDay: string; configRevision?: number };
};
export const template = (type: string) => LIFE_CATALOG.find(([id]) => id === type);
export const trackerFor = (type: string): Tracker => template(type)?.[3] ?? 'goal';
export const legacyLifeLabel = (name: string) =>
  ({ iWeight: 'iLift', iWeigh: 'iLift', iCount: 'iCCount' })[name] ?? name;
export const clockTime = (v: unknown): v is string =>
  typeof v === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v);

export function positive(value: unknown, integer = false): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 && (!integer || Number.isSafeInteger(number))
    ? number : null;
}
function text(value: unknown, max = 200) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function days(value: unknown): number[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b)
    : [];
}
export function guideLink(value: unknown) {
  const raw = text(value, 1000);
  if (!raw) return '';
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password) throw Error('Enter a valid HTTPS link.');
  return url.href;
}
export function lifeConfig(type: string, input: LifeData, zone: string, baselineId: string | null): LifeConfig {
  if (type !== 'custom' && !template(type)) throw Error('Choose a StelliCard template.');
  const tracker = trackerFor(type);
  const title = text(input.title, 100), category = text(input.category, 80);
  const cadence = input.cadence as Cadence;
  const activeDays = days(input.days);
  const dueDay = Number(input.dueDay);
  const time = text(input.time), startTime = text(input.startTime);
  const target = positive(input.target, ['water', 'calories', 'sleep', 'nap', 'fast', 'session'].includes(tracker));
  const maximum = positive(input.maximum);
  const unit = text(input.unit, 35);
  const success = text(input.success, 500);
  const rule = input.rule as GoalRule;
  const optional = tracker === 'nap' && input.optional === true;
  const meals = mealNames.filter((meal) => Array.isArray(input.meals) && input.meals.includes(meal));
  if (!title || !category || !success || !['daily', 'weekly', 'monthly'].includes(cadence))
    throw Error('Enter a title, category, cadence and success definition.');
  if ((tracker === 'weight' && cadence !== 'weekly') ||
      (['water', 'calories', 'avoid', 'intake', 'meals', 'sleep', 'nap'].includes(tracker) && cadence !== 'daily'))
    throw Error('Choose the supported cadence for this card.');
  if (cadence === 'daily' && !activeDays.length && !optional) throw Error('Choose at least one weekday.');
  if (cadence !== 'daily' && (!Number.isInteger(dueDay) || dueDay < (cadence === 'weekly' ? 0 : 1) ||
    dueDay > (cadence === 'weekly' ? 6 : 31) || !clockTime(time)))
    throw Error('Set a deadline day and time.');
  if ((time && !clockTime(time)) || (startTime && !clockTime(startTime)))
    throw Error('Enter valid planned times.');
  if (['sleep', 'fast'].includes(tracker) && (!clockTime(time) || !clockTime(startTime)))
    throw Error('Choose planned start and end times.');
  if (['sleep', 'nap', 'fast', 'water', 'calories', 'session', 'weight'].includes(tracker) && !target)
    throw Error('Enter a positive target.');
  if (type === 'iFit' && (!maximum || !target || maximum < target))
    throw Error('Enter the lower and upper ends of your maintenance range.');
  if (tracker === 'goal' && (!goalRules.includes(rule) || (rule !== 'done' && (!target || (rule === 'quantity' && !unit) ||
    (['minutes', 'count'].includes(rule) && !Number.isInteger(target))))))
    throw Error('Choose a valid completion rule, target and unit.');
  if (tracker === 'meals' && !meals.length) throw Error('Choose your required meals.');
  const items = tracker === 'intake' && Array.isArray(input.items) ? input.items.slice(0, 30).map((item) => {
    const name = text(item.name, 100);
    const schedule = days(item.days);
    const times: string[] = Array.isArray(item.times) ? [...new Set<string>(item.times.filter(clockTime))].sort().slice(0, 12) : [];
    const required = item.required === true;
    if (!name || (required && (!times.length || !schedule.length)))
      throw Error('Name each item and set weekdays and times for required intakes.');
    return { name, days: schedule, times, required, instructions: text(item.instructions, 500) };
  }) : [];
  if (tracker === 'intake' && !items.length) throw Error('Add at least one intake item.');
  const rawTolerance = input.tolerance;
  const tolerance = rawTolerance === '' || rawTolerance == null ? null : Number(rawTolerance);
  if (tolerance !== null && (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 1440))
    throw Error('Enter a timing tolerance in whole minutes.');
  if (tracker === 'sleep' && tolerance === null) throw Error('Choose a timing tolerance in minutes.');
  const targetDate = text(input.targetDate);
  if (targetDate && !validDay(targetDate)) throw Error('Choose a valid target date.');
  const exercises = tracker === 'lift' && Array.isArray(input.exercises) ? input.exercises.slice(0, 30).map((row) => {
    const name = text(row.name, 100);
    const load = row.load === '' || row.load == null ? '' : String(positive(row.load) ?? '');
    const sets = row.sets ? String(positive(row.sets, true) ?? '') : '';
    const reps = row.reps ? String(positive(row.reps, true) ?? '') : '';
    if (!name || (row.load && !load) || (row.sets && !sets) || (row.reps && !reps)) throw Error('Check your exercise names, loads, sets, and reps.');
    return { name, load, unit: row.unit === 'lb' ? 'lb' : 'kg', sets, reps };
  }) : [];
  if (tracker === 'lift' && !exercises.length) throw Error('Add an exercise for this session.');
  return { title, category, cadence, days: activeDays, dueDay, time, startTime, target, maximum,
    unit, rule: goalRules.includes(rule) ? rule : 'done', success, privateLabel: input.privateLabel === true,
    optional, meals, healthy: input.healthy === true, items, tolerance, glass: positive(input.glass, true),
    link: guideLink(input.link), stack: text(input.stack, 100), targetDate, zone, baselineId, exercises };
}

export const lifePeriod = (cadence: Cadence, day: string) =>
  cadence === 'daily' ? day : cadence === 'weekly' ? weekStart(day) : day.slice(0, 7);
export const nextMonth = (day: string) => {
  const date = new Date(day.slice(0, 7) + '-01T12:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 10);
};
export function lifeDeadline(config: LifeConfig, day: string) {
  if (config.cadence === 'weekly') return addDays(weekStart(day), config.dueDay);
  if (config.cadence === 'monthly') {
    const end = addDays(nextMonth(day), -1);
    return day.slice(0, 7) + '-' + String(Math.min(Number(end.slice(-2)), config.dueDay)).padStart(2, '0');
  }
  return day;
}
export const dayIndex = (day: string) => new Date(day + 'T12:00:00Z').getUTCDay();
export function dueIntakes(config: LifeConfig, day: string) {
  return config.items.flatMap((item, index) => {
    const scheduled = item.days.includes(dayIndex(day)) ? item.times : [];
    return (scheduled.length ? scheduled : item.required ? [] : ['']).map((time) => ({
      ...item, time, key: index + ':' + time, required: scheduled.length > 0 && item.required,
    }));
  });
}
export function intakeOutcome(due: ReturnType<typeof dueIntakes>, doses: Record<string, LifeData>) {
  const required = due.filter((dose) => dose.required);
  const taken = required.filter((dose) => doses[dose.key]?.taken === true).length;
  const optionalTaken = due.filter((dose) => !dose.required && doses[dose.key]?.taken === true).length;
  return {
    required: required.length,
    achieved: required.length ? taken === required.length : optionalTaken > 0,
    summary: required.length ? taken + ' of ' + required.length + ' required intakes' :
      optionalTaken + (optionalTaken === 1 ? ' optional intake taken' : ' optional intakes taken'),
  };
}
export function lifeScheduled(config: LifeConfig, day: string) {
  if (config.cadence !== 'daily') return true;
  return !config.optional && config.days.includes(dayIndex(day)) &&
    (!config.items.length || dueIntakes(config, day).some((dose) => dose.required));
}
export function lifeOpen(config: LifeConfig, day: string, now: Date, grace: { dailyDays?: number; periodMinutes?: number } = {}) {
  const clock = localClock(now, config.zone);
  if (day > clock.day) return false;
  const deadline = lifeDeadline(config, day);
  if (config.cadence === 'daily') return clock.day <= addDays(deadline, grace.dailyDays ?? 0);
  const dayDelta = (Date.parse(clock.day) - Date.parse(deadline)) / 86400000;
  return dayDelta * 1440 + clock.minutes < 1440 + (grace.periodMinutes ?? 0);
}

export function localInstant(value: unknown, zone: string) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) ||
      !validDay(value.slice(0, 10)) || !clockTime(value.slice(11))) return null;
  const wall = Date.parse(value + 'Z');
  let instant = wall;
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = localClock(new Date(instant), zone);
    const currentWall = Date.parse(current.day + 'T00:00Z') + current.minutes * 60000;
    if (currentWall === wall) return new Date(instant);
    instant += wall - currentWall;
  }
  return null;
}

export function activityLocalTime(local: unknown, instant: unknown, zone: string) {
  if (localInstant(local, zone)) return String(local);
  if (typeof instant !== 'string' || !Number.isFinite(Date.parse(instant))) return '';
  const { day, minutes } = localClock(new Date(instant), zone);
  return day + 'T' + String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}

export function recordedLifeOnTime(type: string, config: LifeConfig, day: string, values: LifeData) {
  if (typeof values.onTime === 'boolean') return values.onTime;
  if (trackerFor(type) === 'intake') {
    const required = dueIntakes(config, day).filter((dose) => dose.required);
    const doses = values.doses as Record<string, LifeData> | undefined;
    return required.length ? required.every((dose) => {
      const intake = doses?.[dose.key];
      const time = activityLocalTime(intake?.time, intake?.takenAt, config.zone);
      return intake?.taken === true && time.startsWith(day + 'T') && time.slice(11) <= dose.time;
    }) : undefined;
  }
  if (!clockTime(config.time)) return undefined;
  const actual = localInstant(activityLocalTime(values.actualLocal, values.actualAt, config.zone), config.zone);
  const deadline = localInstant(lifeDeadline(config, day) + 'T' + config.time, config.zone);
  return actual && deadline ? +actual <= +deadline + (config.tolerance ?? 0) * 60000 : undefined;
}

export function lifeResult(type: string, config: LifeConfig, day: string, input: LifeData, now: Date) {
  const tracker = trackerFor(type);
  const values: LifeData = { notes: text(input.notes, 4000) };
  let achieved = false;
  let summary = '';
  let actualOn = day;
  let actualAt = input.actualAt ? localInstant(input.actualAt, config.zone) : null;
  let overnightSleep = false;
  let onTime: boolean | undefined;
  if ((input.actualAt && !actualAt) || (actualAt && actualAt > now))
    throw Error('Enter a valid activity time that has already occurred.');
  const number = (raw: unknown, integer = false) => {
    const n = positive(raw, integer);
    if (n === null) throw Error('Enter a positive ' + (integer ? 'whole amount.' : 'amount.'));
    return n;
  };
  if (tracker === 'sleep' || tracker === 'fast' || (tracker === 'nap' && (input.start || input.end))) {
    const start = localInstant(input.start, config.zone), end = localInstant(input.end, config.zone);
    if (!start || !end || end <= start) throw Error('Enter a valid start and a later end.');
    if (end > now) throw Error('The end time is still in the future. Save a draft and finalize after the activity ends.');
    const elapsed = Math.round((end.getTime() - start.getTime()) / 60000);
    const minutes = tracker === 'sleep' ? number(input.minutes, true) : elapsed;
    if (minutes > elapsed) throw Error('Actual sleep minutes cannot exceed the recorded interval.');
    const endDay = localClock(end, config.zone).day;
    overnightSleep = tracker === 'sleep' && localClock(start, config.zone).day === day && endDay === addDays(day, 1);
    if (!overnightSleep && lifePeriod(config.cadence, endDay) !== lifePeriod(config.cadence, day))
      throw Error('Log this interval in the period in which it ended.');
    const plannedStartDay = config.startTime > config.time ? addDays(endDay, -1) : endDay;
    const plannedStart = localInstant(plannedStartDay + 'T' + config.startTime, config.zone);
    const plannedEnd = localInstant(endDay + 'T' + config.time, config.zone);
    const tolerance = config.tolerance;
    const intervalOnTime = tolerance !== null && plannedStart && plannedEnd
      ? Math.max(Math.abs(+start - +plannedStart), Math.abs(+end - +plannedEnd)) <= tolerance * 60000
      : null;
    onTime = intervalOnTime ?? undefined;
    const endedEarly = input.endedEarly === true;
    Object.assign(values, { start: input.start, end: input.end, startAt: start.toISOString(),
      endAt: end.toISOString(), minutes, endedEarly });
    actualAt = end;
    achieved = minutes >= (config.target ?? 0) && !endedEarly;
    summary = minutes + ' minutes' + (intervalOnTime === null ? '' : intervalOnTime ? ' · Within planned timing' : ' · Outside planned timing');
  } else if (tracker === 'nap' || tracker === 'session') {
    const minutes = number(input.minutes, true);
    const activity = text(input.activity, 180);
    if (tracker === 'session' && (!activity || !actualAt)) throw Error('Enter the activity and its actual time.');
    if (typeof input.done !== 'boolean') throw Error('Confirm whether you completed the activity.');
    Object.assign(values, { minutes, activity, done: input.done });
    if (input.distance) values.distance = number(input.distance);
    achieved = input.done && minutes >= (config.target ?? 0);
    summary = minutes + ' minutes';
  } else if (tracker === 'water' || tracker === 'calories') {
    if (!Array.isArray(input.entries) || (tracker === 'calories' && !input.entries.length) || input.entries.length > 100)
      throw Error('Record at least one entry.');
    const entries = input.entries.map((row) => ({ amount: number(row.amount, true), label: text(row.label, 100) }));
    const total = entries.reduce((sum, row) => sum + row.amount, 0);
    if (!Number.isSafeInteger(total)) throw Error('Enter a smaller total.');
    const fullLog = input.fullLog === true;
    Object.assign(values, { entries, total, fullLog });
    achieved = tracker === 'water' ? total >= (config.target ?? 0) : fullLog && total <= (config.target ?? 0);
    summary = total + (tracker === 'water' ? ' mL' : ' kcal') + ' · ' + entries.length + ' entries';
  } else if (tracker === 'meals') {
    const meals = Array.isArray(input.meals) ? input.meals.slice(0, 60).map((row) => {
      const name = text(row.name);
      if (!mealNames.includes(name) || typeof row.eaten !== 'boolean')
        throw Error('Record whether each meal was eaten.');
      return { name, eaten: row.eaten, healthy: row.eaten && typeof row.healthy === 'boolean' ? row.healthy : null };
    }) : [];
    if (!meals.length) throw Error('Record at least one meal.');
    if (meals.filter((meal) => meal.name !== 'Snack').some((meal, index, list) =>
      list.findIndex((item) => item.name === meal.name) !== index)) throw Error('Record each main meal once.');
    values.meals = meals;
    achieved = config.meals.every((name) => meals.some((meal) => meal.name === name && meal.eaten && (!config.healthy || meal.healthy)));
    summary = meals.filter((meal) => meal.eaten).length + ' eating occasions';
  } else if (tracker === 'intake') {
    const due = dueIntakes(config, day);
    const supplied = input.doses && typeof input.doses === 'object' ? input.doses as Record<string, LifeData> : {};
    const doses: Record<string, LifeData> = {};
    for (const dose of due) {
      const item = supplied[dose.key];
      if (!item || typeof item.taken !== 'boolean') continue;
      const takenAt = item.taken ? localInstant(item.time, config.zone) : null;
      if (item.taken && (!takenAt || takenAt > now || localClock(takenAt, config.zone).day !== day))
        throw Error('Enter the actual date and time for each recorded intake.');
      doses[dose.key] = { taken: item.taken, time: takenAt ? item.time : '', takenAt: takenAt?.toISOString(), notes: text(item.notes, 500) };
    }
    if (!Object.keys(doses).length) throw Error('Record at least one scheduled or optional intake.');
    values.doses = doses;
    ({ achieved, summary } = intakeOutcome(due, doses));
  } else if (tracker === 'weight') {
    const unit = input.weightUnit === 'lb' ? 'lb' : 'kg';
    const weight = number(input.weight);
    const kg = unit === 'lb' ? weight * 0.45359237 : weight;
    Object.assign(values, { weight, weightUnit: unit, kg });
    if (!actualAt) throw Error('Enter the actual time of the measurement.');
    achieved = true;
    summary = Number(kg.toFixed(2)) + ' kg';
    if (type === 'iFit' && config.target !== null && config.maximum !== null)
      summary += kg >= config.target && kg <= config.maximum ? ' · Within target range' : ' · Outside target range';
  } else if (tracker === 'lift') {
    if (!actualAt || !Array.isArray(input.exercises) || !input.exercises.length || input.exercises.length > 50)
      throw Error('Enter the session time and at least one exercise.');
    const exercises = input.exercises.map((row) => {
      const name = text(row.name, 100);
      if (!name || typeof row.done !== 'boolean') throw Error('Name each exercise and confirm its result.');
      const load = row.load === '' || row.load == null ? null : number(row.load);
      const unit = row.unit === 'lb' ? 'lb' : 'kg';
      return { name, done: row.done, load, unit, kg: load === null ? null : unit === 'lb' ? load * 0.45359237 : load,
        sets: row.sets ? number(row.sets, true) : null, reps: row.reps ? number(row.reps, true) : null };
    });
    values.exercises = exercises;
    if (input.minutes) values.minutes = number(input.minutes, true);
    achieved = config.exercises?.length
      ? config.exercises.every((plan) => exercises.some((exercise) => exercise.name === plan.name && exercise.done))
      : exercises.every((exercise) => exercise.done);
    summary = exercises.filter((exercise) => exercise.done).length + ' of ' + exercises.length + ' exercises completed';
  } else if (tracker === 'avoid' || config.rule === 'done') {
    if (typeof input.done !== 'boolean') throw Error('Choose Yes or No.');
    values.done = input.done;
    values.result = text(input.result, 4000);
    achieved = input.done;
    summary = achieved ? 'Completed' : 'Not achieved';
  } else {
    if (!actualAt) throw Error('Enter the actual time of the activity.');
    const actual = number(input.amount, ['minutes', 'count'].includes(config.rule));
    Object.assign(values, { amount: actual, result: text(input.result, 4000) });
    achieved = actual >= (config.target ?? Infinity);
    summary = actual + ' ' + (config.rule === 'minutes' ? 'minutes' : config.rule === 'count' ? 'completed' : config.unit);
  }
  if (actualAt) {
    actualOn = localClock(actualAt, config.zone).day;
    if (!overnightSleep && lifePeriod(config.cadence, actualOn) !== lifePeriod(config.cadence, day))
      throw Error('Record an activity time within the selected period.');
    values.actualAt = actualAt.toISOString();
    values.actualLocal = typeof input.actualAt === 'string' ? input.actualAt : undefined;
  }
  onTime ??= recordedLifeOnTime(type, config, day, values);
  if (onTime !== undefined) values.onTime = onTime;
  return { achieved, values, summary, actualOn };
}
