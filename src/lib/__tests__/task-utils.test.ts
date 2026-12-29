import { describe, expect, it } from 'vitest';
import type { Task, TaskFolder } from '@/types';
import {
  calculateTaskScore,
  compareTasksByCustomOrder,
  computeFolderDurationSummary,
  formatEstimatedMinutes,
  getDaysOverdue,
  getEffectiveDueDate,
  isTaskDueToday,
  isTaskOverdue,
} from '@/lib/task-utils';

/** Creates a minimal Task fixture for deterministic unit testing. */
function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    user_id: 'user-1',
    title: 'Sample Task',
    description: null,
    priority: 'medium',
    status: 'todo',
    due_date: null,
    reminder_at: null,
    reminder_sent: false,
    folder_id: null,
    difficulty: 'medium',
    estimated_duration: 30,
    completed_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

/** Creates a minimal TaskFolder fixture for inherited-deadline unit tests. */
function makeFolder(overrides: Partial<TaskFolder> = {}): TaskFolder {
  return {
    id: 'folder-1',
    user_id: 'user-1',
    name: 'Physics',
    description: null,
    color: 'blue',
    icon: 'book',
    due_date: null,
    is_archived: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('task-utils', () => {
  it('resolves explicit due_date or inherits folder exam due_date', () => {
    const folder = makeFolder({ due_date: '2026-10-20T12:00:00Z' });
    expect(getEffectiveDueDate(makeTask({ due_date: '2026-10-12' }), folder)).toBe('2026-10-12');
    expect(getEffectiveDueDate(makeTask({ due_date: null }), folder)).toBe('2026-10-20');
    expect(getEffectiveDueDate(makeTask({ due_date: null }))).toBeNull();
  });

  it('detects overdue and due-today tasks while ignoring done tasks', () => {
    const now = new Date(2026, 9, 10, 15, 0, 0); // Oct 10, 2026
    const overdue = makeTask({ due_date: '2026-10-07' });
    const dueToday = makeTask({ due_date: '2026-10-10' });
    const doneOverdue = makeTask({ status: 'done', due_date: '2026-10-01' });

    expect(isTaskOverdue(overdue, undefined, now)).toBe(true);
    expect(getDaysOverdue(overdue, undefined, now)).toBe(3);
    expect(isTaskDueToday(dueToday, undefined, now)).toBe(true);
    expect(isTaskOverdue(doneOverdue, undefined, now)).toBe(false);
    expect(isTaskDueToday(doneOverdue, undefined, now)).toBe(false);
  });

  it('ranks overdue tasks above due-today tasks above urgent unscheduled tasks, and done at -1', () => {
    const now = new Date(2026, 9, 10, 10, 0, 0);
    const overdueLow = makeTask({ priority: 'low', due_date: '2026-10-08' });
    const todayMed = makeTask({ priority: 'medium', due_date: '2026-10-10' });
    const unscheduledUrgent = makeTask({ priority: 'urgent', due_date: null });
    const doneUrgent = makeTask({ status: 'done', priority: 'urgent', due_date: '2026-10-01' });

    expect(calculateTaskScore(overdueLow, undefined, now)).toBeGreaterThan(
      calculateTaskScore(todayMed, undefined, now)
    );
    expect(calculateTaskScore(todayMed, undefined, now)).toBeGreaterThan(
      calculateTaskScore(unscheduledUrgent, undefined, now)
    );
    expect(calculateTaskScore(doneUrgent, undefined, now)).toBe(-1);
  });

  it('orders tasks strictly by user custom sort_order with un-numbered items appended after', () => {
    const first = makeTask({ id: 'a', priority: 'low', sort_order: 10, created_at: '2026-01-03T00:00:00Z' });
    const second = makeTask({ id: 'b', priority: 'urgent', sort_order: 20, created_at: '2026-01-01T00:00:00Z' });
    const unnumbered = makeTask({ id: 'c', priority: 'urgent', sort_order: null, created_at: '2026-01-02T00:00:00Z' });

    const sorted = [unnumbered, second, first].sort(compareTasksByCustomOrder);
    expect(sorted.map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('sums remaining estimated duration needed to finish unfinished tasks in a folder', () => {
    const t1 = makeTask({ id: 't1', status: 'todo', estimated_duration: 45 });
    const t2 = makeTask({ id: 't2', status: 'in_progress', estimated_duration: 120 });
    const t3Done = makeTask({ id: 't3', status: 'done', estimated_duration: 60 });

    const summary = computeFolderDurationSummary([t1, t2, t3Done]);
    expect(summary.remainingMinutes).toBe(165);
    expect(summary.totalMinutes).toBe(225);
    expect(summary.remainingCount).toBe(2);
    expect(formatEstimatedMinutes(summary.remainingMinutes)).toBe('2h 45m');
    expect(formatEstimatedMinutes(60)).toBe('1h');
    expect(formatEstimatedMinutes(45)).toBe('45m');
  });
});
