import { query } from '@/lib/db.mjs';
export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    await query('SELECT group_id FROM stelli_check_votes LIMIT 0');
    await query('SELECT record_access, history_from, history_through FROM card_update_grants LIMIT 0');
    await query('SELECT window_minutes FROM card_iblocks LIMIT 0');
    await query('SELECT expires_at FROM care_review_windows LIMIT 0');
    const revision = await query("SELECT 1 FROM settings WHERE key='life.adjustment.20261226.01' AND value ? 'already'");
    const huddles = await query("SELECT 1 FROM settings WHERE key='sharing-huddles:dec-2026-v1'");
    const history = await query("SELECT 1 FROM settings WHERE key='stellifrag:historical-card-credit:v1'");
    return Response.json({ status: 'ok' }, { headers: {
      'X-iStellify-Care': 'review-windows',
      'X-iStellify-Schema': revision.rows.length ? '20261226.01' : 'base',
      'X-iStellify-iTithes': 'electronic-screenshot',
      'X-iStellify-iShare': 'monthly-overview',
      'X-iStellify-Huddles': huddles.rows.length ? 'applied' : 'pending',
      'X-iStellify-StelliCheck-Scope': 'assigned-group',
      'X-iStellify-History-Unlock': 'date-range',
      'X-iStellify-iBlock-Schedule': 'fixed-or-range',
      'X-iStellify-StelliFrag-History': history.rows.length ? 'backfilled' : 'pending',
    } });
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503 });
  }
}
