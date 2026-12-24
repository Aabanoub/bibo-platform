import NewYearClient from '@/components/NewYearClient';
import { createServerClient } from '@/lib/supabase-server';
import {
  computeWrapped2026Stats,
  isNewYearStartedInTimezone,
  type QueuedNewYearPlanRecord,
  type Wrapped2026Stats,
} from '@/lib/new-year';
import { releaseDueNewYearPlans } from '@/lib/new-year-release';

export const dynamic = 'force-dynamic';

/**
 * Server Component entry for `/new-year`: releases any queued 2027 plans if
 * local midnight has passed, then prefetches 2026 Wrapped statistics and the
 * user's queued 2027 Midnight Vault plans before streaming HTML.
 */
export default async function NewYearPage() {
  let initialStats: Wrapped2026Stats | null = null;
  let initialUserName = 'Achiever';
  let initialQueuedPlans: QueuedNewYearPlanRecord[] = [];
  let initialNewYearStarted = false;
  let initialTimezone = 'Africa/Cairo';

  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      initialUserName =
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        user.email?.split('@')[0] ||
        'Achiever';

      await releaseDueNewYearPlans(supabase, process.env.TELEGRAM_BOT_TOKEN?.trim() || '', {
        onlyUserId: user.id,
      }).catch(() => null);

      const [wrapped, profileRes, queuedRes] = await Promise.all([
        computeWrapped2026Stats(supabase, user.id),
        supabase.from('profiles').select('telegram_timezone').eq('id', user.id).maybeSingle(),
        supabase
          .from('new_year_queued_plans')
          .select('*')
          .eq('user_id', user.id)
          .eq('status', 'queued')
          .order('created_at', { ascending: false }),
      ]);

      initialStats = wrapped;
      initialTimezone = profileRes.data?.telegram_timezone || 'Africa/Cairo';
      initialNewYearStarted = isNewYearStartedInTimezone(new Date(), 2027, initialTimezone);
      initialQueuedPlans = (queuedRes.data as QueuedNewYearPlanRecord[]) || [];
    }
  } catch (err) {
    console.warn('[NewYearPage] SSR prefetch skipped:', err);
  }

  return (
    <NewYearClient
      initialStats={initialStats}
      initialUserName={initialUserName}
      initialQueuedPlans={initialQueuedPlans}
      initialNewYearStarted={initialNewYearStarted}
      initialTimezone={initialTimezone}
    />
  );
}
