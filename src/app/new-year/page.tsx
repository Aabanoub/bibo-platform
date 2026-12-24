import NewYearClient from '@/components/NewYearClient';
import { createServerClient } from '@/lib/supabase-server';
import { computeWrapped2026Stats, type Wrapped2026Stats } from '@/lib/new-year';

export const dynamic = 'force-dynamic';

/**
 * Server Component entry for `/new-year`: prefetches real 2026 Wrapped statistics
 * before streaming HTML so the countdown, Wrapped metrics, and AI 2027 Goal
 * Architect render immediately.
 */
export default async function NewYearPage() {
  let initialStats: Wrapped2026Stats | null = null;
  let initialUserName = 'Achiever';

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
      initialStats = await computeWrapped2026Stats(supabase, user.id);
    }
  } catch (err) {
    console.warn('[NewYearPage] SSR prefetch skipped:', err);
  }

  return <NewYearClient initialStats={initialStats} initialUserName={initialUserName} />;
}
