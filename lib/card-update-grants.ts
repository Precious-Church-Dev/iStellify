import { churchDate, validDay } from './domain';
import { query, transaction } from './db.mjs';
import { audit, HttpError } from './security';
import { CARD_TYPES, type CardType, type CardUpdateGrant } from './card-update-policy';

type Database = { query: typeof query };

export async function activeCardGrants(member: string, db: Database = { query }): Promise<CardUpdateGrant[]> {
  const result = await db.query(
    'SELECT member_id,card_type,expires_at,until_submission,record_access,history_from::text,history_through::text FROM card_update_grants WHERE member_id=$1 AND (expires_at IS NULL OR expires_at>clock_timestamp())',
    [member],
  );
  return result.rows;
}

export async function closeExpiredCardGrants(member: string) {
  const expired = await query('SELECT 1 FROM card_update_grants WHERE member_id=$1 AND expires_at<=clock_timestamp()', [member]);
  if (!expired.rows.length) return;
  await transaction(async (db: Database) => {
    const result = await db.query(
      'DELETE FROM card_update_grants WHERE member_id=$1 AND expires_at<=clock_timestamp() RETURNING card_type,granted_by,expires_at',
      [member],
    );
    for (const grant of result.rows)
      await audit(grant.granted_by, 'cards.relock', member,
        { cardType: grant.card_type, reason: 'expired', expiredAt: grant.expires_at }, db);
  });
}

export async function consumeCardGrant(db: Database, member: string, type: CardType) {
  const result = await db.query(
    'DELETE FROM card_update_grants WHERE member_id=$1 AND card_type=$2 AND until_submission RETURNING granted_by',
    [member, type],
  );
  if (result.rows.length)
    await audit(result.rows[0].granted_by, 'cards.relock', member, { cardType: type, reason: 'submitted' }, db);
}

export async function changeCardGrants(actor: string, input: {
  target?: unknown; targetKind?: unknown; types?: unknown; mode?: unknown; history?: unknown;
}) {
  const { target, targetKind, types, mode } = input;
  if (typeof target !== 'string' || !target || !['member', 'group'].includes(String(targetKind)) ||
      !Array.isArray(types) || !types.length || types.some((type) => !CARD_TYPES.includes(type)) ||
      !['manual', '24h', 'submission', 'lock'].includes(String(mode)))
    throw new HttpError(400, 'Choose a target, card type, and unlock duration.');
  let history: { from: string; through: string } | undefined;
  if (mode !== 'lock' && input.history !== undefined) {
    const parsed = input.history as { from?: unknown; through?: unknown } | null;
    const from = parsed?.from;
    const through = parsed?.through;
    if (typeof from !== 'string' || typeof through !== 'string' || !validDay(from) || !validDay(through) ||
        from > through || through > churchDate())
      throw new HttpError(400, 'Choose a valid start and end date through today.');
    history = { from, through };
  }
  const cardTypes = CARD_TYPES.filter((type) => types.includes(type));
  return transaction(async (db: Database) => {
    const targets = await db.query(targetKind === 'group'
      ? 'SELECT m.id FROM members m JOIN memberships s ON s.member_id=m.id WHERE s.group_id=$1 AND m.active ORDER BY m.id FOR NO KEY UPDATE OF m'
      : 'SELECT id FROM members WHERE id=$1 AND active FOR NO KEY UPDATE', [target]);
    if (!targets.rows.length) throw new HttpError(404, 'No active members match this selection.');
    const members = targets.rows.map((row: { id: string }) => row.id);
    for (const type of cardTypes) {
      const result = mode === 'lock'
        ? await db.query(
          'DELETE FROM card_update_grants WHERE member_id=ANY($1::text[]) AND card_type=$2 RETURNING member_id',
          [members, type],
        )
        : await db.query(
          `INSERT INTO card_update_grants(member_id,card_type,granted_by,expires_at,until_submission,record_access,history_from,history_through)
           SELECT member_id,$2,$3,CASE WHEN $4='24h' THEN clock_timestamp()+interval '24 hours' END,
             $4='submission',$5::text,$6::date,$7::date
           FROM unnest($1::text[]) AS members(member_id)
           ON CONFLICT(member_id,card_type) DO UPDATE SET granted_by=excluded.granted_by,
             expires_at=excluded.expires_at,until_submission=excluded.until_submission,granted_at=now(),
             record_access=excluded.record_access,history_from=excluded.history_from,history_through=excluded.history_through
           RETURNING member_id`,
          [members, type, actor, mode, history ? 'range' : 'current', history?.from ?? null, history?.through ?? null],
        );
      for (const grant of result.rows)
        await audit(actor, mode === 'lock' ? 'cards.relock' : 'cards.unlock', grant.member_id,
          { cardType: type, mode, ...(history ? { history } : {}), ...(targetKind === 'group' ? { group: target } : {}) }, db);
    }
    return members.length;
  });
}
