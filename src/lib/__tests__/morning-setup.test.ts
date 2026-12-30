import { describe, expect, it } from 'vitest';
import type { Task, TaskFolder } from '@/types';
import {
  buildMorningScheduleItems,
  classifyTasksForMorningSetup,
  getSmartStartTime,
  getWindowMinutes,
} from '../morning-setup';

function makeFolder(overrides: Partial<TaskFolder>): TaskFolder {
  return {
    id: 'f1',
    user_id: 'u1',
    name: 'English AL',
    color: '#3b82f6',
    due_date: '2026-12-31',
    folder_type: 'exam',
    is_archived: false,
    created_at: '2026-12-20T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
    ...overrides,
  } as TaskFolder;
}

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: 't1',
    user_id: 'u1',
    title: 'Sample Lesson',
    priority: 'medium',
    status: 'todo',
    estimated_duration: 60,
    created_at: '2026-12-20T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
    ...overrides,
  } as Task;
}

describe('morning-setup', () => {
  const refNow = new Date(2026, 11, 30, 14, 7); // Dec 30, 2026 14:07 local

  it('uses smart "Now" rounded up to next 15m when past default start time', () => {
    expect(getSmartStartTime('09:00', refNow)).toBe('14:15');
    expect(getSmartStartTime('16:00', refNow)).toBe('16:00');
  });

  it('computes window duration in minutes accurately', () => {
    expect(getWindowMinutes('09:00', '17:30')).toBe(510);
    expect(getWindowMinutes('18:00', '12:00')).toBe(0);
  });

  it('classifies overdue (with from [date]), tomorrow exam, 2-3d soon, and >3d later', () => {
    const folders = [
      makeFolder({ id: 'exam-tom', name: 'English AL', due_date: '2026-12-31', folder_type: 'exam' }),
      makeFolder({ id: 'reg', name: 'General', due_date: null, folder_type: 'regular' }),
    ];
    const tasks = [
      makeTask({ id: 't-exam', title: 'Essay Review', folder_id: 'exam-tom', due_date: null, estimated_duration: 90 }),
      makeTask({ id: 't-over', title: 'Old Homework', folder_id: 'reg', due_date: '2026-12-28', estimated_duration: 30 }),
      makeTask({ id: 't-soon', title: 'Physics Lab', folder_id: 'reg', due_date: '2027-01-01', estimated_duration: 45 }),
      makeTask({ id: 't-later', title: 'Long Project', folder_id: 'reg', due_date: '2027-01-10', estimated_duration: 60 }),
      makeTask({ id: 't-undated', title: 'Read Book', folder_id: 'reg', due_date: null, estimated_duration: 20 }),
      makeTask({ id: 't-done', title: 'Done Item', folder_id: 'exam-tom', status: 'done' }),
    ];

    const buckets = classifyTasksForMorningSetup({ tasks, folders, now: refNow });

    expect(buckets.examTomorrowIds).toEqual(['t-exam']);
    expect(buckets.examTomorrowTotalMin).toBe(90);
    expect(buckets.tomorrow.map((c) => c.task.id)).toEqual(['t-exam', 't-over']);
    expect(buckets.tomorrow[1].isOverdue).toBe(true);
    expect(buckets.tomorrow[1].overdueFromLabel).toBe('from Dec 28');
    expect(buckets.soon.map((c) => c.task.id)).toEqual(['t-soon']);
    expect(buckets.later.map((c) => c.task.id)).toEqual(['t-later', 't-undated']);
  });

  it('builds chronological schedule items with breaks between consecutive tasks', () => {
    const buckets = classifyTasksForMorningSetup({
      tasks: [
        makeTask({ id: 't1', title: 'Math Ch 1', due_date: '2026-12-31', estimated_duration: 60 }),
        makeTask({ id: 't2', title: 'Math Ch 2', due_date: '2026-12-31', estimated_duration: 45 }),
      ],
      folders: [],
      now: refNow,
    });

    const items = buildMorningScheduleItems({
      userId: 'u1',
      date: '2026-12-30',
      startTime: '14:15',
      breakMinutes: 15,
      selectedCandidates: buckets.tomorrow,
    });

    expect(items).toHaveLength(3); // 2 tasks + 1 break
    expect(items[0].start_time).toBe('14:15');
    expect(items[0].end_time).toBe('15:15');
    expect(items[1].session_type).toBe('break');
    expect(items[1].start_time).toBe('15:15');
    expect(items[1].end_time).toBe('15:30');
    expect(items[2].start_time).toBe('15:30');
    expect(items[2].end_time).toBe('16:15');
  });
});
