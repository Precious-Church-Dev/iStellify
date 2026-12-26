import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { applyLifeAdjustment } from '../scripts/life-adjustment-20261226.mjs';

test('One-time scoped administrative completion preserves evidence and history', async () => {
  const db = new PGlite();
  try {
    await db.exec(await readFile('db/schema.sql', 'utf8'));
    await db.exec(`
INSERT INTO members(id,pcm,name,roles) VALUES ('a','PCM0001','Administrator','{admin}'),('b','PCM0004','Target','{}'),('c','PCM0005','Other','{}');
INSERT INTO commitments(id,member_id,habit,frequency,start_date,lock_until,life_type,archived)
VALUES ('d','b','daily','daily','2026-01-01','2027-01-01','iSleep',false),
('w','b','weekly','weekly','2026-11-29','2027-01-01','iLearn',false),
('m','b','monthly','monthly','2026-12-01','2027-01-01',null,false),
('other','c','daily','daily','2026-01-01','2027-01-01',null,false),
('old','b','archived','daily','2026-01-01','2027-01-01',null,true);
INSERT INTO life_configs VALUES ('d','2026-01-01',1,'{"cadence":"daily","days":[0,1,2,3,4,5,6],"items":[]}'),('w','2026-11-29',1,'{"cadence":"weekly"}');
INSERT INTO life_pauses VALUES ('p','d','2026-12-01','2026-12-02');
INSERT INTO logs(id,member_id,entered_by,habit,period,data,status) VALUES
('1','b','b','d','2026-12-03','{"achieved":true}','confirmed'),
('2','b','b','d','2026-12-04','{"achieved":false,"values":{"minutes":90}}','confirmed'),
('3','b','b','d','2026-12-05','{"values":{"journal":"keep"}}','draft');
`);
    assert.deepEqual(await db.transaction(applyLifeAdjustment), {
      cards: 3,
      added: 29,
      updated: 2,
      already: 1,
    });
    await db.transaction(applyLifeAdjustment);
    const rows = (await db.query<any>('SELECT * FROM logs')).rows;
    assert.equal(rows.length, 32);
    assert.ok(
      rows.every((r) => r.member_id === 'b' && r.status === 'confirmed' && r.data.achieved),
    );
    assert.equal(rows.find((r) => r.id === '2').data.values.minutes, 90);
    assert.equal(rows.find((r) => r.id === '3').data.values.journal, 'keep');
    assert.equal(rows.find((r) => r.id === '1').version, 1);
    assert.equal((await db.query('SELECT * FROM log_versions')).rows.length, 2);
    assert.ok(!rows.some((r) => r.period === '2026-12-01' || r.habit === 'old'));
    assert.ok(rows.some((r) => r.period === '2026-12-26'));
  } finally {
    await db.close();
  }
});
