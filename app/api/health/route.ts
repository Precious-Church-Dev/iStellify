import { query } from '@/lib/db.mjs';
export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    await query('SELECT group_id FROM stelli_check_votes LIMIT 0');
    await query('SELECT record_access, history_from, history_through FROM card_update_grants LIMIT 0');
    await query('SELECT window_minutes FROM card_iblocks LIMIT 0');
    return Response.json({ status: 'ok' }, { headers: {
      'X-iStellify-StelliCheck-Scope': 'assigned-group',
      'X-iStellify-History-Unlock': 'date-range',
      'X-iStellify-iBlock-Schedule': 'fixed-or-range',
    } });
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503 });
  }
}
