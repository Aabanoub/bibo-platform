import type { DailyScheduleItem, Task, TaskFolder } from '@/types';
import { parseLocalDate, toLocalDateStr } from '@/lib/date-utils';
import { isExamFolder, getExamDaysLeft } from '@/lib/exam-survival';
import {
  getDefaultDurationForDifficulty,
  minutesToTime,
  timeToMinutes,
} from '@/lib/daily-planner';

export type MorningTabKey = 'tomorrow' | 'soon' | 'later';

export interface UpcomingDayOption {
  dateStr: string; // YYYY-MM-DD
  weekdayShort: string; // e.g. "Today", "Thu"
  dayNum: string; // e.g. "31"
  monthShort: string; // e.g. "Dec"
  isToday: boolean;
}

export interface MorningTaskCandidate {
  task: Task;
  folderName: string | null;
  tab: MorningTabKey;
  daysLeft: number | null;
  durationMin: number;
  isOverdue: boolean;
  overdueFromLabel: string | null; // e.g. "from Dec 28"
  isExamTomorrow: boolean;
  examFolderName: string | null;
  scheduledOnDate: string | null; // e.g. "2026-12-30"
  scheduledOnLabel: string | null; // e.g. "Planned Dec 30"
  isScheduledOnTargetDay: boolean;
}

export interface MorningSetupBuckets {
  tomorrow: MorningTaskCandidate[];
  soon: MorningTaskCandidate[];
  later: MorningTaskCandidate[];
  examTomorrowIds: string[];
  examTomorrowTotalMin: number;
  examTomorrowNames: string[];
  alreadyOnTargetIds: string[];
}

export interface CurriculumBalance {
  totalRemainingMin: number;
  scheduledAcrossDaysMin: number;
  unscheduledMin: number;
  remainingTaskCount: number;
  scheduledTaskCount: number;
  unscheduledTaskCount: number;
}

function formatShortMonthDay(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  if (Number.isNaN(dt.getTime())) return dateStr.slice(0, 10);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getCalendarDaysDiff(targetDateStr: string, referenceDate: Date): number {
  const refMidnight = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  ).getTime();
  const dt = parseLocalDate(targetDateStr);
  const dueMidnight = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  return Math.round((dueMidnight - refMidnight) / 86_400_000);
}

/** Returns a rolling list of `count` consecutive local days starting at `baseDateStr`. */
export function getUpcomingDays(baseDateStr: string, count = 7): UpcomingDayOption[] {
  const base = parseLocalDate(baseDateStr);
  const out: UpcomingDayOption[] = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
    const dateStr = toLocalDateStr(dt);
    out.push({
      dateStr,
      weekdayShort:
        i === 0 ? 'Today' : dt.toLocaleDateString('en-US', { weekday: 'short' }),
      dayNum: String(dt.getDate()),
      monthShort: dt.toLocaleDateString('en-US', { month: 'short' }),
      isToday: i === 0,
    });
  }
  return out;
}

/** Adds `days` calendar days to a `YYYY-MM-DD` string safely in local time. */
export function addCalendarDays(dateStr: string, days: number): string {
  const dt = parseLocalDate(dateStr);
  const next = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + days);
  return toLocalDateStr(next);
}

/**
 * Returns a smart start time (`HH:MM`):
 * - For **today**: if current time is already past `defaultStart`, rounds UP to next 15m slot.
 * - For **future days**: keeps `defaultStart` cleanly so users plan e.g. Dec 31 starting at 09:00.
 */
export function getSmartStartTime(
  defaultStart = '09:00',
  now: Date = new Date(),
  targetDateStr?: string
): string {
  const todayStr = toLocalDateStr(now);
  if (targetDateStr && targetDateStr !== todayStr) {
    return minutesToTime(timeToMinutes(defaultStart));
  }
  const defaultMin = timeToMinutes(defaultStart);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  if (nowMin <= defaultMin) {
    return minutesToTime(defaultMin);
  }
  const roundedUp = Math.ceil(nowMin / 15) * 15;
  return minutesToTime(Math.min(roundedUp, 23 * 60 + 30));
}

export function getWindowMinutes(startTime: string, endTime: string): number {
  const s = timeToMinutes(startTime);
  const e = timeToMinutes(endTime);
  return Math.max(0, e - s);
}

/**
 * Maps each task ID to the earliest active date (`>= fromDateStr`) it is already
 * scheduled on, preventing accidental double-booking across multi-day plans.
 */
export function buildScheduledTaskDateMap(
  allScheduleItems: DailyScheduleItem[],
  fromDateStr: string
): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of allScheduleItems) {
    if (!item.task_id || !item.date || item.date < fromDateStr || item.session_type === 'break') {
      continue;
    }
    const existing = map.get(item.task_id);
    if (!existing || item.date < existing) {
      map.set(item.task_id, item.date);
    }
  }
  return map;
}

/** Calculates total planned study minutes per date (excluding breaks). */
export function buildDailyPlannedMinutesMap(
  allScheduleItems: DailyScheduleItem[]
): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of allScheduleItems) {
    if (!item.date || item.session_type === 'break') continue;
    map.set(item.date, (map.get(item.date) || 0) + (item.duration_minutes || 0));
  }
  return map;
}

/** Computes remaining curriculum workload vs. what is already scheduled across today & future days. */
export function computeCurriculumBalance(params: {
  tasks: Task[];
  allScheduleItems: DailyScheduleItem[];
  todayDateStr: string;
}): CurriculumBalance {
  const scheduledMap = buildScheduledTaskDateMap(params.allScheduleItems, params.todayDateStr);
  let totalRemainingMin = 0;
  let scheduledAcrossDaysMin = 0;
  let remainingTaskCount = 0;
  let scheduledTaskCount = 0;

  for (const task of params.tasks) {
    if (task.status === 'done') continue;
    const dur = Math.max(
      5,
      task.estimated_duration || getDefaultDurationForDifficulty(task.difficulty)
    );
    totalRemainingMin += dur;
    remainingTaskCount += 1;
    if (scheduledMap.has(task.id)) {
      scheduledAcrossDaysMin += dur;
      scheduledTaskCount += 1;
    }
  }

  return {
    totalRemainingMin,
    scheduledAcrossDaysMin,
    unscheduledMin: Math.max(0, totalRemainingMin - scheduledAcrossDaysMin),
    remainingTaskCount,
    scheduledTaskCount,
    unscheduledTaskCount: Math.max(0, remainingTaskCount - scheduledTaskCount),
  };
}

/**
 * Classifies all unfinished tasks into the 3 Morning Setup tabs relative to
 * `targetDateStr` (so planning Dec 31 highlights Jan 1 exams as "Exam Next Day"!).
 */
export function classifyTasksForMorningSetup(params: {
  tasks: Task[];
  folders: TaskFolder[];
  now?: Date;
  targetDateStr?: string;
  scheduledTaskDates?: Map<string, string>;
}): MorningSetupBuckets {
  const now = params.now ?? new Date();
  const targetRefDate = params.targetDateStr ? parseLocalDate(params.targetDateStr) : now;
  const targetKey = params.targetDateStr || toLocalDateStr(now);
  const scheduledDates = params.scheduledTaskDates || new Map<string, string>();
  const folderMap = new Map(params.folders.map((f) => [f.id, f]));

  const examTomorrowFolderIds = new Set<string>();
  const examTomorrowNameSet = new Set<string>();
  for (const folder of params.folders) {
    if (!isExamFolder(folder) || !folder.due_date) continue;
    const days = getExamDaysLeft(folder.due_date, targetRefDate);
    if (days === 1) {
      examTomorrowFolderIds.add(folder.id);
      examTomorrowNameSet.add(folder.name);
    }
  }

  const tomorrow: MorningTaskCandidate[] = [];
  const soon: MorningTaskCandidate[] = [];
  const later: MorningTaskCandidate[] = [];
  const examTomorrowIds: string[] = [];
  const alreadyOnTargetIds: string[] = [];
  let examTomorrowTotalMin = 0;

  for (const task of params.tasks) {
    if (task.status === 'done') continue;
    const folder = task.folder_id ? folderMap.get(task.folder_id) : undefined;
    const isExamTomorrow = Boolean(folder && examTomorrowFolderIds.has(folder.id));

    const effectiveDate = task.due_date || folder?.due_date || null;
    const daysLeft = effectiveDate ? getCalendarDaysDiff(effectiveDate, targetRefDate) : null;
    const durationMin = Math.max(
      5,
      task.estimated_duration || getDefaultDurationForDifficulty(task.difficulty)
    );

    const isOverdue = daysLeft !== null && daysLeft < 0;
    const overdueFromLabel =
      isOverdue && effectiveDate ? `from ${formatShortMonthDay(effectiveDate)}` : null;

    const scheduledOnDate = scheduledDates.get(task.id) || null;
    const isScheduledOnTargetDay = scheduledOnDate === targetKey;
    const scheduledOnLabel =
      scheduledOnDate && !isScheduledOnTargetDay
        ? `Planned ${formatShortMonthDay(scheduledOnDate)}`
        : null;

    if (isScheduledOnTargetDay) {
      alreadyOnTargetIds.push(task.id);
    }

    let tab: MorningTabKey;
    if (isExamTomorrow || (daysLeft !== null && daysLeft <= 1)) {
      tab = 'tomorrow';
    } else if (daysLeft !== null && daysLeft <= 3) {
      tab = 'soon';
    } else {
      tab = 'later';
    }

    const candidate: MorningTaskCandidate = {
      task,
      folderName: folder?.name || null,
      tab,
      daysLeft,
      durationMin,
      isOverdue,
      overdueFromLabel,
      isExamTomorrow,
      examFolderName: isExamTomorrow ? folder?.name || null : null,
      scheduledOnDate,
      scheduledOnLabel,
      isScheduledOnTargetDay,
    };

    if (isExamTomorrow) {
      examTomorrowIds.push(task.id);
      examTomorrowTotalMin += durationMin;
    }

    if (tab === 'tomorrow') tomorrow.push(candidate);
    else if (tab === 'soon') soon.push(candidate);
    else later.push(candidate);
  }

  // Sort: unscheduled first -> Exam Tomorrow -> Overdue -> nearest due date -> priority
  const priorityRank: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
  const sorter = (a: MorningTaskCandidate, b: MorningTaskCandidate) => {
    const aOther = Boolean(a.scheduledOnLabel);
    const bOther = Boolean(b.scheduledOnLabel);
    if (aOther !== bOther) return aOther ? 1 : -1;
    if (a.isExamTomorrow !== b.isExamTomorrow) return a.isExamTomorrow ? -1 : 1;
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    if ((a.daysLeft ?? 999) !== (b.daysLeft ?? 999)) return (a.daysLeft ?? 999) - (b.daysLeft ?? 999);
    return (priorityRank[a.task.priority] ?? 2) - (priorityRank[b.task.priority] ?? 2);
  };

  tomorrow.sort(sorter);
  soon.sort(sorter);
  later.sort(sorter);

  return {
    tomorrow,
    soon,
    later,
    examTomorrowIds,
    examTomorrowTotalMin,
    examTomorrowNames: Array.from(examTomorrowNameSet),
    alreadyOnTargetIds,
  };
}

/** Builds clean ordered `DailyScheduleItem[]` for the selected `date`. */
export function buildMorningScheduleItems(params: {
  userId: string;
  date: string;
  startTime: string;
  breakMinutes: number;
  selectedCandidates: MorningTaskCandidate[];
}): DailyScheduleItem[] {
  const { userId, date, startTime, breakMinutes, selectedCandidates } = params;
  const nowIso = new Date().toISOString();
  let cursor = timeToMinutes(startTime);
  const items: DailyScheduleItem[] = [];
  let sortOrder = 0;

  selectedCandidates.forEach((cand, idx) => {
    const startMin = cursor;
    const endMin = startMin + cand.durationMin;
    items.push({
      id: crypto.randomUUID(),
      user_id: userId,
      task_id: cand.task.id,
      date,
      start_time: minutesToTime(startMin),
      end_time: minutesToTime(endMin),
      duration_minutes: cand.durationMin,
      session_type: cand.isExamTomorrow ? 'review' : 'task',
      title: cand.task.title,
      difficulty: cand.task.difficulty || 'medium',
      is_completed: false,
      is_locked: false,
      actual_duration_minutes: 0,
      sort_order: sortOrder++,
      created_at: nowIso,
      updated_at: nowIso,
    });
    cursor = endMin;

    if (breakMinutes > 0 && idx < selectedCandidates.length - 1) {
      const bStart = cursor;
      const bEnd = bStart + breakMinutes;
      items.push({
        id: crypto.randomUUID(),
        user_id: userId,
        task_id: null,
        date,
        start_time: minutesToTime(bStart),
        end_time: minutesToTime(bEnd),
        duration_minutes: breakMinutes,
        session_type: 'break',
        title: `Break (${breakMinutes}m)`,
        difficulty: 'easy',
        is_completed: false,
        is_locked: false,
        actual_duration_minutes: 0,
        sort_order: sortOrder++,
        created_at: nowIso,
        updated_at: nowIso,
      });
      cursor = bEnd;
    }
  });

  return items;
}
