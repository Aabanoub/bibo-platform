import DashboardClient from '@/components/DashboardClient';
import { createServerClient } from '@/lib/supabase-server';
import { fetchDashboardSummary, type DashboardData } from '@/lib/dashboard-stats';
import { releaseDueNewYearPlans } from '@/lib/new-year-release';

export const dynamic = 'force-dynamic';

/**
 * Server Component entry for `/`: pre-fetches authenticated dashboard metrics
 * in parallel before streaming HTML so the overview cards render with zero
 * client-side loading waterfall, while handing off live Realtime/SWR sync
 * to {@link DashboardClient}.
 */
export default async function DashboardPage() {
  let initialData: DashboardData | null = null;
  let initialUserName = '';

  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      await releaseDueNewYearPlans(supabase, process.env.TELEGRAM_BOT_TOKEN?.trim() || '', {
        onlyUserId: user.id,
      }).catch(() => null);
      initialUserName =
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        user.email?.split('@')[0] ||
        'User';
      initialData = await fetchDashboardSummary(supabase, user.id);
    }
  } catch (err) {
    console.warn('[DashboardPage] SSR prefetch skipped, falling back to client fetch:', err);
  }

  return <DashboardClient initialData={initialData} initialUserName={initialUserName} />;
}
