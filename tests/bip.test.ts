import test from 'node:test';
import assert from 'node:assert/strict';
import { canUseBip, updateBip, Invalid, type Bip } from '../lib/bip.ts';
const actor = 'PCM0002';
test('Only PCM0002 through PCM0007 can use StelliBIP', () => {
  for (let i = 1; i <= 9; i++) assert.equal(canUseBip('PCM000' + i), i >= 2 && i <= 7);
  for (const id of [null, undefined, 'PCM00020', 'pcm0002', 'PCM0002 '])
    assert.equal(canUseBip(id), false);
  assert.throws(
    () => updateBip({ boards: [], cards: [] }, { action: 'board', title: 'X' }, 'PCM0001'),
    Invalid,
  );
});
test('Whiteboard notes stay scoped to their board', () => {
  const d: Bip = { boards: [], cards: [] };
  for (const title of ['First', 'Second']) updateBip(d, { action: 'board', title }, actor);
  const b = d.boards[0],
    board = b.id;
  updateBip(d, { action: 'rename', board, title: 'Meeting', previous: 'First' }, actor);
  assert.equal(b.title, 'Meeting');
  updateBip(d, { action: 'note', board, body: 'Idea', color: 'Mint' }, actor);
  const id = b.notes[0].id;
  updateBip(d, { action: 'color', board, id, color: 'Rose' }, actor);
  assert.equal(b.notes[0].color, 'Rose');
  assert.throws(
    () => updateBip(d, { action: 'remove', board: d.boards[1].id, id }, actor),
    Invalid,
  );
  updateBip(d, { action: 'remove', board, id }, actor);
  assert.equal(b.notes.length, 0);
});
test('Hierarchy, comments, assignment, checklist and stale writes', () => {
  const d: Bip = { boards: [], cards: [] };
  const create = {
    action: 'save',
    id: '',
    parent: '',
    title: 'Outreach',
    description: 'Details',
    level: 'StelliBook',
    assignee: actor,
    status: 'Backlog',
    checklist: [{ text: 'Call', done: false }],
  };
  updateBip(d, create, actor);
  const book = d.cards[0];
  assert.throws(
    () => updateBip(d, { ...create, level: 'StelliVerse', parent: book.id }, actor),
    Invalid,
  );
  assert.throws(() => updateBip(d, { ...create, assignee: 'PCM0001' }, actor), Invalid);
  updateBip(d, { ...create, level: 'StelliChap', parent: book.id }, actor);
  updateBip(d, { ...create, level: 'StelliVerse', parent: d.cards[0].id }, actor);
  const verse = d.cards[0],
    snapshot = structuredClone(verse);
  updateBip(d, { action: 'comment', id: verse.id, body: 'Ready' }, 'PCM0007');
  updateBip(d, { ...snapshot, action: 'save', checklist: [{ text: 'Call', done: true }] }, actor);
  assert.equal(verse.comments[0].author, 'PCM0007');
  assert.equal(verse.checklist[0].done, true);
  assert.throws(() => updateBip(d, { ...snapshot, action: 'save' }, actor), Invalid);
  for (const status of ['In-progress', 'On-Hold', 'Done']) {
    updateBip(d, { action: 'status', id: verse.id, version: verse.version, status }, actor);
    assert.equal(verse.status, status);
  }
});

test('Precious Project references are scoped, stable, and follow parent changes', () => {
  const d: Bip = { boards: [], cards: [] };
  function add(level: string, parent = '') {
    updateBip(
      d,
      {
        action: 'save',
        id: '',
        level,
        parent,
        title: 'Project',
        description: '',
        assignee: '',
        checklist: [],
        status: 'Backlog',
        reference: 'fake',
      },
      actor,
    );
    return d.cards[0];
  }
  const a = add('StelliBook'),
    b = add('StelliBook'),
    ch = add('StelliChap', a.id),
    v = add('StelliVerse', ch.id);
  assert.deepEqual(
    [a.reference, b.reference, ch.reference, v.reference],
    ['PPB0001', 'PPB0002', 'PPB0001_C01', 'PPB0001_C01_V01'],
  );
  const v2 = add('StelliVerse', ch.id);
  assert.equal(v2.reference, 'PPB0001_C01_V02');
  const legacy = structuredClone(d);
  delete legacy.counters;
  for (const card of legacy.cards) delete card.reference;
  updateBip(legacy, { action: 'comment', id: v.id, body: 'Test' }, actor);
  assert.deepEqual(
    legacy.cards.map((c) => c.reference),
    d.cards.map((c) => c.reference),
  );
  updateBip(d, { ...ch, action: 'save', title: 'Rename', reference: 'fake' }, actor);
  assert.equal(ch.reference, 'PPB0001_C01');
  updateBip(d, { ...ch, action: 'save', parent: b.id }, actor);
  assert.equal(ch.reference, 'PPB0002_C01');
  assert.equal(v.reference, 'PPB0002_C01_V01');
  assert.equal(v2.reference, 'PPB0002_C01_V02');
  const next = add('StelliChap', a.id);
  assert.equal(next.reference, 'PPB0001_C02');
  updateBip(d, { ...v2, action: 'save', parent: next.id }, actor);
  assert.equal(v2.reference, 'PPB0001_C02_V01');
  assert.equal(add('StelliVerse', ch.id).reference, 'PPB0002_C01_V03');
});

test('Planned dates, actual completion, reopening and fractional hours', () => {
  const d: Bip = { boards: [], cards: [] };
  const base = {
    action: 'save',
    id: '',
    level: 'StelliBook',
    parent: '',
    title: 'Test',
    description: '',
    status: 'Backlog',
    assignee: '',
    checklist: [],
    plannedCompletion: '2027-01-15',
  };
  updateBip(d, base, actor);
  for (const level of ['StelliChap', 'StelliVerse']) {
    updateBip(d, { ...base, level, parent: d.cards[0].id, hours: 1.5 }, actor);
    const c = d.cards[0];
    assert.equal(c.hours, 1.5);
    assert.equal(c.plannedCompletion, base.plannedCompletion);
    for (const bad of [
      { hours: -1 },
      { plannedCompletion: '2027-02-29' },
      { status: 'Done', actualCompletion: '9999-01-01' },
    ])
      assert.throws(() => updateBip(d, { action: 'save', ...c, ...bad }, actor), Invalid);
    updateBip(d, { action: 'status', id: c.id, version: c.version, status: 'Done' }, actor);
    assert.match(c.actualCompletion || '', /^\d{4}-\d\d-\d\d$/);
    updateBip(d, { action: 'save', ...c, actualCompletion: '2024-02-29', hours: 0 }, actor);
    assert.equal(c.actualCompletion, '2024-02-29');
    updateBip(d, { action: 'status', id: c.id, version: c.version, status: 'In-progress' }, actor);
    assert.equal(c.actualCompletion, '');
    assert.equal(c.hours, 0);
  }
});

test('Idea edits protect concurrent changes and preserve independent toggles', () => {
  const d: Bip = { boards: [], cards: [] };
  updateBip(d, { action: 'board', title: 'Test' }, actor);
  const board = d.boards[0].id;
  updateBip(d, { action: 'note', board, body: 'Old', color: 'Mint' }, actor);
  const note = d.boards[0].notes[0],
    id = note.id;
  for (const action of ['reviewed', 'planned'])
    updateBip(d, { action, board, id, value: true }, actor);
  const edit = { action: 'editIdea', board, id, previous: 'Old', body: 'New' };
  updateBip(d, edit, 'PCM0003');
  assert.throws(() => updateBip(d, edit, actor), Invalid);
  assert.equal(note.body, 'New');
  assert.equal(note.author, actor);
  assert.equal(note.reviewed, true);
  updateBip(d, { action: 'reviewed', board, id, value: false }, actor);
  assert.equal(note.reviewed, false);
  assert.equal(note.planned, true);
});
test('Planning priority defaults to Medium and accepts only High, Medium, Low', () => {
  const d: Bip = { boards: [], cards: [] };
  updateBip(
    d,
    {
      action: 'save',
      id: '',
      level: 'StelliBook',
      parent: '',
      title: 'Test',
      description: '',
      status: 'Backlog',
      assignee: '',
      checklist: [],
    },
    actor,
  );
  const card = d.cards[0];
  assert.equal(card.priority, 'Medium');
  for (const priority of ['High', 'Low', 'Medium']) {
    updateBip(d, { action: 'save', ...card, priority }, actor);
    assert.equal(card.priority, priority);
  }
  assert.throws(
    () => updateBip(d, { action: 'save', ...card, priority: 'Unknown' }, actor),
    Invalid,
  );
});
import { discussionOrder, ministers } from '../lib/bip.ts';
test('StelliWheel rotates all six ministers once, starting with the selected speaker', () => {
  for (const [i, id] of ministers.entries()) {
    const sequence = discussionOrder(id);
    assert.equal(sequence.length, 6);
    assert.equal(new Set(sequence).size, 6);
    sequence.forEach((pcm, j) => assert.equal(pcm, ministers[(i + j) % 6]));
  }
  assert.throws(() => discussionOrder('PCM0001'), Invalid);
});
test('StelliWheel rejects non-ministers and stale draws without touching boards', () => {
  const data: Bip = { boards: [{ id: 'b', notes: [], title: 'Keep' }], cards: [] };
  const spin = { action: 'spin', first: 'PCM0007', previous: '' };
  assert.throws(() => updateBip(data, spin, 'PCM0001'), Invalid);
  updateBip(data, spin, 'PCM0004');
  assert.equal(data.draw?.first, 'PCM0007');
  assert.throws(() => updateBip(data, spin, 'PCM0003'), Invalid);
  updateBip(data, { ...spin, previous: data.draw?.id, first: 'PCM0002' }, 'PCM0003');
  assert.equal(data.draw?.first, 'PCM0002');
  assert.equal(data.boards[0].title, 'Keep');
});
