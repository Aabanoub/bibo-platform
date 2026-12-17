// ============================================================================
// Adaptive Rescheduling Engine
// Dynamically recalculates schedules when tasks, durations, or availability shift
// ============================================================================

import type {
  DailyScheduleItem,
  Task,
  TaskFolder,
} from '@/types';
import {
  timeToMinutes,
  minutesToTime,
  getDefaultDurationForDifficulty,
  generateDeterministicDailyPlan,
  SchedulingPreferences,
  DEFAULT_PREFERENCES,
} from './daily-planner';
import { sortTasksByLessonSequence } from './lesson-sequencing';

export interface RescheduleResult {
  updatedSessions: DailyScheduleItem[];
  shiftedCount: number;
  deferredCount: number;
  explanation: string;
}

/**
 * Scenario 1: Task Takes Longer Than Expected.
 * Extends the overrunning session's duration and pushes subsequent unlocked sessions
 * forward to eliminate overlaps, deferring any sessions that would spill past the workday end.
 *
 * @param sessions - Existing schedule blocks for the day.
 * @param overrunningSessionId - ID of the session that ran past its estimate.
 * @param actualMinutesSpent - Total actual minutes consumed by the overrunning session.
 * @param windowEndTimeStr - Workday end time in `HH:MM` format (defaults to `'18:00'`).
 * @param windowStartTimeStr - Optional workday start time in `HH:MM` used to detect overnight windows.
 * @returns Updated session list, counts of shifted/deferred items, and a human-readable summary.
 */
export function adaptWhenSessionOverruns(
  sessions: DailyScheduleItem[],
  overrunningSessionId: string,
  actualMinutesSpent: number,
  windowEndTimeStr: string = '18:00',
  windowStartTimeStr?: string
): RescheduleResult {
  const cloned = sessions.map(
    /**
     * Creates a shallow copy of each schedule item so rescheduling mutations never affect caller state.
     * @param s - Original schedule item.
     * @returns Shallow-cloned schedule item.
     */
    (s) => ({ ...s })
  );
  const rawEndMin = timeToMinutes(windowEndTimeStr);
  const inferredStartMin = windowStartTimeStr
    ? timeToMinutes(windowStartTimeStr)
    : cloned.length > 0 && rawEndMin < timeToMinutes(cloned[0].start_time)
    ? timeToMinutes(cloned[0].start_time)
    : 480; // 08:00 default

  // If the end time is <= start time, treat the schedule as wrapping past midnight (+1440 mins)
  const isOvernight = rawEndMin <= inferredStartMin;
  const windowEndMin = isOvernight ? rawEndMin + 1440 : rawEndMin;

  /**
   * Converts an `HH:MM` timestamp to linear minutes relative to the start of the active window,
   * shifting post-midnight times forward by 1440 minutes when operating in an overnight window.
   *
   * @param timeStr - Clock time string in `HH:MM` format.
   * @returns Monotonic minute offset from midnight of the window's start day.
   */
  const toLinearMin = (timeStr: string): number => {
    const m = timeToMinutes(timeStr);
    return isOvernight && m < inferredStartMin ? m + 1440 : m;
  };

  const sorted = cloned.sort(
    /**
     * Orders schedule sessions chronologically using linear overnight-aware minutes.
     * @param a - First schedule item.
     * @param b - Second schedule item.
     * @returns Negative if `a` starts before `b`, positive if after, or zero if equal.
     */
    (a, b) => toLinearMin(a.start_time) - toLinearMin(b.start_time)
  );

  const targetIdx = sorted.findIndex(
    /**
     * Locates the overrunning session in the chronologically sorted schedule.
     * @param s - Candidate schedule item.
     * @returns True if this item matches `overrunningSessionId`.
     */
    (s) => s.id === overrunningSessionId
  );
  if (targetIdx === -1) {
    return {
      updatedSessions: sessions,
      shiftedCount: 0,
      deferredCount: 0,
      explanation: 'Target session not found.',
    };
  }

  const targetSession = sorted[targetIdx];
  const originalDuration = targetSession.duration_minutes;
  const delta = actualMinutesSpent - originalDuration;

  if (delta <= 0) {
    return {
      updatedSessions: sessions,
      shiftedCount: 0,
      deferredCount: 0,
      explanation: 'Session did not exceed estimated duration.',
    };
  }

  // Update target session
  const targetStartMin = toLinearMin(targetSession.start_time);
  const newTargetEndMin = targetStartMin + actualMinutesSpent;
  targetSession.duration_minutes = actualMinutesSpent;
  targetSession.actual_duration_minutes = actualMinutesSpent;
  targetSession.end_time = minutesToTime(newTargetEndMin);

  let cursor = newTargetEndMin;
  let shiftedCount = 0;
  let deferredCount = 0;

  const validSessions: DailyScheduleItem[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    if (i <= targetIdx) {
      validSessions.push(s);
      continue;
    }

    // If session is locked, we cannot change its start time!
    if (s.is_locked) {
      validSessions.push(s);
      cursor = Math.max(cursor, toLinearMin(s.end_time));
      continue;
    }

    const currentStart = toLinearMin(s.start_time);
    if (currentStart < cursor) {
      // Shift session forward
      const newStart = cursor;
      const newEnd = newStart + s.duration_minutes;

      if (newEnd > windowEndMin) {
        // Exceeds working hours, defer
        deferredCount++;
        continue;
      }

      s.start_time = minutesToTime(newStart);
      s.end_time = minutesToTime(newEnd);
      cursor = newEnd;
      shiftedCount++;
    } else {
      cursor = Math.max(cursor, toLinearMin(s.end_time));
    }

    validSessions.push(s);
  }

  const explanation =
    shiftedCount > 0
      ? `Task overran by ${delta} mins. Shifted ${shiftedCount} subsequent task${shiftedCount === 1 ? '' : 's'} smoothly forward.${deferredCount > 0 ? ` Deferred ${deferredCount} task(s) to avoid exceeding your workday.` : ''}`
      : `Task overran by ${delta} mins. Subsequent tasks already had sufficient buffer space.`;

  return {
    updatedSessions: validSessions,
    shiftedCount,
    deferredCount,
    explanation,
  };
}

/**
 * Scenario 2: Smart Recovery Planning for Unfinished Tasks.
 * Redistributes missed or incomplete tasks sequentially across upcoming available days
 * while respecting a per-day study-time cap so no single day becomes overloaded.
 *
 * @param unfinishedTasks - Incomplete tasks that need to be recovered.
 * @param folders - Folder metadata used to keep multi-part lesson sequences in pedagogical order.
 * @param availableDays - Ordered list of upcoming `YYYY-MM-DD` date strings.
 * @param dailyStudyLimitMinutes - Maximum planned minutes allowed per recovery day (defaults to 240).
 * @returns A map from `YYYY-MM-DD` date to assigned tasks, plus an explanation string.
 */
export function recoverUnfinishedTasks(
  unfinishedTasks: Task[],
  folders: TaskFolder[],
  availableDays: string[], // ['2026-11-21', '2026-11-22', ...]
  dailyStudyLimitMinutes: number = 240
): {
  rebalancedSchedule: Map<string, Task[]>;
  explanation: string;
} {
  const scheduleMap = new Map<string, Task[]>();
  availableDays.forEach(
    /**
     * Initializes an empty task bucket for each available recovery date.
     * @param d - Date string in `YYYY-MM-DD` format.
     */
    (d) => scheduleMap.set(d, [])
  );

  if (unfinishedTasks.length === 0 || availableDays.length === 0) {
    return {
      rebalancedSchedule: scheduleMap,
      explanation: 'No unfinished tasks or available days to recover.',
    };
  }

  // Enforce pedagogical sequence so earlier lessons precede later lessons
  const folderMap = new Map(
    folders.map(
      /**
       * Maps a folder into a `[id, folder]` tuple for quick lookup during lesson sequencing.
       * @param f - Task folder record.
       * @returns Key-value pair `[f.id, f]`.
       */
      (f) => [f.id, f]
    )
  );
  const sequentiallySorted = sortTasksByLessonSequence(unfinishedTasks, folderMap);

  const effectiveDailyLimit = Math.max(30, dailyStudyLimitMinutes);
  const dayLoadMinutes = new Array<number>(availableDays.length).fill(0);
  let dayIdx = 0;

  for (const task of sequentiallySorted) {
    const taskDur =
      task.estimated_duration && task.estimated_duration > 0
        ? task.estimated_duration
        : getDefaultDurationForDifficulty(task.difficulty);

    // Advance to the next day whenever adding this task would exceed the daily cap (provided the current day already has >=1 task)
    while (
      dayIdx < availableDays.length - 1 &&
      dayLoadMinutes[dayIdx] > 0 &&
      dayLoadMinutes[dayIdx] + taskDur > effectiveDailyLimit
    ) {
      dayIdx++;
    }

    const targetDay = availableDays[dayIdx];
    scheduleMap.get(targetDay)?.push(task);
    dayLoadMinutes[dayIdx] += taskDur;
  }

  const explanation = `Recovered and balanced ${unfinishedTasks.length} task${unfinishedTasks.length === 1 ? '' : 's'} across ${availableDays.length} upcoming days without overloading any single day.`;

  return {
    rebalancedSchedule: scheduleMap,
    explanation,
  };
}

/**
 * Scenario 5: Availability Changed.
 * Re-packs tasks into a new working window while keeping locked and completed sessions intact.
 *
 * @param tasks - Candidate tasks for the day.
 * @param folders - Folder metadata for deadline/lesson sequencing context.
 * @param existingSessions - Current schedule sessions (locked/completed ones stay pinned).
 * @param newStartTime - Updated workday start time (`HH:MM`).
 * @param newEndTime - Updated workday end time (`HH:MM`).
 * @param targetDate - Target schedule date (`YYYY-MM-DD`).
 * @returns Newly generated deterministic daily plan fitting the updated availability window.
 */
export function adaptToNewAvailability(
  tasks: Task[],
  folders: TaskFolder[],
  existingSessions: DailyScheduleItem[],
  newStartTime: string,
  newEndTime: string,
  targetDate: string
): ReturnType<typeof generateDeterministicDailyPlan> {
  const prefs: SchedulingPreferences = {
    ...DEFAULT_PREFERENCES,
    startTime: newStartTime,
    endTime: newEndTime,
  };

  return generateDeterministicDailyPlan({
    tasks,
    folders,
    existingSessions,
    targetDate,
    preferences: prefs,
  });
}
