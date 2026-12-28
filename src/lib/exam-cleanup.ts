import type { SupabaseClient } from '@supabase/supabase-js';
import type { CountdownEvent, Task, TaskFolder } from '@/types';
import { parseLocalDate } from '@/lib/date-utils';
import { CURRICULUM_STORAGE_BUCKET } from '@/lib/curriculum-helpers';

const EXAM_STOPWORDS = new Set([
  'exam',
  'exams',
  'final',
  'finals',
  'midterm',
  'quiz',
  'test',
  'paper',
  'revision',
  'review',
  'deadline',
  'project',
  'milestone',
  'امتحان',
  'اختبار',
  'مراجعة',
  'نهائي',
]);

/**
 * Normalizes subject tokens from a title or folder name while keeping academic
 * level markers (`al`, `ol`, `igcse`) intact so `"French AL"` stays distinct.
 */
export function extractSubjectKeywords(raw: string): string[] {
  return (raw || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !EXAM_STOPWORDS.has(t));
}

/** Returns true when two titles share a clear subject match. */
export function doSubjectTitlesMatch(aTitle: string, bTitle: string): boolean {
  const aTokens = extractSubjectKeywords(aTitle);
  const bTokens = extractSubjectKeywords(bTitle);
  if (aTokens.length === 0 || bTokens.length === 0) return false;

  const shorter = aTokens.length <= bTokens.length ? aTokens : bTokens;
  const longer = aTokens.length <= bTokens.length ? bTokens : aTokens;
  return shorter.every((tok) => longer.includes(tok));
}

/**
 * Detects whether a task title explicitly represents an exam event itself
 * (e.g. `"Exam: French AL (08:30)"`, `"French AL Exam"`, `"امتحان فرنسي"`),
 * rather than an ordinary study lesson.
 */
export function isStandaloneExamTaskTitle(title: string): boolean {
  const clean = (title || '').trim();
  if (!clean) return false;
  return /^(?:exam\s*:|امتحان\s*:)/i.test(clean) || /(?:\bexam\b|\bامتحان\b)\s*(?:\([^)]*\))?$/i.test(clean);
}

/**
 * Extracts explicit `(HH:MM)` clock time embedded inside an exam task title
 * such as `"Exam: French AL (08:30)"`.
 */
export function extractExamClockTime(title: string): { hours: number; minutes: number } | null {
  const match = (title || '').match(/\(\s*(\d{1,2}):(\d{2})\s*\)/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }
  return { hours, minutes };
}

/**
 * Computes the effective local expiration timestamp (`ms`) for a folder's exam
 * using (in precision order): matching countdown target_date, explicit non-midnight
 * timestamp on `folder.due_date`, `(HH:MM)` on an exam task in that folder, or
 * end of the calendar day (`23:59:59.999` local) for date-only deadlines.
 */
export function resolveExamDeadlineMs(
  folder: Pick<TaskFolder, 'id' | 'name' | 'due_date'>,
  countdowns: Pick<CountdownEvent, 'title' | 'target_date' | 'category'>[] = [],
  tasksInFolder: Pick<Task, 'folder_id' | 'title' | 'due_date'>[] = []
): number | null {
  // 1. Exact matching exam countdown timestamp
  const matchingCountdowns = countdowns.filter(
    (c) =>
      (c.category === 'exam' || /\bexam\b|\bامتحان\b/i.test(c.title)) &&
      doSubjectTitlesMatch(folder.name, c.title)
  );
  if (matchingCountdowns.length > 0) {
    const times = matchingCountdowns
      .map((c) => new Date(c.target_date).getTime())
      .filter(Number.isFinite);
    if (times.length > 0) {
      return Math.min(...times);
    }
  }

  if (!folder.due_date) return null;
  const rawDue = folder.due_date.trim();
  const hasExplicitTime =
    rawDue.includes('T') &&
    !rawDue.endsWith('T00:00:00') &&
    !rawDue.endsWith('T00:00:00.000Z');

  if (hasExplicitTime) {
    const ts = new Date(rawDue).getTime();
    if (Number.isFinite(ts)) return ts;
  }

  const baseDay = parseLocalDate(rawDue);
  // 2. Embedded "(HH:MM)" time on an exam task inside this folder
  for (const t of tasksInFolder) {
    if (t.folder_id !== folder.id) continue;
    if (!isStandaloneExamTaskTitle(t.title)) continue;
    const clock = extractExamClockTime(t.title);
    if (clock) {
      return new Date(
        baseDay.getFullYear(),
        baseDay.getMonth(),
        baseDay.getDate(),
        clock.hours,
        clock.minutes,
        0,
        0
      ).getTime();
    }
  }

  // 3. Date-only fallback: expires at end of that calendar day
  return new Date(
    baseDay.getFullYear(),
    baseDay.getMonth(),
    baseDay.getDate(),
    23,
    59,
    59,
    999
  ).getTime();
}

/**
 * Returns true if a folder's exam deadline/time has already passed.
 * Regular non-exam folders (`folder_type === 'regular'`) never expire as exams;
 * their tasks remain normal overdue tasks.
 */
export function isExamFolderExpired(
  folder: Pick<TaskFolder, 'id' | 'name' | 'due_date' | 'is_archived' | 'folder_type'>,
  countdowns: Pick<CountdownEvent, 'title' | 'target_date' | 'category'>[] = [],
  tasksInFolder: Pick<Task, 'folder_id' | 'title' | 'due_date'>[] = [],
  now: Date = new Date()
): boolean {
  if (folder.is_archived || !folder.due_date || folder.folder_type === 'regular') return false;
  const deadlineMs = resolveExamDeadlineMs(folder, countdowns, tasksInFolder);
  if (deadlineMs === null) return false;
  return deadlineMs <= now.getTime();
}

/**
 * Returns true if a standalone task represents an exam event whose date/time has passed.
 */
export function isStandaloneExamTaskExpired(
  task: Pick<Task, 'id' | 'folder_id' | 'title' | 'due_date' | 'status'>,
  foldersMap: Map<string, Pick<TaskFolder, 'id' | 'name' | 'due_date' | 'is_archived'>>,
  countdowns: Pick<CountdownEvent, 'title' | 'target_date' | 'category'>[] = [],
  now: Date = new Date()
): boolean {
  if (!isStandaloneExamTaskTitle(task.title)) return false;

  const matchingCd = countdowns.find(
    (c) =>
      (c.category === 'exam' || /\bexam\b|\bامتحان\b/i.test(c.title)) &&
      doSubjectTitlesMatch(task.title, c.title)
  );
  if (matchingCd) {
    const ms = new Date(matchingCd.target_date).getTime();
    if (Number.isFinite(ms)) return ms <= now.getTime();
  }

  const folder = task.folder_id ? foldersMap.get(task.folder_id) : undefined;
  const rawDate = task.due_date || folder?.due_date;
  if (!rawDate) return false;

  const baseDay = parseLocalDate(rawDate);
  const clock = extractExamClockTime(task.title);
  const targetMs = clock
    ? new Date(
        baseDay.getFullYear(),
        baseDay.getMonth(),
        baseDay.getDate(),
        clock.hours,
        clock.minutes,
        0,
        0
      ).getTime()
    : new Date(
        baseDay.getFullYear(),
        baseDay.getMonth(),
        baseDay.getDate(),
        23,
        59,
        59,
        999
      ).getTime();

  return targetMs <= now.getTime();
}

/**
 * Finds all matching folders, folder tasks, and unfiled exam tasks linked to a
 * finished exam countdown so everything for that exam can be cleaned up cleanly.
 */
export function collectExpiredExamSubjectAssetIds(params: {
  expiredExams: Pick<CountdownEvent, 'title' | 'category'>[];
  folders: Pick<TaskFolder, 'id' | 'name' | 'folder_type'>[];
  tasks: Pick<Task, 'id' | 'folder_id' | 'title'>[];
}): { folderIds: string[]; folderNames: string[]; taskIds: string[]; examTitles: string[] } {
  const { expiredExams, folders, tasks } = params;
  const examTargets = expiredExams.filter(
    (e) => e.category === 'exam' || /\bexam\b|\bامتحان\b/i.test(e.title)
  );

  if (examTargets.length === 0) {
    return { folderIds: [], folderNames: [], taskIds: [], examTitles: [] };
  }

  const matchedFolderIds = new Set<string>();
  const matchedFolderNames: string[] = [];
  for (const folder of folders) {
    if (folder.folder_type === 'regular') continue;
    if (examTargets.some((ex) => doSubjectTitlesMatch(folder.name, ex.title))) {
      matchedFolderIds.add(folder.id);
      matchedFolderNames.push(folder.name);
    }
  }

  const matchedTaskIds = new Set<string>();
  for (const task of tasks) {
    if (task.folder_id && matchedFolderIds.has(task.folder_id)) {
      matchedTaskIds.add(task.id);
      continue;
    }
    if (
      isStandaloneExamTaskTitle(task.title) &&
      examTargets.some((ex) => doSubjectTitlesMatch(task.title, ex.title))
    ) {
      matchedTaskIds.add(task.id);
    }
  }

  return {
    folderIds: Array.from(matchedFolderIds),
    folderNames: matchedFolderNames,
    taskIds: Array.from(matchedTaskIds),
    examTitles: examTargets.map((e) => e.title),
  };
}

/**
 * Returns IDs of folders whose tasks are 100% finished (`folderTasks.length > 0 && all done`)
 * or whose exam deadline has already passed.
 */
export function collectFoldersToAutoRemove(params: {
  folders: Pick<TaskFolder, 'id' | 'name' | 'due_date' | 'is_archived' | 'folder_type'>[];
  tasks: Pick<Task, 'id' | 'folder_id' | 'title' | 'due_date' | 'status'>[];
  countdowns?: Pick<CountdownEvent, 'title' | 'target_date' | 'category'>[];
  now?: Date;
}): {
  completedFolderIds: string[];
  expiredExamFolderIds: string[];
  allFolderIds: string[];
  allTaskIds: string[];
  standaloneExpiredExamTaskIds: string[];
  removedFolderNames: string[];
} {
  const now = params.now ?? new Date();
  const countdowns = params.countdowns ?? [];
  const foldersMap = new Map(params.folders.map((f) => [f.id, f]));

  const completedFolderIds: string[] = [];
  const expiredExamFolderIds: string[] = [];
  const removedFolderSet = new Set<string>();
  const removedFolderNames: string[] = [];

  for (const folder of params.folders) {
    if (folder.is_archived) continue;
    const inFolder = params.tasks.filter((t) => t.folder_id === folder.id);
    const examExpired = isExamFolderExpired(folder, countdowns, inFolder, now);
    const allTasksDone = inFolder.length > 0 && inFolder.every((t) => t.status === 'done');

    if (examExpired) {
      expiredExamFolderIds.push(folder.id);
      removedFolderSet.add(folder.id);
      removedFolderNames.push(folder.name);
    } else if (allTasksDone) {
      completedFolderIds.push(folder.id);
      removedFolderSet.add(folder.id);
      removedFolderNames.push(folder.name);
    }
  }

  const allTaskIds = new Set<string>();
  const standaloneExpiredExamTaskIds: string[] = [];

  for (const task of params.tasks) {
    if (task.folder_id && removedFolderSet.has(task.folder_id)) {
      allTaskIds.add(task.id);
      continue;
    }
    if (isStandaloneExamTaskExpired(task, foldersMap, countdowns, now)) {
      allTaskIds.add(task.id);
      standaloneExpiredExamTaskIds.push(task.id);
    }
  }

  return {
    completedFolderIds,
    expiredExamFolderIds,
    allFolderIds: Array.from(removedFolderSet),
    allTaskIds: Array.from(allTaskIds),
    standaloneExpiredExamTaskIds,
    removedFolderNames,
  };
}

/** Deletes task reminders, tasks (cascading schedule items), and folders from Supabase. */
async function deleteTasksAndFolders(
  supabase: SupabaseClient,
  userId: string,
  folderIds: string[],
  taskIds: string[]
): Promise<void> {
  if (taskIds.length > 0) {
    await Promise.all(
      taskIds.map((tid) =>
        supabase
          .from('scheduled_notifications')
          .delete()
          .eq('user_id', userId)
          .like('idempotency_key', `task_reminder_${tid}_%`)
          .then(
            () => {},
            () => {}
          )
      )
    );

    await supabase.from('tasks').delete().eq('user_id', userId).in('id', taskIds);
  }

  if (folderIds.length > 0) {
    // Clean up uploaded curriculum storage objects before folder cascade-delete removes DB rows
    try {
      const { data: matRows } = await supabase
        .from('curriculum_materials')
        .select('storage_path')
        .eq('user_id', userId)
        .in('folder_id', folderIds);
      const storagePaths = ((matRows as Array<{ storage_path?: string | null }>) || [])
        .map((r) => r.storage_path)
        .filter((p): p is string => Boolean(p));
      if (storagePaths.length > 0) {
        await supabase.storage.from(CURRICULUM_STORAGE_BUCKET).remove(storagePaths);
      }
    } catch { }

    // Delete any lingering tasks if any race added one before folder deletion
    await supabase.from('tasks').delete().eq('user_id', userId).in('folder_id', folderIds);
    await supabase.from('task_folders').delete().eq('user_id', userId).in('id', folderIds);
  }
}

/**
 * Deletes folders, tasks, reminders, and schedule blocks belonging to finished
 * exam countdowns and notifies other mounted components via `'evolve:tasks-updated'`.
 */
export async function cleanupFinishedExamSubjectAssets(
  supabase: SupabaseClient,
  userId: string,
  expiredCountdowns: Pick<CountdownEvent, 'title' | 'category'>[]
): Promise<{ folderIds: string[]; taskIds: string[]; folderNames: string[] }> {
  const hasExam = expiredCountdowns.some(
    (c) => c.category === 'exam' || /\bexam\b|\bامتحان\b/i.test(c.title)
  );
  if (!hasExam || !userId) {
    return { folderIds: [], taskIds: [], folderNames: [] };
  }

  const [foldersRes, tasksRes] = await Promise.all([
    supabase.from('task_folders').select('id, name, folder_type').eq('user_id', userId),
    supabase.from('tasks').select('id, folder_id, title').eq('user_id', userId),
  ]);

  const folders = (foldersRes.data as Pick<TaskFolder, 'id' | 'name' | 'folder_type'>[]) || [];
  const tasks = (tasksRes.data as Pick<Task, 'id' | 'folder_id' | 'title'>[]) || [];
  const { folderIds, folderNames, taskIds, examTitles } = collectExpiredExamSubjectAssetIds({
    expiredExams: expiredCountdowns,
    folders,
    tasks,
  });

  if (folderIds.length === 0 && taskIds.length === 0) {
    return { folderIds: [], taskIds: [], folderNames: [] };
  }

  await deleteTasksAndFolders(supabase, userId, folderIds, taskIds);

  // Also clear unlinked daily schedule blocks that reference the finished exam name
  if (examTitles.length > 0 || folderNames.length > 0) {
    try {
      const { data: schedRows } = await supabase
        .from('daily_schedule_items')
        .select('id, title')
        .eq('user_id', userId)
        .is('task_id', null);
      const targets = [...examTitles, ...folderNames];
      const matchingSchedIds = (schedRows || [])
        .filter((s: { id: string; title: string }) =>
          targets.some((t) => doSubjectTitlesMatch(s.title, t) && isStandaloneExamTaskTitle(s.title))
        )
        .map((s: { id: string }) => s.id);
      if (matchingSchedIds.length > 0) {
        await supabase
          .from('daily_schedule_items')
          .delete()
          .eq('user_id', userId)
          .in('id', matchingSchedIds);
      }
    } catch { }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('evolve:tasks-updated'));
  }

  return { folderIds, taskIds, folderNames };
}

/**
 * Cleans up completed folders (all tasks `'done'`) and expired exam folders /
 * standalone exam tasks in Supabase while preserving active/future items.
 */
export async function cleanupCompletedFoldersAndPastExams(
  supabase: SupabaseClient,
  userId: string,
  input: {
    folders: Pick<TaskFolder, 'id' | 'name' | 'due_date' | 'is_archived' | 'folder_type'>[];
    tasks: Pick<Task, 'id' | 'folder_id' | 'title' | 'due_date' | 'status'>[];
    countdowns?: Pick<CountdownEvent, 'title' | 'target_date' | 'category'>[];
    now?: Date;
    silent?: boolean;
  }
): Promise<{
  removedFolderIds: string[];
  removedTaskIds: string[];
  removedFolderNames: string[];
}> {
  if (!userId) {
    return { removedFolderIds: [], removedTaskIds: [], removedFolderNames: [] };
  }

  const plan = collectFoldersToAutoRemove(input);
  if (plan.allFolderIds.length === 0 && plan.allTaskIds.length === 0) {
    return { removedFolderIds: [], removedTaskIds: [], removedFolderNames: [] };
  }

  await deleteTasksAndFolders(supabase, userId, plan.allFolderIds, plan.allTaskIds);

  if (!input.silent && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('evolve:tasks-updated'));
  }

  return {
    removedFolderIds: plan.allFolderIds,
    removedTaskIds: plan.allTaskIds,
    removedFolderNames: plan.removedFolderNames,
  };
}
