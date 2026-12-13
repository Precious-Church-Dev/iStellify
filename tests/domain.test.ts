import test from 'node:test';
import assert from 'node:assert/strict';
import {
  churchDate,
  weekStart,
  periodFor,
  lockEnd,
  cents,
  tithe,
  canReview,
  reviewStages,
  canFinance,
  canAuditCareTithes,
  isChurchTithesAuditor,
  validDay,
  type Person,
  type Membership,
} from '../lib/domain.ts';
const member: Person = {
  id: 'one',
  pcm: 'PCM0003',
  name: 'Member',
  nickname: '',
  tag: 'iStellify',
  roles: [],
  active: true,
};
const scope: Membership[] = [
  { group_id: 'care1', roles: ['servant'], kind: 'care', code: 'FCG1', name: 'Care 1' },
  { group_id: 'finance1', roles: ['auditor'], kind: 'finance', code: 'FIN1', name: 'Finance 1' },
];
test('Manila dates and year boundaries are consistent', () => {
  assert.equal(churchDate(new Date('2026-11-14T16:01:00Z')), '2026-11-15');
  assert.equal(weekStart('2027-01-01'), '2026-12-27');
  assert.equal(periodFor('iShare', '2027-02-28'), '2027-02');
  assert.equal(validDay('2027-02-30'), false);
});
test('lock windows end at calendar boundaries', () => {
  assert.equal(lockEnd('2026-11-14', 'daily'), '2026-11-14');
  assert.equal(lockEnd('2026-11-15', 'daily'), '2026-11-21');
  assert.equal(lockEnd('2026-11-14', 'weekly'), '2026-11-30');
  assert.equal(lockEnd('2026-11-14', 'monthly'), '2026-12-31');
});
test('money is calculated in integer cents with validation', () => {
  assert.equal(cents('0.29'), 29);
  assert.equal(
    tithe({
      gift: '100',
      offering: '50',
      tithes: '200',
      bob: '75',
      bobReason: 'Medical',
      method: 'Cash',
    }).net,
    27500,
  );
  assert.throws(() => cents('1.001'));
  assert.throws(() => cents('-1'));
  assert.throws(() => tithe({ tithes: '0' }));
  assert.throws(() => tithe({ gift: '1', tithes: '1', bob: '3', bobReason: 'Other' }));
});
test('group scope and self-review are protected', () => {
  assert.equal(
    canReview(member, scope, { member_id: 'two', habit: 'iPraise', group_ids: ['care1'] }),
    true,
  );
  assert.equal(
    canReview(member, scope, { member_id: 'one', habit: 'iPraise', group_ids: ['care1'] }),
    false,
  );
  assert.equal(
    canReview(member, scope, { member_id: 'two', habit: 'iPraise', group_ids: ['care2'] }),
    false,
  );
  const kidsScope = [{ ...scope[0], code: 'care:HISKIDS' }];
  assert.equal(
    canReview(member, kidsScope, { member_id: 'two', habit: 'iPraise', group_ids: ['care1'] }),
    false,
  );
  assert.equal(
    canReview(member, scope, { member_id: 'two', habit: 'iRead', group_ids: ['care1'] }),
    false,
  );
  assert.equal(
    canReview(member, scope, { member_id: 'two', habit: 'iTithes', group_ids: ['care1'] }),
    false,
  );
  assert.equal(
    canReview(member, scope, { member_id: 'two', habit: 'iTithes', group_ids: ['finance1'] }),
    true,
  );
  assert.equal(canFinance(member, scope, { member_id: 'two', group_ids: ['finance2'] }), false);
});

test('group auditors can verify their own giving only for an assigned group', () => {
  const careAssignments = ['care1', 'care2'].map((group_id) => ({ ...scope[0], group_id, roles: ['auditor'] }));
  const giving = { member_id: member.id, habit: 'iTithes', group_ids: ['finance1'] };
  for (const group of careAssignments) {
    const log = { ...giving, care_tithe_group_id: group.group_id };
    assert.deepEqual(reviewStages(member, careAssignments, log), ['groupAuditor']);
    assert.deepEqual(reviewStages({ ...member, roles: ['admin', 'auditor'] }, careAssignments, log), ['groupAuditor']);
    assert.deepEqual(reviewStages(member, [scope[0]], log), []);
  }
  assert.deepEqual(reviewStages(member, [...scope, ...careAssignments], { ...giving, care_tithe_group_id: 'other' }), []);
  assert.deepEqual(reviewStages(member, scope, giving), ['groupAuditor']);
  assert.deepEqual(reviewStages({ ...member, roles: ['auditor'] }, scope, giving), []);
});

test('explicit finance scopes map to Care Groups and override older finance roles', () => {
  const user = { ...member, roles: ['auditor'] };
  const f = (code: string, explicit: boolean): Membership => ({
    group_id: code, code: 'finance:' + code, kind: 'finance', name: code,
    roles: explicit ? ['auditor', 'groupAuditor'] : ['auditor'],
  });
  const assigned = [f('FCG002', true), f('FCG006', true), f('FCG004', false)];
  assert.equal(isChurchTithesAuditor(user, assigned), false);
  assert.equal(isChurchTithesAuditor(user, [f('FCG004', false)]), true);
  for (const code of ['FCG002', 'FCG006']) {
    const giving = { member_id: user.id, habit: 'iTithes', group_ids: [code], care_tithe_group_id: 'care-' + code,
      care_tithe_group_code: 'care:' + code };
    assert.deepEqual(reviewStages(user, assigned, giving), ['groupAuditor']);
    assert.ok(canFinance(user, assigned, { ...giving, member_id: 'other' }));
  }
  assert.equal(canAuditCareTithes(user, assigned, 'care-4', 'care:FCG004'), false);
  assert.equal(canFinance(user, assigned, { member_id: 'other', group_ids: ['FCG004'],
    care_tithe_group_id: 'care-4', care_tithe_group_code: 'care:FCG004' }), false);
});

test('Church Auditors may group-verify their own declaration only with an explicit matching exception', () => {
  const church = { ...member, roles: ['auditor'] };
  const own = { member_id: church.id, habit: 'iTithes', group_ids: [], care_tithe_group_id: 'care-3', care_tithe_group_code: 'care:FCG003' };
  const assigned: Membership[] = [{ group_id: 'finance-3', code: 'finance:FCG003', name: 'FCG003', kind: 'finance', roles: ['ownTithesAuditor'] }];
  assert.deepEqual(reviewStages(church, assigned, own), ['groupAuditor']);
  assert.deepEqual(reviewStages(church, [], own), []);
  assert.deepEqual(reviewStages(church, assigned, { ...own, care_tithe_group_code: 'care:FCG004' }), []);
  assert.deepEqual(reviewStages(church, assigned, { ...own, member_id: 'other' }), ['churchAuditor']);
  assert.equal(isChurchTithesAuditor(church, assigned), true);
});
