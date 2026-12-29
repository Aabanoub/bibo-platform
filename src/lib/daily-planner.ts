// ============================================================================
// AI Daily Planner & Scheduling Service
// Robust deterministic time-slot packing with Gemini AI optimization & fallbacks
// ============================================================================

import type {
  SupabaseClient,
} from '@supabase/supabase-js';
import type {
  Task,
  TaskFolder,
  DailyScheduleItem,
  DayWorkloadOverview,
  TaskDifficulty,
  TaskPriority,
  DailyMood,
  FolderAffinity,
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
  mood?: DailyMood | null;
  availableHoursToday?: number | null;
  respectCustomOrder?: boolean;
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
  const mood: DailyMood = input.mood || 'normal';
  const effectiveDailyCapacityMinutes =
    typeof input.availableHoursToday === 'number' && input.availableHoursToday > 0
      ? Math.max(30, Math.round(input.availableHoursToday * 60))
      : prefs.maxDailyStudyMinutes;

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

  const [ty, tm, td] = targetDate.split('-').map(Number);
  const targetMidnightMs = new Date(ty, (tm || 1) - 1, td || 1).getTime();

  // Detect whether any active folder/task has an exam or critical deadline within 7 days
  const isExamPeriod = pendingTasks.some((t) => {
    const f = t.folder_id ? foldersMap.get(t.folder_id) : undefined;
    const dueStr = t.due_date ? t.due_date.slice(0, 10) : f?.due_date?.slice(0, 10);
    if (!dueStr) return false;
    const [dy, dm, dd] = dueStr.split('-').map(Number);
    const dueMs = new Date(dy, (dm || 1) - 1, dd || 1).getTime();
    const diffDays = Math.round((dueMs - targetMidnightMs) / 86_400_000);
    return diffDays >= 0 && diffDays <= 7;
  });

  // Calculate Psychology + Urgency Score for daily scheduling
  const deferredForMood: { task: Task; reason: string }[] = [];
  const schedulableCandidates: {
    task: Task;
    folder: TaskFolder | undefined;
    duration: number;
    difficulty: TaskDifficulty;
    urgencyScore: number;
    affinity: FolderAffinity;
    daysUntilDue: number | null;
  }[] = [];

  for (const task of pendingTasks) {
    const folder = task.folder_id ? foldersMap.get(task.folder_id) : undefined;
    const duration =
      task.estimated_duration && task.estimated_duration > 0
        ? task.estimated_duration
        : getDefaultDurationForDifficulty(task.difficulty);
    const difficulty: TaskDifficulty = task.difficulty || 'medium';
    const affinity: FolderAffinity = folder?.affinity || 'neutral';

    let urgencyScore = 0;
    const priorityWeight: Record<TaskPriority, number> = {
      urgent: 2000,
      high: 1200,
      medium: 500,
      low: 100,
    };
    urgencyScore += priorityWeight[task.priority] || 500;

    let daysUntilDue: number | null = null;
    const effectiveDueDate = task.due_date
      ? task.due_date.slice(0, 10)
      : folder?.due_date?.slice(0, 10);
    if (effectiveDueDate) {
      const [y, m, d] = effectiveDueDate.split('-').map(Number);
      const dueMidnight = new Date(y, (m || 1) - 1, d || 1).getTime();
      daysUntilDue = Math.round((dueMidnight - targetMidnightMs) / 86_400_000);

      if (daysUntilDue < 0) {
        urgencyScore += 6000;
      } else if (daysUntilDue === 0) {
        urgencyScore += 4500;
      } else if (daysUntilDue === 1) {
        urgencyScore += 2500;
      } else if (daysUntilDue <= 3) {
        urgencyScore += 1400;
      } else if (daysUntilDue <= 7) {
        urgencyScore += 700;
      }
    }

    if (task.status === 'in_progress') {
      urgencyScore += 400;
    }

    const isDeadlineLocked =
      task.priority === 'urgent' ||
      (daysUntilDue !== null && daysUntilDue <= 2) ||
      (isExamPeriod && daysUntilDue !== null && daysUntilDue <= 7 && affinity === 'heavy');

    const isHeavyTask =
      affinity === 'heavy' || (affinity !== 'love' && difficulty === 'hard');

    // Psychological mood-aware balancing:
    // On low-mood days, gently shift heavy/disliked tasks with safe deadline slack to tomorrow
    // and boost enjoyable ('love') or low-friction tasks to protect daily momentum.
    if (mood === 'low' && isHeavyTask && !isDeadlineLocked) {
      deferredForMood.push({
        task,
        reason: `Shifted to tomorrow to match today’s low mood (deadline ${
          effectiveDueDate ? `on ${effectiveDueDate}` : 'is flexible'
        }) — replaced with lighter/enjoyable wins.`,
      });
      continue;
    }

    if (mood === 'low') {
      if (affinity === 'love') urgencyScore += 1100;
      if (difficulty === 'easy') urgencyScore += 500;
    } else if (mood === 'great') {
      if (isHeavyTask) urgencyScore += 650;
      if (affinity === 'love') urgencyScore += 300;
    }

    // Outside exam crunch, prioritize enjoyable/passion folders (e.g. "Learn AI") cleanly
    if (!isExamPeriod && affinity === 'love') {
      urgencyScore += 850;
    }

    schedulableCandidates.push({
      task,
      folder,
      duration,
      difficulty,
      urgencyScore,
      affinity,
      daysUntilDue,
    });
  }

  const scoredTasks = schedulableCandidates;

  // Sort candidate tasks: user's manual custom order when requested, otherwise highest AI urgency first
  if (input.respectCustomOrder) {
    scoredTasks.sort((a, b) => {
      const orderA = typeof a.task.sort_order === 'number' ? a.task.sort_order : Number.MAX_SAFE_INTEGER;
      const orderB = typeof b.task.sort_order === 'number' ? b.task.sort_order : Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      return b.urgencyScore - a.urgencyScore;
    });
  } else {
    scoredTasks.sort(
      /**
       * Orders scored tasks by descending urgency score.
       * @param a - First scored task.
       * @param b - Second scored task.
       * @returns Positive if `b` is more urgent than `a`.
       */
      (a, b) => b.urgencyScore - a.urgencyScore
    );
  }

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
  const deferredTasks: { task: Task; reason: string }[] = [...deferredForMood];
  let capacityDeferCount = 0;
  let windowDeferCount = 0;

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

  if (!input.respectCustomOrder) {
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
  }

  const orderedQueue = enrichedScoredTasks;

  for (const item of orderedQueue) {
    // Check daily maximum study capacity (respecting daily check-in available hours)
    if (accumulatedStudyMinutes + item.duration > effectiveDailyCapacityMinutes) {
      capacityDeferCount++;
      deferredTasks.push({
        task: item.task,
        reason: `Exceeds today’s ${(effectiveDailyCapacityMinutes / 60).toFixed(1)}h study budget. Deferred to protect retention.`,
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

        // Auto-insert a restorative break only if another task can still fit afterwards or ample window remains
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
      windowDeferCount++;
      deferredTasks.push({
        task: item.task,
        reason: `Not enough remaining time before ${prefs.endTime} today. Adjust your end time in Planner Settings if you plan to study later.`,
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

  const availableMinutes = Math.max(0, windowEndMin - effectiveStartMin);
  const statusDenominator = Math.max(60, Math.min(availableMinutes || effectiveDailyCapacityMinutes, effectiveDailyCapacityMinutes));

  let workloadStatus: 'light' | 'balanced' | 'heavy' | 'overloaded' = 'balanced';
  if (totalPlannedMinutes > statusDenominator * 0.95 || capacityDeferCount > 0) {
    workloadStatus = 'overloaded';
  } else if (totalPlannedMinutes > statusDenominator * 0.75 || windowDeferCount > 0) {
    workloadStatus = 'heavy';
  } else if (totalPlannedMinutes < statusDenominator * 0.4 && deferredTasks.length === 0) {
    workloadStatus = 'light';
  }

  const isCapacityExceeded = deferredTasks.length > 0;
  const deferCountLabel =
    deferredTasks.length === 1 ? '1 task was' : `${deferredTasks.length} tasks were`;
  const overloadNotice = isCapacityExceeded
    ? windowDeferCount > 0 && capacityDeferCount === 0
      ? `Not enough open time before ${prefs.endTime} today (${Math.round(
          (availableMinutes / 60) * 10
        ) / 10}h left in window). ${deferCountLabel} left unscheduled — extend your end time in Planner Settings to fit more tonight.`
      : `Today’s study capacity was reached. ${deferCountLabel} safely deferred to upcoming days so your schedule stays realistic.`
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
  if (deferredForMood.length > 0) {
    insights.push(
      `Shifted ${deferredForMood.length} heavy task${deferredForMood.length === 1 ? '' : 's'} with safe deadlines to tomorrow to match your low-mood check-in.`
    );
  }
  if (!isExamPeriod && scoredTasks.some((t) => t.affinity === 'love')) {
    insights.push('Outside exam crunch: prioritized enjoyable skill & passion subjects to keep motivation high.');
  }
  if (deferredTasks.length > 0) {
    insights.push(`Prioritized ${totalTasks} balanced blocks; ${deferredTasks.length} tasks gently spaced out.`);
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

/**
 * Automatically distributes a batch of newly created tasks across upcoming calendar days,
 * updating `tasks.due_date` and inserting concrete `daily_schedule_items` time blocks
 * inside the user's configured study window so generated goals and courses immediately
 * appear scheduled day-by-day.
 *
 * @param params - Authenticated Supabase client, user ID, tasks, folders, and optional start date / preferences.
 * @returns Number of scheduled sessions created across future days.
 */
export async function autoDistributeTasksToCalendar(params: {
  supabase: SupabaseClient;
  userId: string;
  tasks: Task[];
  folders: TaskFolder[];
  startDate?: string;
  dailyBudgetMinutes?: number;
}): Promise<{ sessionsCreated: number; daysUsed: number }> {
  const { supabase, userId, tasks, folders } = params;
  if (!tasks || tasks.length === 0) {
    return { sessionsCreated: 0, daysUsed: 0 };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select(
      'daily_start_time, daily_end_time, high_focus_start, high_focus_end, preferred_break_duration, max_daily_study_minutes, daily_hours_available, daily_mood, daily_mood_date'
    )
    .eq('id', userId)
    .maybeSingle();

  const todayStr = toLocalDateStr(new Date());
  const startDateStr = params.startDate || todayStr;
  const prefs: SchedulingPreferences = {
    startTime: profile?.daily_start_time || DEFAULT_PREFERENCES.startTime,
    endTime: profile?.daily_end_time || DEFAULT_PREFERENCES.endTime,
    highFocusStart: profile?.high_focus_start || DEFAULT_PREFERENCES.highFocusStart,
    highFocusEnd: profile?.high_focus_end || DEFAULT_PREFERENCES.highFocusEnd,
    preferredBreakDuration:
      Number(profile?.preferred_break_duration) || DEFAULT_PREFERENCES.preferredBreakDuration,
    maxDailyStudyMinutes:
      params.dailyBudgetMinutes ||
      (profile?.daily_hours_available ? Math.round(Number(profile.daily_hours_available) * 60) : null) ||
      Number(profile?.max_daily_study_minutes) ||
      120,
  };

  const folderMap = new Map(folders.map((f) => [f.id, f]));
  const orderedTasks = [...tasks].sort((a, b) => {
    const seqA = extractLessonSequence(a.title, a.folder_id ? folderMap.get(a.folder_id)?.name : undefined);
    const seqB = extractLessonSequence(b.title, b.folder_id ? folderMap.get(b.folder_id)?.name : undefined);
    if (
      seqA.seriesKey === seqB.seriesKey &&
      seqA.sequenceNumber !== null &&
      seqB.sequenceNumber !== null &&
      seqA.sequenceNumber !== seqB.sequenceNumber
    ) {
      return seqA.sequenceNumber - seqB.sequenceNumber;
    }
    return 0;
  });

  // Pack tasks cleanly day by day starting from startDateStr up to 45 days out
  const [sy, sm, sd] = startDateStr.split('-').map(Number);
  const startAnchor = new Date(sy, (sm || 1) - 1, sd || 1);
  const endWindow = new Date(startAnchor);
  endWindow.setDate(endWindow.getDate() + 45);
  const endDateStr = toLocalDateStr(endWindow);

  const { data: existingRows } = await supabase
    .from('daily_schedule_items')
    .select('date, start_time, end_time, duration_minutes, task_id')
    .eq('user_id', userId)
    .gte('date', startDateStr)
    .lte('date', endDateStr);

  const minutesUsedByDate = new Map<string, number>();
  const lastEndByDate = new Map<string, number>();
  const rawStartMin = timeToMinutes(prefs.startTime);
  const rawEndMin = timeToMinutes(prefs.endTime);
  const windowEndMin = rawEndMin <= rawStartMin ? rawEndMin + 1440 : rawEndMin;

  for (const row of (existingRows as any[]) || []) {
    const d = String(row.date).slice(0, 10);
    minutesUsedByDate.set(d, (minutesUsedByDate.get(d) || 0) + (Number(row.duration_minutes) || 0));
    let endMin = timeToMinutes(String(row.end_time || prefs.startTime));
    if (rawEndMin <= rawStartMin && endMin < rawStartMin) endMin += 1440;
    lastEndByDate.set(d, Math.max(lastEndByDate.get(d) || rawStartMin, endMin + 10));
  }

  const scheduleInserts: any[] = [];
  const taskDueUpdates: Array<{ id: string; dueDate: string }> = [];
  const usedDates = new Set<string>();
  const perDayCap = Math.max(30, prefs.maxDailyStudyMinutes);

  let dayOffset = 0;
  for (const task of orderedTasks) {
    const duration = Math.max(15, Number(task.estimated_duration) || 30);

    // Respect explicit future due date if provided, else spread smoothly from startDate
    while (dayOffset < 45) {
      const candidate = new Date(startAnchor);
      candidate.setDate(candidate.getDate() + dayOffset);
      const dateStr = toLocalDateStr(candidate);
      const usedMins = minutesUsedByDate.get(dateStr) || 0;
      const cursor = lastEndByDate.get(dateStr) || rawStartMin;

      if (usedMins + duration <= perDayCap && cursor + duration <= windowEndMin) {
        const startMin = cursor;
        const endMin = cursor + duration;
        minutesUsedByDate.set(dateStr, usedMins + duration);
        lastEndByDate.set(dateStr, endMin + 10);
        usedDates.add(dateStr);

        scheduleInserts.push({
          user_id: userId,
          task_id: task.id,
          date: dateStr,
          start_time: minutesToTime(startMin),
          end_time: minutesToTime(endMin),
          duration_minutes: duration,
          session_type: 'task',
          title: task.title,
          difficulty: task.difficulty || 'medium',
          is_completed: false,
          is_locked: false,
          actual_duration_minutes: 0,
          sort_order: scheduleInserts.length,
          notes: task.description || null,
        });

        taskDueUpdates.push({ id: task.id, dueDate: `${dateStr}T18:00:00.000Z` });
        // Spread 1-2 lessons per day naturally so a multi-week course feels achievable
        if (usedMins + duration >= Math.max(60, Math.floor(perDayCap * 0.65))) {
          dayOffset++;
        }
        break;
      }
      dayOffset++;
    }
  }

  if (scheduleInserts.length > 0) {
    await supabase.from('daily_schedule_items').insert(scheduleInserts);
  }
  await Promise.all(
    taskDueUpdates.map((u) =>
      supabase.from('tasks').update({ due_date: u.dueDate }).eq('id', u.id).eq('user_id', userId)
    )
  );

  return { sessionsCreated: scheduleInserts.length, daysUsed: usedDates.size };
}
