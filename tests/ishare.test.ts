import test from 'node:test';
import assert from 'node:assert/strict';
import { huddleError } from '../lib/ishare.ts';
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
