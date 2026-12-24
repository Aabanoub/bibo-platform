import type { SupabaseClient } from '@supabase/supabase-js';
import type { FolderAffinity, HabitFrequency, Task, TaskDifficulty, TaskFolder, TaskPriority } from '@/types';
import { autoDistributeTasksToCalendar } from '@/lib/daily-planner';

export interface NewYearCountdownState {
  targetYear: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalMsLeft: number;
  isNewYearDay: boolean;
  isPostNewYear: boolean;
}

export interface Wrapped2026Stats {
  year: number;
  tasksCompleted: number;
  openTasks: number;
  foldersCreated: number;
  habitCheckins: number;
  totalHabits: number;
  notesWritten: number;
  focusMinutes: number;
  studySessions: number;
  totalIncome: number;
  totalExpenses: number;
  netSaved: number;
}

export interface NewYearTaskDraft {
  id: string;
  title: string;
  priority: TaskPriority;
  difficulty: TaskDifficulty;
  estimated_duration: number;
  due_date: string | null;
  description: string | null;
  selected: boolean;
}

export interface NewYearFolderDraft {
  id: string;
  name: string;
  color: 'blue' | 'purple' | 'emerald' | 'amber' | 'rose' | 'cyan';
  icon: 'book' | 'graduation-cap' | 'folder' | 'file-text' | 'award';
  affinity: FolderAffinity;
  description: string | null;
  due_date: string | null;
  selected: boolean;
  tasks: NewYearTaskDraft[];
}

export interface NewYearHabitDraft {
  id: string;
  name: string;
  frequency: HabitFrequency;
  color: 'blue' | 'purple' | 'emerald' | 'amber' | 'rose' | 'cyan';
  icon: string;
  description: string | null;
  selected: boolean;
}

export interface NewYearPlanBlueprint {
  year: number;
  vision_title: string;
  mantra: string;
  ai_coach_note: string;
  identity_shifts: string[];
  folders: NewYearFolderDraft[];
  habits: NewYearHabitDraft[];
}

export interface CommitBlueprintResult {
  foldersCreated: number;
  foldersReused: number;
  tasksCreated: number;
  sessionsScheduled: number;
  habitsCreated: number;
  habitsSkippedDuplicate: number;
  noteId: string | null;
  createdFolderIds: string[];
  createdTaskIds: string[];
  createdHabitIds: string[];
  folderNames: string[];
  habitNames: string[];
}

export interface QueuedNewYearPlanRecord {
  id: string;
  user_id: string;
  target_year: number;
  timezone: string;
  blueprint: NewYearPlanBlueprint;
  save_note: boolean;
  status: 'queued' | 'launching' | 'launched' | 'cancelled';
  launched_at: string | null;
  telegram_sent: boolean;
  commit_summary: CommitBlueprintResult | null;
  created_at: string;
  updated_at: string;
}

export interface QueueOrCommitResult {
  status: 'queued' | 'launched';
  timezone: string;
  targetYear: number;
  queuedPlan: QueuedNewYearPlanRecord | null;
  result: CommitBlueprintResult | null;
}

/**
 * Checks whether local calendar year in `timeZone` has reached or passed `targetYear`
 * (strictly `false` up until 23:59:59 Dec 31 and `true` at/after 00:00:00 Jan 1).
 */
export function isNewYearStartedInTimezone(
  now: Date = new Date(),
  targetYear: number = 2027,
  timeZone: string = 'Africa/Cairo'
): boolean {
  try {
    const yearStr = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
    }).format(now);
    const parsedYear = Number(yearStr);
    if (Number.isFinite(parsedYear) && parsedYear > 0) {
      return parsedYear >= targetYear;
    }
  } catch {
    // Fallback to host local year if an invalid IANA timezone is passed
  }
  return now.getFullYear() >= targetYear;
}

export const NEW_YEAR_PILLARS = [
  { id: 'academic', label: 'Study & Exams', emoji: '🎓' },
  { id: 'health', label: 'Fitness & Sleep', emoji: '💪' },
  { id: 'career', label: 'Career & Skills', emoji: '💻' },
  { id: 'finance', label: 'Money & Saving', emoji: '💰' },
  { id: 'faith', label: 'Faith & Mindset', emoji: '🧠' },
  { id: 'languages', label: 'Languages', emoji: '🌍' },
  { id: 'creative', label: 'Creative Projects', emoji: '🚀' },
] as const;

const ALLOWED_COLORS = new Set(['blue', 'purple', 'emerald', 'amber', 'rose', 'cyan']);
const ALLOWED_ICONS = new Set(['book', 'graduation-cap', 'folder', 'file-text', 'award']);
const ALLOWED_AFFINITIES = new Set<FolderAffinity>(['love', 'neutral', 'heavy']);
const ALLOWED_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high', 'urgent']);
const ALLOWED_DIFFICULTIES = new Set<TaskDifficulty>(['easy', 'medium', 'hard']);
const ALLOWED_HABIT_ICONS = new Set(['✨', '🔥', '💪', '📚', '🧠', '💧', '💰', '🏃', '🌙', '🎯']);

/**
 * Computes a live countdown to Midnight January 1 of `targetYear` (defaulting
 * to `2027` during late 2026, or the upcoming calendar year afterward).
 *
 * @param now - Reference timestamp (`new Date()` by default).
 * @param targetYear - Target New Year (`2027` by default).
 * @returns Countdown breakdown plus `isNewYearDay` / `isPostNewYear` flags.
 */
export function getNewYearCountdown(
  now: Date = new Date(),
  targetYear: number = 2027
): NewYearCountdownState {
  const targetStart = new Date(targetYear, 0, 1, 0, 0, 0, 0);
  const diffMs = targetStart.getTime() - now.getTime();
  const isNewYearDay =
    now.getFullYear() === targetYear && now.getMonth() === 0 && now.getDate() === 1;

  if (diffMs <= 0) {
    return {
      targetYear,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalMsLeft: 0,
      isNewYearDay,
      isPostNewYear: true,
    };
  }

  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    targetYear,
    days,
    hours,
    minutes,
    seconds,
    totalMsLeft: diffMs,
    isNewYearDay,
    isPostNewYear: false,
  };
}

/**
 * Validates an ISO date string or `YYYY-MM-DD` snippet into clean `YYYY-MM-DD`,
 * returning `null` if invalid.
 */
function sanitizeDueDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return null;
  const parsed = new Date(`${match[1]}T12:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? null : match[1];
}

/**
 * Normalizes untrusted AI-generated or PDF-parsed JSON into a strictly bounded,
 * UI-ready {@link NewYearPlanBlueprint} with safe colors, icons, durations, and IDs.
 *
 * @param raw - Raw JSON payload returned by Gemini/LLM.
 * @returns Normalized {@link NewYearPlanBlueprint}.
 */
export function normalizeNewYearBlueprint(raw: any): NewYearPlanBlueprint {
  const visionTitle =
    typeof raw?.vision_title === 'string' && raw.vision_title.trim()
      ? raw.vision_title.trim().slice(0, 140)
      : '2027 Evolution Blueprint';

  const mantra =
    typeof raw?.mantra === 'string' && raw.mantra.trim()
      ? raw.mantra.trim().slice(0, 180)
      : 'Small daily wins compound into a completely different life by December 2027.';

  const aiCoachNote =
    typeof raw?.ai_coach_note === 'string' && raw.ai_coach_note.trim()
      ? raw.ai_coach_note.trim().slice(0, 1200)
      : 'This blueprint pairs specific milestone folders with realistic daily habits so you build momentum in January without burning out.';

  const identityShifts: string[] = Array.isArray(raw?.identity_shifts)
    ? raw.identity_shifts
        .map((s: any) => String(s || '').trim())
        .filter((s: string) => s.length > 0)
        .slice(0, 5)
    : [];

  const rawFolders = Array.isArray(raw?.folders) ? raw.folders.slice(0, 10) : [];
  let totalTasksRemaining = 60;

  const folders: NewYearFolderDraft[] = rawFolders
    .map((f: any, fIdx: number) => {
      const name = String(f?.name || f?.title || `2027 Goal ${fIdx + 1}`)
        .trim()
        .slice(0, 80);
      if (!name) return null;

      const color = ALLOWED_COLORS.has(String(f?.color))
        ? (String(f.color) as NewYearFolderDraft['color'])
        : (['blue', 'purple', 'emerald', 'amber', 'cyan', 'rose'][
            fIdx % 6
          ] as NewYearFolderDraft['color']);

      const icon = ALLOWED_ICONS.has(String(f?.icon))
        ? (String(f.icon) as NewYearFolderDraft['icon'])
        : 'award';

      const affinity: FolderAffinity = ALLOWED_AFFINITIES.has(f?.affinity)
        ? (f.affinity as FolderAffinity)
        : 'neutral';

      const rawTasks = Array.isArray(f?.tasks) ? f.tasks : [];
      const tasks: NewYearTaskDraft[] = [];

      for (let tIdx = 0; tIdx < rawTasks.length && totalTasksRemaining > 0; tIdx++) {
        const t = rawTasks[tIdx];
        const title = String(t?.title || '').trim().slice(0, 180);
        if (!title) continue;

        const priority = ALLOWED_PRIORITIES.has(t?.priority)
          ? (t.priority as TaskPriority)
          : 'medium';
        const difficulty = ALLOWED_DIFFICULTIES.has(t?.difficulty)
          ? (t.difficulty as TaskDifficulty)
          : 'medium';
        const numDuration = Number(t?.estimated_duration);
        const estimated_duration =
          Number.isFinite(numDuration) && numDuration >= 5 && numDuration <= 480
            ? Math.round(numDuration)
            : 30;

        totalTasksRemaining--;
        tasks.push({
          id: `ny-f${fIdx}-t${tIdx}`,
          title,
          priority,
          difficulty,
          estimated_duration,
          due_date: sanitizeDueDate(t?.due_date),
          description: t?.description ? String(t.description).trim().slice(0, 400) : null,
          selected: t?.selected !== false,
        });
      }

      return {
        id: `ny-f${fIdx}`,
        name,
        color,
        icon,
        affinity,
        description: f?.description ? String(f.description).trim().slice(0, 300) : null,
        due_date: sanitizeDueDate(f?.due_date || f?.target_deadline),
        selected: f?.selected !== false,
        tasks,
      } satisfies NewYearFolderDraft;
    })
    .filter((f: NewYearFolderDraft | null): f is NewYearFolderDraft => f !== null);

  const rawHabits = Array.isArray(raw?.habits) ? raw.habits.slice(0, 20) : [];
  const habits: NewYearHabitDraft[] = rawHabits
    .map((h: any, hIdx: number) => {
      const name = String(h?.name || h?.title || '').trim().slice(0, 100);
      if (!name) return null;

      const frequency: HabitFrequency = h?.frequency === 'weekly' ? 'weekly' : 'daily';
      const color = ALLOWED_COLORS.has(String(h?.color))
        ? (String(h.color) as NewYearHabitDraft['color'])
        : (['emerald', 'blue', 'purple', 'amber', 'cyan', 'rose'][
            hIdx % 6
          ] as NewYearHabitDraft['color']);
      const rawIcon = String(h?.icon || '').trim();
      const icon = ALLOWED_HABIT_ICONS.has(rawIcon) ? rawIcon : '🔥';

      return {
        id: `ny-h${hIdx}`,
        name,
        frequency,
        color,
        icon,
        description: h?.description ? String(h.description).trim().slice(0, 240) : null,
        selected: h?.selected !== false,
      } satisfies NewYearHabitDraft;
    })
    .filter((h: NewYearHabitDraft | null): h is NewYearHabitDraft => h !== null);

  return {
    year: 2027,
    vision_title: visionTitle,
    mantra,
    ai_coach_note: aiCoachNote,
    identity_shifts: identityShifts,
    folders,
    habits,
  };
}

/**
 * Aggregates real 2026 productivity, habit, focus, notes, and finance statistics
 * for a user to power "Evolve Wrapped 2026".
 *
 * @param supabase - Authenticated Supabase client (server or browser).
 * @param userId - Target user UUID.
 * @returns Populated {@link Wrapped2026Stats} summary.
 */
export async function computeWrapped2026Stats(
  supabase: SupabaseClient,
  userId: string
): Promise<Wrapped2026Stats> {
  const yearStartIso = '2026-01-01T00:00:00.000Z';
  const yearEndIso = '2026-12-31T23:59:59.999Z';

  const [
    completedTasksRes,
    openTasksRes,
    foldersRes,
    habitsRes,
    habitLogsRes,
    notesRes,
    scheduleRes,
    txRes,
  ] = await Promise.all([
    supabase
      .from('tasks')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'done')
      .gte('updated_at', yearStartIso)
      .lte('updated_at', yearEndIso),
    supabase
      .from('tasks')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .neq('status', 'done'),
    supabase
      .from('task_folders')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId),
    supabase
      .from('habits')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId),
    supabase
      .from('habit_logs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gte('completed_at', yearStartIso)
      .lte('completed_at', yearEndIso),
    supabase
      .from('notes')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gte('created_at', yearStartIso)
      .lte('created_at', yearEndIso),
    supabase
      .from('daily_schedule_items')
      .select('duration_minutes, actual_duration_minutes, is_completed')
      .eq('user_id', userId)
      .gte('date', '2026-01-01')
      .lte('date', '2026-12-31')
      .eq('is_completed', true),
    supabase
      .from('transactions')
      .select('amount, type')
      .eq('user_id', userId)
      .gte('date', '2026-01-01')
      .lte('date', '2026-12-31'),
  ]);

  const scheduleRows = (scheduleRes.data as any[]) || [];
  const studySessions = scheduleRows.length;
  const focusMinutes = scheduleRows.reduce((acc, row) => {
    const mins = Number(row.actual_duration_minutes) || Number(row.duration_minutes) || 0;
    return acc + Math.max(0, mins);
  }, 0);

  const txRows = (txRes.data as any[]) || [];
  let totalIncome = 0;
  let totalExpenses = 0;
  for (const row of txRows) {
    const amt = Number(row.amount) || 0;
    if (row.type === 'income') totalIncome += amt;
    else if (row.type === 'expense') totalExpenses += amt;
  }

  return {
    year: 2026,
    tasksCompleted: completedTasksRes.count ?? 0,
    openTasks: openTasksRes.count ?? 0,
    foldersCreated: foldersRes.count ?? 0,
    habitCheckins: habitLogsRes.count ?? 0,
    totalHabits: habitsRes.count ?? 0,
    notesWritten: notesRes.count ?? 0,
    focusMinutes,
    studySessions,
    totalIncome: Math.round(totalIncome * 100) / 100,
    totalExpenses: Math.round(totalExpenses * 100) / 100,
    netSaved: Math.round((totalIncome - totalExpenses) * 100) / 100,
  };
}

/**
 * Formats a {@link NewYearPlanBlueprint} into a clean Markdown document suitable
 * for saving as a pinned 2027 reference note inside Evolve Notes.
 */
export function buildBlueprintMarkdownNote(blueprint: NewYearPlanBlueprint): string {
  const lines: string[] = [
    `# ${blueprint.vision_title}`,
    '',
    `> **Mantra:** ${blueprint.mantra}`,
    '',
    `### AI Coach Strategy`,
    blueprint.ai_coach_note,
  ];

  if (blueprint.identity_shifts.length > 0) {
    lines.push('', '### 2027 Identity Shifts');
    for (const shift of blueprint.identity_shifts) {
      lines.push(`- ${shift}`);
    }
  }

  const activeFolders = blueprint.folders.filter((f) => f.selected !== false);
  if (activeFolders.length > 0) {
    lines.push('', '### Goal Folders & Roadmap Tasks');
    for (const folder of activeFolders) {
      const activeTasks = folder.tasks.filter((t) => t.selected !== false);
      lines.push(
        `\n#### ${folder.name}${folder.due_date ? ` _(Target: ${folder.due_date})_` : ''}`
      );
      if (folder.description) lines.push(folder.description);
      for (const t of activeTasks) {
        lines.push(
          `- [ ] **${t.title}** _(${t.estimated_duration}m · ${t.priority}${
            t.due_date ? ` · due ${t.due_date}` : ''
          })_`
        );
      }
    }
  }

  const activeHabits = blueprint.habits.filter((h) => h.selected !== false);
  if (activeHabits.length > 0) {
    lines.push('', '### Daily & Weekly Habits');
    for (const h of activeHabits) {
      lines.push(
        `- ${h.icon} **${h.name}** (${h.frequency})${h.description ? ` — ${h.description}` : ''}`
      );
    }
  }

  return lines.join('\n');
}

/**
 * Commits a user-approved {@link NewYearPlanBlueprint} into Supabase (`task_folders`,
 * `tasks`, `habits`, and optionally a pinned `notes` entry), deduplicating against
 * existing active folders and habits by case-insensitive name.
 *
 * @param supabase - Authenticated Supabase client.
 * @param userId - Target user UUID.
 * @param blueprint - Blueprint draft (only items with `selected !== false` are saved).
 * @param options - Optional `{ saveNote?: boolean }` (defaults to `true`).
 * @returns Counts and created row IDs across folders, tasks, habits, and notes.
 */
export async function commitNewYearBlueprint(
  supabase: SupabaseClient,
  userId: string,
  blueprint: NewYearPlanBlueprint,
  options: { saveNote?: boolean } = {}
): Promise<CommitBlueprintResult> {
  const normalized = normalizeNewYearBlueprint(blueprint);
  const saveNote = options.saveNote !== false;

  const [{ data: existingFolders }, { data: existingHabits }] = await Promise.all([
    supabase
      .from('task_folders')
      .select('id, name')
      .eq('user_id', userId)
      .eq('is_archived', false),
    supabase.from('habits').select('id, name').eq('user_id', userId),
  ]);

  const folderMap = new Map<string, string>();
  for (const f of (existingFolders as Array<{ id: string; name: string }>) || []) {
    folderMap.set(f.name.trim().toLowerCase(), f.id);
  }

  const habitSet = new Set<string>(
    ((existingHabits as Array<{ name: string }>) || []).map((h) => h.name.trim().toLowerCase())
  );

  let foldersCreated = 0;
  let foldersReused = 0;
  let tasksCreated = 0;
  let habitsCreated = 0;
  let habitsSkippedDuplicate = 0;
  const createdFolderIds: string[] = [];
  const createdTaskIds: string[] = [];
  const createdHabitIds: string[] = [];
  const folderNames: string[] = [];
  const habitNames: string[] = [];
  const createdTasksForCalendar: Task[] = [];
  const committedFolders: TaskFolder[] = [];

  for (const folder of normalized.folders) {
    if (folder.selected === false) continue;
    const key = folder.name.trim().toLowerCase();
    let folderId = folderMap.get(key) || null;

    if (folderId) {
      foldersReused++;
      committedFolders.push({
        id: folderId,
        user_id: userId,
        name: folder.name,
        description: folder.description,
        due_date: folder.due_date,
        color: folder.color,
        icon: folder.icon,
        affinity: folder.affinity,
        is_archived: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
    } else {
      const { data: createdFolder, error: folderErr } = await supabase
        .from('task_folders')
        .insert({
          user_id: userId,
          name: folder.name,
          description: folder.description,
          due_date: folder.due_date ? `${folder.due_date}T23:59:00.000Z` : null,
          color: folder.color,
          icon: folder.icon,
          affinity: folder.affinity,
        })
        .select('*')
        .single();

      if (folderErr) throw folderErr;
      if (createdFolder?.id) {
        folderId = createdFolder.id;
        folderMap.set(key, createdFolder.id);
        createdFolderIds.push(createdFolder.id);
        committedFolders.push(createdFolder as TaskFolder);
        foldersCreated++;
      }
    }

    folderNames.push(folder.name);

    const activeTasks = folder.tasks.filter((t) => t.selected !== false);
    if (activeTasks.length > 0 && folderId) {
      const { data: insertedTasks, error: tasksErr } = await supabase
        .from('tasks')
        .insert(
          activeTasks.map((t) => ({
            user_id: userId,
            folder_id: folderId,
            title: t.title,
            description: t.description,
            priority: t.priority,
            difficulty: t.difficulty,
            estimated_duration: t.estimated_duration,
            status: 'todo',
            due_date: t.due_date ? `${t.due_date}T18:00:00.000Z` : null,
          }))
        )
        .select('*');

      if (tasksErr) throw tasksErr;
      const insertedRows = (insertedTasks as Task[]) || [];
      createdTasksForCalendar.push(...insertedRows);
      const ids = insertedRows.map((r) => r.id);
      createdTaskIds.push(...ids);
      tasksCreated += ids.length;
    }
  }

  const habitsToInsert: Array<{
    user_id: string;
    name: string;
    description: string | null;
    frequency: HabitFrequency;
    icon: string;
    color: string;
  }> = [];

  for (const h of normalized.habits) {
    if (h.selected === false) continue;
    const key = h.name.trim().toLowerCase();
    if (habitSet.has(key)) {
      habitsSkippedDuplicate++;
      continue;
    }
    habitSet.add(key);
    habitNames.push(h.name);
    habitsToInsert.push({
      user_id: userId,
      name: h.name,
      description: h.description,
      frequency: h.frequency,
      icon: h.icon,
      color: h.color,
    });
  }

  if (habitsToInsert.length > 0) {
    const { data: insertedHabits, error: habitsErr } = await supabase
      .from('habits')
      .insert(habitsToInsert)
      .select('id');

    if (habitsErr) throw habitsErr;
    const ids = ((insertedHabits as Array<{ id: string }>) || []).map((r) => r.id);
    createdHabitIds.push(...ids);
    habitsCreated += ids.length;
  }

  let noteId: string | null = null;
  if (saveNote) {
    const { data: insertedNote } = await supabase
      .from('notes')
      .insert({
        user_id: userId,
        title: normalized.vision_title,
        content: buildBlueprintMarkdownNote(normalized),
        tags: ['2027-plan', 'new-year'],
        is_pinned: true,
      })
      .select('id')
      .single();

    noteId = insertedNote?.id || null;
  }

  // Automatically distribute committed tasks across upcoming calendar schedule slots
  let sessionsScheduled = 0;
  if (createdTasksForCalendar.length > 0) {
    const now = new Date();
    const jan1 = new Date(2027, 0, 1);
    const startAnchor = now < jan1 ? '2027-01-01' : undefined;
    const dist = await autoDistributeTasksToCalendar({
      supabase,
      userId,
      tasks: createdTasksForCalendar,
      folders: committedFolders,
      startDate: startAnchor,
    });
    sessionsScheduled = dist.sessionsCreated;
  }

  return {
    foldersCreated,
    foldersReused,
    tasksCreated,
    sessionsScheduled,
    habitsCreated,
    habitsSkippedDuplicate,
    noteId,
    createdFolderIds,
    createdTaskIds,
    createdHabitIds,
    folderNames,
    habitNames,
  };
}

/** Strips Telegram Markdown tokens cleanly so dynamic Arabic/English text never breaks parsing. */
function cleanTelegramMd(raw: string): string {
  return String(raw || '').replace(/[*_`[\]]/g, '');
}

/**
 * Formats a celebratory New Year kickoff message (chunked cleanly under Telegram's
 * 4,096-character limit) listing EVERY habit and EVERY task/folder scheduled
 * for the new year so nothing is missed.
 */
export function buildNewYearKickoffTelegramMessages(
  userName: string,
  blueprint: NewYearPlanBlueprint,
  targetYear: number = 2027
): string[] {
  const normalized = normalizeNewYearBlueprint(blueprint);
  const activeHabits = normalized.habits.filter((h) => h.selected !== false);
  const activeFolders = normalized.folders.filter((f) => f.selected !== false);

  const allLines: string[] = [
    `🎆 *Happy New Year ${targetYear}, ${cleanTelegramMd(userName)}!*`,
    `🚀 *Your ${targetYear} Plan Is Now Live in Evolve:* _${cleanTelegramMd(normalized.vision_title)}_`,
    `💬 _"${cleanTelegramMd(normalized.mantra)}"_`,
  ];

  allLines.push('', `🔥 *${targetYear} Habits (${activeHabits.length}):*`);
  if (activeHabits.length === 0) {
    allLines.push('• No new habits queued.');
  } else {
    for (const h of activeHabits) {
      allLines.push(
        `• ${h.icon} *${cleanTelegramMd(h.name)}* _(${h.frequency})_${
          h.description ? ` — ${cleanTelegramMd(h.description)}` : ''
        }`
      );
    }
  }

  allLines.push('', `📁 *${targetYear} Folders & Tasks:*`);
  if (activeFolders.length === 0) {
    allLines.push('• No task folders queued.');
  } else {
    for (const folder of activeFolders) {
      const tasks = folder.tasks.filter((t) => t.selected !== false);
      allLines.push(
        '',
        `📂 *${cleanTelegramMd(folder.name)}* (${tasks.length} tasks${
          folder.due_date ? ` · goal ${folder.due_date}` : ''
        })`
      );
      for (const t of tasks) {
        allLines.push(
          `  • 🎯 ${cleanTelegramMd(t.title)} _(${t.estimated_duration}m · ${t.priority})_`
        );
      }
    }
  }

  allLines.push(
    '',
    '✨ _All tasks & study blocks are waiting for you inside Evolve Tasks & Habits!_'
  );

  // Chunk into Telegram-safe blocks (< 3500 chars each) so long plans never fail or truncate
  const MAX_CHUNK = 3500;
  const chunks: string[] = [];
  let current = '';

  for (const line of allLines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > MAX_CHUNK && current) {
      chunks.push(current);
      current = line;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);

  return chunks.length > 0 ? chunks : [`🎆 *Happy New Year ${targetYear}!*`];
}

/**
 * Enforces the New Year Midnight rule:
 * - **Before Jan 1 of `targetYear` (even 1 minute before midnight):** Holds the
 *   blueprint safely inside `new_year_queued_plans` (`status = 'queued'`) without
 *   touching `tasks`, `task_folders`, or `habits`.
 * - **At or after Jan 1 `00:00` of `targetYear`:** Immediately commits folders,
 *   tasks, calendar schedule blocks, and habits into Supabase.
 */
export async function queueOrCommitNewYearBlueprint(
  supabase: SupabaseClient,
  userId: string,
  blueprint: NewYearPlanBlueprint,
  options: {
    saveNote?: boolean;
    targetYear?: number;
    timeZone?: string;
    existingQueuedId?: string | null;
  } = {}
): Promise<QueueOrCommitResult> {
  const targetYear = options.targetYear || 2027;
  const normalized = normalizeNewYearBlueprint(blueprint);
  const saveNote = options.saveNote !== false;

  let resolvedTz = options.timeZone?.trim() || '';
  if (!resolvedTz) {
    const { data: prof } = await supabase
      .from('profiles')
      .select('telegram_timezone')
      .eq('id', userId)
      .maybeSingle();
    resolvedTz = prof?.telegram_timezone || 'Africa/Cairo';
  }

  const started = isNewYearStartedInTimezone(new Date(), targetYear, resolvedTz);

  if (!started) {
    const payload = {
      user_id: userId,
      target_year: targetYear,
      timezone: resolvedTz,
      blueprint: normalized,
      save_note: saveNote,
      status: 'queued' as const,
      updated_at: new Date().toISOString(),
    };

    if (options.existingQueuedId) {
      const { data: updated, error } = await supabase
        .from('new_year_queued_plans')
        .update(payload)
        .eq('id', options.existingQueuedId)
        .eq('user_id', userId)
        .eq('status', 'queued')
        .select('*')
        .single();
      if (error) throw error;
      return {
        status: 'queued',
        timezone: resolvedTz,
        targetYear,
        queuedPlan: updated as QueuedNewYearPlanRecord,
        result: null,
      };
    }

    const { data: inserted, error } = await supabase
      .from('new_year_queued_plans')
      .insert(payload)
      .select('*')
      .single();
    if (error) throw error;
    return {
      status: 'queued',
      timezone: resolvedTz,
      targetYear,
      queuedPlan: inserted as QueuedNewYearPlanRecord,
      result: null,
    };
  }

  const result = await commitNewYearBlueprint(supabase, userId, normalized, { saveNote });
  await supabase.from('new_year_queued_plans').insert({
    user_id: userId,
    target_year: targetYear,
    timezone: resolvedTz,
    blueprint: normalized,
    save_note: saveNote,
    status: 'launched',
    launched_at: new Date().toISOString(),
    telegram_sent: false,
    commit_summary: result,
  });

  return {
    status: 'launched',
    timezone: resolvedTz,
    targetYear,
    queuedPlan: null,
    result,
  };
}
