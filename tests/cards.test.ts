import { cardLogOpen } from '../lib/card-update-policy.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cardPeriod,
  submissionOpen,
  hasTemporaryLightAccess,
  memberSubmissionOpen,
  reviewOpen,
  reviewPhase,
  reviewScheduleDescription,
  canDecideReview,
  lastSunday,
  fragments,
  mood,
  localClock,
  scheduled,
} from '../lib/cards.ts';
import { hashableHabits } from '../lib/domain.ts';

test('the temporary StelliLight unlock is scoped to November 30–December 5 Taipei time', () => {
  const zone = 'Asia/Manila';
  const start = new Date('2026-11-30T00:00:00+08:00');
  const last = new Date('2026-12-05T23:59:59+08:00');
  const close = new Date('2026-12-06T00:00:00+08:00');
  for (const habit of hashableHabits) {
    assert.equal(hasTemporaryLightAccess(habit, '2026-11-30', start, zone), habit !== 'iSpeak', habit);
    assert.equal(memberSubmissionOpen(habit, '2026-11-30', last, zone), habit !== 'iSpeak', habit);
    assert.equal(hasTemporaryLightAccess(habit, '2026-12-05', close, zone), false, habit);
  }
  assert.equal(hasTemporaryLightAccess('iRead', '2026-11-30', new Date(+start - 1000), zone), false);
  assert.equal(memberSubmissionOpen('iRead', '2026-11-29', last, zone), false);
  assert.equal(hasTemporaryLightAccess('iSpeak', '2026-12-05', start, zone), false);
  assert.equal(hasTemporaryLightAccess('iSpeak', '2026-11-30', start, 'America/New_York'), false);
  assert.equal(memberSubmissionOpen('iPraise', '2026-12-05', close, zone), false);
  assert.equal(memberSubmissionOpen('iRead', '2026-12-06', close, zone), true);
  assert.equal(memberSubmissionOpen('custom', '2026-11-30', last, zone, 'daily'), false);
  assert.equal(reviewOpen('iRate', '2026-11-29', start, zone), false);
});
test('daily logs close exactly at midnight in the saved timezone', () => {
  assert.equal(
    submissionOpen('iRead', '2026-11-25', new Date('2026-11-25T15:59:59Z'), 'Asia/Manila'),
    true,
  );
  assert.equal(
    submissionOpen('iRead', '2026-11-25', new Date('2026-11-25T16:00:00Z'), 'Asia/Manila'),
    false,
  );
  assert.equal(
    submissionOpen('iRead', '2026-11-26', new Date('2026-11-25T15:59:59Z'), 'Asia/Manila'),
    false,
  );
  assert.equal(
    submissionOpen('iPray', '2026-11-24', new Date('2026-11-25T05:00:00Z'), 'Asia/Manila'),
    false,
  );
  assert.equal(localClock(new Date('2026-11-25T16:30:00Z'), 'Asia/Bangkok').day, '2026-11-25');
});
test('Saturday entries belong to the coming Sunday service', () => {
  assert.equal(cardPeriod('iRate', '2026-11-28'), '2026-11-29');
  assert.equal(cardPeriod('iRate', '2026-11-29'), '2026-11-29');
  assert.equal(submissionOpen('iRate', '2026-11-29', new Date('2026-11-28T23:59:59Z')), true);
  assert.equal(submissionOpen('iRate', '2026-11-29', new Date('2026-11-29T15:59:59Z')), true);
  assert.equal(submissionOpen('iRate', '2026-11-29', new Date('2026-11-29T16:00:00Z')), false);
  assert.equal(submissionOpen('iRate', '2026-11-29', new Date('2026-11-27T15:59:59Z')), false);
});
test('review windows open at cutoff and close at the exact end', () => {
  assert.equal(reviewOpen('iRate', '2026-11-29', new Date('2026-11-29T00:00:00Z')), true);
  assert.equal(reviewOpen('iRate', '2026-11-29', new Date('2026-11-29T00:29:59Z')), true);
  assert.equal(reviewOpen('iRate', '2026-11-29', new Date('2026-11-29T00:30:00Z')), false);
  assert.equal(reviewOpen('iRead', '2026-11-29', new Date('2026-11-29T00:01:00Z')), false);
  assert.equal(submissionOpen('iNote', '2026-11-29', new Date('2026-11-29T11:59:59Z')), true);
  assert.equal(submissionOpen('iNote', '2026-11-29', new Date('2026-11-29T12:00:00Z')), true);
});
test('monthly sharing uses the last Sunday including year and February boundaries', () => {
  assert.equal(lastSunday('2026-11'), '2026-11-29');
  assert.equal(lastSunday('2027-02'), '2027-02-28');
  assert.equal(submissionOpen('iShare', '2026-11', new Date('2026-11-29T15:59:59Z')), true);
  assert.equal(submissionOpen('iShare', '2026-11', new Date('2026-11-29T16:00:00Z')), false);
  assert.equal(submissionOpen('iShare', '2026-11', new Date('2026-11-28T23:59:59Z')), true);
  assert.equal(reviewOpen('iShare', '2026-11', new Date('2026-11-29T00:00:00Z')), true);
  assert.equal(reviewOpen('iShare', '2026-11', new Date('2026-11-29T03:59:59Z')), true);
  assert.equal(reviewOpen('iShare', '2026-11', new Date('2026-11-29T04:00:00Z')), false);
});
test('Sunday StelliLight submissions open and lock at the listed local times', () => {
  const period = '2026-11-29';
  for (const [habit, start] of [
    ['iPraise', '08:30'],
    ['iCare', '10:30'],
    ['iNote', '09:00'],

  ]) {
    const opens = new Date(period + 'T' + start + ':00+08:00');
    const locks = new Date('2026-11-30T00:00:00+08:00');
    assert.equal(submissionOpen(habit, period, new Date(opens.getTime() - 1000)), false, habit);
    assert.equal(submissionOpen(habit, period, opens), true, habit);
    assert.equal(submissionOpen(habit, period, new Date(locks.getTime() - 1000)), true, habit);
    assert.equal(submissionOpen(habit, period, locks), false, habit);
  }
  assert.equal(submissionOpen('iTithes', period, new Date('2026-11-28T00:00:00+08:00')), true);
  assert.equal(submissionOpen('iTithes', period, new Date('2026-11-29T23:59:59+08:00')), true);
  assert.equal(submissionOpen('iTithes', period, new Date('2026-11-30T00:00:00+08:00')), false);
});
test('review corrections and the iTithes audit handoff obey distinct boundaries', () => {
  const period = '2026-11-29';
  const at = (time: string) => new Date(period + 'T' + time + '+08:00');
  for (const habit of ['iPraise', 'iCare', 'iNote', 'iSpeak']) {
    assert.equal(reviewPhase(habit, period, 'leader', at('13:59:59')), 'upcoming');
    assert.equal(reviewPhase(habit, period, 'leader', at('14:00:00')), 'open');
    assert.equal(reviewPhase(habit, period, 'leader', at('20:00:00')), 'open');
    assert.equal(reviewPhase(habit, period, 'leader', new Date('2026-11-30T19:59:59+08:00')), 'open');
    assert.equal(reviewPhase(habit, period, 'leader', new Date('2026-11-30T20:00:00+08:00')), 'locked');
    assert.deepEqual(reviewScheduleDescription(habit, 'leader'), {
      window: 'Sunday 2:00 PM–Monday 8:00 PM', lock: 'Monday at 8:00 PM',
    });
  }
  assert.equal(submissionOpen('iNote', period, at('16:30:00')), true);
  const tithe = { habit: 'iTithes', period, status: 'pending' };
  const checked = {
    ...tithe,
    reviewed_stages: ['groupAuditor' as const],
    review_decisions: { groupAuditor: 'confirmed' },
  };
  assert.equal(reviewPhase('iTithes', period, 'leader', at('14:00:00')), 'unavailable');
  assert.equal(canDecideReview(tithe, 'groupAuditor', at('14:00:00')), true);
  assert.equal(canDecideReview(tithe, 'groupAuditor', at('16:00:00')), true);
  assert.equal(canDecideReview(checked, 'groupAuditor', at('17:59:59')), true);
  assert.equal(canDecideReview({ ...checked, care_tithe_group_id: 'care-1' }, 'groupAuditor', at('18:00:00')), false);
  assert.equal(canDecideReview(checked, 'churchAuditor', at('17:59:59')), false);
  assert.equal(canDecideReview(checked, 'churchAuditor', at('18:00:00')), true);
  assert.equal(canDecideReview(tithe, 'churchAuditor', at('18:00:00')), false);
  assert.equal(canDecideReview({ ...checked, own_review_stages: ['groupAuditor'] }, 'churchAuditor', at('18:00:00')), false);
  assert.equal(canDecideReview(checked, 'churchAuditor', new Date('2026-12-03T00:00:00+08:00')), true);
});
test('fragment totals use unique binary activities and mood resets after completion', () => {
  assert.equal(
    fragments('iRead', {
      activities: ['Read the Bible', 'Read the Bible', 'Watch Recordings', 'invalid'],
    }),
    2,
  );
  assert.equal(fragments('iPray', { morning: true, adhoc: false, evening: true }), 2);
  assert.equal(fragments('iPray', { morning: 'true' }), 0);
  assert.equal(mood(20), 'happy');
  assert.equal(mood(21), 'sad');
  assert.equal(mood(22), 'disappointed');
  assert.equal(mood(23, true), 'happy');
});

test('custom schedules handle weekdays and weeks crossing a month boundary', () => {
  assert.equal(scheduled('2026-11-25', 'daily', { slots: [3] }), true);
  assert.equal(scheduled('2026-11-26', 'daily', { slots: [3] }), false);
  assert.equal(scheduled('2026-06-01', 'weekly', { slots: [4] }), true);
  assert.equal(scheduled('2026-06-07', 'weekly', { slots: [0] }), true);
  assert.equal(scheduled('2026-11-01', 'monthly', { slots: [1] }), true);
  assert.equal(scheduled('2026-12-01', 'monthly', { slots: [1] }), false);
});

test('iTithes group audit reopens only for the December 13 reporting week', () => {
  const giving = { habit: 'iTithes', period: '2026-12-13', status: 'pending', timezone: 'Asia/Manila' };
  const at = (time: string) => new Date(time + '+08:00');
  assert.equal(canDecideReview(giving, 'groupAuditor', at('2026-12-13T13:59:59')), false);
  assert.equal(canDecideReview(giving, 'groupAuditor', at('2026-12-13T19:17:00')), true);
  assert.equal(canDecideReview(giving, 'groupAuditor', at('2026-12-19T23:59:59')), true);
  assert.equal(canDecideReview(giving, 'groupAuditor', at('2026-12-20T00:00:00')), false);
  assert.equal(canDecideReview({ ...giving, period: '2026-12-20' }, 'groupAuditor', at('2026-12-20T18:00:00')), false);
  assert.equal(canDecideReview({ ...giving, review_decisions: { churchAuditor: 'confirmed' } }, 'groupAuditor', at('2026-12-13T19:17:00')), false);
  assert.equal(canDecideReview(giving, 'churchAuditor', at('2026-12-13T19:17:00')), false);
});

test('iSpeak skips four- and five-Sunday month endings, including unlocks', () => {
  for (const day of ['2026-02-22', '2026-11-29', '2026-12-27', '2027-01-31']) {
    const now = new Date(day + 'T11:00:00+08:00');
    assert.equal(submissionOpen('iSpeak', day, now), false);
    assert.equal(cardLogOpen([], 'light', 'iSpeak', day, now, 'Asia/Manila'), false);
    assert.equal(submissionOpen('iCare', day, now), true);
  }
  const regular = '2026-11-22';
  assert.equal(submissionOpen('iSpeak', regular, new Date(regular + 'T10:29:59+08:00')), false);
  assert.equal(submissionOpen('iSpeak', regular, new Date(regular + 'T10:30:00+08:00')), true);
});
