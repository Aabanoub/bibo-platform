import { describe, expect, it } from 'vitest';
import type { DailyScheduleItem, Task, TaskFolder } from '@/types';
import {
  addCalendarDays,
  buildMorningScheduleItems,
  buildScheduledTaskDateMap,
  classifyTasksForMorningSetup,
  computeCurriculumBalance,
  getSmartStartTime,
  getUpcomingDays,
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

  it('uses smart "Now" rounded up for today, and keeps default start time for future days', () => {
    expect(getSmartStartTime('09:00', refNow, '2026-12-30')).toBe('14:15');
    expect(getSmartStartTime('09:00', refNow, '2026-12-31')).toBe('09:00');
    expect(getSmartStartTime('16:00', refNow, '2026-12-30')).toBe('16:00');
  });

  it('builds a 7-day rolling window cleanly across month/year boundary', () => {
    const days = getUpcomingDays('2026-12-30', 5);
    expect(days.map((d) => d.dateStr)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
    expect(days[0].weekdayShort).toBe('Today');
    expect(addCalendarDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('computes window duration in minutes accurately', () => {
    expect(getWindowMinutes('09:00', '17:30')).toBe(510);
    expect(getWindowMinutes('18:00', '12:00')).toBe(0);
  });

  it('tracks curriculum balance and flags tasks already planned on earlier days', () => {
    const tasks = [
      makeTask({ id: 't1', title: 'Ch 1', estimated_duration: 60 }),
      makeTask({ id: 't2', title: 'Ch 2', estimated_duration: 90 }),
      makeTask({ id: 't3', title: 'Ch 3', estimated_duration: 45, status: 'done' }),
    ];
    const sched: DailyScheduleItem[] = [
      {
        id: 's1',
        user_id: 'u1',
        task_id: 't1',
        date: '2026-12-30',
        start_time: '09:00',
        end_time: '10:00',
        duration_minutes: 60,
        session_type: 'task',
        title: 'Ch 1',
        is_completed: false,
        is_locked: false,
        actual_duration_minutes: 0,
        sort_order: 0,
        created_at: '2026-12-30T00:00:00Z',
        updated_at: '2026-12-30T00:00:00Z',
      },
    ];

    const balance = computeCurriculumBalance({ tasks, allScheduleItems: sched, todayDateStr: '2026-12-30' });
    expect(balance.totalRemainingMin).toBe(150);
    expect(balance.scheduledAcrossDaysMin).toBe(60);
    expect(balance.unscheduledMin).toBe(90);

    const map = buildScheduledTaskDateMap(sched, '2026-12-30');
    const dec31 = classifyTasksForMorningSetup({
      tasks,
      folders: [],
      now: refNow,
      targetDateStr: '2026-12-31',
      scheduledTaskDates: map,
    });
    const t1Cand = dec31.later.find((c) => c.task.id === 't1');
    expect(t1Cand?.scheduledOnLabel).toBe('Planned Dec 30');
    expect(t1Cand?.isScheduledOnTargetDay).toBe(false);
  });

  it('evaluates Exam Next Day relative to the selected target date', () => {
    const folders = [
      makeFolder({ id: 'exam-jan1', name: 'French OL', due_date: '2027-01-01', folder_type: 'exam' }),
    ];
    const tasks = [
      makeTask({ id: 't-fr', title: 'French Revision', folder_id: 'exam-jan1', due_date: null, estimated_duration: 60 }),
    ];

    const dec30 = classifyTasksForMorningSetup({ tasks, folders, now: refNow, targetDateStr: '2026-12-30' });
    expect(dec30.examTomorrowIds).toEqual([]);

    const dec31 = classifyTasksForMorningSetup({ tasks, folders, now: refNow, targetDateStr: '2026-12-31' });
    expect(dec31.examTomorrowIds).toEqual(['t-fr']);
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
      date: '2026-12-31',
      startTime: '09:00',
      breakMinutes: 15,
      selectedCandidates: buckets.tomorrow,
    });

    expect(items).toHaveLength(3);
    expect(items[0].date).toBe('2026-12-31');
    expect(items[0].start_time).toBe('09:00');
    expect(items[1].session_type).toBe('break');
    expect(items[2].start_time).toBe('10:15');
  });
});
