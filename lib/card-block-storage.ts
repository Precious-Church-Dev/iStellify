import { query } from './db.mjs';
import { WEEKLY, MONTHLY, DAILY } from './domain';
import type { SavedIBlock } from './card-blocks';

export async function loadIBlocks(memberId: string, db = { query }): Promise<SavedIBlock[]> {
  const { rows } = await db.query(
    'SELECT habit,effective_day::text AS "effectiveDay",duration,planned_time AS "plannedTime",planned_day AS "plannedDay",window_minutes AS "windowMinutes" FROM card_iblocks WHERE member_id=$1 ORDER BY effective_day DESC',
    [memberId],
  );
  return rows;
}

export function builtInCard(habit: string) {
  return DAILY.includes(habit) || WEEKLY.includes(habit) || MONTHLY.includes(habit);
}

export function childCard(habit: string) {
  return ['iRead', 'iPray', 'iPraise', 'iNote', 'iTithes'].includes(habit);
}
