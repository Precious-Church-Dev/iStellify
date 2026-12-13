import assert from 'node:assert/strict';
import test from 'node:test';
import { cardAttachmentIds, MAX_CARD_ATTACHMENTS } from '../lib/card-attachments.ts';
import { activityRecordGrantOpen, cardChangeOpen, cardEntryChangeOpen, cardLogOpen, type CardUpdateGrant } from '../lib/card-update-policy.ts';
import { LIGHT_SCHEDULE } from '../lib/cards.ts';
import { canFinance, reviewStages, type Membership, type Person } from '../lib/domain.ts';
import { activityCheckAccess, checkSections, inActivityGroup, tithesStage } from '../lib/stelli-check.ts';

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

test('Family Leaders see only their assigned family and cannot verify', () => {
  const leader = person('leader');
  const family = group('family-1', 'family', 'leader');
  const outsider = group('family-2', 'family', 'member');
  assert.deepEqual(checkSections(leader, [family]), ['family']);
  const own = activityCheckAccess(leader, [family], 'child', [family], 'family', family, false);
  assert.equal(own.view, true);
  assert.equal(own.verify, false);
  assert.equal(activityCheckAccess(leader, [family], 'other', [outsider], 'family', outsider, false).view, false);
  assert.equal(activityCheckAccess(leader, [family], 'child', [family], 'care', family, false).view, false);
});

test('only the selected group assignment can authorize activity verification', () => {
  const care = group('care-1', 'care', 'servant');
  const share = group('share-1', 'share', 'captain');
  const other = group('care-2', 'care', 'member');
  assert.equal(activityCheckAccess(person('m'), [care], 'm', [care], 'care', care, false).verify, false);
  assert.equal(activityCheckAccess(person('peer'), [care], 'm', [care], 'care', care, false).target, 2);
  assert.equal(activityCheckAccess(person('peer'), [care], 'm', [group('care-1', 'care')], 'care', care, false).target, 3);
  assert.equal(activityCheckAccess(person('peer'), [share], 'm', [share], 'share', share, false).target, 1);
  assert.equal(activityCheckAccess(person('peer'), [care], 'm', [care], 'share', care, false).verify, false);
  assert.equal(activityCheckAccess(person('peer'), [care, other], 'm', [care, other], 'care', other, false).view, false);
  assert.equal(activityCheckAccess(person('auditor', ['auditor']), [], 'm', [share], 'share', share, true).view, false);
  assert.equal(activityCheckAccess(person('pastor', ['pastor']), [], 'm', [care], 'care', care, false).verify, false);
  assert.equal(inActivityGroup(care, 'care', ['care-2']), false);
  assert.equal(inActivityGroup(care, 'care', ['care-1']), true);
});

test('an Auditor needs an explicit finance-group assignment at either stage', () => {
  const finance = group('finance-1', 'finance', 'auditor');
  const church = person('church-auditor', ['auditor']);
  assert.equal(tithesStage(church, [], 'finance-1'), null);
  assert.equal(tithesStage(church, [finance], 'finance-1'), 'church');
  assert.equal(tithesStage(church, [finance], 'finance-2'), null);
  assert.equal(tithesStage(person('local-auditor'), [finance], 'finance-1'), 'group');
  assert.deepEqual(checkSections(church, []), []);
  assert.deepEqual(checkSections(person('member'), [group('care-1', 'care', 'member')]), []);
  const log = { member_id: 'member', habit: 'iTithes', group_ids: ['finance-2'] };
  assert.equal(canFinance(church, [finance], log), false);
  assert.deepEqual(reviewStages(church, [finance], log), []);
  assert.deepEqual(reviewStages(church, [finance], { ...log, group_ids: ['finance-1'] }), ['churchAuditor']);
});

test('historical daily record access is inclusive, date-scoped and independent of configuration access', () => {
  const zone = 'Asia/Manila';
  const weekday = new Date('2027-01-20T02:00:00Z');
  const current: CardUpdateGrant = {
    member_id: 'm', card_type: 'light', expires_at: null, until_submission: false, record_access: 'current',
  };
  const range: CardUpdateGrant = {
    ...current, record_access: 'range', history_from: '2026-12-12', history_through: '2027-01-02',
  };
  assert.equal(cardChangeOpen([current], 'light', weekday, zone), true);
  assert.equal(cardLogOpen([current], 'light', 'iRead', '2027-01-02', weekday, zone, true), true);
  assert.equal(cardLogOpen([range], 'light', 'iRead', '2026-12-12', weekday, zone, true), true);
  assert.equal(cardEntryChangeOpen([range], 'light', 'iRead', '2027-01-02', weekday, zone), true);
  assert.equal(cardEntryChangeOpen([range], 'light', 'iRead', '2027-01-03', weekday, zone), false);
  assert.equal(cardLogOpen([range], 'light', 'iRead', '2026-12-11', weekday, zone, false), false);
  assert.equal(cardLogOpen([range], 'light', 'iRead', '2027-01-21', weekday, zone, false), false);
  assert.equal(cardEntryChangeOpen([current], 'light', 'iShare', '2027-01-01', weekday, zone), true);
  assert.equal(cardEntryChangeOpen([{ ...current, record_access: null }], 'light', 'iRead', '2026-12-01', weekday, zone), true);
  const expired = { ...range, expires_at: weekday.toISOString() };
  assert.equal(activityRecordGrantOpen([expired], 'light', '2027-01-02', '2027-01-20', false, weekday), false);
  const sunday = new Date('2027-01-17T06:00:00Z');
  assert.equal(cardEntryChangeOpen([], 'light', 'iRead', '2027-01-16', sunday, zone), false);
  assert.equal(cardEntryChangeOpen([], 'light', 'iRead', '2027-01-17', sunday, zone), true);
});

test('every StelliLight card can backfill or correct an older occurrence with its unlock', () => {
  const now = new Date('2027-01-20T02:00:00Z');
  const grant: CardUpdateGrant = { member_id: 'm', card_type: 'light', expires_at: null, until_submission: false };
  for (const habit of Object.keys(LIGHT_SCHEDULE)) {
    for (const finalized of [false, true]) {
      assert.equal(cardLogOpen([], 'light', habit, '2026-12-13', now, 'Asia/Manila', finalized), false, habit);
      assert.equal(cardLogOpen([grant], 'light', habit, '2026-12-13', now, 'Asia/Manila', finalized), true, habit);
      assert.equal(cardLogOpen([grant], 'light', habit, '2027-01-21', now, 'Asia/Manila', finalized), false, habit);
    }
  }
});
