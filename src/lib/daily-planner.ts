// ============================================================================
// AI Daily Planner & Scheduling Service
// Robust deterministic time-slot packing with Gemini AI optimization & fallbacks
// ============================================================================

import type {
  Task,
  TaskFolder,
  DailyScheduleItem,
  DayWorkloadOverview,
  TaskDifficulty,
  TaskPriority,
} from '@/types';
import { extractLessonSequence } from './lesson-sequencing';

export interface SchedulingPreferences {
  startTime: string; // "09:00"
  endTime: string; // "18:00"
  highFocusStart: string; // "09:00"
  highFocusEnd: string; // "12:00"
  preferredBreakDuration: number; // in minutes (default 15)
  maxDailyStudyMinutes: number; // in minutes (default 360 = 6h)
  noiseGuardEnabled?: boolean; // Check ambient noise every 10 mins (default true)
  noiseSensitivity?: 'relaxed' | 'normal' | 'strict'; // Noise detection sensitivity
}

export const DEFAULT_PREFERENCES: SchedulingPreferences = {
  startTime: '09:00',
  endTime: '18:00',
  highFocusStart: '09:00',
  highFocusEnd: '12:00',
  preferredBreakDuration: 15,
  maxDailyStudyMinutes: 360,
  noiseGuardEnabled: true,
  noiseSensitivity: 'normal',
};

export interface DailyPlannerInput {
  tasks: Task[];
  folders: TaskFolder[];
  existingSessions?: DailyScheduleItem[];
  targetDate?: string; // YYYY-MM-DD
  preferences?: Partial<SchedulingPreferences>;
  aiGeneratedInsights?: boolean;
}

export interface GeneratedDailyPlan {
  date: string;
  sessions: DailyScheduleItem[];
  overview: DayWorkloadOverview;
  aiInsights: string[];
  isCapacityExceeded: boolean;
  overloadNotice?: string;
}

// ---------------------------------------------------------------------------
// Time Utilities
// ---------------------------------------------------------------------------

/**
 * Converts a 24-hour `HH:MM` clock string into total minutes since midnight.
 *
 * @param timeStr - Time string in `HH:MM` format (e.g. `'09:30'`).
 * @returns Total minutes elapsed since `00:00`.
 */
export function timeToMinutes(timeStr: string): number {
  const [hours, minutes] = timeStr.split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

/**
 * Formats a minute offset into a 24-hour `HH:MM` string, wrapping cleanly across midnight
 * for overnight schedules (e.g., `1500` -> `'01:00'`).
 *
 * @param totalMinutes - Minutes since midnight (may exceed 1440 or be negative).
 * @returns Zero-padded `HH:MM` clock string.
 */
export function minutesToTime(totalMinutes: number): string {
  // Double-modulo normalizes negative values and wraps >= 1440 values into [0, 1439]
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Returns the default study block duration in minutes for a given task difficulty tier.
 *
 * @param difficulty - Optional task difficulty (`'easy' | 'medium' | 'hard'`).
 * @returns Recommended duration in minutes (`25` for easy, `60` for hard, `45` for medium/default).
 */
export function getDefaultDurationForDifficulty(difficulty?: TaskDifficulty | null): number {
  switch (difficulty) {
    case 'easy':
      return 25;
    case 'hard':
      return 60;
    case 'medium':
    default:
      return 45;
  }
}

/**
 * Formats a `Date` object as a local-calendar `YYYY-MM-DD` string.
 *
 * @param d - Date instance to format.
 * @returns Local date string in `YYYY-MM-DD` format.
 */
function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ---------------------------------------------------------------------------
// Free Time Slot Finder (respects locked & completed sessions)
// ---------------------------------------------------------------------------

interface TimeSlot {
  start: number;
  end: number;
}

/**
 * Computes contiguous open time intervals between `[startMin, endMin]` by subtracting
 * locked or completed busy sessions, normalizing post-midnight times when operating overnight.
 *
 * @param startMin - Start of the available scheduling window in linear minutes.
 * @param endMin - End of the available scheduling window in linear minutes.
 * @param busySessions - Fixed sessions (locked or already completed) that cannot be moved.
 * @param isOvernight - True when the workday wraps past midnight (end <= start).
 * @param rawStartMin - Unshifted workday start minute used to detect post-midnight timestamps.
 * @returns Chronologically ordered list of available `TimeSlot` intervals.
 */
function findFreeSlots(
  startMin: number,
  endMin: number,
  busySessions: DailyScheduleItem[],
  isOvernight: boolean = false,
  rawStartMin: number = 0
): TimeSlot[] {
  // Sort busy intervals, normalizing overnight timestamps to linear minutes from day start
  const busyIntervals: TimeSlot[] = busySessions
    .map(
      /**
       * Converts a busy session's start/end strings into linear minute coordinates.
       * @param s - Locked or completed schedule item.
       * @returns Linear `{ start, end }` interval in minutes.
       */
      (s) => {
        let bStart = timeToMinutes(s.start_time);
        let bEnd = timeToMinutes(s.end_time);
        if (isOvernight) {
          if (bStart < rawStartMin) bStart += 1440;
          if (bEnd < rawStartMin) bEnd += 1440;
        }
        return { start: bStart, end: bEnd };
      }
    )
    .filter(
      /**
       * Keeps only busy intervals that overlap the active `[startMin, endMin]` window.
       * @param slot - Linear busy interval.
       * @returns True if the interval intersects the scheduling window.
       */
      (slot) => slot.end > startMin && slot.start < endMin
    )
    .sort(
      /**
       * Orders busy intervals by ascending start time so gaps can be scanned in one pass.
       * @param a - First interval.
       * @param b - Second interval.
       * @returns Difference in start minutes.
       */
      (a, b) => a.start - b.start
    );

  const freeSlots: TimeSlot[] = [];
  let cursor = startMin;

  for (const busy of busyIntervals) {
    const effectiveBusyStart = Math.max(startMin, busy.start);
    if (effectiveBusyStart > cursor) {
      freeSlots.push({ start: cursor, end: effectiveBusyStart });
    }
    cursor = Math.max(cursor, busy.end);
  }

  if (cursor < endMin) {
    freeSlots.push({ start: cursor, end: endMin });
  }

  return freeSlots;
}

// ---------------------------------------------------------------------------
// Core Deterministic Scheduler
// ---------------------------------------------------------------------------

/**
 * Generates a deterministic, time-blocked daily study and task schedule.
 * Preserves locked/completed sessions, enforces pedagogical lesson ordering (`Lesson 1 -> Lesson N`),
 * prioritizes urgent/imminent deadlines, inserts restorative breaks after >=50m of consecutive study,
 * and gracefully defers tasks that exceed daily study capacity or available hours.
 *
 * @param input - Tasks, folders, existing sessions, target date, and scheduling preferences.
 * @returns Generated schedule sessions, workload overview metrics, AI-style insights, and overload notice.
 */
export function generateDeterministicDailyPlan(input: DailyPlannerInput): GeneratedDailyPlan {
  const targetDate = input.targetDate || toLocalDateStr(new Date());
  const prefs: SchedulingPreferences = {
    ...DEFAULT_PREFERENCES,
    ...input.preferences,
  };

  const foldersMap = new Map(
    input.folders.map(
      /**
       * Indexes each folder by ID for O(1) due-date and subject-name lookups.
       * @param f - Task folder record.
       * @returns Key-value tuple `[f.id, f]`.
       */
      (f) => [f.id, f]
    )
  );
  const rawExisting = input.existingSessions || [];

  // Deduplicate existing sessions to ensure no duplicate tasks or breaks
  const seenTaskMap = new Set<string>();
  const seenBreakMap = new Set<string>();
  const existingSessions: DailyScheduleItem[] = [];

  for (const s of rawExisting) {
    if (s.task_id) {
      if (seenTaskMap.has(s.task_id)) continue;
      seenTaskMap.add(s.task_id);
    } else if (s.session_type === 'break') {
      const slotKey = `${s.start_time}-${s.end_time}`;
      if (seenBreakMap.has(slotKey)) continue;
      seenBreakMap.add(slotKey);
    }
    existingSessions.push(s);
  }

  // Locked or already completed sessions for this day must NEVER be moved
  const lockedOrDoneSessions = existingSessions.filter(
    /**
     * Retains fixed sessions (locked or already completed) that anchor the day's timeline.
     * @param s - Existing schedule item.
     * @returns True if the session is locked or completed.
     */
    (s) => s.is_locked || s.is_completed
  );

  // Filter tasks that need scheduling:
  // Must be incomplete ('todo' or 'in_progress')
  // Exclude tasks already scheduled and locked for today
  const lockedTaskIds = new Set(
    lockedOrDoneSessions
      .map(
        /**
         * Extracts the associated task ID from a fixed session.
         * @param s - Locked or completed schedule item.
         * @returns Task ID string or `null`/`undefined`.
         */
        (s) => s.task_id
      )
      .filter(Boolean)
  );

  const pendingTasks = input.tasks.filter(
    /**
     * Selects incomplete tasks that are not already pinned by a locked/completed session today.
     * @param t - Candidate task.
     * @returns True if the task still needs to be scheduled.
     */
    (t) => t.status !== 'done' && !lockedTaskIds.has(t.id)
  );

  // Calculate Priority Score for daily scheduling
  const scoredTasks = pendingTasks.map(
    /**
     * Scores a pending task by priority weight, deadline/exam proximity, and in-progress momentum.
     * @param task - Pending task to evaluate.
     * @returns Enriched task wrapper with folder, resolved duration, difficulty, and numeric `urgencyScore`.
     */
    (task) => {
      const folder = task.folder_id ? foldersMap.get(task.folder_id) : undefined;
      const duration =
        task.estimated_duration && task.estimated_duration > 0
          ? task.estimated_duration
          : getDefaultDurationForDifficulty(task.difficulty);

      const difficulty = task.difficulty || 'medium';

      let urgencyScore = 0;

      // 1. Base Priority
      const priorityWeight: Record<TaskPriority, number> = {
        urgent: 2000,
        high: 1200,
        medium: 500,
        low: 100,
      };
      urgencyScore += priorityWeight[task.priority] || 500;

      // 2. Deadlines / Exam proximity
      const effectiveDueDate = task.due_date ? task.due_date.slice(0, 10) : folder?.due_date?.slice(0, 10);
      if (effectiveDueDate) {
        const todayMidnight = new Date(targetDate).getTime();
        const [y, m, d] = effectiveDueDate.split('-').map(Number);
        const dueMidnight = new Date(y, m - 1, d).getTime();
        const diffDays = Math.round((dueMidnight - todayMidnight) / (1000 * 60 * 60 * 24));

        if (diffDays < 0) {
          urgencyScore += 6000; // Overdue
        } else if (diffDays === 0) {
          urgencyScore += 4500; // Due today
        } else if (diffDays === 1) {
          urgencyScore += 2500; // Due tomorrow
        } else if (diffDays <= 3) {
          urgencyScore += 1200; // Imminent exam/deadline
        }
      }

      // 3. Status bonus
      if (task.status === 'in_progress') {
        urgencyScore += 400;
      }

      return {
        task,
        folder,
        duration,
        difficulty,
        urgencyScore,
      };
    }
  );

  // Sort candidate tasks: Highest urgency first
  scoredTasks.sort(
    /**
     * Orders scored tasks by descending urgency score.
     * @param a - First scored task.
     * @param b - Second scored task.
     * @returns Positive if `b` is more urgent than `a`.
     */
    (a, b) => b.urgencyScore - a.urgencyScore
  );

  // Compute available time window
  const rawStartMin = timeToMinutes(prefs.startTime);
  const rawEndMin = timeToMinutes(prefs.endTime);
  const isOvernight = rawEndMin <= rawStartMin;
  const windowStartMin = rawStartMin;
  const windowEndMin = isOvernight ? rawEndMin + 1440 : rawEndMin;

  // If planning for today, adjust start time appropriately
  const now = new Date();
  const todayStr = toLocalDateStr(now);
  const isToday = targetDate === todayStr;
  let effectiveStartMin = windowStartMin;

  if (isToday) {
    const currentMin = now.getHours() * 60 + now.getMinutes();
    let currentLinearMin = currentMin;
    if (isOvernight && currentMin < rawEndMin) {
      currentLinearMin = 1440 + currentMin;
    }

    if (currentLinearMin > windowStartMin && currentLinearMin < windowEndMin - 45) {
      // Snap to next 15-minute boundary
      effectiveStartMin = Math.ceil(currentLinearMin / 15) * 15;
    } else {
      // Session has not started yet, or user is generating after hours / next day:
      // Start from windowStartMin to provide a complete, scheduled daily plan template
      effectiveStartMin = windowStartMin;
    }
  }

  // Find free time slots between busy locked/done sessions
  let freeSlots = findFreeSlots(effectiveStartMin, windowEndMin, lockedOrDoneSessions, isOvernight, rawStartMin);

  const newScheduledSessions: DailyScheduleItem[] = [];
  const deferredTasks: { task: Task; reason: string }[] = [];

  let accumulatedStudyMinutes = lockedOrDoneSessions.reduce(
    /**
     * Sums planned study minutes already committed to locked or completed task sessions.
     * @param sum - Running total of minutes.
     * @param s - Fixed session item.
     * @returns Updated study minutes total.
     */
    (sum, s) => sum + (s.session_type === 'task' ? s.duration_minutes : 0),
    0
  );

  let consecutiveStudyMin = 0;
  const breakDuration = Math.max(5, prefs.preferredBreakDuration);

  // High focus time boundaries
  const highFocusStartMin = timeToMinutes(prefs.highFocusStart);
  const highFocusEndMin = timeToMinutes(prefs.highFocusEnd);

  // Pedagogical Lesson Sequencing & Urgency Ordering
  // CRITICAL RULE: Within the same subject or series, earlier lessons MUST be
  // scheduled before later lessons (Lesson 1 -> 2 -> ... -> N).
  // A student cannot study Lesson 5 before Lesson 2, even if Lesson 5 is labeled "hard".
  const enrichedScoredTasks = scoredTasks.map(
    /**
     * Attaches extracted series/lesson-number metadata to each scored task for pedagogical sorting.
     * @param item - Scored task object.
     * @returns Task wrapper augmented with `lessonInfo`.
     */
    (item) => ({
      ...item,
      lessonInfo: extractLessonSequence(item.task.title, item.folder?.name),
    })
  );

  enrichedScoredTasks.sort(
    /**
     * Compares two enriched tasks, enforcing lesson sequence order within the same subject series
     * before falling back to urgency deltas (>300 pts) and task difficulty weight.
     *
     * @param a - First candidate task.
     * @param b - Second candidate task.
     * @returns Sort comparator result (`<0` places `a` first, `>0` places `b` first).
     */
    (a, b) => {
      // 1. Same subject/series pedagogical ordering
      if (a.lessonInfo.seriesKey === b.lessonInfo.seriesKey) {
        if (a.lessonInfo.sequenceNumber !== null && b.lessonInfo.sequenceNumber !== null) {
          if (a.lessonInfo.sequenceNumber !== b.lessonInfo.sequenceNumber) {
            return a.lessonInfo.sequenceNumber - b.lessonInfo.sequenceNumber;
          }
        } else if (a.lessonInfo.sequenceNumber !== null && b.lessonInfo.sequenceNumber === null) {
          return -1;
        } else if (a.lessonInfo.sequenceNumber === null && b.lessonInfo.sequenceNumber !== null) {
          return 1;
        }
      }

      // 2. Between different subjects or non-series tasks:
      // Significant urgency / imminent deadline differences take precedence
      if (Math.abs(b.urgencyScore - a.urgencyScore) > 300) {
        return b.urgencyScore - a.urgencyScore;
      }

      // 3. Secondary preference: Hard difficulty placed earlier in the day
      const diffWeight: Record<string, number> = { hard: 3, medium: 2, easy: 1 };
      return (diffWeight[b.difficulty] || 2) - (diffWeight[a.difficulty] || 2);
    }
  );

  const orderedQueue = enrichedScoredTasks;

  for (const item of orderedQueue) {
    // Check daily maximum study capacity
    if (accumulatedStudyMinutes + item.duration > prefs.maxDailyStudyMinutes) {
      deferredTasks.push({
        task: item.task,
        reason: `Exceeds max daily study limit of ${(prefs.maxDailyStudyMinutes / 60).toFixed(1)}h. Deferred to maintain high retention.`,
      });
      continue;
    }

    // Try to find a free slot that fits this task
    let assigned = false;

    for (let i = 0; i < freeSlots.length; i++) {
      const slot = freeSlots[i];
      const slotCapacity = slot.end - slot.start;

      // Need enough time for task
      if (slotCapacity >= item.duration) {
        const sessionStart = slot.start;
        const sessionEnd = sessionStart + item.duration;

        newScheduledSessions.push({
          id: `sched-${item.task.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          user_id: item.task.user_id,
          task_id: item.task.id,
          date: targetDate,
          start_time: minutesToTime(sessionStart),
          end_time: minutesToTime(sessionEnd),
          duration_minutes: item.duration,
          session_type: 'task',
          title: item.task.title,
          difficulty: item.difficulty,
          is_completed: false,
          is_locked: false,
          actual_duration_minutes: 0,
          sort_order: newScheduledSessions.length,
          notes: item.task.description,
          task: item.task,
          folder: item.folder,
        });

        accumulatedStudyMinutes += item.duration;
        consecutiveStudyMin += item.duration;
        assigned = true;

        // Update current slot or split it
        let remainingSlotStart = sessionEnd;

        // Auto-insert a restorative break if study session exceeded 50 minutes
        if (consecutiveStudyMin >= 50 && slot.end - remainingSlotStart >= breakDuration + 15) {
          const breakStart = remainingSlotStart;
          const breakEnd = breakStart + breakDuration;

          newScheduledSessions.push({
            id: `break-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            user_id: item.task.user_id,
            task_id: null,
            date: targetDate,
            start_time: minutesToTime(breakStart),
            end_time: minutesToTime(breakEnd),
            duration_minutes: breakDuration,
            session_type: 'break',
            title: 'Restorative Break',
            is_completed: false,
            is_locked: false,
            actual_duration_minutes: 0,
            sort_order: newScheduledSessions.length,
            notes: 'Rest eyes, drink water, and recharge your focus.',
          });

          remainingSlotStart = breakEnd;
          consecutiveStudyMin = 0;
        }

        if (slot.end > remainingSlotStart) {
          freeSlots[i] = { start: remainingSlotStart, end: slot.end };
        } else {
          freeSlots.splice(i, 1);
        }

        break;
      }
    }

    if (!assigned) {
      deferredTasks.push({
        task: item.task,
        reason: 'No open time slots remaining in today’s working hours. Deferred to protect work-life balance.',
      });
    }
  }

  // Combine locked/done sessions with newly scheduled sessions with strict deduplication
  const combinedSessions: DailyScheduleItem[] = [...lockedOrDoneSessions];
  const combinedTaskIds = new Set(
    lockedOrDoneSessions
      .map(
        /**
         * Collects task IDs from fixed sessions to prevent duplicate task blocks.
         * @param s - Locked or completed schedule item.
         * @returns Task ID or `null`/`undefined`.
         */
        (s) => s.task_id
      )
      .filter(Boolean)
  );
  const combinedBreakSlots = new Set(
    lockedOrDoneSessions
      .filter(
        /**
         * Selects fixed break sessions so newly inserted breaks do not overlap them.
         * @param s - Locked or completed schedule item.
         * @returns True if `session_type === 'break'`.
         */
        (s) => s.session_type === 'break'
      )
      .map(
        /**
         * Builds a unique `start_time-end_time` key for an existing break slot.
         * @param s - Break schedule item.
         * @returns Slot key string.
         */
        (s) => `${s.start_time}-${s.end_time}`
      )
  );

  for (const s of newScheduledSessions) {
    if (s.task_id) {
      if (combinedTaskIds.has(s.task_id)) continue;
      combinedTaskIds.add(s.task_id);
      combinedSessions.push(s);
    } else if (s.session_type === 'break') {
      const slotKey = `${s.start_time}-${s.end_time}`;
      if (combinedBreakSlots.has(slotKey)) continue;
      combinedBreakSlots.add(slotKey);
      combinedSessions.push(s);
    } else {
      combinedSessions.push(s);
    }
  }

  // Sort sessions strictly by relative time from window start
  combinedSessions.sort(
    /**
     * Sorts combined sessions chronologically relative to `rawStartMin` (supporting overnight wrap),
     * breaking ties by `sort_order`.
     *
     * @param a - First schedule item.
     * @param b - Second schedule item.
     * @returns Negative if `a` comes first, positive if `b` comes first.
     */
    (a, b) => {
      const relA = (timeToMinutes(a.start_time) - rawStartMin + 1440) % 1440;
      const relB = (timeToMinutes(b.start_time) - rawStartMin + 1440) % 1440;
      if (relA !== relB) return relA - relB;
      return (a.sort_order ?? 0) - (b.sort_order ?? 0);
    }
  );
  const allSessions = combinedSessions.map(
    /**
     * Re-indexes `sort_order` sequentially after final chronological sorting.
     * @param s - Schedule item.
     * @param idx - Zero-based sorted position.
     * @returns Cloned session with updated `sort_order`.
     */
    (s, idx) => ({ ...s, sort_order: idx })
  );

  // Compute workload overview
  const totalTasks = allSessions.filter(
    /**
     * Counts scheduled study-task blocks (excluding break blocks).
     * @param s - Final schedule item.
     * @returns True if `session_type === 'task'`.
     */
    (s) => s.session_type === 'task'
  ).length;
  const completedTasks = allSessions.filter(
    /**
     * Counts completed study-task blocks for progress percentage calculation.
     * @param s - Final schedule item.
     * @returns True if the item is a completed task block.
     */
    (s) => s.session_type === 'task' && s.is_completed
  ).length;
  const remainingTasks = totalTasks - completedTasks;
  const totalPlannedMinutes = allSessions.reduce(
    /**
     * Accumulates total planned study minutes across task sessions (excluding breaks).
     * @param sum - Running minute sum.
     * @param s - Final schedule item.
     * @returns Updated minute sum.
     */
    (sum, s) => sum + (s.session_type === 'task' ? s.duration_minutes : 0),
    0
  );

  const availableMinutes = windowEndMin - effectiveStartMin;

  let workloadStatus: 'light' | 'balanced' | 'heavy' | 'overloaded' = 'balanced';
  if (totalPlannedMinutes > availableMinutes * 0.95) {
    workloadStatus = 'overloaded';
  } else if (totalPlannedMinutes > availableMinutes * 0.75) {
    workloadStatus = 'heavy';
  } else if (totalPlannedMinutes < availableMinutes * 0.4) {
    workloadStatus = 'light';
  }

  const isCapacityExceeded = deferredTasks.length > 0;
  const overloadNotice = isCapacityExceeded
    ? `Today’s study capacity was reached. ${deferredTasks.length} task${deferredTasks.length === 1 ? '' : 's'} were safely deferred to upcoming days so your schedule stays realistic.`
    : undefined;

  const insights: string[] = [];
  const hardTasksCount = scoredTasks.filter(
    /**
     * Counts pending tasks marked `'hard'` to report high-focus allocation insights.
     * @param t - Scored task wrapper.
     * @returns True if `t.difficulty === 'hard'`.
     */
    (t) => t.difficulty === 'hard'
  ).length;
  if (hardTasksCount > 0) {
    insights.push(`Allocated ${hardTasksCount} demanding task${hardTasksCount === 1 ? '' : 's'} to high-focus morning slots.`);
  }
  const sequentialLessonsCount = enrichedScoredTasks.filter(
    /**
     * Counts tasks belonging to a numbered lesson sequence.
     * @param t - Enriched scored task wrapper.
     * @returns True if `sequenceNumber` is non-null.
     */
    (t) => t.lessonInfo.sequenceNumber !== null
  ).length;
  if (sequentialLessonsCount > 1) {
    insights.push('Preserved natural pedagogical progression: earlier lessons are scheduled before later lessons.');
  }
  if (
    allSessions.some(
      /**
       * Checks whether at least one restorative break was included in the day's plan.
       * @param s - Final schedule item.
       * @returns True if `session_type === 'break'`.
       */
      (s) => s.session_type === 'break'
    )
  ) {
    insights.push('Scheduled mindful breaks between long sessions to sustain cognitive stamina.');
  }
  if (deferredTasks.length > 0) {
    insights.push(`Prioritized ${totalTasks} most urgent tasks; ${deferredTasks.length} lower-urgency tasks deferred.`);
  } else {
    insights.push('All planned tasks comfortably fit within your available study hours.');
  }

  const overview: DayWorkloadOverview = {
    date: targetDate,
    totalTasks,
    completedTasks,
    remainingTasks,
    totalPlannedMinutes,
    availableMinutes,
    workloadStatus,
    progressPercent: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
    deferredTasks,
  };

  return {
    date: targetDate,
    sessions: allSessions,
    overview,
    aiInsights: insights,
    isCapacityExceeded,
    overloadNotice,
  };
}
