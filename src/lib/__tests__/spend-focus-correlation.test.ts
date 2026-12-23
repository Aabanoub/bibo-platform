import { describe, expect, it } from 'vitest';
import { buildSpendFocusMatrix } from '@/lib/spend-focus-correlation';

describe('spend-focus-correlation', () => {
  it('builds a 30-day matrix classifying Golden Days vs Impulse Watch days', () => {
    const now = new Date(2026, 9, 30, 12, 0, 0); // Oct 30, 2026 -> [Oct 1 .. Oct 30]

    const matrix = buildSpendFocusMatrix({
      now,
      dayCount: 30,
      scheduleItems: [
        { date: '2026-10-28', session_type: 'task', is_completed: true, actual_duration_minutes: 60 },
        { date: '2026-10-29', session_type: 'task', is_completed: true, actual_duration_minutes: 90 },
      ],
      habitLogs: [
        { completed_at: '2026-10-28' },
        { completed_at: '2026-10-29' },
      ],
      transactions: [
        { date: '2026-10-28', type: 'expense', amount: 20 },
        { date: '2026-10-29', type: 'expense', amount: 15 },
        { date: '2026-10-25', type: 'expense', amount: 400 },
        { date: '2026-10-26', type: 'expense', amount: 300 },
      ],
      tasks: [{ status: 'done', completed_at: '2026-10-28T14:00:00Z' }],
    });

    expect(matrix.days).toHaveLength(30);
    expect(matrix.focusedDaysCount).toBe(2);
    expect(matrix.unfocusedDaysCount).toBe(28);
    expect(matrix.sweetSpotDaysCount).toBe(2);
    expect(matrix.impulseWatchDaysCount).toBe(2);

    const oct28 = matrix.days.find((d) => d.dateStr === '2026-10-28')!;
    expect(oct28.quadrant).toBe('high_focus_low_spend');
    expect(oct28.focusMinutes).toBe(60);
    expect(oct28.tasksCompletedCount).toBe(1);

    const oct25 = matrix.days.find((d) => d.dateStr === '2026-10-25')!;
    expect(oct25.quadrant).toBe('low_focus_high_spend');
    expect(matrix.spendDeltaPct).not.toBeNull();
  });
});
