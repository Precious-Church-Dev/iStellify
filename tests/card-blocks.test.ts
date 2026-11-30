import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cardIBlock,
  displayBlockTime,
  fixedIBlock,
  iBlockWindowOpen,
  readIBlock,
  submissionStars,
  wasOnTime,
} from '../lib/card-blocks.ts';
import { attachmentRequirement, parseDriveFolder } from '../lib/upload-destinations.ts';

test('iBlock unlocks on Sunday from 1 PM until 3 PM in the member time zone', () => {
  assert.equal(iBlockWindowOpen(new Date('2026-11-29T04:59:59Z'), 'Asia/Manila'), false);
  assert.equal(iBlockWindowOpen(new Date('2026-11-29T05:00:00Z'), 'Asia/Manila'), true);
  assert.equal(iBlockWindowOpen(new Date('2026-11-29T06:59:59Z'), 'Asia/Manila'), true);
  assert.equal(iBlockWindowOpen(new Date('2026-11-29T07:00:00Z'), 'Asia/Manila'), false);
  assert.equal(iBlockWindowOpen(new Date('2026-11-30T05:00:00Z'), 'Asia/Manila'), false);
  assert.equal(iBlockWindowOpen(new Date('2026-11-29T05:00:00Z'), 'UTC'), false);
});

test('iBlock schedules carry over while prior weeks keep their target', () => {
  const current = {
    habit: 'iRead',
    effectiveDay: '2026-12-06',
    duration: 15,
    plannedTime: '05:00',
  };
  const previous = {
    habit: 'iRead',
    effectiveDay: '2026-11-29',
    duration: 30,
    plannedTime: '08:00',
  };
  assert.equal(cardIBlock([current, previous], 'iRead', '2026-12-05'), previous);
  assert.equal(cardIBlock([current, previous], 'iRead', '2026-12-22'), current);
  assert.deepEqual(
    cardIBlock([], 'commitment', '2026-12-01', {
      duration: 20,
      planned_time: '18:00',
    }),
    { duration: 20, plannedTime: '18:00' },
  );
  assert.equal(readIBlock(0, '08:00'), null);
  assert.equal(readIBlock(30, '24:00'), null);
  assert.equal(readIBlock(true, '08:00'), null);
  assert.equal(displayBlockTime('08:00'), '8:00 AM');
  assert.equal(wasOnTime({ completedOnTime: false, blockDone: true }), false);
  assert.equal(wasOnTime({ blockDone: false }), undefined);
});

test('iPraise starts at 8:30 and iCare has an event-relative start and noon end target', () => {
  assert.equal(fixedIBlock('iPraise')?.plannedTime, '08:30');
  assert.equal(fixedIBlock('iPraise')?.targetEndTime, undefined);
  assert.equal(fixedIBlock('iCare')?.timingLabel, 'After Worship');
  assert.equal(fixedIBlock('iCare')?.plannedTime, undefined);
  assert.equal(fixedIBlock('iCare')?.targetEndTime, '12:00');
  assert.equal(fixedIBlock('iRead'), undefined);
});

test('additional distinct actions earn stars on completed cards', () => {
  assert.equal(
    submissionStars('iRead', {
      activities: ['Read the Bible', 'Read the Bible', 'Review Slides'],
      extraActions: 'read the bible\nWrote a reflection\nWrote  a  reflection',
    }),
    3,
  );
  assert.equal(submissionStars('iNote', { notes: 'Notes', extraActions: 'Made a diagram' }), 2);
  assert.equal(submissionStars('iPraise', { attendance: 'Absent', extraActions: 'practice' }), 0);
});

test('upload destinations accept Google Drive folder links only', () => {
  assert.equal(
    parseDriveFolder('https://drive.google.com/drive/folders/demo_folder?usp=drive_link'),
    'demo_folder',
  );
  assert.equal(
    parseDriveFolder('https://drive.google.com/drive/u/0/folders/demo_folder'),
    'demo_folder',
  );
  assert.equal(
    parseDriveFolder('https://drive.google.com.evil.test/drive/folders/demo_folder'),
    undefined,
  );
  assert.equal(parseDriveFolder('https://drive.google.com/file/d/not_a_folder/view'), undefined);
  assert.equal(parseDriveFolder('http://drive.google.com/drive/folders/demo_folder'), undefined);
});

test('evidence is required for written cards and optional for giving', () => {
  assert.ok(attachmentRequirement('iNote', { noteMode: 'written' }));
  assert.equal(attachmentRequirement('iNote', { noteMode: 'digital' }), undefined);
  assert.ok(attachmentRequirement('iSpeak', { answerMode: 'written' }));
  assert.equal(attachmentRequirement('iSpeak', { answerMode: 'digital' }), undefined);
  assert.equal(attachmentRequirement('iTithes', { method: 'E-Wallet' }), undefined);
  assert.equal(attachmentRequirement('iTithes', { method: 'Bank Transfer' }), undefined);
  assert.equal(attachmentRequirement('iTithes', { method: 'Cash' }), undefined);
});
