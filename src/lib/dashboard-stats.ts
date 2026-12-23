import type { SupabaseClient } from '@supabase/supabase-js';
import { getDateStrInTimeZone, toLocalDateStr } from '@/lib/date-utils';

/** Aggregated summary metrics displayed on the main Dashboard overview. */
export interface DashboardData {
  openTasks: number;
  completedToday: number;
  netBalance: number;
  todaySpending: number;
  monthlySpending: number;
  totalIncome: number;
  totalExpenses: number;
  habitsCompletedToday: number;
  totalHabits: number;
  habitsLeftToday: number;
  totalNotes: number;
  recentlyUpdatedNotes: number;
}

export const defaultDashboardData: DashboardData = {
  openTasks: 0,
  completedToday: 0,
  netBalance: 0,
  todaySpending: 0,
  monthlySpending: 0,
  totalIncome: 0,
  totalExpenses: 0,
  habitsCompletedToday: 0,
  totalHabits: 0,
  habitsLeftToday: 0,
  totalNotes: 0,
  recentlyUpdatedNotes: 0,
};

/**
 * Fetches tasks, habits, habit check-ins, notes, and transaction metrics in parallel
 * for a given user using either a server or browser Supabase client.
 *
 * @param supabase - Authenticated Supabase client (server SSR or browser).
 * @param userId - Authenticated user UUID.
 * @returns Computed {@link DashboardData} summary object.
 */
export async function fetchDashboardSummary(
  supabase: SupabaseClient,
  userId: string
): Promise<DashboardData> {
  const today = new Date();
  const todayDateStr =
    typeof window === 'undefined'
      ? getDateStrInTimeZone('Africa/Cairo', today)
      : toLocalDateStr(today);
  const todayStart = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  ).toISOString();
  const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [
    tasksRes,
    completedTasksRes,
    transactionsRes,
    habitsRes,
    habitLogsRes,
    notesRes,
    recentNotesRes,
  ] = await Promise.all([
    supabase
      .from('tasks')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .neq('status', 'done'),
    supabase
      .from('tasks')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'done')
      .gte('updated_at', todayStart),
    supabase
      .from('transactions')
      .select('id, description, amount, type, date, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabase
      .from('habits')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId),
    supabase
      .from('habit_logs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('completed_at', todayDateStr),
    supabase
      .from('notes')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId),
    supabase
      .from('notes')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gte('updated_at', weekAgo),
  ]);

  const allTransactions = (transactionsRes.data as Array<{
    amount?: number | string | null;
    type?: string | null;
    date?: string | null;
  }>) || [];

  let totalIncome = 0;
  let totalExpenses = 0;
  let todaySpending = 0;
  let monthlySpending = 0;
  const currentMonthPrefix = todayDateStr.slice(0, 7);

  for (const t of allTransactions) {
    const amt = Math.abs(Number(t.amount)) || 0;
    const isIncome = t.type === 'income';
    const isExpense = t.type === 'expense';
    const txDate = t.date ? String(t.date).slice(0, 10) : '';

    if (isIncome) totalIncome += amt;
    if (isExpense) {
      totalExpenses += amt;
      if (txDate.startsWith(currentMonthPrefix)) {
        monthlySpending += amt;
      }
      if (txDate === todayDateStr) {
        todaySpending += amt;
      }
    }
  }

  const netBalance = totalIncome - totalExpenses;
  const habitsCompletedToday = habitLogsRes.count || 0;
  const totalHabits = habitsRes.count || 0;
  const habitsLeftToday = Math.max(0, totalHabits - habitsCompletedToday);

  return {
    openTasks: tasksRes.count || 0,
    completedToday: completedTasksRes.count || 0,
    netBalance,
    totalIncome,
    totalExpenses,
    todaySpending,
    monthlySpending,
    habitsCompletedToday,
    totalHabits,
    habitsLeftToday,
    totalNotes: notesRes.count || 0,
    recentlyUpdatedNotes: recentNotesRes.count || 0,
  };
}
