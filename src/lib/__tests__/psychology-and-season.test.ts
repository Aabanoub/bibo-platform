import { describe, expect, it } from 'vitest';
import { isWinterHolidaySeason } from '@/lib/seasonal-event';
import { generateDeterministicDailyPlan } from '@/lib/daily-planner';
import type { Task, TaskFolder } from '@/types';

describe('seasonal holiday window & psychology-driven task distribution', () => {
  it('enables holiday snow Dec 20 through Jan 15 and silently turns off Jan 16', () => {
    expect(isWinterHolidaySeason(new Date(2026, 11, 19, 12, 0))).toBe(false);
    expect(isWinterHolidaySeason(new Date(2026, 11, 20, 0, 1))).toBe(true);
    expect(isWinterHolidaySeason(new Date(2026, 11, 24, 18, 0))).toBe(true);
    expect(isWinterHolidaySeason(new Date(2027, 0, 1, 0, 0))).toBe(true);
    expect(isWinterHolidaySeason(new Date(2027, 0, 15, 23, 59))).toBe(true);
    expect(isWinterHolidaySeason(new Date(2027, 0, 16, 0, 0))).toBe(false);
  });

  it('shifts flexible heavy tasks on low-mood days and schedules enjoyable passion folders', () => {
    const folders: TaskFolder[] = [
      {
        id: 'f-heavy',
        user_id: 'u1',
        name: 'Organic Chemistry',
        description: null,
        due_date: '2027-01-20',
        color: 'rose',
        icon: 'book',
        affinity: 'heavy',
        is_archived: false,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 'f-love',
        user_id: 'u1',
        name: 'Learn AI',
        description: null,
        due_date: null,
        color: 'purple',
        icon: 'graduation-cap',
        affinity: 'love',
        is_archived: false,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ];

    const tasks: Task[] = [
      {
        id: 't-heavy',
        user_id: 'u1',
        folder_id: 'f-heavy',
        title: 'Heavy Ch 5 Memorization',
        description: null,
        priority: 'high',
        difficulty: 'hard',
        estimated_duration: 60,
        status: 'todo',
        due_date: '2027-01-20',
        created_at: '2026-12-20T00:00:00Z',
        updated_at: '2026-12-20T00:00:00Z',
      },
      {
        id: 't-love',
        user_id: 'u1',
        folder_id: 'f-love',
        title: 'Lesson 1: Prompt & Agent Engineering',
        description: null,
        priority: 'medium',
        difficulty: 'medium',
        estimated_duration: 45,
        status: 'todo',
        due_date: null,
        created_at: '2026-12-20T00:00:00Z',
        updated_at: '2026-12-20T00:00:00Z',
      },
    ];

    const lowMoodPlan = generateDeterministicDailyPlan({
      tasks,
      folders,
      targetDate: '2026-12-24',
      mood: 'low',
      availableHoursToday: 2,
    });

    const scheduledTaskIds = lowMoodPlan.sessions
      .filter((s) => s.session_type === 'task')
      .map((s) => s.task_id);

    expect(scheduledTaskIds).toContain('t-love');
    expect(scheduledTaskIds).not.toContain('t-heavy');
    expect(lowMoodPlan.overview.deferredTasks[0]?.task.id).toBe('t-heavy');
  });

  it('protects urgent exam-week heavy tasks even on low-mood days and enforces hour budget', () => {
    const folders: TaskFolder[] = [
      {
        id: 'f-exam',
        user_id: 'u1',
        name: 'Physics Exam',
        description: null,
        due_date: '2026-12-26',
        color: 'amber',
        icon: 'book',
        affinity: 'heavy',
        is_archived: false,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ];

    const tasks: Task[] = [
      {
        id: 't-exam-tomorrow',
        user_id: 'u1',
        folder_id: 'f-exam',
        title: 'Final Mechanics Revision',
        description: null,
        priority: 'high',
        difficulty: 'hard',
        estimated_duration: 60,
        status: 'todo',
        due_date: '2026-12-25',
        created_at: '2026-12-20T00:00:00Z',
        updated_at: '2026-12-20T00:00:00Z',
      },
      {
        id: 't-extra-later',
        user_id: 'u1',
        folder_id: 'f-exam',
        title: 'Optional Extra Set',
        description: null,
        priority: 'low',
        difficulty: 'easy',
        estimated_duration: 60,
        status: 'todo',
        due_date: '2026-12-26',
        created_at: '2026-12-20T00:00:00Z',
        updated_at: '2026-12-20T00:00:00Z',
      },
    ];

    // 1 hour budget = 60 minutes -> fits urgent t-exam-tomorrow and defers t-extra-later
    const plan = generateDeterministicDailyPlan({
      tasks,
      folders,
      targetDate: '2026-12-24',
      mood: 'low',
      availableHoursToday: 1,
    });

    const scheduledTaskIds = plan.sessions
      .filter((s) => s.session_type === 'task')
      .map((s) => s.task_id);

    expect(scheduledTaskIds).toContain('t-exam-tomorrow');
    expect(scheduledTaskIds).not.toContain('t-extra-later');
  });
});
