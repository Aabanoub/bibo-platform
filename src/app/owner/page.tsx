import { redirect } from 'next/navigation';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { loadOwnerMetrics, type OwnerMetricsSnapshot } from '@/lib/owner-metrics';
import OwnerDashboardClient from '@/components/OwnerDashboardClient';

export const dynamic = 'force-dynamic';

/**
 * Owner-only server page gating access to platform analytics, account roster
 * metadata, and broadcast engagement stats. Non-owners are redirected to `/`.
 */
export default async function OwnerPage() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !isOwnerUser(user)) {
    redirect('/');
  }

  let initialMetrics: OwnerMetricsSnapshot | null = null;
  let initialError: string | null = null;

  try {
    initialMetrics = await loadOwnerMetrics();
  } catch (err) {
    console.error('[OwnerPage] loadOwnerMetrics failed:', err);
    initialError = 'Unable to load owner platform metrics right now.';
  }

  return (
    <OwnerDashboardClient
      initialMetrics={initialMetrics}
      initialError={initialError}
      ownerEmail={user.email || 'Owner'}
    />
  );
}
