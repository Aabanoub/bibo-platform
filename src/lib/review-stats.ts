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

/**
 * Computes the 7-day inclusive local-time window ending on `now` for a weekly review.
 *
 * @param now - Reference date/time representing the end of the review window (defaults to the current time).
 * @returns An object containing formatted `YYYY-MM-DD` boundary strings, millisecond timestamps, and the ISO start timestamp.
 */
export function getWeeklyReviewWindow(now: Date = new Date()): WeeklyReviewWindow {
  const endDateStr = toLocalDateStr(now);
  // Step back 6 days so [startDateStr .. endDateStr] covers 7 full inclusive calendar days
  const startDateStr = getLocalDayOffsetStr(-6, now);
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

/**
 * Filters raw user records to the active 7-day review window and aggregates finance, task, habit, and note metrics.
 *
 * @param input - Window boundaries alongside full arrays of transactions, tasks, habits, habit logs, and notes.
 * @returns Summary KPI metrics plus the filtered lists of weekly transactions and weekly tasks.
 */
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

  const weeklyTransactions = (input.transactions || []).filter(
    /**
     * Keeps transactions whose `YYYY-MM-DD` date falls inside the inclusive weekly window.
     * @param t - Raw transaction record.
     * @returns True if the transaction date is within `[startDateStr, endDateStr]`.
     */
    (t) => {
      const d = String(t.date || '').slice(0, 10);
      return d >= startDateStr && d <= endDateStr;
    }
  );

  let income = 0;
  let expense = 0;
  for (const t of weeklyTransactions) {
    const amt = Number(t.amount) || 0;
    if (t.type === 'income') income += amt;
    else expense += amt;
  }

  const netSavings = income - expense;
  // Guard against division by zero when no income was recorded during the week
  const savingsRate = income > 0 ? Math.round((netSavings / income) * 100) : 0;

  const weeklyTasks = (input.tasks || []).filter(
    /**
     * Keeps tasks that were created, completed, or scheduled due within the weekly review window.
     * @param t - Raw task record.
     * @returns True if any of the task's relevant lifecycle dates fall inside the week.
     */
    (t) => {
      const createdMs = t.created_at ? Date.parse(t.created_at) : NaN;
      // Fall back through updated_at/created_at when older completed rows lack an explicit completed_at timestamp
      const doneMs = Date.parse(t.completed_at || t.updated_at || t.created_at || '');
      const dueStr = t.due_date ? String(t.due_date).slice(0, 10) : '';

      const createdInWeek = !Number.isNaN(createdMs) && createdMs >= weekStartMs && createdMs <= weekEndMs;
      const completedInWeek =
        t.status === 'done' && !Number.isNaN(doneMs) && doneMs >= weekStartMs && doneMs <= weekEndMs;
      const dueInWeek = Boolean(dueStr) && dueStr >= startDateStr && dueStr <= endDateStr;

      return createdInWeek || completedInWeek || dueInWeek;
    }
  );

  const completedTasks = weeklyTasks.filter(
    /**
     * Matches tasks that have reached the `done` status.
     * @param t - Filtered weekly task record.
     * @returns True if the task status is `'done'`.
     */
    (t) => t.status === 'done'
  ).length;
  const totalTasks = weeklyTasks.length;
  const taskCompletionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const weeklyHabitLogs = (input.habitLogs || []).filter(
    /**
     * Keeps habit check-ins logged within the inclusive weekly date range.
     * @param l - Habit log record.
     * @returns True if the log's `completed_at` date falls inside `[startDateStr, endDateStr]`.
     */
    (l) => {
      const d = String(l.completed_at || '').slice(0, 10);
      return d >= startDateStr && d <= endDateStr;
    }
  );

  const weeklyNotes = (input.notes || []).filter(
    /**
     * Keeps notes whose creation timestamp falls within the weekly millisecond bounds.
     * @param n - Note record.
     * @returns True if `created_at` parses to a valid timestamp inside `[weekStartMs, weekEndMs]`.
     */
    (n) => {
      const createdMs = n.created_at ? Date.parse(n.created_at) : NaN;
      return !Number.isNaN(createdMs) && createdMs >= weekStartMs && createdMs <= weekEndMs;
    }
  );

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
