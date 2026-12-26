import test from 'node:test';
import assert from 'node:assert/strict';
import { churchDate } from '../lib/domain.ts';
import {
  weeklyError,
  monthlyTimingError,
  withinBudget,
  huddleError,
  huddleRelease,
  visibleHuddle,
} from '../lib/ishare.ts';
import { UPLOAD_CARDS } from '../lib/upload-destinations.ts';

const today = '2027-02-28';
const base = { attendance: 'Attended Online', answerMode: 'digital', reflection: 'My reflection' };
const check = (
  data: Record<string, unknown>,
  files = 0,
  posted = true,
  draft = false,
  day = today,
) => huddleError(data, '2027-02', day, posted, files, draft);
test('Sharing Huddle drafts and last Sunday attendance', () => {
  assert.equal(check({ ...base, attendance: '' }, 0, true, true, '2027-02-27'), undefined);
  assert.ok(check(base, 0, true, false, '2027-02-27'));
  assert.equal(check(base), undefined);
  assert.equal(check({ ...base, attendance: 'Attended On-Site' }), undefined);
  assert.ok(check({ ...base, attendance: 'Yes' }));
  assert.ok(check({ ...base, attendance: 'Absent' }));
  for (const reason of ['Medical', 'Academic', 'Crisis'])
    assert.equal(check({ ...base, attendance: 'Absent', reason }), undefined);
  const other = { ...base, attendance: 'Absent', reason: 'Other' };
  assert.ok(check(other));
  assert.equal(check({ ...other, absenceDetails: 'Travel' }), undefined);
});
test('Only published questions accept digital or photo reflections', () => {
  assert.ok(UPLOAD_CARDS.includes('iShare'));
  assert.equal(check({ attendance: base.attendance }, 0, false), undefined);
  assert.ok(check(base, 0, false));
  assert.ok(check({ ...base, reflection: '   ' }));
  assert.ok(check(base, 1));
  const written = { attendance: base.attendance, answerMode: 'written' };
  assert.ok(check(written));
  assert.ok(check(written, 1, false));
  assert.equal(check(written, 1), undefined);
});

test('Scheduled questions open at midnight Manila time on the Saturday before the final Sunday', () => {
  const q = { text: 'Reflect' };
  for (const saturday of ['2026-12-26', '2027-01-30', '2027-02-27', '2028-02-26', '2027-03-27']) {
    const month = saturday.slice(0, 7);
    assert.equal(huddleRelease(month), saturday);
    const start = new Date(saturday + 'T00:00:00+08:00');
    assert.equal(visibleHuddle(q, month, churchDate(new Date(+start - 1))), null);
    assert.equal(visibleHuddle(q, month, churchDate(start)), q);
    assert.equal(visibleHuddle(q, month, churchDate(new Date(+start + 86400000))), q);
  }
});
test('The monthly reflection and attendance do not depend on sharing attempts', () => {
  assert.equal(check({ ...base, sharingAttempts: [] }), undefined);
  assert.equal(
    check({ ...base, sharingAttempts: [], answerMode: 'written', reflection: '' }, 1),
    undefined,
  );
  assert.ok(check({ ...base, sharingAttempts: [], reflection: '' }));
  assert.ok(check({ ...base, sharingAttempts: [], attendance: '' }));
});

test('Weekly logging accepts no attempt, partial drafts, and timed attempts independently', () => {
  const week = { hours: '1.5', attempted: 'No', sharingAttempts: [] };
  assert.equal(weeklyError(week, false), undefined);
  assert.equal(weeklyError({ ...week, attempted: 'Yes' }, true), undefined);
  assert.ok(weeklyError({ ...week, attempted: 'Yes' }, false));
  const row = {
    sharee: 'Alias',
    age: '24',
    gender: 'Male',
    type: 'Online',
    strategy: 'Conversation',
    concern: '',
    outcome: 'Seeded',
  };
  assert.equal(
    weeklyError({ ...week, attempted: 'Yes', sharingAttempts: [row], minutes: '90' }, false),
    undefined,
  );
  assert.equal(withinBudget(90, '90', true), true);
  assert.equal(withinBudget(90, '91', true), false);
  assert.equal(withinBudget(90, '0', false), null);
});
test('Monthly reflection and attendance have independent outcomes and time budgets', () => {
  const month: Record<string, unknown> = {
    reflectionPlan: '15',
    sessionPlan: '60',
    answered: 'Yes',
    attendance: 'Attended Online',
    reflectionMinutes: '18',
    sessionMinutes: '50',
  };
  assert.equal(monthlyTimingError(month, true, false), undefined);
  assert.equal(month.reflectionWithin, false);
  assert.equal(month.sessionWithin, true);
  assert.equal(month.duration, 68);
  assert.equal(
    monthlyTimingError({ ...month, answered: 'No', attendance: 'Absent' }, true, false),
    undefined,
  );
  assert.ok(monthlyTimingError({ ...month, sessionMinutes: '' }, true, false));
  assert.equal(monthlyTimingError({}, false, true), undefined);
});
