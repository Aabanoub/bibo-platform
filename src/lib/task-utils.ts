import type { Task, TaskFolder, TaskPriority } from '@/types';
import { parseLocalDate, toLocalDateStr } from '@/lib/date-utils';

export type SortOption = 'smart' | 'custom' | 'due_date' | 'priority' | 'newest';
export type TabOption = 'all' | 'today' | 'upcoming' | 'done';

/**
 * Compares two tasks according to user-defined `sort_order` (ascending), falling
 * back cleanly to creation order so un-numbered tasks append predictably.
 */
export function compareTasksByCustomOrder(a: Task, b: Task): number {
  const orderA = typeof a.sort_order === 'number' ? a.sort_order : Number.MAX_SAFE_INTEGER;
  const orderB = typeof b.sort_order === 'number' ? b.sort_order : Number.MAX_SAFE_INTEGER;
  if (orderA !== orderB) return orderA - orderB;
  return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
}

/**
 * Sums remaining (unfinished) and total estimated study duration in minutes
 * for a folder's tasks, defaulting unspecified durations to 30 minutes.
 */
export function computeFolderDurationSummary(
  folderTasks: Pick<Task, 'status' | 'estimated_duration'>[]
): {
  remainingMinutes: number;
  totalMinutes: number;
  remainingCount: number;
} {
  let remainingMinutes = 0;
  let totalMinutes = 0;
  let remainingCount = 0;

  for (const t of folderTasks) {
    const mins =
      typeof t.estimated_duration === 'number' && t.estimated_duration > 0
        ? Math.round(t.estimated_duration)
        : 30;
    totalMinutes += mins;
    if (t.status !== 'done') {
      remainingMinutes += mins;
      remainingCount += 1;
    }
  }

  return { remainingMinutes, totalMinutes, remainingCount };
}

/**
 * Formats a minute count into a concise duration label (e.g. `45m`, `2h`, `1h 30m`).
 */
export function formatEstimatedMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) return `${safe}m`;
  const hrs = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

export const PRIORITIES: TaskPriority[] = ['urgent', 'high', 'medium', 'low'];

export const PRIORITY_CONFIG: Record<
  TaskPriority,
  { label: string; bg: string; text: string; border: string; badge: string }
> = {
  urgent: {
    label: 'Urgent',
    bg: 'bg-red-500/10',
    text: 'text-red-400',
    border: 'border-red-500/30',
    badge: 'bg-red-500/20 text-red-300 border border-red-500/30',
  },
  high: {
    label: 'High',
    bg: 'bg-amber-500/10',
    text: 'text-amber-400',
    border: 'border-amber-500/30',
    badge: 'bg-amber-500/20 text-amber-300 border border-amber-500/30',
  },
  medium: {
    label: 'Medium',
    bg: 'bg-blue-500/10',
    text: 'text-blue-400',
    border: 'border-blue-500/30',
    badge: 'bg-blue-500/20 text-blue-300 border border-blue-500/30',
  },
  low: {
    label: 'Low',
    bg: 'bg-slate-500/10',
    text: 'text-slate-400',
    border: 'border-slate-500/30',
    badge: 'bg-slate-500/20 text-slate-300 border border-slate-500/30',
  },
};

/**
 * Resolves the effective `YYYY-MM-DD` due date for a task, falling back to its
 * parent folder's exam/due date when the task has no explicit deadline.
 *
 * @param task - Task record to inspect.
 * @param folder - Optional parent subject folder.
 * @returns Date string in `YYYY-MM-DD` format, or `null` if unscheduled.
 */
export function getEffectiveDueDate(task: Task, folder?: TaskFolder): string | null {
  if (task.due_date) return toLocalDateStr(parseLocalDate(task.due_date));
  if (folder?.due_date) return toLocalDateStr(parseLocalDate(folder.due_date));
  return null;
}

/**
 * Calculates a numerical priority score for a task.
 * Higher score equals higher ranking (displayed first).
 *
 * @param task - Task record to score.
 * @param folder - Optional parent subject folder for inherited deadlines.
 * @param now - Optional reference date (defaults to `new Date()`).
 * @returns Numeric priority score (`-1` for completed tasks).
 */
export function calculateTaskScore(
  task: Task,
  folder?: TaskFolder,
  now: Date = new Date()
): number {
  if (task.status === 'done') return -1;

  let score = 0;
  const todayStr = toLocalDateStr(now);

  const priorityScores: Record<TaskPriority, number> = {
    urgent: 1200,
    high: 700,
    medium: 300,
    low: 100,
  };
  score += priorityScores[task.priority] || 300;

  if (task.status === 'in_progress') {
    score += 250;
  }

  const effectiveDate = getEffectiveDueDate(task, folder);
  if (effectiveDate) {
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const [y, m, d] = effectiveDate.split('-').map(Number);
    const dueMidnight = new Date(y, m - 1, d).getTime();
    const diffDays = Math.round((dueMidnight - todayMidnight) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) {
      const overdueDays = Math.abs(diffDays);
      score += 5000 + Math.min(overdueDays * 150, 1500);
    } else if (diffDays === 0 || effectiveDate === todayStr) {
      score += 3500;
    } else if (diffDays === 1) {
      score += 2000;
    } else if (diffDays <= 3) {
      score += 1000;
    } else if (diffDays <= 7) {
      score += 500;
    }
  }

  if (task.reminder_at && !task.reminder_sent) {
    const reminderTime = new Date(task.reminder_at).getTime();
    const timeUntilReminderMs = reminderTime - now.getTime();

    if (timeUntilReminderMs <= 0) {
      score += 2400;
    } else if (timeUntilReminderMs <= 2 * 60 * 60 * 1000) {
      score += 1800;
    } else if (timeUntilReminderMs <= 24 * 60 * 60 * 1000) {
      score += 900;
    }
  }

  return score;
}

/**
 * Checks whether an unfinished task's effective deadline (task due date or
 * folder exam date) is strictly before today's local midnight.
 *
 * @param task - Task record to check.
 * @param folder - Optional parent subject folder.
 * @param now - Optional reference date (defaults to `new Date()`).
 * @returns `true` if the task is not done and past due.
 */
export function isTaskOverdue(
  task: Task,
  folder?: TaskFolder,
  now: Date = new Date()
): boolean {
  if (task.status === 'done') return false;
  const effectiveDate = getEffectiveDueDate(task, folder);
  if (!effectiveDate) return false;
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const [y, m, d] = effectiveDate.split('-').map(Number);
  const dueMidnight = new Date(y, m - 1, d).getTime();
  return dueMidnight < todayMidnight;
}

/**
 * Checks whether an unfinished task's effective deadline matches today's local
 * date (`YYYY-MM-DD`).
 *
 * @param task - Task record to check.
 * @param folder - Optional parent subject folder.
 * @param now - Optional reference date (defaults to `new Date()`).
 * @returns `true` if the task is not done and due today.
 */
export function isTaskDueToday(
  task: Task,
  folder?: TaskFolder,
  now: Date = new Date()
): boolean {
  if (task.status === 'done') return false;
  const effectiveDate = getEffectiveDueDate(task, folder);
  if (!effectiveDate) return false;
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  return effectiveDate === todayStr;
}

/**
 * Computes how many days have elapsed since a task's effective deadline,
 * returning at least `1` when overdue or `0` if no effective due date exists.
 *
 * @param task - Overdue task record.
 * @param folder - Optional parent subject folder.
 * @param now - Optional reference date (defaults to `new Date()`).
 * @returns Whole number of days overdue (minimum `1` when dated).
 */
export function getDaysOverdue(
  task: Task,
  folder?: TaskFolder,
  now: Date = new Date()
): number {
  const effectiveDate = getEffectiveDueDate(task, folder);
  if (!effectiveDate) return 0;
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const [y, m, d] = effectiveDate.split('-').map(Number);
  const dueMidnight = new Date(y, m - 1, d).getTime();
  return Math.max(1, Math.round((todayMidnight - dueMidnight) / (1000 * 60 * 60 * 24)));
}
