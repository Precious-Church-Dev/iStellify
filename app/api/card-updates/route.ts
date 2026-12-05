import { activeCardGrants, closeExpiredCardGrants } from '@/lib/card-update-grants';
import { HttpError, requireUser } from '@/lib/security';
import { query } from '@/lib/db.mjs';

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const subject = new URL(req.url).searchParams.get('subject') || user.id;
    if (subject !== user.id && !(await query(
      'SELECT 1 FROM guardian_links gl JOIN members m ON m.id=gl.child_id WHERE guardian_id=$1 AND child_id=$2 AND m.active',
      [user.id, subject],
    )).rows.length) throw new HttpError(403, 'This member is unavailable.');
    await closeExpiredCardGrants(subject);
    return Response.json(await activeCardGrants(subject), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return Response.json({ error: error instanceof HttpError ? error.message : 'Card access is unavailable.' },
      { status: error instanceof HttpError ? error.status : 500 });
  }
}
