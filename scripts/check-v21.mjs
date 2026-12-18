// Synthetic localhost integration tests. Never run against the Render service.
import assert from 'node:assert/strict';
const base = process.env.TEST_URL || 'http://127.0.0.1:3000';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw Error('Localhost only');
const password = process.env.DEMO_PASSWORD;
if (!password) throw Error('DEMO_PASSWORD is required');
async function call(cookie, data, date) {
  const url = new URL('/api/app', base);
  if (date) url.searchParams.set('date', date);
  const r = await fetch(url, {
    method: data ? 'POST' : 'GET',
    signal: AbortSignal.timeout(15000),
    headers: {
      Cookie: cookie || '',
      ...(data ? { 'Content-Type': 'application/json', Origin: base } : {}),
    },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  return { status: r.status, body: await r.json() };
}
async function login(pcm) {
  const r = await fetch(base + '/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ action: 'login', pcm, password }),
  });
  assert.equal(r.status, 200, await r.clone().text());
  return r.headers.get('set-cookie').split(';')[0];
}
const admin = await login('PCM0001'),
  member = await login('PCM0003'),
  servant = await login('PCM0004'),
  secondServant = await login('PCM0009'),
  thirdServant = await login('PCM0010'),
  outsider = await login('PCM0008');
let r = await call(member);
assert.equal(r.status, 200, JSON.stringify(r.body));
const today = r.body.today;
async function cardUpdates(type, mode, memberId = 'demo-PCM0003', history) {
  const response = await call(admin, { action: 'cardUpdates', targetKind: 'member',
    target: memberId, types: [type], mode, history });
  assert.equal(response.status, 200, JSON.stringify(response.body));
}
assert.ok(r.body.profile && r.body.resources && r.body.events && r.body.unlocks);
console.log('PASS member state and additive schema');
const previous = new Date(today + 'T12:00:00Z');
previous.setUTCDate(previous.getUTCDate() - 1);
const yesterday = previous.toISOString().slice(0, 10);
const past = yesterday >= '2026-11-30' && yesterday <= '2026-12-05' ? '2026-11-29' : yesterday;
r = await call(member, {
  action: 'log',
  habit: 'iRead',
  date: past,
  data: { type: 'Read the Bible', activities: ['Read the Bible'], duration: 15 },
});
assert.equal(r.status, 403, JSON.stringify(r.body));
r = await call(member, { action: 'requestUnlock', habit: 'iRead', date: past, reason: 'short' });
assert.equal(r.status, 400);
const reason =
  'I could not submit my daily reflection because my connection was interrupted while travelling and I am requesting access to complete the missed record honestly.';
r = await call(member, { action: 'requestUnlock', habit: 'iRead', date: past, reason });
assert.equal(r.status, 200, JSON.stringify(r.body));
r = await call(member, { action: 'requestUnlock', habit: 'iRead', date: past, reason });
assert.equal(r.status, 409);
const snapshot = (await call(member)).body,
  request = snapshot.unlocks.find((q) => q.habit === 'iRead' && q.period === past);
assert.ok(request);
assert.ok(!(await call(outsider)).body.unlocks.some((q) => q.id === request.id));
assert.equal(
  (await call(outsider, { action: 'reviewUnlock', id: request.id, decision: 'approved' })).status,
  403,
);
assert.equal(
  (await call(member, { action: 'reviewUnlock', id: request.id, decision: 'approved' })).status,
  403,
);
r = await call(servant, { action: 'reviewUnlock', id: request.id, decision: 'approved' });
assert.equal(r.status, 200, JSON.stringify(r.body));
r = await call(member, {
  action: 'log',
  habit: 'iRead',
  date: past,
  data: {
    type: 'Read the Bible',
    activities: ['Read the Bible', 'Watch Recordings'],
    duration: 15,
  },
});
assert.equal(r.status, 200, JSON.stringify(r.body));
r = await call(member, {
  action: 'log',
  habit: 'iRead',
  date: past,
  data: { type: 'Read the Bible', duration: 15 },
});
assert.equal(r.status, 403, JSON.stringify(r.body));
console.log('PASS locking, scoped approval and single-use grace');
r = await call(member, {
  action: 'log',
  habit: 'iPray',
  date: today,
  data: { morning: true, adhoc: false, evening: false, duration: 10 },
});
assert.equal(r.status, 200, JSON.stringify(r.body));
let s = (await call(member)).body;
const log = s.logs.find((l) => l.habit === 'iPray' && l.period === today),
  points = s.profile.stellar_fragments;
assert.equal(log.status, 'confirmed');
await cardUpdates('light', 'submission');
r = await call(member, {
  action: 'log',
  habit: 'iPray',
  date: today,
  version: log.version,
  data: { morning: true, adhoc: false, evening: false, duration: 10 },
});
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal((await call(member)).body.profile.stellar_fragments, points);
console.log('PASS daily auto-verification and idempotent fragment credit');
assert.equal(
  (await call(member, { action: 'resource', section: 'StelliApp', title: 'Forbidden' })).status,
  403,
);
r = await call(admin, {
  action: 'resource',
  section: 'StelliApp',
  title: 'Synthetic guide',
  description: 'Test only',
  videoUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
});
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.ok((await call(member)).body.resources.some((c) => c.title === 'Synthetic guide'));
assert.equal(
  (
    await call(admin, {
      action: 'resource',
      section: 'StelliApp',
      title: 'Unsafe',
      videoUrl: 'javascript:alert(1)',
    })
  ).status,
  400,
);
assert.equal(
  (await call(member, { action: 'event', name: 'Forbidden', startsAt: new Date().toISOString() }))
    .status,
  403,
);
r = await call(admin, {
  action: 'event',
  name: 'Synthetic church event',
  startsAt: new Date().toISOString(),
  details: 'Test only',
});
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.ok((await call(member)).body.events.some((e) => e.name === 'Synthetic church event'));
console.log('PASS Coach and calendar publish authorization');
r = await call(member, {
  action: 'profile',
  name: 'Alex Sample',
  nickname: 'Alex',
  bio: 'A short testimony',
  phone: '+639171234567',
  email: 'alex@example.test',
  timezone: 'Asia/Manila',
});
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal((await call(member)).body.profile.bio, 'A short testimony');
assert.equal((await call(member, { action: 'profile', bio: 'x'.repeat(251) })).status, 400);
await cardUpdates('life', 'manual');
r = await call(member, { action: 'adoptLifeCard', habit: 'iDrink' });
assert.equal(r.status, 200);
assert.ok((await call(member)).body.commitments.some((c) => c.habit === 'iDrink'));
await cardUpdates('life', 'lock');
console.log('PASS profile validation and preconfigured life card');
r = await call(servant, {
  action: 'nudge',
  id: 'demo-PCM0003',
  habit: 'iRead',
  message: 'A gentle reminder to read and reflect today.',
});
assert.equal(r.status, 200, JSON.stringify(r.body));
await call(servant, { action: 'nudge', id: 'demo-PCM0003', habit: 'iRead' });
r = await call(member, {
  action: 'log',
  habit: 'iRead',
  date: today,
  data: { type: 'Read the Bible', activities: ['Read the Bible'], duration: 10 },
});
assert.equal(r.status, 200, JSON.stringify(r.body));
s = (await call(admin)).body;
const nudger = s.nudgeStats.find((n) => n.id === 'demo-PCM0004');
assert.equal(nudger.sent, 1);
assert.equal(nudger.followed_through, 1);
assert.equal(nudger.score, 3);
assert.equal(s.nudgeReceived.find((n) => n.id === 'demo-PCM0003').received, 1);
console.log('PASS per-card nudge cooldown and approved impact scoring');
r = await call(member, {
  action: 'saveIBlock', habit: 'iRate', duration: 15, plannedTime: '07:00',
});
assert.equal(r.status, 200, JSON.stringify(r.body));
r = await call(admin, {
  action: 'unlockPeriod',
  id: 'demo-PCM0003',
  habit: 'iRate',
  date: today,
  reason: 'Synthetic test of the missed weekly card and follow-up review.',
});
assert.equal(r.status, 200, JSON.stringify(r.body));
r = await call(member, {
  action: 'log',
  habit: 'iRate',
  date: today,
  data: { rating: 2, notes: 'Synthetic weekly reflection', duration: 15, completedOnTime: false },
});
assert.equal(r.status, 200, JSON.stringify(r.body));
r = await call(member, {
  action: 'pastoralRequest',
  kind: 'counsel',
  recipient: 'demo-PCM0004',
  details: 'Synthetic confidential support request',
});
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal((await call(outsider)).body.pastoralRequests.length, 0);
assert.equal((await call(admin)).body.pastoralRequests.length, 0);
assert.ok((await call(servant)).body.pastoralRequests.some((p) => p.kind === 'counsel'));
console.log('PASS selected-recipient counseling confidentiality');
// On Saturdays, the weekly card belongs to the upcoming Sunday service.
const reviewDay = new Date(today + 'T12:00:00Z');
if (reviewDay.getUTCDay() === 6) reviewDay.setUTCDate(reviewDay.getUTCDate() + 1);
const reviewDate = reviewDay.toISOString().slice(0, 10);
const review = (await call(servant, undefined, reviewDate)).body.review.find(
  (l) => l.habit === 'iRate' && l.member_id === 'demo-PCM0003',
);
assert.ok(review);
assert.equal(review.servant_review_target, 3);
r = await call(servant, {
  action: 'review',
  id: review.id,
  version: review.version,
  decision: 'confirmed',
});
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal((await call(member, undefined, reviewDate)).body.logs.find((l) => l.id === review.id).status, 'pending');
for (const [reviewer, expected] of [[servant, 'pending'], [secondServant, 'pending'], [thirdServant, 'confirmed']]) {
  const vote = await call(reviewer, {
    action: 'review', id: review.id, version: review.version, decision: 'confirmed',
  });
  assert.equal(vote.status, 200, JSON.stringify(vote.body));
  assert.equal((await call(member, undefined, reviewDate)).body.logs.find((l) => l.id === review.id).status, expected);
}
console.log('PASS grace submission requires three distinct servant confirmations');

assert.equal((await call(servant, {
  action: 'saveIBlock', habit: 'iRate', duration: 15, plannedTime: '07:00',
})).status, 200);
assert.equal((await call(admin, {
  action: 'unlockPeriod', id: 'demo-PCM0004', habit: 'iRate', date: today,
  reason: 'Verify a servant submission can be confirmed by the other two group servants.',
})).status, 200);
r = await call(servant, {
  action: 'log', habit: 'iRate', date: today,
  data: { rating: 3, duration: 15, completedOnTime: false },
});
assert.equal(r.status, 200, JSON.stringify(r.body));
const servantEntry = (await call(secondServant, undefined, reviewDate)).body.review.find(
  (entry) => entry.habit === 'iRate' && entry.member_id === 'demo-PCM0004',
);
assert.ok(servantEntry);
assert.equal(servantEntry.servant_review_target, 2);
const servantVote = {
  action: 'review', id: servantEntry.id, version: servantEntry.version, decision: 'confirmed',
};
assert.equal((await call(servant, servantVote)).status, 403);
assert.equal((await call(member, servantVote)).status, 403);
for (const [reviewer, expected] of [[secondServant, 'pending'], [thirdServant, 'confirmed']]) {
  const vote = await call(reviewer, servantVote);
  assert.equal(vote.status, 200, JSON.stringify(vote.body));
  const current = (await call(servant, undefined, reviewDate)).body.logs.find(
    (entry) => entry.id === servantEntry.id,
  );
  assert.equal(current.status, expected);
}
console.log('PASS servant submissions require two distinct peer confirmations and prohibit self-review');

const child = await login('PCM0007');
assert.equal((await call(admin, {
  action: 'unlockPeriod', id: 'demo-PCM0007', habit: 'iPraise', date: today,
  reason: 'Verify that HISKIDS worship entries complete without FCG servant approvals.',
})).status, 200);
r = await call(child, {
  action: 'log', habit: 'iPraise', date: today,
  data: { attendance: 'Online', completedOnTime: true },
});
assert.equal(r.status, 200, JSON.stringify(r.body));
const kidsEntry = (await call(child, undefined, reviewDate)).body.logs.find((entry) => entry.habit === 'iPraise');
assert.ok(kidsEntry);
assert.equal(kidsEntry.status, 'confirmed');
assert.equal(kidsEntry.required_servant_reviews, null);
assert.ok(!(await call(admin, undefined, reviewDate)).body.review.some((entry) => entry.id === kidsEntry.id));
assert.equal((await call(admin, {
  action: 'review', id: kidsEntry.id, version: kidsEntry.version, decision: 'confirmed',
})).status, 403);
console.log('PASS HISKIDS submissions skip FCG servant verification');

// The member already selected iDrink. Use an initial commitment on a separate
// account to exercise iEat without changing that member's locked selection.
await cardUpdates('life', 'manual', 'demo-PCM0008');
r = await call(outsider, { action: 'adoptLifeCard', habit: 'iEat' });
assert.equal(r.status, 200, JSON.stringify(r.body));
await cardUpdates('life', 'lock', 'demo-PCM0008');
const eatState = (await call(outsider)).body;
const eat = eatState.commitments.find((item) => item.habit === 'iEat').id;
r = await call(outsider, { action: 'log', habit: eat, date: today, data: { foodQuality: 'Healthy' } });
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal((await call(outsider)).body.profile.stellar_fragments, eatState.profile.stellar_fragments + 1);
s = (await call(member)).body;
const drink = s.commitments.find((item) => item.habit === 'iDrink').id;
const beforePhysical = s.profile.stellar_fragments;
r = await call(member, { action: 'log', habit: drink, date: today, data: { intakeMl: 250 } });
assert.equal(r.status, 200, JSON.stringify(r.body));
s = (await call(member)).body;
const partialIntake = s.logs.find((item) => item.habit === drink);
assert.equal(partialIntake.status, 'draft');
assert.equal(s.profile.stellar_fragments, beforePhysical);
await cardUpdates('life', 'manual');
assert.equal((await call(member, { action: 'saveWaterGoal', habit: drink, target: 500 })).status, 200);
await cardUpdates('life', 'lock');
r = await call(member, {
  action: 'log', habit: drink, date: today, version: partialIntake.version, data: { intakeMl: 500 },
});
assert.equal(r.status, 200, JSON.stringify(r.body));
s = (await call(member)).body;
assert.equal(s.logs.find((item) => item.habit === drink).status, 'confirmed');
assert.equal(s.profile.stellar_fragments, beforePhysical + 1);
console.log('PASS flexible physical cards and immediate goal completion credit');

assert.equal((await call(member, { action: 'question', date: today, question: 'Forbidden' })).status, 403);
for (const [card, key] of [['iSpeak', 'question'], ['iShare', 'huddleQuestion']]) {
  const question = 'Synthetic ' + card + ' question';
  assert.equal((await call(admin, { action: 'question', card, date: today, question })).status, 200);
  assert.equal((await call(member)).body[key].text, question);
}
assert.equal((await call(member, {
  action: 'log', habit: 'iNote', date: today, data: { noteMode: 'digital', bsm1: 'Test' },
})).status, 403);
assert.equal((await call(admin, {
  action: 'memberAccess', id: 'demo-PCM0003', roles: [], active: true, digitalINote: true,
})).status, 200);
assert.equal((await call(await login('PCM0003'))).body.digitalINote, true);
console.log('PASS admin question publishing and member-specific digital iNote access');

async function check(cookie, section, group, period, action, expected = 200) {
  const params = new URLSearchParams({ section, ...(group ? { group } : {}), ...(period ? { period } : {}) });
  const response = await fetch(base + '/api/stelli-check?' + params, {
    method: action ? 'POST' : 'GET',
    headers: { Cookie: cookie, Origin: base, 'Content-Type': 'application/json' },
    body: action ? JSON.stringify({ section, group, period, ...action }) : undefined,
  });
  const result = await response.json();
  assert.equal(response.status, expected, JSON.stringify(result));
  return result;
}
const weekDay = new Date(today + 'T12:00:00Z');
weekDay.setUTCDate(weekDay.getUTCDate() - weekDay.getUTCDay() - 7);
const scopedWeek = weekDay.toISOString().slice(0, 10);
const alexId = 'demo-PCM0003';
const scopedMember = await login('PCM0003');
const fromDay = new Date(scopedWeek + 'T12:00:00Z');
fromDay.setUTCDate(fromDay.getUTCDate() - 21);
const historyFrom = fromDay.toISOString().slice(0, 10);
fromDay.setUTCDate(fromDay.getUTCDate() - 1);
const outOfRange = fromDay.toISOString().slice(0, 10);
const prayer = { action: 'log', habit: 'iPray', data: { morning: true, duration: 10 } };
await cardUpdates('light', 'manual');
assert.equal((await call(scopedMember, { ...prayer, date: outOfRange })).status, 200);
await cardUpdates('light', 'manual', alexId, { from: historyFrom, through: scopedWeek });
assert.equal((await call(scopedMember, { ...prayer, date: outOfRange })).status, 403);
assert.equal((await call(scopedMember, { ...prayer, date: historyFrom })).status, 200);
const savedPrayer = (await call(scopedMember, undefined, historyFrom)).body.logs.find(
  (entry) => entry.habit === 'iPray' && entry.period === historyFrom,
);
assert.ok(savedPrayer);
const editedPrayer = { ...prayer, date: historyFrom, version: savedPrayer.version, data: { morning: true, duration: 20 } };
assert.equal((await call(scopedMember, editedPrayer)).status, 200);
const weekday = new Date(historyFrom + 'T12:00:00Z');
weekday.setUTCDate(weekday.getUTCDate() + 2);
const weekdayDate = weekday.toISOString().slice(0, 10);
assert.equal((await call(scopedMember, { ...prayer, date: weekdayDate })).status, 200);
const weekHistory = await fetch(base + '/api/app?' + new URLSearchParams({
  cardHistory: 'iPray', date: historyFrom, through: weekdayDate,
}), { headers: { Cookie: scopedMember } });
assert.equal(weekHistory.status, 200);
assert.deepEqual((await weekHistory.json()).logs.map((entry) => entry.period).sort(), [historyFrom, weekdayDate]);
console.log('PASS Admin can reopen an explicit weeks-long range of daily records');
for (const [habit, data] of [
  ['iCare', { attendance: 'Yes', completedOnTime: true }],
  ['iTithes', { gift: '1', offering: '2', tithes: '3', bob: '0', method: 'Cash' }],
]) {
  const response = await call(scopedMember, { action: 'log', habit, date: scopedWeek, data });
  assert.equal(response.status, 200, JSON.stringify(response.body));
}
await cardUpdates('light', 'lock');
const reopenedPrayer = (await call(scopedMember, undefined, historyFrom)).body.logs.find(
  (entry) => entry.habit === 'iPray' && entry.period === historyFrom,
);
assert.equal((await call(scopedMember, { ...editedPrayer, version: reopenedPrayer.version })).status, 403);

const care = await check(secondServant, 'care', null, scopedWeek);
assert.deepEqual(care.groups.map((item) => item.group_id), ['demo-care']);
assert.ok(care.rows.some((row) => row.id === alexId && row.habit === 'iCare' && row.submitted && row.reviewWindowClosed));
assert.ok(!care.rows.some((row) => row.id === 'demo-PCM0008'));
await check(secondServant, 'care', 'demo-care2', scopedWeek, null, 403);
await check(secondServant, 'care', 'demo-care', scopedWeek, { member: 'demo-PCM0008', habit: 'iCare' }, 403);
await check(secondServant, 'care', 'demo-care', scopedWeek, { member: alexId, habit: 'iCare' }, 403);
const careAfter = await check(secondServant, 'care', 'demo-care', scopedWeek);
assert.equal(careAfter.rows.find((row) => row.id === alexId && row.habit === 'iCare').progress, 0);

const captainView = await check(servant, 'share', 'demo-share', today.slice(0, 7));
assert.ok(captainView.rows.some((row) => row.id === alexId));
assert.ok(!captainView.rows.some((row) => row.id === 'demo-PCM0008'));
await check(servant, 'share', 'demo-care2', today.slice(0, 7), null, 403);
const familyLeader = await login('PCM0006');
const family = await check(familyLeader, 'family', null, scopedWeek);
assert.deepEqual(family.groups.map((item) => item.group_id), ['demo-family']);
assert.ok(family.rows.every((row) => row.familyId === 'demo-family' && !row.canVerify));
await check(familyLeader, 'family', 'demo-care', scopedWeek, null, 403);
await check(familyLeader, 'family', 'demo-family', scopedWeek, { member: 'demo-PCM0007', habit: 'iRead' }, 403);

const financeAuditor = await login('PCM0005');
const finance = await check(financeAuditor, 'tithes', null, scopedWeek);
assert.deepEqual(finance.groups.map((item) => item.group_id), ['demo-finance']);
assert.equal(finance.finance.amounts.net, 600);
assert.equal(finance.finance.stage, 'group');
await check(financeAuditor, 'tithes', 'demo-care2', scopedWeek, null, 403);
await check(financeAuditor, 'tithes', 'demo-finance', scopedWeek, { stage: 'group', signature: finance.finance.signature });

const churchAuditorId = 'demo-PCM0010';
assert.equal((await call(admin, { action: 'memberAccess', id: churchAuditorId, roles: ['auditor'], active: true })).status, 200);
const churchAuditor = await login('PCM0010');
await check(churchAuditor, 'tithes', null, scopedWeek, null, 403);
assert.equal((await call(admin, { action: 'membership', id: churchAuditorId, group: 'demo-finance', role: 'auditor' })).status, 200);
const auditGroup = await check(churchAuditor, 'tithes', 'demo-finance', scopedWeek);
assert.equal(auditGroup.finance.stage, 'church');
assert.equal(auditGroup.finance.groupVerified, true);
assert.equal(auditGroup.finance.canVerify, true);
assert.ok(!('consolidated' in auditGroup));
await check(churchAuditor, 'tithes', 'demo-care2', scopedWeek,
  { stage: 'church', signature: auditGroup.finance.signature }, 403);
await check(churchAuditor, 'tithes', 'demo-finance', scopedWeek,
  { stage: 'church', signature: auditGroup.finance.signature });
const audited = await check(churchAuditor, 'tithes', 'demo-finance', scopedWeek);
assert.equal(audited.finance.churchVerified, true);
console.log('PASS group-only StelliCheck access, group votes, scoped audit handoff and view-only Family Leaders');

async function ministry(cookie, data, expected = 200) {
  const response = await fetch(base + '/api/ministry?module=church', {
    method: data ? 'POST' : 'GET',
    headers: { Cookie: cookie, Origin: base, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify({ module: 'church', ...data }) : undefined,
  });
  const result = await response.json();
  assert.equal(response.status, expected, JSON.stringify(result));
  return result;
}
for (const [kind, url] of [
  ['view', 'https://youtu.be/abcdefghijk'],
  ['slides', 'https://docs.google.com/presentation/d/SyntheticSlides/edit'],
  ['song', 'https://drive.google.com/file/d/SyntheticSong/view'],
]) {
  const { id } = await ministry(admin, { kind, title: 'Synthetic ' + kind, data: { url } });
  assert.ok((await ministry(scopedMember)).items.some((entry) => entry.id === id));
  await ministry(scopedMember, { action: 'removeMedia', id }, 403);
  let fragments;
  if (kind === 'view') {
    await ministry(scopedMember, { action: 'completeMedia', id, completed: true });
    fragments = (await call(scopedMember)).body.profile.stellar_fragments;
  }
  await ministry(admin, { action: 'removeMedia', id });
  assert.ok(!(await ministry(scopedMember)).items.some((entry) => entry.id === id));
  await ministry(admin, { action: 'removeMedia', id }, 404);
  if (kind === 'view') {
    await ministry(scopedMember, { action: 'completeMedia', id, completed: false }, 404);
    assert.equal((await call(scopedMember)).body.profile.stellar_fragments, fragments);
  }
}
console.log('PASS admins manage all three media tabs and removal preserves earned fragments');

const rangePlan = { action: 'saveIBlock', habit: 'iPray', duration: 15, plannedTime: '07:00',
  timingMode: 'range', windowMinutes: 240 };
assert.equal((await call(scopedMember, { ...rangePlan, plannedTime: '23:00' })).status, 400);
await cardUpdates('light', 'manual');
assert.equal((await call(scopedMember, rangePlan)).status, 200);
const rangeDay = new Date(scopedWeek + 'T12:00:00Z');
rangeDay.setUTCDate(rangeDay.getUTCDate() - 2);
const rangeDate = rangeDay.toISOString().slice(0, 10);
const rangeEntry = { ...prayer, cardVersion: 2, date: rangeDate, data: {
  morning: true, duration: 20, plannedTime: '07:00', plannedDuration: 15, plannedWindowMinutes: 240,
} };
assert.equal((await call(scopedMember, rangeEntry)).status, 400);
const onTimeEntry = { ...rangeEntry, data: { ...rangeEntry.data, actualCompletionTime: '11:00', completedOnTime: false } };
assert.equal((await call(scopedMember, onTimeEntry)).status, 200);
const savedRange = (await call(scopedMember, undefined, rangeDate)).body.logs.find((entry) => entry.habit === 'iPray');
assert.equal(savedRange.data.completedOnTime, true);
assert.equal(savedRange.data.actualCompletionDate, rangeDate);
assert.equal((await call(scopedMember, { ...rangePlan, timingMode: 'fixed' })).status, 200);
assert.equal((await call(scopedMember, { ...onTimeEntry, version: savedRange.version,
  data: { ...onTimeEntry.data, actualCompletionTime: '11:01', completedOnTime: true },
})).status, 200);
const correctedRange = (await call(scopedMember, undefined, rangeDate)).body.logs.find((entry) => entry.habit === 'iPray');
assert.equal(correctedRange.data.completedOnTime, false);
assert.equal(correctedRange.data.plannedWindowMinutes, 240);
await cardUpdates('light', 'lock');
console.log('PASS completion windows are calculated on the server and saved with the activity revision');

console.log('All synthetic integration checks passed.');
