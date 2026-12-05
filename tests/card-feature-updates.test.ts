import assert from 'node:assert/strict';
import test from 'node:test';
import { cardAttachmentIds, MAX_CARD_ATTACHMENTS } from '../lib/card-attachments.ts';
import { cardChangeOpen, cardLogOpen, type CardUpdateGrant } from '../lib/card-update-policy.ts';
import type { Membership, Person } from '../lib/domain.ts';
import { activityCheckAccess, checkSections, checkWorkSections } from '../lib/stelli-check.ts';

const person = (id: string, roles: string[] = []): Person =>
  ({ id, roles, active: true, name: id, nickname: '', pcm: id, tag: 'iStellify' });
const group = (id: string, kind: string, ...roles: string[]): Membership =>
  ({ group_id: id, kind, roles, code: id, name: id });

test('card grants are type-specific, expire at the specified instant, and preserve normal logging', () => {
  const zone = 'Asia/Manila';
  const weekday = new Date('2027-01-06T07:00:00Z');
  const grants: CardUpdateGrant[] = [
    { member_id: 'm', card_type: 'light', expires_at: weekday.toISOString(), until_submission: false },
    { member_id: 'm', card_type: 'life', expires_at: null, until_submission: true },
  ];
  assert.equal(cardChangeOpen(grants, 'light', new Date(+weekday - 1), zone), true);
  assert.equal(cardChangeOpen(grants, 'light', weekday, zone), false);
  assert.equal(cardChangeOpen(grants, 'life', weekday, zone), true);
  assert.equal(cardChangeOpen([], 'life', new Date('2027-01-03T05:00:00Z'), zone), true);
  assert.equal(cardLogOpen([], 'light', 'iRead', '2027-01-06', weekday, zone, false), true);
  assert.equal(cardLogOpen([], 'light', 'iRead', '2027-01-06', weekday, zone, true), false);
  assert.equal(cardLogOpen(grants, 'life', 'custom', '2027-01-07', weekday, zone, false), false);
});

test('the attachment list reads historical singleton records and honors an explicitly cleared list', () => {
  assert.equal(MAX_CARD_ATTACHMENTS, 10);
  assert.deepEqual(cardAttachmentIds({ attachmentId: 'legacy' }), ['legacy']);
  assert.deepEqual(cardAttachmentIds({ attachmentIds: ['one', 'two'], attachmentId: 'one' }), ['one', 'two']);
  assert.deepEqual(cardAttachmentIds({ attachmentIds: [], attachmentId: 'legacy' }), []);
});

test('a Family Leader can see only their family and cannot verify', () => {
  const leader = person('leader');
  const family = group('family-1', 'family', 'leader');
  assert.deepEqual(checkSections(leader, [family]), ['family']);
  const own = activityCheckAccess(leader, [family], 'child', [group('family-1', 'family')], 'family', false);
  assert.equal(own.view, true);
  assert.equal(own.verify, false);
  assert.equal(activityCheckAccess(leader, [family], 'other', [group('family-2', 'family')], 'family', false).view, false);
  assert.equal(activityCheckAccess(leader, [family], 'child', [family], 'care', false).view, false);
});

test('StelliCareCheck requires distinct peers and StelliShareCheck applies captain and audit rules', () => {
  const care = group('care-1', 'care', 'servant');
  const share = group('share-1', 'share', 'captain');
  assert.equal(activityCheckAccess(person('m'), [care], 'm', [care], 'care', false).verify, false);
  assert.equal(activityCheckAccess(person('peer'), [care], 'm', [care], 'care', false).target, 2);
  assert.equal(activityCheckAccess(person('peer'), [care], 'm', [group('care-1', 'care')], 'care', false).target, 3);
  assert.equal(activityCheckAccess(person('peer'), [share], 'm', [share], 'share', false).target, 1);
  assert.equal(activityCheckAccess(person('peer'), [care], 'm', [care], 'share', false).verify, false);
  assert.equal(activityCheckAccess(person('auditor', ['auditor']), [], 'm', [share], 'share', false).verify, false);
  assert.equal(activityCheckAccess(person('auditor', ['auditor']), [], 'm', [share], 'share', true).verify, true);
  assert.equal(activityCheckAccess(person('pastor', ['pastor']), [], 'm', [care], 'care', false).verify, false);
});

test('ministry shortcuts open the lead work for servants, captains, and auditors', () => {
  assert.deepEqual(checkWorkSections(person('servant'), [group('care-1', 'care', 'servant')]), ['care', 'family']);
  assert.deepEqual(checkWorkSections(person('captain'), [group('huddle-1', 'share', 'captain')]), ['share', 'care', 'family']);
  assert.deepEqual(checkWorkSections(person('group auditor'), [group('finance-1', 'finance', 'auditor')]),
    ['tithes', 'care', 'family']);
  assert.equal(checkWorkSections(person('church auditor', ['auditor']), [])[0], 'tithes');
  assert.deepEqual(checkWorkSections(person('member'), [group('care-1', 'care', 'member')]), []);
});
