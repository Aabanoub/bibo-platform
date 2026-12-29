import { describe, expect, it } from 'vitest';
import type { Task, TaskFolder } from '@/types';
import {
  buildMobileSyncSummary,
  generateMobileDeviceToken,
  hashMobileDeviceToken,
  LATEST_APK_VERSION_CODE,
  LATEST_APK_VERSION_NAME,
} from '@/lib/mobile-sync';
import { extractBearerJwt } from '@/lib/supabase-server';

function makeFolder(overrides: Partial<TaskFolder> = {}): TaskFolder {
  return {
    id: 'f-1',
    user_id: 'u-1',
    name: 'English',
    description: null,
    due_date: null,
    color: 'blue',
    icon: 'book',
    folder_type: 'exam',
    is_archived: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't-1',
    user_id: 'u-1',
    folder_id: null,
    title: 'Sample Task',
    description: null,
    priority: 'high',
    status: 'todo',
    due_date: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('mobile-sync', () => {
  it('mints prefixed device tokens and deterministic SHA-256 digests', () => {
    const t1 = generateMobileDeviceToken();
    const t2 = generateMobileDeviceToken();
    expect(t1.startsWith('ev_mob_')).toBe(true);
    expect(t2.startsWith('ev_mob_')).toBe(true);
    expect(t1).not.toBe(t2);
    expect(hashMobileDeviceToken(t1)).toHaveLength(64);
    expect(hashMobileDeviceToken(` ${t1} `)).toBe(hashMobileDeviceToken(t1));
  });

  it('builds exam countdown, ranked top tasks, and due reminder alerts for Android widgets', () => {
    const now = new Date(2026, 11, 28, 16, 0, 0);
    const examFolder = makeFolder({
      id: 'f-en',
      name: 'English',
      folder_type: 'exam',
      due_date: new Date(2026, 11, 29, 9, 0, 0).toISOString(),
    });

    const summary = buildMobileSyncSummary({
      now,
      userName: 'Abanoub',
      folders: [examFolder],
      tasks: [
        makeTask({
          id: 't-overdue',
          folder_id: 'f-en',
          title: 'Essay Revision',
          priority: 'high',
          due_date: '2026-12-27',
          reminder_at: new Date(2026, 11, 28, 15, 0, 0).toISOString(),
        }),
        makeTask({
          id: 't-done',
          folder_id: 'f-en',
          title: 'Reading Comprehension',
          status: 'done',
          completed_at: new Date(2026, 11, 28, 12, 0, 0).toISOString(),
        }),
      ],
      countdowns: [
        {
          id: 'c-1',
          title: 'English Exam',
          category: 'exam',
          target_date: new Date(2026, 11, 29, 9, 0, 0).toISOString(),
        },
      ],
      habitsCount: 3,
      habitsDoneTodayCount: 2,
    });

    expect(summary.primaryExam?.title).toBe('English');
    expect(summary.primaryExam?.daysLeft).toBe(1);
    expect(summary.primaryExam?.remainingTasks).toBe(1);
    expect(summary.stats.openTasks).toBe(1);
    expect(summary.stats.overdueTasks).toBe(1);
    expect(summary.stats.completedToday).toBe(1);
    expect(summary.stats.habitsDoneToday).toBe(2);
    expect(summary.todayTasks[0]?.id).toBe('t-overdue');
    expect(summary.pendingNotifications.some((n) => n.id.startsWith('task_rem:t-overdue'))).toBe(
      true
    );
    expect(summary.pendingNotifications.some((n) => n.id.startsWith('exam_24h:English'))).toBe(
      true
    );
  });

  it('exposes native v3.5.0 APK version metadata and distinguishes user JWTs from companion tokens', () => {
    expect(LATEST_APK_VERSION_CODE).toBeGreaterThanOrEqual(10);
    expect(LATEST_APK_VERSION_NAME).toBe('3.5.0');
    expect(extractBearerJwt('Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig')).toBe(
      'eyJhbGciOiJIUzI1NiJ9.payload.sig'
    );
    expect(extractBearerJwt('Bearer ev_mob_secret_device_token')).toBeNull();
    expect(extractBearerJwt(null)).toBeNull();
  });

  it('includes exam remainingMinutes, habits list, and monthly finance summary for upgraded widgets', () => {
    const now = new Date(2026, 11, 29, 10, 0, 0);
    const examFolder = makeFolder({
      id: 'f-math',
      name: 'Math',
      folder_type: 'exam',
      due_date: new Date(2026, 11, 30, 9, 0, 0).toISOString(),
    });
    const summary = buildMobileSyncSummary({
      now,
      userName: 'Abanoub',
      folders: [examFolder],
      tasks: [
        makeTask({ id: 't1', folder_id: 'f-math', estimated_duration: 90, status: 'todo' }),
        makeTask({ id: 't2', folder_id: 'f-math', estimated_duration: 30, status: 'done' }),
      ],
      countdowns: [],
      habitsCount: 2,
      habitsDoneTodayCount: 1,
      habits: [
        { id: 'h1', name: 'Read 20 pages', frequency: 'daily', completedToday: true },
        { id: 'h2', name: 'Solve 10 problems', frequency: 'daily', completedToday: false },
      ],
      finance: { monthIncome: 2500, monthExpense: 850, transactionCount: 7 },
    });

    expect(summary.primaryExam?.remainingMinutes).toBe(90);
    expect(summary.primaryExam?.remainingTimeLabel).toBe('1h 30m');
    expect(summary.todayTasks[0]?.estimatedMinutes).toBe(90);
    expect(summary.habits).toHaveLength(2);
    expect(summary.finance.netBalance).toBe(1650);
    expect(summary.finance.transactionCount).toBe(7);
  });
});
