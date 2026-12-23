import { describe, expect, it } from 'vitest';
import { calculateSmartDistribution } from '@/lib/smart-distribution';

describe('smart-distribution', () => {
  it('excludes completed tasks, preserves lesson numbering order, and assigns due dates before deadline', () => {
    const plan = calculateSmartDistribution(
      [
        { id: 'd1', title: 'Lesson 1 Done', status: 'done' },
        { id: 't5', title: 'Lesson 5: Organic Chemistry', status: 'todo' },
        { id: 't2', title: 'Lesson 2: Bonding', status: 'todo' },
        { id: 't1', title: 'Lesson 1: Atoms', status: 'todo' },
      ],
      '2026-11-15',
      '2026-11-01'
    );

    expect(plan.totalTasks).toBe(3);
    expect(plan.schedule.map((item) => item.task.id)).toEqual(['t1', 't2', 't5']);
    for (const item of plan.schedule) {
      expect(item.suggestedDueDate >= '2026-11-01').toBe(true);
      expect(item.suggestedDueDate <= '2026-11-15').toBe(true);
    }
  });

  it('returns an empty schedule gracefully when all tasks are already done', () => {
    const plan = calculateSmartDistribution(
      [{ id: '1', title: 'Finished', status: 'done' }],
      '2026-11-15',
      '2026-11-01'
    );
    expect(plan.totalTasks).toBe(0);
    expect(plan.schedule).toEqual([]);
  });
});
