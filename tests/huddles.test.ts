import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { applyHuddles, assignments } from '../scripts/huddles-dec2026.mjs';

test('Huddle migration is atomic, repeatable and preserves other memberships', async () => {
  const db = new PGlite();
  try {
    await db.exec(await readFile('db/schema.sql', 'utf8'));
    for (const pcm of Object.keys(assignments)) {
      await db.query('INSERT INTO members(id,pcm,name) VALUES($1,$1,$1)', [pcm]);
    }
    await db.exec(`INSERT INTO groups VALUES ('old','old','old','share'),('care','care','care','care');
      INSERT INTO memberships SELECT id,'old',ARRAY['member'] FROM members;
      INSERT INTO memberships SELECT id,'care',ARRAY['servant'] FROM members;`);
    await assert.rejects(db.transaction(applyHuddles), /Check Sharing Huddle/);
    for (const code of new Set(Object.values(assignments))) {
      await db.query("INSERT INTO groups VALUES($1,$2,$1,'share')", [
        code,
        code === 'PSH002' ? code : 'share:' + code,
      ]);
    }
    await db.transaction(applyHuddles);
    await db.transaction(applyHuddles);
    const rows = (
      await db.query<{ member_id: keyof typeof assignments; group_id: string }>(
        "SELECT member_id,group_id FROM memberships WHERE group_id<>'care'",
      )
    ).rows;
    assert.equal(rows.length, Object.keys(assignments).length);
    for (const row of rows) assert.equal(row.group_id, assignments[row.member_id]);
    assert.equal(
      (await db.query("SELECT * FROM memberships WHERE group_id='care'")).rows.length,
      rows.length,
    );
    assert.equal((await db.query('SELECT * FROM audit_events')).rows.length, rows.length);
  } finally {
    await db.close();
  }
});
