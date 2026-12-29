import { describe, expect, it } from 'vitest';
import { generateDeterministicDailyPlan } from '@/lib/daily-planner';
import type { Task } from '@/types';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't-1',
    user_id: 'u-1',
    folder_id: null,
    title: 'Sample Task',
    description: null,
    priority: 'medium',
    difficulty: 'medium',
    estimated_duration: 60,
    status: 'todo',
    due_date: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('daily-planner capacity & grammar', () => {
  it('uses singular grammar and distinguishes capacity deferral accurately', () => {
    const plan = generateDeterministicDailyPlan({
      targetDate: '2099-05-01', // future date so full window is open
      availableHoursToday: 2, // 120m capacity
      preferences: { startTime: '09:00', endTime: '22:00', preferredBreakDuration: 15 },
      tasks: [
        makeTask({ id: 't-1', title: 'Exam Prep', priority: 'urgent', estimated_duration: 90 }),
        makeTask({ id: 't-2', title: 'Revision Notes', priority: 'medium', estimated_duration: 60 }),
      ],
      folders: [],
    });

    expect(plan.isCapacityExceeded).toBe(true);
    expect(plan.overloadNotice).toContain('1 task was safely deferred');
    expect(plan.overloadNotice).not.toContain('1 tasks were');
    expect(plan.overview.workloadStatus).toBe('overloaded');
  });

  it('respects user custom sort_order when respectCustomOrder is true', () => {
    const plan = generateDeterministicDailyPlan({
      targetDate: '2099-05-01',
      preferences: { startTime: '09:00', endTime: '18:00', preferredBreakDuration: 15 },
      respectCustomOrder: true,
      tasks: [
        makeTask({ id: 'urgent-later', title: 'Urgent Second', priority: 'urgent', sort_order: 20, estimated_duration: 30 }),
        makeTask({ id: 'custom-first', title: 'User First Choice', priority: 'low', sort_order: 10, estimated_duration: 30 }),
      ],
      folders: [],
    });

    const taskSessions = plan.sessions.filter((s) => s.session_type === 'task');
    expect(taskSessions.map((s) => s.task_id)).toEqual(['custom-first', 'urgent-later']);
  });
});
