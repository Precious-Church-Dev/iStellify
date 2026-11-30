import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIFE_CATALOG, dueIntakes, lifeConfig, lifeDeadline, lifeOpen, lifeResult, lifeScheduled,
  type LifeData,
} from '../lib/stelli-life.ts';
import { dailyStreak, lifeStreak } from '../lib/stelli-streaks.ts';
import { lifeAdditionOpen, lifeChangeMode } from '../lib/stelli-life-rollout.ts';
import { lifeSummary } from '../lib/stelli-life-summary.ts';

const zone = 'Asia/Taipei';
const newConfig = (type: string, data: LifeData = {}) => lifeConfig(type, {
  title: type, category: 'Test', cadence: 'daily', days: [0, 1, 2, 3, 4, 5, 6],
  dueDay: 1, success: 'Track the configured activity', ...data,
}, zone, null);
const now = new Date('2026-12-06T20:00:00+08:00');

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
  assert.equal(lifeOpen(monthly, '2027-02-27', new Date('2027-02-28T12:00:00+08:00')), false);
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
