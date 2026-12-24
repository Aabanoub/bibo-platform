import FinanceClient from '@/components/FinanceClient';
import { createServerClient } from '@/lib/supabase-server';
import type { SalaryCycle, SalaryPlan } from '@/lib/salary-distribution';
import type { Transaction } from '@/types';

export const dynamic = 'force-dynamic';

/**
 * Server Component entry for `/finance`: pre-fetches transactions and active
 * salary distribution plan/cycle in parallel before streaming HTML so the
 * Finance dashboard paints immediately without a client auth waterfall.
 */
export default async function FinancePage() {
  let initialTransactions: Transaction[] | null = null;
  let initialSalaryPlan: SalaryPlan | null = null;
  let initialSalaryCycle: SalaryCycle | null = null;
  let initialUserId: string | null = null;

  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      initialUserId = user.id;
      const [txRes, planRes, cycleRes] = await Promise.all([
        supabase
          .from('transactions')
          .select('id, user_id, amount, type, category, description, receipt_url, date, created_at')
          .eq('user_id', user.id)
          .order('date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(2000),
        supabase
          .from('salary_distribution_plans')
          .select('id, user_id, salary_amount, currency, frequency, schedule_config, timezone, is_active, allocations, created_at, updated_at')
          .eq('user_id', user.id)
          .maybeSingle(),
        supabase
          .from('salary_distribution_cycles')
          .select('id, user_id, plan_id, source_transaction_id, occurrence_key, cycle_date, cycle_label, salary_amount, status, checklist, created_at, completed_at')
          .eq('user_id', user.id)
          .eq('status', 'in_progress')
          .maybeSingle(),
      ]);

      initialTransactions = ((txRes.data as any[]) ?? []).map((t) => ({
        ...t,
        amount: Number(t.amount) || 0,
      })) as Transaction[];
      initialSalaryPlan = (planRes.data as SalaryPlan) ?? null;
      initialSalaryCycle = (cycleRes.data as SalaryCycle) ?? null;
    }
  } catch (err) {
    console.warn('[FinancePage] SSR prefetch skipped, falling back to client fetch:', err);
  }

  return (
    <FinanceClient
      initialTransactions={initialTransactions}
      initialSalaryPlan={initialSalaryPlan}
      initialSalaryCycle={initialSalaryCycle}
      initialUserId={initialUserId}
    />
  );
}
