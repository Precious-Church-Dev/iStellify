import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIFE_CATALOG, activityLocalTime, dueIntakes, lifeConfig, lifeDeadline, lifeOpen, lifeResult, lifeScheduled,
  type LifeData,
} from '../lib/stelli-life.ts';
import { dailyStreak, lifeStreak } from '../lib/stelli-streaks.ts';
import { lifeAdditionOpen, lifeChangeMode } from '../lib/stelli-life-rollout.ts';
import { lifeSummary } from '../lib/stelli-life-summary.ts';
import { entryVersion, lifeEntryAccess, normalizeIntakeEntry, occurrenceVersion } from '../lib/stelli-life-entry.ts';
import type { CardUpdateGrant } from '../lib/card-update-policy.ts';

const zone = 'Asia/Taipei';
const newConfig = (type: string, data: LifeData = {}) => lifeConfig(type, {
  title: type, category: 'Test', cadence: 'daily', days: [0, 1, 2, 3, 4, 5, 6],
  dueDay: 1, success: 'Track the configured activity', ...data,
}, zone, null);
const now = new Date('2026-12-06T20:00:00+08:00');

test('older saved UTC timestamps open for editing in the activity time zone', () => {
  assert.equal(activityLocalTime(undefined, '2026-12-13T21:30:00.000Z', zone), '2026-12-14T05:30');
  assert.equal(activityLocalTime('2026-12-13T22:30', '2026-12-13T21:30:00.000Z', zone), '2026-12-13T22:30');
});

test('the StelliStat summary matches the selected period, counts achieved cards, and hides private labels', () => {
  const day = '2026-12-08';
  const record = (period: string, achieved: boolean) => ({
    id: period, habit: 'test', period, status: 'confirmed', version: 1,
    data: { achieved, actualOn: day, configDay: '2026-12-01', values: {}, summary: '' },
  });
  const base = {
    id: 'private', life_type: 'custom', start: '2026-12-01', ends: null, archived: false,
    paused: false, pausedFrom: null, pauses: [],
  };
  const summary = lifeSummary([
    { ...base, versions: [{ day: base.start, revision: 1, config: newConfig('iStop', { title: 'Hidden', privateLabel: true }) }],
      logs: [record('2026-12-07', true), record(day, false)] },
    { ...base, id: 'weekly', versions: [{ day: base.start, revision: 1,
      config: newConfig('custom', { title: 'Weekly plan', cadence: 'weekly', dueDay: 5, time: '09:00', rule: 'done' }) }],
      logs: [record('2026-12-06', true)] },
    { ...base, id: 'paused', versions: [{ day: base.start, revision: 1, config: newConfig('iStop') }],
      pauses: [{ start: day, end: null }], logs: [] },
    { ...base, id: 'archived', archived: true, versions: [], logs: [] },
  ], [], [], day, day);
  assert.deepEqual(summary.map(({ label, status, submitted, completed }) => [label, status, submitted, completed]), [
    ['Private StelliCard', 'Not achieved', true, false],
    ['Weekly plan', 'Completed', true, true],
    ['iStop', 'Paused', false, false],
  ]);
});

test('the November 30 setup day ends at Taipei midnight and new cards return to Sundays', () => {
  const early = new Date('2026-11-29T15:59:59Z');
  const start = new Date('2026-11-29T16:00:00Z');
  const last = new Date('2026-11-30T15:59:59Z');
  const lock = new Date('2026-11-30T16:00:00Z');
  assert.equal(lifeChangeMode(early), 'previous');
  assert.equal(lifeAdditionOpen(start, 'America/New_York', true), true);
  assert.equal(lifeAdditionOpen(last, 'America/New_York', true), true);
  assert.equal(lifeChangeMode(lock), 'justification');
  assert.equal(lifeAdditionOpen(lock, zone, false), false);
  assert.equal(lifeAdditionOpen(new Date('2026-12-06T05:00:00Z'), zone, true), true);
});

test('configured weekdays, one monthly due date, and local closing boundaries', () => {
  assert.equal(LIFE_CATALOG.length, 18);
  const fast = newConfig('iFast', { days: [2, 4, 6], startTime: '20:00', time: '12:00', target: 960 });
  assert.equal(lifeScheduled(fast, '2026-12-01'), true);
  assert.equal(lifeScheduled(fast, '2026-12-02'), false);
  assert.equal(lifeOpen(fast, '2026-12-01', new Date('2026-12-02T00:00:00+08:00')), false);
  assert.equal(lifeOpen(fast, '2026-12-01', new Date('2026-12-02T00:00:00+08:00'), { dailyDays: 1 }), true);
  const monthly = newConfig('iLearn', { cadence: 'monthly', dueDay: 31, time: '12:00', rule: 'done' });
  assert.equal(lifeDeadline(monthly, '2027-02-01'), '2027-02-28');
  assert.equal(lifeOpen(monthly, '2027-02-27', new Date('2027-02-28T23:59:59+08:00')), true);
  assert.equal(lifeOpen(monthly, '2027-02-27', new Date('2027-03-01T00:00:00+08:00')), false);
});

test('sleep and fasting use overnight timestamps and reject reversed intervals', () => {
  const sleep = newConfig('iSleep', { startTime: '23:00', time: '07:00', tolerance: 20, target: 420 });
  const result = lifeResult('iSleep', sleep, '2026-12-06',
    { start: '2026-12-05T23:10', end: '2026-12-06T07:15', minutes: 450 }, now);
  assert.equal(result.achieved, true);
  assert.equal(result.actualOn, '2026-12-06');
  assert.equal(result.values.startAt, '2026-12-05T15:10:00.000Z');
  assert.throws(() => lifeResult('iSleep', sleep, '2026-12-06',
    { end: '2026-12-05T23:10', start: '2026-12-06T07:15', minutes: 450 }, now), /later end/);
  const fast = newConfig('iFast', { startTime: '20:00', time: '12:00', target: 960 });
  assert.equal(lifeResult('iFast', fast, '2026-12-06',
    { start: '2026-12-05T20:00', end: '2026-12-06T12:00' }, now).values.minutes, 960);
});

test('required intakes are evaluated per item and time, with optional items excluded', () => {
  const config = newConfig('iMeds', { items: [
    { name: 'Test A', days: [0], times: ['08:00', '12:00'], required: true },
    { name: 'Test B', days: [], times: [], required: false },
  ] });
  const day = '2026-12-06';
  const doses = {
    '0:08:00': { taken: true, time: day + 'T08:00' },
    '0:12:00': { taken: true, time: day + 'T12:00' },
  };
  assert.equal(dueIntakes(config, day).length, 3);
  assert.equal(lifeResult('iMeds', config, day, { doses: { '0:08:00': doses['0:08:00'] } }, now).achieved, false);
  assert.equal(lifeResult('iMeds', config, day, { doses }, now).achieved, true);
  assert.equal(lifeScheduled(config, '2026-12-07'), false);
});

test('an overnight sleep can be saved as a draft before waking and finalized against the bedtime date', () => {
  const config = newConfig('iSleep', { startTime: '22:00', time: '05:30', tolerance: 30, target: 360 });
  const day = '2026-12-13';
  const input = { start: day + 'T22:30', end: '2026-12-14T05:30', minutes: 420 };
  assert.throws(() => lifeResult('iSleep', config, day, input, new Date(day + 'T22:35:00+08:00')), /Save a draft/);
  const wake = new Date('2026-12-14T06:00:00+08:00');
  const card = { life_type: 'iSleep', start: day, ends: null, archived: false, pauses: [] };
  assert.equal(lifeEntryAccess(card, day, config, undefined, [], wake, zone).editable, true);
  const result = lifeResult('iSleep', config, day, input, wake);
  assert.equal(result.achieved, true);
  assert.equal(result.actualOn, '2026-12-14');
  assert.equal(lifeResult('iSleep', config, '2026-12-14', input, wake).achieved, true);
});

test('taken optional-only intakes are completed in both new and already saved records', () => {
  const day = '2026-12-06';
  const config = newConfig('iMeds', { items: [{ name: 'As needed', days: [], times: [], required: false }] });
  const doses = { '0:': { taken: true, time: day + 'T08:00' } };
  const result = lifeResult('iMeds', config, day, { doses }, now);
  assert.equal(result.achieved, true);
  assert.equal(lifeResult('iMeds', config, day, { doses: { '0:': { taken: false } } }, now).achieved, false);
  const entry = { id: 'dose', habit: 'card', period: day, status: 'confirmed', version: 1,
    data: { ...result, achieved: false, summary: '0 of 0 required intakes', configDay: day, configRevision: 1 } };
  const versions = [{ day, revision: 1, config }];
  assert.equal(normalizeIntakeEntry('iMeds', versions, entry).data.summary, '1 optional intake taken');
  assert.equal(normalizeIntakeEntry('iHerb', versions, entry).data.achieved, true);
  assert.equal(normalizeIntakeEntry('iMeds', versions, { ...entry, status: 'draft' }).data.achieved, false);
});

test('a finalized StelliLife entry remains editable through 11:59:59 PM', () => {
  const day = '2026-12-08';
  const config = newConfig('iStop', { time: '08:00' });
  const card = { life_type: 'iStop', start: day, ends: null, archived: false, pauses: [] };
  const entry = { id: 'log', habit: 'card', period: day, version: 1, status: 'confirmed',
    data: { actualOn: day, configDay: day, achieved: true, values: {}, summary: 'Completed' } };
  assert.equal(lifeEntryAccess(card, day, config, entry, [], new Date(day + 'T23:59:59+08:00'), zone).editable, true);
  assert.equal(lifeEntryAccess(card, day, config, entry, [], new Date('2026-12-09T00:00:00+08:00'), zone).editable, false);
});

test('StelliLife records completion separately from the configured timing target', () => {
  const day = '2026-12-06';
  const goal = newConfig('custom', { rule: 'done', time: '07:00' });
  const complete = (actualAt: string) => lifeResult('custom', goal, day, { done: true, actualAt }, now);
  assert.equal(complete(day + 'T07:00').values.onTime, true);
  assert.equal(complete(day + 'T07:01').values.onTime, false);
  assert.equal(complete(day + 'T07:01').achieved, true);
  const sleep = newConfig('iSleep', { startTime: '22:00', time: '06:00', target: 360, tolerance: 15 });
  const sleepResult = lifeResult('iSleep', sleep, day, {
    start: '2026-12-05T23:00', end: day + 'T07:00', minutes: 420,
  }, now);
  assert.equal(sleepResult.achieved, true);
  assert.equal(sleepResult.values.onTime, false);
});

test('every StelliLife template and a custom card can record achieved activity from before setup when unlocked', () => {
  const day = '2026-12-06';
  const start = '2026-12-10';
  const today = new Date('2026-12-16T20:00:00+08:00');
  const actualAt = day + 'T09:00';
  const grant: CardUpdateGrant = { member_id: 'm', card_type: 'life', expires_at: null, until_submission: false };
  const examples: Record<string, { config: LifeData; input: LifeData }> = {
    meals: { config: { meals: ['Breakfast'] }, input: { meals: [{ name: 'Breakfast', eaten: true }] } },
    sleep: { config: { startTime: '22:00', time: '06:00', tolerance: 15, target: 420 },
      input: { start: '2026-12-05T22:00', end: day + 'T06:00', minutes: 480 } },
    nap: { config: { optional: true, target: 20 }, input: { minutes: 25, done: true } },
    intake: { config: { items: [{ name: 'Planned', days: [0], times: ['09:00'], required: true }] },
      input: { doses: { '0:09:00': { taken: true, time: actualAt } } } },
    fast: { config: { startTime: '20:00', time: '12:00', target: 960 },
      input: { start: '2026-12-05T20:00', end: day + 'T12:00' } },
    weight: { config: { time: '12:00', target: 60, maximum: 80 }, input: { actualAt, weight: 70 } },
    lift: { config: { exercises: [{ name: 'Exercise' }] }, input: { actualAt, exercises: [{ name: 'Exercise', done: true }] } },
    session: { config: { target: 20 }, input: { actualAt, activity: 'Exercise', minutes: 25, done: true } },
    water: { config: { target: 500 }, input: { entries: [{ amount: 500 }] } },
    calories: { config: { target: 1500 }, input: { entries: [{ amount: 1000 }], fullLog: true } },
    goal: { config: { rule: 'done', time: '12:00' }, input: { done: true } },
    avoid: { config: {}, input: { done: true } },
  };
  for (const [type, , cadence, tracker] of [...LIFE_CATALOG, ['custom', 'Custom', 'monthly', 'goal'] as const]) {
    const example = examples[tracker];
    const config = newConfig(type, { cadence, ...example.config });
    const card = { life_type: type, start, ends: null, archived: false, pauses: [] };
    const version = { day: start, revision: 1, config };
    assert.equal(occurrenceVersion([version], day), version, type);
    assert.equal(entryVersion([version], day), version, type);
    assert.equal(lifeEntryAccess(card, day, config, undefined, [], today, zone).editable, false, type);
    const access = lifeEntryAccess(card, day, config, undefined, [grant], today, zone);
    assert.equal(access.editable, true, type);
    assert.equal(access.scheduled, false, type);
    assert.equal(lifeEntryAccess(card, '2026-12-17', config, undefined, [grant], today, zone).editable, false, type);
    assert.equal(lifeResult(type, config, day, example.input, today).achieved, true, type);
  }
});

test('aggregate targets are derived from actual rows and calories require a complete nonempty log', () => {
  const water = newConfig('iDrink', { target: 1000 });
  const day = '2026-12-06';
  const entries = [{ amount: 250 }, { amount: 500 }, { amount: 250 }];
  const completed = lifeResult('iDrink', water, day, { entries }, now);
  assert.equal(completed.values.total, 1000);
  assert.equal(completed.achieved, true);
  assert.equal(lifeResult('iDrink', water, day, { entries: [entries[0]] }, now).achieved, false);
  assert.equal(lifeResult('iDrink', water, day, { entries: [] }, now).values.total, 0);
  const food = newConfig('iCCount', { target: 1900 });
  assert.equal(lifeResult('iCCount', food, day, { entries }, now).achieved, false);
  assert.throws(() => lifeResult('iCCount', food, day, { entries: [], fullLog: true }, now), /at least one/);
});

test('calendar streaks qualify once per seven days and scheduled streaks skip rest days', () => {
  const entries = Array.from({ length: 14 }, (_, i) => ({
    day: '2026-12-' + String(i + 1).padStart(2, '0'), success: true,
  }));
  assert.deepEqual(dailyStreak(entries, '2026-12-14').milestones, ['2026-12-07', '2026-12-14']);
  assert.deepEqual(dailyStreak(entries.map((row) => ({ ...row, success: row.day !== '2026-12-08' })), '2026-12-14').milestones,
    ['2026-12-07']);
  const daily = newConfig('iStop', { days: [2, 4, 6] });
  const sample = entries.slice(0, 7).map((entry) => ({ period: entry.day, status: 'confirmed', data: { achieved: true } }));
  const streak = lifeStreak(sample, [{ day: '2026-12-01', revision: 1, config: daily }], '2026-12-07');
  assert.equal(streak.current, 3);
  assert.deepEqual(streak.milestones, []);
});
