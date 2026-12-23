import { describe, expect, it } from 'vitest';
import { buildLifeWall365, resolveLifeWallLevel } from '@/lib/life-wall';

describe('life-wall', () => {
  it('maps activity scores cleanly to 0..4 intensity tiers', () => {
    expect(resolveLifeWallLevel(0)).toBe(0);
    expect(resolveLifeWallLevel(1)).toBe(1);
    expect(resolveLifeWallLevel(4)).toBe(2);
    expect(resolveLifeWallLevel(8)).toBe(3);
    expect(resolveLifeWallLevel(12)).toBe(4);
  });

  it('builds a 365-day weekday-aligned matrix and tracks streaks and totals', () => {
    const now = new Date(2026, 9, 10, 14, 0, 0); // Oct 10, 2026 (Saturday, weekday = 6)

    const summary = buildLifeWall365({
      now,
      dayCount: 365,
      tasks: [
        { status: 'done', completed_at: '2026-10-08T10:00:00Z' },
        { status: 'done', completed_at: '2026-10-09T10:00:00Z' },
        { status: 'done', completed_at: '2026-10-09T16:00:00Z' },
      ],
      habitLogs: [
        { completed_at: '2026-10-08' },
        { completed_at: '2026-10-09' },
        { completed_at: '2026-09-01' },
      ],
      scheduleItems: [
        { date: '2026-10-09', session_type: 'task', is_completed: true, actual_duration_minutes: 90 },
      ],
    });

    expect(summary.days).toHaveLength(365);
    expect(summary.weeks.every((w) => w.length === 7)).toBe(true);
    expect(summary.activeDays).toBe(3);
    expect(summary.currentStreak).toBe(2); // Oct 8 & Oct 9 (today Oct 10 is still in progress)
    expect(summary.longestStreak).toBe(2);
    expect(summary.totalTasksDone).toBe(3);
    expect(summary.totalHabitCheckins).toBe(3);
    expect(summary.totalFocusHours).toBe(1.5);
  });
});
