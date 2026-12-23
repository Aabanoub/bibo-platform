import { describe, expect, it } from 'vitest';
import type { Task, TaskFolder } from '@/types';
import {
  computeExamSurvivalState,
  getExamDaysLeft,
  isEssentialExamHabit,
} from '@/lib/exam-survival';

/** Creates a minimal TaskFolder fixture for Exam Survival unit tests. */
function makeFolder(overrides: Partial<TaskFolder> = {}): TaskFolder {
  return {
    id: 'f-1',
    user_id: 'u-1',
    name: 'Organic Chemistry',
    description: null,
    due_date: null,
    color: 'blue',
    icon: 'book',
    is_archived: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

/** Creates a minimal Task fixture for Exam Survival unit tests. */
function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't-1',
    user_id: 'u-1',
    folder_id: null,
    title: 'Sample Lesson',
    description: null,
    priority: 'medium',
    status: 'todo',
    due_date: null,
    reminder_at: null,
    reminder_sent: false,
    difficulty: 'medium',
    estimated_duration: 30,
    completed_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('exam-survival', () => {
  it('computes calendar days remaining accurately without timezone slippage', () => {
    const now = new Date(2026, 9, 10, 22, 0, 0); // Oct 10, 2026
    expect(getExamDaysLeft('2026-10-10', now)).toBe(0);
    expect(getExamDaysLeft('2026-10-13T15:00:00Z', now)).toBe(3);
    expect(getExamDaysLeft('2026-10-09', now)).toBe(-1);
  });

  it('activates when an active folder exam is <= 5 days away and sequences critical lessons', () => {
    const now = new Date(2026, 9, 10, 9, 0, 0);
    const farExam = makeFolder({ id: 'f-far', name: 'History', due_date: '2026-10-20' });
    const nearExam = makeFolder({ id: 'f-near', name: 'Physics', due_date: '2026-10-13' });

    const state = computeExamSurvivalState({
      now,
      folders: [farExam, nearExam],
      tasks: [
        makeTask({ id: 'l5', folder_id: 'f-near', title: 'Lesson 5: Optics', priority: 'high' }),
        makeTask({ id: 'l1', folder_id: 'f-near', title: 'Lesson 1: Kinematics', priority: 'high' }),
        makeTask({ id: 'chore', folder_id: null, title: 'Organize desk', priority: 'low' }),
      ],
    });

    expect(state.isActive).toBe(true);
    expect(state.primaryExam?.folder.id).toBe('f-near');
    expect(state.primaryExam?.daysLeft).toBe(3);
    expect(state.criticalLessons.map((t) => t.id)).toEqual(['l1', 'l5']);
    expect(state.pausedChoresCount).toBe(1);
  });

  it('stays inactive for exams > 5 days away, past exams, or when manually dismissed', () => {
    const now = new Date(2026, 9, 10, 9, 0, 0);
    const farExam = makeFolder({ id: 'f-far', due_date: '2026-10-16' }); // 6 days away
    const nearExam = makeFolder({ id: 'f-near', due_date: '2026-10-12' });

    expect(
      computeExamSurvivalState({
        now,
        folders: [farExam],
        tasks: [makeTask({ folder_id: 'f-far' })],
      }).isActive
    ).toBe(false);

    expect(
      computeExamSurvivalState({
        now,
        folders: [nearExam],
        tasks: [makeTask({ folder_id: 'f-near' })],
        dismissed: true,
      }).isActive
    ).toBe(false);
  });

  it('identifies baseline study/health essential habits during survival filtering', () => {
    expect(isEssentialExamHabit('Drink 2L Water')).toBe(true);
    expect(isEssentialExamHabit('Deep Study Session')).toBe(true);
    expect(isEssentialExamHabit('Clean Gaming Setup')).toBe(false);
  });
});
