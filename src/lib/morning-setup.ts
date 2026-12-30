import type { DailyScheduleItem, Task, TaskFolder } from '@/types';
import { parseLocalDate } from '@/lib/date-utils';
import { isExamFolder, getExamDaysLeft } from '@/lib/exam-survival';
import {
  getDefaultDurationForDifficulty,
  minutesToTime,
  timeToMinutes,
} from '@/lib/daily-planner';

export type MorningTabKey = 'tomorrow' | 'soon' | 'later';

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
}

export interface MorningSetupBuckets {
  tomorrow: MorningTaskCandidate[];
  soon: MorningTaskCandidate[];
  later: MorningTaskCandidate[];
  examTomorrowIds: string[];
  examTomorrowTotalMin: number;
  examTomorrowNames: string[];
}

function formatShortMonthDay(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  if (Number.isNaN(dt.getTime())) return dateStr.slice(0, 10);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getCalendarDaysLeft(dateStr: string, now: Date): number {
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dt = parseLocalDate(dateStr);
  const dueMidnight = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  return Math.round((dueMidnight - todayMidnight) / 86_400_000);
}

/**
 * Returns a smart start time (`HH:MM`): if the current local time is already
 * past `defaultStart`, rounds UP to the next 15-minute slot so users never
 * schedule tasks in the past.
 */
export function getSmartStartTime(defaultStart = '09:00', now: Date = new Date()): string {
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
 * Classifies all unfinished tasks into the 3 exact Morning Setup tabs:
 *  - Tab A (`tomorrow`): overdue (labeled `from [date]`), due today, due tomorrow, OR inside an exam folder due tomorrow
 *  - Tab B (`soon`): due in 2–3 days
 *  - Tab C (`later`): due after > 3 days or undated
 */
export function classifyTasksForMorningSetup(params: {
  tasks: Task[];
  folders: TaskFolder[];
  now?: Date;
}): MorningSetupBuckets {
  const now = params.now ?? new Date();
  const folderMap = new Map(params.folders.map((f) => [f.id, f]));

  const examTomorrowFolderIds = new Set<string>();
  const examTomorrowNameSet = new Set<string>();
  for (const folder of params.folders) {
    if (!isExamFolder(folder) || !folder.due_date) continue;
    const days = getExamDaysLeft(folder.due_date, now);
    if (days === 1) {
      examTomorrowFolderIds.add(folder.id);
      examTomorrowNameSet.add(folder.name);
    }
  }

  const tomorrow: MorningTaskCandidate[] = [];
  const soon: MorningTaskCandidate[] = [];
  const later: MorningTaskCandidate[] = [];
  const examTomorrowIds: string[] = [];
  let examTomorrowTotalMin = 0;

  for (const task of params.tasks) {
    if (task.status === 'done') continue;
    const folder = task.folder_id ? folderMap.get(task.folder_id) : undefined;
    const isExamTomorrow = Boolean(folder && examTomorrowFolderIds.has(folder.id));

    const effectiveDate = task.due_date || folder?.due_date || null;
    const daysLeft = effectiveDate ? getCalendarDaysLeft(effectiveDate, now) : null;
    const durationMin = Math.max(
      5,
      task.estimated_duration || getDefaultDurationForDifficulty(task.difficulty)
    );

    const isOverdue = daysLeft !== null && daysLeft < 0;
    const overdueFromLabel =
      isOverdue && effectiveDate ? `from ${formatShortMonthDay(effectiveDate)}` : null;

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
    };

    if (isExamTomorrow) {
      examTomorrowIds.push(task.id);
      examTomorrowTotalMin += durationMin;
    }

    if (tab === 'tomorrow') tomorrow.push(candidate);
    else if (tab === 'soon') soon.push(candidate);
    else later.push(candidate);
  }

  // Sort Tab A: Exam Tomorrow first -> Overdue -> Due today/tomorrow -> priority
  const priorityRank: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
  tomorrow.sort((a, b) => {
    if (a.isExamTomorrow !== b.isExamTomorrow) return a.isExamTomorrow ? -1 : 1;
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    if ((a.daysLeft ?? 99) !== (b.daysLeft ?? 99)) return (a.daysLeft ?? 99) - (b.daysLeft ?? 99);
    return (priorityRank[a.task.priority] ?? 2) - (priorityRank[b.task.priority] ?? 2);
  });

  soon.sort((a, b) => {
    if ((a.daysLeft ?? 99) !== (b.daysLeft ?? 99)) return (a.daysLeft ?? 99) - (b.daysLeft ?? 99);
    return (priorityRank[a.task.priority] ?? 2) - (priorityRank[b.task.priority] ?? 2);
  });

  later.sort((a, b) => {
    if ((a.daysLeft ?? 999) !== (b.daysLeft ?? 999)) return (a.daysLeft ?? 999) - (b.daysLeft ?? 999);
    return (priorityRank[a.task.priority] ?? 2) - (priorityRank[b.task.priority] ?? 2);
  });

  return {
    tomorrow,
    soon,
    later,
    examTomorrowIds,
    examTomorrowTotalMin,
    examTomorrowNames: Array.from(examTomorrowNameSet),
  };
}

/** Builds clean ordered `DailyScheduleItem[]` for today from user's selected tasks & break length. */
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

    // Insert a break between consecutive study tasks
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
