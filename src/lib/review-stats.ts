import { getLocalDayOffsetStr, toLocalDateStr } from '@/lib/date-utils';

export interface WeeklyReviewWindow {
  startDateStr: string;
  endDateStr: string;
  weekStartMs: number;
  weekEndMs: number;
  weekStartIso: string;
}

export interface WeeklyStatsSummary {
  income: number;
  expense: number;
  netSavings: number;
  savingsRate: number;
  completedTasks: number;
  totalTasks: number;
  taskCompletionRate: number;
  habitLogsCount: number;
  activeHabitsCount: number;
  notesCreated: number;
}

export function getWeeklyReviewWindow(now: Date = new Date()): WeeklyReviewWindow {
  const endDateStr = toLocalDateStr(now);
  const startDateStr = getLocalDayOffsetStr(-6, now); // 7 inclusive local days
  const weekStartDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
  const weekEndDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  return {
    startDateStr,
    endDateStr,
    weekStartMs: weekStartDate.getTime(),
    weekEndMs: weekEndDate.getTime(),
    weekStartIso: weekStartDate.toISOString(),
  };
}

export function filterAndComputeWeeklyStats(input: {
  window: WeeklyReviewWindow;
  transactions: any[];
  tasks: any[];
  habits: any[];
  habitLogs: any[];
  notes: any[];
}): {
  stats: WeeklyStatsSummary;
  weeklyTransactions: any[];
  weeklyTasks: any[];
} {
  const { startDateStr, endDateStr, weekStartMs, weekEndMs } = input.window;

  const weeklyTransactions = (input.transactions || []).filter((t) => {
    const d = String(t.date || '').slice(0, 10);
    return d >= startDateStr && d <= endDateStr;
  });

  let income = 0;
  let expense = 0;
  for (const t of weeklyTransactions) {
    const amt = Number(t.amount) || 0;
    if (t.type === 'income') income += amt;
    else expense += amt;
  }

  const netSavings = income - expense;
  const savingsRate = income > 0 ? Math.round((netSavings / income) * 100) : 0;

  const weeklyTasks = (input.tasks || []).filter((t) => {
    const createdMs = t.created_at ? Date.parse(t.created_at) : NaN;
    const doneMs = Date.parse(t.completed_at || t.updated_at || t.created_at || '');
    const dueStr = t.due_date ? String(t.due_date).slice(0, 10) : '';

    const createdInWeek = !Number.isNaN(createdMs) && createdMs >= weekStartMs && createdMs <= weekEndMs;
    const completedInWeek =
      t.status === 'done' && !Number.isNaN(doneMs) && doneMs >= weekStartMs && doneMs <= weekEndMs;
    const dueInWeek = Boolean(dueStr) && dueStr >= startDateStr && dueStr <= endDateStr;

    return createdInWeek || completedInWeek || dueInWeek;
  });

  const completedTasks = weeklyTasks.filter((t) => t.status === 'done').length;
  const totalTasks = weeklyTasks.length;
  const taskCompletionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const weeklyHabitLogs = (input.habitLogs || []).filter((l) => {
    const d = String(l.completed_at || '').slice(0, 10);
    return d >= startDateStr && d <= endDateStr;
  });

  const weeklyNotes = (input.notes || []).filter((n) => {
    const createdMs = n.created_at ? Date.parse(n.created_at) : NaN;
    return !Number.isNaN(createdMs) && createdMs >= weekStartMs && createdMs <= weekEndMs;
  });

  return {
    stats: {
      income,
      expense,
      netSavings,
      savingsRate,
      completedTasks,
      totalTasks,
      taskCompletionRate,
      habitLogsCount: weeklyHabitLogs.length,
      activeHabitsCount: (input.habits || []).length,
      notesCreated: weeklyNotes.length,
    },
    weeklyTransactions,
    weeklyTasks,
  };
}
