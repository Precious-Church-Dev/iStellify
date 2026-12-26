import { randomUUID } from 'node:crypto';

export const assignments = {
  PCM0021: 'PSH005',
  PCM0025: 'PSH003',
  PCM0022: 'PSH004',
  PCM0031: 'PSH005',
  PCM0039: 'PSH002',
  PCM0040: 'PSH002',
  PCM0041: 'PSH003',
  PCM0044: 'PSH004',
  PCM0046: 'PSH005',
};

export async function applyHuddles(db) {
  const key = 'sharing-huddles:dec-2026-v1';
  const members = await db.query('SELECT id,pcm FROM members WHERE pcm=ANY($1::text[])', [
    Object.keys(assignments),
  ]);
  if (!members.rows.length) return;
  const marker = await db.query(
    "INSERT INTO settings(key,value) VALUES($1,'{}') ON CONFLICT DO NOTHING RETURNING key",
    [key],
  );
  if (!marker.rows.length) return;
  if (members.rows.length !== Object.keys(assignments).length)
    throw new Error('Incomplete Sharing Huddle roster');
  for (const { id, pcm } of members.rows) {
    const code = assignments[pcm];
    const groups = await db.query(
      "SELECT id FROM groups WHERE kind='share' AND upper(trim(code)) IN ($1,$2)",
      [code, 'SHARE:' + code],
    );
    if (groups.rows.length !== 1) throw new Error('Check Sharing Huddle code ' + code);
    const target = groups.rows[0].id;
    const previous = await db.query(
      "DELETE FROM memberships m USING groups g WHERE m.member_id=$1 AND m.group_id=g.id AND g.kind='share' AND g.id<>$2 AND m.roles <@ ARRAY['member']::text[] RETURNING m.group_id",
      [id, target],
    );
    await db.query(
      "INSERT INTO memberships(member_id,group_id,roles) VALUES($1,$2,ARRAY['member']) ON CONFLICT DO NOTHING",
      [id, target],
    );
    await db.query(
      "INSERT INTO audit_events(id,action,target,detail) VALUES($1,'share.assign',$2,$3)",
      [randomUUID(), id, JSON.stringify({ target, previous: previous.rows })],
    );
  }
}
