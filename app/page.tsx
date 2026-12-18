import { currentUser } from '@/lib/security';
import { query } from '@/lib/db.mjs';
import { emailRecoveryAvailable } from '@/lib/account-recovery';
import Login from '@/components/Login';
import Workspace from '@/components/Workspace';
import ChangeTemporaryPassword from '@/components/ChangeTemporaryPassword';
export const dynamic = 'force-dynamic';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ reset?: string }>;
}) {
  try {
    const params = await searchParams;
    const emailRecovery = emailRecoveryAvailable();
    if (params.reset) return <Login needsSetup={false} emailRecovery={emailRecovery} />;
    const user = await currentUser();
    if (user?.password_change_required) return <ChangeTemporaryPassword pcm={user.pcm} />;
    if (user) return <Workspace />;
    const r = await query('SELECT id FROM members LIMIT 1');
    return <Login needsSetup={!r.rows.length} emailRecovery={emailRecovery} />;
  } catch {
    return (
      <main className="connection-screen">
        <div className="brand-mark">✦</div>
        <h1>iStellify is getting ready</h1>
        <p>
          The database connection is not ready yet. Run the database migration, then refresh this
          page.
        </p>
        <a href="/">Try again</a>
      </main>
    );
  }
}
