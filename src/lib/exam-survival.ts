import type { CountdownEvent, Task, TaskFolder } from '@/types';
import { parseLocalDate } from '@/lib/date-utils';
import { isExamFolderExpired } from '@/lib/exam-cleanup';
import { sortTasksByLessonSequence } from '@/lib/lesson-sequencing';

/** Number of days before an exam folder's due date that triggers Exam Survival Mode. */
export const EXAM_SURVIVAL_THRESHOLD_DAYS = 5;

/**
 * Returns `true` when a folder represents an exam subject rather than a
 * regular non-exam project folder (`folder_type === 'regular'`).
 */
export function isExamFolder(
  folder: Pick<TaskFolder, 'folder_type' | 'due_date' | 'is_archived'>
): boolean {
  return Boolean(!folder.is_archived && folder.due_date && folder.folder_type !== 'regular');
}

export interface UrgentExamSummary {
  folder: TaskFolder;
  daysLeft: number;
  remainingTasks: Task[];
  completedCount: number;
  totalCount: number;
}

export interface ExamSurvivalState {
  isActive: boolean;
  urgentExams: UrgentExamSummary[];
  primaryExam: UrgentExamSummary | null;
  criticalLessons: Task[];
  pausedChoresCount: number;
}

const PRIORITY_RANK: Record<string, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const ESSENTIAL_HABIT_KEYWORDS = [
  'sleep',
  'water',
  'hydrat',
  'study',
  'focus',
  'read',
  'review',
  'recall',
  'exam',
  'pray',
  'quran',
  'meditat',
  'walk',
  'exercise',
  'workout',
];

/**
 * Computes whole calendar days remaining from `now`'s local midnight to an exam
 * date string (`YYYY-MM-DD` or ISO timestamp). Negative values indicate past exams.
 *
 * @param dueDate - Raw folder deadline timestamp or date string.
 * @param now - Optional reference date (defaults to current time).
 * @returns Integer day difference (`0` = today, `1` = tomorrow).
 */
export function getExamDaysLeft(dueDate: string, now: Date = new Date()): number {
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const due = parseLocalDate(dueDate);
  const dueMidnight = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
  return Math.round((dueMidnight - todayMidnight) / 86_400_000);
}

/**
 * Evaluates whether any non-archived subject folder has an exam within
 * {@link EXAM_SURVIVAL_THRESHOLD_DAYS} (`0..5` days), ranks upcoming exams,
 * and selects the top sequential lessons to prioritize immediately.
 *
 * @param input - Active folders, tasks, optional reference clock, and optional manual dismissal flag.
 * @returns Structured {@link ExamSurvivalState} driving Dashboard, Tasks, and Habits auto-pilot views.
 */
export function computeExamSurvivalState(input: {
  folders: TaskFolder[];
  tasks: Task[];
  countdowns?: Pick<CountdownEvent, 'title' | 'target_date' | 'category'>[];
  now?: Date;
  dismissed?: boolean;
}): ExamSurvivalState {
  const now = input.now ?? new Date();
  const folders = input.folders || [];
  const tasks = input.tasks || [];
  const countdowns = input.countdowns || [];

  const folderMap = new Map<string, { name: string }>();
  for (const f of folders) {
    folderMap.set(f.id, { name: f.name });
  }

  const urgentExams: UrgentExamSummary[] = [];

  for (const folder of folders) {
    if (!isExamFolder(folder) || !folder.due_date) continue;
    const daysLeft = getExamDaysLeft(folder.due_date, now);
    if (daysLeft < 0 || daysLeft > EXAM_SURVIVAL_THRESHOLD_DAYS) continue;

    const folderTasks = tasks.filter((t) => t.folder_id === folder.id);
    if (isExamFolderExpired(folder, countdowns, folderTasks, now)) continue;

    const remaining = folderTasks.filter((t) => t.status !== 'done');
    const completedCount = folderTasks.length - remaining.length;

    // Only treat the exam folder as demanding survival focus when uncompleted lessons remain
    if (remaining.length > 0) {
      urgentExams.push({
        folder,
        daysLeft,
        remainingTasks: remaining,
        completedCount,
        totalCount: folderTasks.length,
      });
    }
  }

  urgentExams.sort((a, b) => {
    if (a.daysLeft !== b.daysLeft) return a.daysLeft - b.daysLeft;
    return b.remainingTasks.length - a.remainingTasks.length;
  });

  if (urgentExams.length === 0 || input.dismissed) {
    return {
      isActive: false,
      urgentExams,
      primaryExam: urgentExams[0] ?? null,
      criticalLessons: [],
      pausedChoresCount: 0,
    };
  }

  const primaryExam = urgentExams[0];
  const sequenced = sortTasksByLessonSequence(primaryExam.remainingTasks, folderMap).sort(
    (a, b) => {
      const rankDiff = (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2);
      // Preserve lesson sequence when both share the same folder & priority tier
      return rankDiff === 0 ? 0 : rankDiff;
    }
  );
  // Keep pedagogical lesson numbering primary when all lessons exist in the exam folder
  const orderedCritical = sortTasksByLessonSequence(sequenced, folderMap).slice(0, 3);

  const urgentFolderIds = new Set(urgentExams.map((e) => e.folder.id));
  const pausedChoresCount = tasks.filter(
    (t) =>
      t.status !== 'done' &&
      !urgentFolderIds.has(t.folder_id || '') &&
      (t.priority === 'low' || t.priority === 'medium')
  ).length;

  return {
    isActive: true,
    urgentExams,
    primaryExam,
    criticalLessons: orderedCritical,
    pausedChoresCount,
  };
}

/**
 * Classifies whether a habit represents a baseline physical/study essential
 * (e.g. sleep, hydration, study, review) vs. an optional chore that can be
 * tucked away during Exam Survival Mode.
 *
 * @param habitName - Display name of the habit.
 * @returns `true` if the habit should stay visible when filtering to essentials.
 */
export function isEssentialExamHabit(habitName: string): boolean {
  const lower = (habitName || '').toLowerCase();
  return ESSENTIAL_HABIT_KEYWORDS.some((kw) => lower.includes(kw));
}
