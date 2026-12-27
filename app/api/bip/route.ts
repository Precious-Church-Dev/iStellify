import { randomInt } from 'node:crypto';
import { query, transaction } from '@/lib/db.mjs';
import { HttpError, requireUser, sameOrigin } from '@/lib/security';
import { assignReferences, canUseBip, Invalid, updateBip, ministers, type Bip } from '@/lib/bip';

async function handle(req: Request) {
  try {
    const user = await requireUser();
    if (!canUseBip(user.pcm)) throw new HttpError(403, 'Minister access required.');
    const sql = 'SELECT workspace FROM stelli_bip WHERE singleton';
    let workspace: Bip;
    if (req.method === 'POST') {
      sameOrigin(req);
      const input = await req.json().catch(() => null);
      if (!input || typeof input !== 'object') throw new Invalid('Invalid request.');
      workspace = await transaction(async (db: { query: typeof query }) => {
        const data: Bip = (await db.query(sql + ' FOR UPDATE')).rows[0].workspace;
        if (input.action === 'spin') input.first = ministers[randomInt(ministers.length)];
        updateBip(data, input, user.pcm);
        await db.query('UPDATE stelli_bip SET workspace=$1 WHERE singleton', [
          JSON.stringify(data),
        ]);
        return data;
      });
    } else {
      workspace = (await query(sql)).rows[0].workspace;
      assignReferences(workspace);
    }
    const people = await query('SELECT pcm,name FROM members WHERE pcm=ANY($1::text[])', [
      ministers,
    ]);
    return Response.json(
      {
        ...workspace,
        names: Object.fromEntries(
          people.rows.map((p: { pcm: string; name: string }) => [p.pcm, p.name]),
        ),
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    if (e instanceof Invalid || e instanceof HttpError)
      return Response.json(
        { error: e.message },
        { status: e instanceof HttpError ? e.status : 400 },
      );
    return Response.json(
      { error: 'Could not load or save StelliBIP. Refresh to check your changes.' },
      { status: 500 },
    );
  }
}
async function endpoint(req: Request) {
  const response = await handle(req);
  response.headers.set('X-StelliBIP-Version', '3');
  return response;
}
export { endpoint as GET, endpoint as POST };
