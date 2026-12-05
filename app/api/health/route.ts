import { query } from '@/lib/db.mjs';
export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    await query('SELECT group_id FROM stelli_check_votes LIMIT 0');
    return Response.json({ status: 'ok' }, { headers: { 'X-iStellify-StelliCheck-Scope': 'assigned-group' } });
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503 });
  }
}
