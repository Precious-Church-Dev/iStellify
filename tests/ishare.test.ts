import test from 'node:test';
import assert from 'node:assert/strict';
import { churchDate } from '../lib/domain.ts';
import { huddleError, huddleRelease, visibleHuddle } from '../lib/ishare.ts';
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
