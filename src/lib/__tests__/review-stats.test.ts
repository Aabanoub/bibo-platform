import { describe, expect, it } from 'vitest';
import { filterAndComputeWeeklyStats, getWeeklyReviewWindow } from '@/lib/review-stats';

describe('review-stats', () => {
  it('computes a 7-day inclusive local date window ending at the reference date', () => {
    const ref = new Date(2026, 9, 10, 14, 0, 0); // Oct 10, 2026
    const win = getWeeklyReviewWindow(ref);
    expect(win.startDateStr).toBe('2026-10-04');
    expect(win.endDateStr).toBe('2026-10-10');
    expect(win.weekEndMs).toBeGreaterThan(win.weekStartMs);
  });

  it('aggregates weekly stats cleanly and guards division by zero on empty income', () => {
    const ref = new Date(2026, 9, 10, 14, 0, 0);
    const win = getWeeklyReviewWindow(ref);

    const { stats, weeklyTransactions, weeklyTasks } = filterAndComputeWeeklyStats({
      window: win,
      transactions: [
        { id: '1', type: 'income', amount: 1000, date: '2026-10-05' },
        { id: '2', type: 'expense', amount: 250, date: '2026-10-09' },
        { id: '3', type: 'expense', amount: 999, date: '2026-09-20' }, // outside window
      ],
      tasks: [
        { id: 't1', status: 'done', completed_at: '2026-10-06T12:00:00Z' },
        { id: 't2', status: 'todo', due_date: '2026-10-08' },
        { id: 't3', status: 'todo', due_date: '2026-09-01', created_at: '2026-09-01T10:00:00Z' },
      ],
      habits: [{ id: 'h1' }, { id: 'h2' }],
      habitLogs: [
        { id: 'l1', completed_at: '2026-10-07T09:00:00Z' },
        { id: 'l2', completed_at: '2026-09-28T09:00:00Z' },
      ],
      notes: [
        { id: 'n1', created_at: '2026-10-09T10:00:00Z' },
        { id: 'n2', created_at: '2026-08-01T10:00:00Z' },
      ],
    });

    expect(weeklyTransactions).toHaveLength(2);
    expect(weeklyTasks).toHaveLength(2);
    expect(stats.income).toBe(1000);
    expect(stats.expense).toBe(250);
    expect(stats.netSavings).toBe(750);
    expect(stats.savingsRate).toBe(75);
    expect(stats.completedTasks).toBe(1);
    expect(stats.totalTasks).toBe(2);
    expect(stats.taskCompletionRate).toBe(50);
    expect(stats.habitLogsCount).toBe(1);
    expect(stats.activeHabitsCount).toBe(2);
    expect(stats.notesCreated).toBe(1);

    const zeroIncome = filterAndComputeWeeklyStats({
      window: win,
      transactions: [{ id: 'e1', type: 'expense', amount: 100, date: '2026-10-05' }],
      tasks: [],
      habits: [],
      habitLogs: [],
      notes: [],
    });
    expect(zeroIncome.stats.savingsRate).toBe(0);
    expect(zeroIncome.stats.taskCompletionRate).toBe(0);
  });
});
