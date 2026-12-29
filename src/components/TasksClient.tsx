'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
import { createClient } from '@/lib/supabase';
import { getSwrCache, setSwrCache } from '@/lib/swr-cache';
import { syncAndroidFocusBlock } from '@/lib/android-focus-blocker';
import type { CountdownEvent, FolderType, Task, TaskPriority, TaskStatus, TaskFolder, TaskDifficulty, DailyScheduleItem } from '@/types';
import { FOLDER_COLORS, FOLDER_ICONS } from '@/lib/folder-styles';
const TaskFolderModal = dynamic(() => import('@/components/TaskFolderModal'), {
  ssr: false,
});
import { type DeleteFolderMode } from '@/components/DeleteFolderDialog';
import TaskFolderCard, { getFolderCountdown } from '@/components/TaskFolderCard';
import TaskItem from '@/components/tasks/TaskItemRow';
import {
  PRIORITIES,
  PRIORITY_CONFIG,
  compareTasksByCustomOrder,
  computeFolderDurationSummary,
  formatEstimatedMinutes,
  type SortOption,
  type TabOption,
  calculateTaskScore,
  getDaysOverdue,
  getEffectiveDueDate,
  isTaskDueToday,
  isTaskOverdue,
} from '@/lib/task-utils';

const DailyPlannerView = dynamic(() => import('@/components/DailyPlannerView'), {
  ssr: false,
});
const WeeklyForecastView = dynamic(() => import('@/components/WeeklyForecastView'), {
  ssr: false,
});
const SyllabusImportModal = dynamic(() => import('@/components/SyllabusImportModal'), {
  ssr: false,
});
const CurriculumBuilderModal = dynamic(() => import('@/components/CurriculumBuilderModal'), {
  ssr: false,
});
const DeleteFolderDialog = dynamic(() => import('@/components/DeleteFolderDialog'), {
  ssr: false,
});
const RecallQuizModal = dynamic(() => import('@/components/RecallQuizModal'), {
  ssr: false,
});
const CurriculumMaterialsModal = dynamic(
  () => import('@/components/CurriculumMaterialsModal'),
  { ssr: false }
);
import { computeExamSurvivalState } from '@/lib/exam-survival';
import { cleanupCompletedFoldersAndPastExams } from '@/lib/exam-cleanup';
import { CURRICULUM_STORAGE_BUCKET } from '@/lib/curriculum-helpers';
import { recoverUnfinishedTasks } from '@/lib/adaptive-scheduler';
import { toLocalDateStr } from '@/lib/weekly-forecast';
import { parseLocalDate } from '@/lib/date-utils';
import { timeToMinutes, type SchedulingPreferences } from '@/lib/daily-planner';
import { extractLessonSequence } from '@/lib/lesson-sequencing';
import {
  Plus,
  Trash2,
  Calendar,
  Clock,
  Bell,
  BellRing,
  CheckCircle2,
  Circle,
  AlertCircle,
  AlertOctagon,
  Brain,
  Loader2,
  X,
  Filter,
  Sparkles,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Edit3,
  CheckSquare,
  Zap,
  RotateCcw,
  Flag,
  Check,
  Folder,
  FolderPlus,
  FolderOpen,
  BookOpen,
  GraduationCap,
  Layers,
  BarChart2,
  FileDown,
  Lock,
} from 'lucide-react';
import { useNavigation } from '@/context/NavigationContext';
import { generateDailySchedulePdf } from '@/lib/daily-schedule-pdf';
import {
  sendTelegramNotification,
  scheduleBackgroundNotification,
} from '@/lib/notifications';

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

/**
 * TasksPage
 *
 * Unified study and productivity workspace supporting two layouts (`ai_folders`
 * with subject folders, exam countdowns, AI Daily Planner, Weekly Forecast, and
 * AI Syllabus Import; or `classic` flat task list with quick-add bar and smart
 * sorting). Includes SWR caching, Supabase Realtime sync, 15s background
 * reminder checks, optimistic mutations with rollback, and PDF schedule export.
 */
export interface TasksClientProps {
  initialTasks?: Task[] | null;
  initialFolders?: TaskFolder[] | null;
  initialUserId?: string | null;
}

export default function TasksClient({
  initialTasks = null,
  initialFolders = null,
  initialUserId = null,
}: TasksClientProps = {}) {
  const supabase = createClient();
  const { isStudyLockdownActive, authReady, currentUser } = useNavigation();
  const activeUserId = currentUser?.id || initialUserId;

  // -------------------------------------------------------------------------
  // Core Tasks, Folders & Planner State
  // -------------------------------------------------------------------------
  const [tasks, setTasks] = useState<Task[]>(initialTasks ?? []);
  const [folders, setFolders] = useState<TaskFolder[]>(initialFolders ?? []);
  const [countdowns, setCountdowns] = useState<
    Pick<CountdownEvent, 'title' | 'target_date' | 'category'>[]
  >([]);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [showFoldersSection, setShowFoldersSection] = useState(false);
  const [isFolderModalOpen, setIsFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<TaskFolder | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<TaskFolder | null>(null);
  const [isSyllabusModalOpen, setIsSyllabusModalOpen] = useState(false);
  const [isCurriculumModalOpen, setIsCurriculumModalOpen] = useState(false);
  const [dailyMood, setDailyMood] = useState<'great' | 'normal' | 'low'>('normal');
  const [dailyHoursAvailable, setDailyHoursAvailable] = useState<number>(4);
  const [isCheckInExpanded, setIsCheckInExpanded] = useState<boolean>(false);
  const [savingCheckIn, setSavingCheckIn] = useState<boolean>(false);
  const [survivalRecallTopic, setSurvivalRecallTopic] = useState<string | null>(null);
  const [survivalRecallMaterialId, setSurvivalRecallMaterialId] = useState<string | null>(null);
  const [survivalRecallFolder, setSurvivalRecallFolder] = useState<{ id: string; name: string } | null>(null);
  const [curriculumFolder, setCurriculumFolder] = useState<TaskFolder | null>(null);
  const [curriculumCountsByFolder, setCurriculumCountsByFolder] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(!initialTasks);
  const [error, setError] = useState<string | null>(null);
  const [confirmClearDone, setConfirmClearDone] = useState(false);

  // View & Filter states
  const [activeTab, setActiveTab] = useState<TabOption>('all');
  const [sortBy, setSortBy] = useState<SortOption>('smart');
  const [filterPriority, setFilterPriority] = useState<TaskPriority | ''>('');
  const [showCompletedSection, setShowCompletedSection] = useState(false);

  // Main View Mode (defaults to AI Daily Planner for Option 1; classic falls back to 'tasks' in effect)
  const [activeMainTab, setActiveMainTab] = useState<'tasks' | 'planner' | 'forecast'>('planner');
  const [plannerDate, setPlannerDate] = useState<string>(() => toLocalDateStr(new Date()));
  const [scheduleItems, setScheduleItems] = useState<DailyScheduleItem[]>([]);
  const [allScheduleItems, setAllScheduleItems] = useState<DailyScheduleItem[]>([]);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [isNoScheduleAlertOpen, setIsNoScheduleAlertOpen] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const [aiFolderFilter, setAiFolderFilter] = useState<'all' | 'active' | 'done'>('all');
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);
  const [autoStartSessionRequest, setAutoStartSessionRequest] = useState<{
    session: DailyScheduleItem;
    nonce: number;
  } | null>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedSort = localStorage.getItem('tasks_sort_by') as SortOption | null;
    if (savedSort && ['smart', 'custom', 'due_date', 'priority', 'newest'].includes(savedSort)) {
      setSortBy(savedSort);
    }
  }, []);

  const handleSortChange = (nextSort: SortOption) => {
    setSortBy(nextSort);
    if (typeof window !== 'undefined') {
      localStorage.setItem('tasks_sort_by', nextSort);
    }
  };

  useEffect(() => {
    if (!isToolsMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(event.target as Node)) {
        setIsToolsMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsToolsMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isToolsMenuOpen]);

  // -------------------------------------------------------------------------
  // Schedule PDF Export & Workspace Layout Mode
  // -------------------------------------------------------------------------

  /**
   * Exports today's planned AI study sessions (sorted chronologically relative
   * to the user's daily start time) as a formatted PDF, or opens a prompt modal
   * if no schedule has been generated for today yet.
   */
  const handleExportSchedulePdf = async () => {
    const todayStr = toLocalDateStr(new Date());
    // Find today's schedule items
    const todayItems = allScheduleItems.filter((s) => s.date === todayStr);
    const resolvedItems =
      todayItems.length > 0
        ? todayItems
        : plannerDate === todayStr
        ? scheduleItems
        : [];

    if (resolvedItems.length === 0) {
      setIsNoScheduleAlertOpen(true);
      return;
    }

    const rawStart = userProfile?.daily_start_time ? timeToMinutes(userProfile.daily_start_time) : 0;
    const sortedItems = [...resolvedItems].sort((a, b) => {
      const partsA = (a.start_time || '00:00').split(':').map(Number);
      const partsB = (b.start_time || '00:00').split(':').map(Number);
      const minA = (partsA[0] || 0) * 60 + (partsA[1] || 0);
      const minB = (partsB[0] || 0) * 60 + (partsB[1] || 0);
      const relA = (minA - rawStart + 1440) % 1440;
      const relB = (minB - rawStart + 1440) % 1440;
      if (relA !== relB) return relA - relB;
      return (a.sort_order ?? 0) - (b.sort_order ?? 0);
    });

    try {
      setIsExportingPdf(true);
      await generateDailySchedulePdf({
        userName: userProfile?.full_name || 'Evolve User',
        date: todayStr,
        sessions: sortedItems,
        tasks,
        folders,
        preferences: {
          startTime: userProfile?.daily_start_time || '08:00',
          endTime: userProfile?.daily_end_time || '21:00',
          highFocusStart: userProfile?.high_focus_start || '09:00',
          highFocusEnd: userProfile?.high_focus_end || '12:00',
          preferredBreakDuration: userProfile?.preferred_break_duration || 15,
        },
      });
    } catch (err) {
      console.error('Failed to export daily schedule PDF:', err);
    } finally {
      setIsExportingPdf(false);
    }
  };

  // User's choice between AI Folders and Classic Task list (stored in localStorage & settings)
  const [tasksViewMode, setTasksViewMode] = useState<'ai_folders' | 'classic'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('tasks_view_mode') as 'ai_folders' | 'classic' | null;
      if (saved) return saved;
    }
    return 'ai_folders';
  });

  useEffect(() => {
    /**
     * Listens for layout mode switches (`ai_folders` vs `classic`) triggered
     * from Settings or another browser tab and updates local state.
     *
     * @param e - Custom `tasks_view_mode_changed` event or `StorageEvent`.
     */
    const handleModeChange = (e: any) => {
      const mode = e?.detail || (typeof window !== 'undefined' ? (localStorage.getItem('tasks_view_mode') as 'ai_folders' | 'classic') : null);
      if (mode) {
        setTasksViewMode(mode);
        if (mode === 'classic') {
          setActiveMainTab('tasks');
        }
      }
    };
    window.addEventListener('tasks_view_mode_changed', handleModeChange);
    window.addEventListener('storage', handleModeChange);
    return () => {
      window.removeEventListener('tasks_view_mode_changed', handleModeChange);
      window.removeEventListener('storage', handleModeChange);
    };
  }, []);

  // When in classic mode, ensure active tab is always 'tasks' (no AI Planner or Weekly Forecast)
  useEffect(() => {
    if (tasksViewMode === 'classic' && activeMainTab !== 'tasks') {
      setActiveMainTab('tasks');
    }
  }, [tasksViewMode, activeMainTab]);

  // Quick-Add state (for Classic View Mode)
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<TaskPriority>('medium');
  const [quickDifficulty, setQuickDifficulty] = useState<TaskDifficulty>('medium');
  const [quickEstimatedDuration, setQuickEstimatedDuration] = useState<number>(30);
  const [quickDueDate, setQuickDueDate] = useState('');
  const [quickReminderAt, setQuickReminderAt] = useState('');
  const [quickFolderId, setQuickFolderId] = useState<string>('');
  const [showQuickOptions, setShowQuickOptions] = useState(false);
  const [quickDescription, setQuickDescription] = useState('');
  const [submittingQuick, setSubmittingQuick] = useState(false);
  const quickInputRef = useRef<HTMLInputElement>(null);

  // Sync quickFolderId when selected folder changes in classic mode
  useEffect(() => {
    if (selectedFolderId && selectedFolderId !== 'unfiled') {
      setQuickFolderId(selectedFolderId);
    } else {
      setQuickFolderId('');
    }
  }, [selectedFolderId]);

  // Unified Task Modal state (Handles both Create & Edit with Image 2 UI)
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [taskModalMode, setTaskModalMode] = useState<'create' | 'edit'>('create');
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [taskModalFolderId, setTaskModalFolderId] = useState<string>('');
  const [taskModalTitle, setTaskModalTitle] = useState('');
  const [taskModalDescription, setTaskModalDescription] = useState('');
  const [taskModalPriority, setTaskModalPriority] = useState<TaskPriority>('medium');
  const [taskModalDifficulty, setTaskModalDifficulty] = useState<TaskDifficulty>('medium');
  const [taskModalEstimatedDuration, setTaskModalEstimatedDuration] = useState<number>(30);
  const [taskModalDueDate, setTaskModalDueDate] = useState('');
  const [taskModalReminderAt, setTaskModalReminderAt] = useState('');
  const [taskModalStatus, setTaskModalStatus] = useState<TaskStatus>('todo');
  const [savingTaskModal, setSavingTaskModal] = useState(false);
  const [isClearingCompleted, setIsClearingCompleted] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  // Folder expansion state (collapsed by default until expanded by the user)
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});

  // -------------------------------------------------------------------------
  // Folder Accordion Expansion Helpers
  // -------------------------------------------------------------------------

  /**
   * Toggles the expanded/collapsed state of a single folder or the `unfiled`
   * general tasks container.
   *
   * @param folderId - Folder ID or `'unfiled'`.
   */
  const toggleExpandFolder = (folderId: string) => {
    setExpandedFolders((prev) => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  /**
   * Expands all subject folders and the general unfiled tasks container.
   */
  const handleExpandAll = () => {
    const allExp: Record<string, boolean> = {};
    folders.forEach((f) => {
      allExp[f.id] = true;
    });
    allExp['unfiled'] = true;
    setExpandedFolders(allExp);
  };

  /**
   * Collapses every subject folder and the unfiled tasks container.
   */
  const handleCollapseAll = () => {
    setExpandedFolders({});
  };

  // -------------------------------------------------------------------------
  // Telegram Reminder Helper State
  // -------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // Data Fetching: Tasks & Folders (SWR Cache + Parallel Supabase Queries)
  // ---------------------------------------------------------------------------

  /**
   * Hydrates tasks and folders from SWR cache for instant display, then fetches
   * fresh `tasks` and `task_folders` rows in parallel via `Promise.all` and
   * updates the cache.
   */
  const fetchTasks = useCallback(async () => {
    const uid = activeUserId;
    if (!uid) {
      if (!authReady) return;
      setTasks([]);
      setFolders([]);
      setLoading(false);
      return;
    }

    setError(null);
    try {
      const cached = getSwrCache<{ tasks: Task[]; folders: TaskFolder[] }>(`tasks_state_${uid}`);
      if (cached) {
        setTasks(cached.tasks);
        setFolders(cached.folders);
        setLoading(false);
      }

      const [tasksRes, foldersRes, countdownsRes, curriculumRes] = await Promise.all([
        supabase
          .from('tasks')
          .select('id, user_id, folder_id, title, description, priority, difficulty, estimated_duration, status, due_date, reminder_at, reminder_sent, sort_order, completed_at, created_at, updated_at')
          .eq('user_id', uid)
          .order('created_at', { ascending: false })
          .limit(1500),
        supabase
          .from('task_folders')
          .select('id, user_id, name, description, due_date, color, icon, folder_type, affinity, is_archived, created_at, updated_at')
          .eq('user_id', uid)
          .order('created_at', { ascending: false }),
        supabase
          .from('countdown_events')
          .select('title, target_date, category')
          .eq('user_id', uid),
        supabase
          .from('curriculum_materials')
          .select('folder_id')
          .eq('user_id', uid),
      ]);

      if (tasksRes.error) throw tasksRes.error;
      if (foldersRes.error) throw foldersRes.error;

      let nextTasks = (tasksRes.data as Task[]) || [];
      let nextFolders = (foldersRes.data as TaskFolder[]) || [];
      const nextCountdowns =
        (countdownsRes.data as Pick<CountdownEvent, 'title' | 'target_date' | 'category'>[]) || [];
      setCountdowns(nextCountdowns);

      const countsMap: Record<string, number> = {};
      for (const row of (curriculumRes.data as Array<{ folder_id: string }>) || []) {
        if (row?.folder_id) {
          countsMap[row.folder_id] = (countsMap[row.folder_id] || 0) + 1;
        }
      }
      setCurriculumCountsByFolder(countsMap);

      const cleaned = await cleanupCompletedFoldersAndPastExams(supabase, uid, {
        folders: nextFolders,
        tasks: nextTasks,
        countdowns: nextCountdowns,
        silent: true,
      });

      if (cleaned.removedFolderIds.length > 0 || cleaned.removedTaskIds.length > 0) {
        const removedFolderSet = new Set(cleaned.removedFolderIds);
        const removedTaskSet = new Set(cleaned.removedTaskIds);
        nextFolders = nextFolders.filter((f) => !removedFolderSet.has(f.id));
        nextTasks = nextTasks.filter((t) => !removedTaskSet.has(t.id));
        if (cleaned.removedFolderNames.length > 0) {
          setCleanupNotice(
            `Cleared finished folder${cleaned.removedFolderNames.length === 1 ? '' : 's'}: ${cleaned.removedFolderNames.join(', ')}`
          );
        }
        setSelectedFolderId((prev) => (prev && removedFolderSet.has(prev) ? null : prev));
      }

      setTasks(nextTasks);
      setFolders(nextFolders);
      setSwrCache(`tasks_state_${uid}`, { tasks: nextTasks, folders: nextFolders });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to fetch tasks';
      console.error('fetchTasks error:', msg);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [supabase, authReady, activeUserId]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  useEffect(() => {
    const refreshCurriculumCounts = async () => {
      try {
        const uid = activeUserId ?? (await supabase.auth.getUser()).data.user?.id;
        if (!uid) return;
        const { data } = await supabase
          .from('curriculum_materials')
          .select('folder_id')
          .eq('user_id', uid);
        const nextCounts: Record<string, number> = {};
        for (const row of (data as Array<{ folder_id: string }>) || []) {
          if (row?.folder_id) {
            nextCounts[row.folder_id] = (nextCounts[row.folder_id] || 0) + 1;
          }
        }
        setCurriculumCountsByFolder(nextCounts);
      } catch { }
    };
    window.addEventListener('evolve:curriculum-updated', refreshCurriculumCounts);
    return () => {
      window.removeEventListener('evolve:curriculum-updated', refreshCurriculumCounts);
    };
  }, [supabase, activeUserId]);

  // ---------------------------------------------------------------------------
  // AI Daily Planner & Weekly Forecast Data Sync
  // ---------------------------------------------------------------------------

  const plannerDateRef = useRef(plannerDate);
  plannerDateRef.current = plannerDate;
  const hasFullScheduleHistoryRef = useRef(false);

  /**
   * Fetches the user's scheduling preferences from `profiles` and `daily_schedule_items`
   * in parallel (defaulting to a fast 7-day lookback on initial mount, and lazily
   * expanding to 90 days when opening the Planner or Weekly Forecast tabs).
   *
   * @param date - Optional `YYYY-MM-DD` target date; defaults to `plannerDateRef.current`.
   * @param options - Optional `{ fullLookback?: boolean }` to load 90 days of history.
   */
  const fetchScheduleAndProfile = useCallback(
    async (date?: string, options?: { fullLookback?: boolean }) => {
      const uid = activeUserId;
      if (!uid) return;
      const targetDate = date || plannerDateRef.current;
      const useFullHistory = options?.fullLookback || hasFullScheduleHistoryRef.current;
      const lookbackDays = useFullHistory ? 90 : 7;

      try {
        const lookback = new Date();
        lookback.setDate(lookback.getDate() - lookbackDays);
        const scheduleLookbackStr = `${lookback.getFullYear()}-${String(lookback.getMonth() + 1).padStart(2, '0')}-${String(lookback.getDate()).padStart(2, '0')}`;

        const [profRes, allScheduleRes] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, full_name, daily_start_time, daily_end_time, high_focus_start, high_focus_end, preferred_break_duration, max_daily_study_minutes, daily_mood, daily_mood_date, daily_hours_available')
            .eq('id', uid)
            .maybeSingle(),
          supabase
            .from('daily_schedule_items')
            .select('id, user_id, task_id, date, start_time, end_time, duration_minutes, session_type, title, difficulty, is_completed, is_locked, actual_duration_minutes, sort_order, notes, created_at, updated_at')
            .eq('user_id', uid)
            .gte('date', scheduleLookbackStr)
            .order('date', { ascending: true })
            .order('sort_order', { ascending: true })
            .order('start_time', { ascending: true }),
        ]);

        if (profRes.data) {
          setUserProfile(profRes.data);
          const todayIso = toLocalDateStr(new Date());
          if (profRes.data.daily_mood_date === todayIso) {
            if (profRes.data.daily_mood) {
              setDailyMood(profRes.data.daily_mood as 'great' | 'normal' | 'low');
            }
            if (profRes.data.daily_hours_available) {
              setDailyHoursAvailable(Number(profRes.data.daily_hours_available));
            }
            setIsCheckInExpanded(false);
          } else {
            setIsCheckInExpanded(true);
          }
        }
        if (allScheduleRes.data) {
          const allItems = allScheduleRes.data as DailyScheduleItem[];
          setAllScheduleItems(allItems);
          setScheduleItems(allItems.filter((item) => item.date === targetDate));
          if (useFullHistory) {
            hasFullScheduleHistoryRef.current = true;
          }
        }
      } catch (e) {
        console.error('fetchScheduleAndProfile error:', e);
      }
    },
    [supabase, activeUserId]
  );

  useEffect(() => {
    fetchScheduleAndProfile();
  }, [fetchScheduleAndProfile]);

  useEffect(() => {
    if (
      (activeMainTab === 'planner' || activeMainTab === 'forecast') &&
      !hasFullScheduleHistoryRef.current &&
      activeUserId
    ) {
      fetchScheduleAndProfile(plannerDate, { fullLookback: true });
    }
  }, [activeMainTab, activeUserId, plannerDate, fetchScheduleAndProfile]);

  useEffect(() => {
    setScheduleItems(allScheduleItems.filter((item) => item.date === plannerDate));
  }, [plannerDate, allScheduleItems]);

  // ---------------------------------------------------------------------------
  // Supabase Realtime Subscriptions (100% Live Updates for Tasks & Schedules)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const uid = activeUserId;
    if (!uid) return;

    // 1. Live Tasks Channel
    const tasksChannel = supabase
      .channel(`tasks-live-${uid}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tasks',
          filter: `user_id=eq.${uid}`,
        },
        (payload: any) => {
          if (payload.eventType === 'INSERT') {
            const newTask = payload.new as Task;
            setTasks((prev) => (prev.some((t) => t.id === newTask.id) ? prev : [newTask, ...prev]));
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Task;
            setTasks((prev) => prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)));
            const isCompleted = updated.status === 'done';
            setScheduleItems((prev) =>
              prev.map((s) => (s.task_id === updated.id ? { ...s, is_completed: isCompleted } : s))
            );
            setAllScheduleItems((prev) =>
              prev.map((s) => (s.task_id === updated.id ? { ...s, is_completed: isCompleted } : s))
            );
          } else if (payload.eventType === 'DELETE') {
            const deletedId = payload.old.id;
            setTasks((prev) => prev.filter((t) => t.id !== deletedId));
            setScheduleItems((prev) => prev.filter((s) => s.task_id !== deletedId));
            setAllScheduleItems((prev) => prev.filter((s) => s.task_id !== deletedId));
          }
        }
      )
      .subscribe();

    // 2. Live Daily Schedule Items Channel
    const scheduleChannel = supabase
      .channel(`schedule-live-${uid}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'daily_schedule_items',
          filter: `user_id=eq.${uid}`,
        },
        (payload: any) => {
          if (payload.eventType === 'INSERT') {
            const newItem = payload.new as DailyScheduleItem;
            setAllScheduleItems((prev) => {
              const idx = prev.findIndex(
                (s) =>
                  s.id === newItem.id ||
                  (newItem.task_id && s.task_id === newItem.task_id && s.date === newItem.date) ||
                  (!newItem.task_id &&
                    s.session_type === 'break' &&
                    s.date === newItem.date &&
                    s.start_time === newItem.start_time &&
                    s.end_time === newItem.end_time)
              );
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = newItem;
                return copy;
              }
              return [...prev, newItem];
            });
            setScheduleItems((prev) => {
              if (newItem.date !== plannerDateRef.current) return prev;
              const idx = prev.findIndex(
                (s) =>
                  s.id === newItem.id ||
                  (newItem.task_id && s.task_id === newItem.task_id && s.date === newItem.date) ||
                  (!newItem.task_id &&
                    s.session_type === 'break' &&
                    s.date === newItem.date &&
                    s.start_time === newItem.start_time &&
                    s.end_time === newItem.end_time)
              );
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = newItem;
                return copy;
              }
              return [...prev, newItem];
            });
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as DailyScheduleItem;
            setAllScheduleItems((prev) =>
              prev.map((s) => (s.id === updated.id ? { ...s, ...updated } : s))
            );
            setScheduleItems((prev) =>
              prev.map((s) => (s.id === updated.id ? { ...s, ...updated } : s))
            );
            if (updated.task_id) {
              setTasks((prev) =>
                prev.map((t) =>
                  t.id === updated.task_id
                    ? { ...t, status: updated.is_completed ? 'done' : 'todo' }
                    : t
                )
              );
            }
          } else if (payload.eventType === 'DELETE') {
            const deletedId = payload.old.id;
            setAllScheduleItems((prev) => prev.filter((s) => s.id !== deletedId));
            setScheduleItems((prev) => prev.filter((s) => s.id !== deletedId));
          }
        }
      )
      .subscribe();

    // 3. Live Task Folders Channel
    const foldersChannel = supabase
      .channel(`folders-live-${uid}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'task_folders',
          filter: `user_id=eq.${uid}`,
        },
        (payload: any) => {
          if (payload.eventType === 'INSERT') {
            const newFolder = payload.new as TaskFolder;
            setFolders((prev) => (prev.some((f) => f.id === newFolder.id) ? prev : [newFolder, ...prev]));
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as TaskFolder;
            setFolders((prev) => prev.map((f) => (f.id === updated.id ? { ...f, ...updated } : f)));
          } else if (payload.eventType === 'DELETE') {
            const deletedId = payload.old.id;
            setFolders((prev) => prev.filter((f) => f.id !== deletedId));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(tasksChannel);
      supabase.removeChannel(scheduleChannel);
      supabase.removeChannel(foldersChannel);
    };
  }, [supabase, authReady, activeUserId]);

  // ---------------------------------------------------------------------------
  // Live Daily Date Rollover & Visibility Sync
  // Automatically updates planner date and recalculates tasks when a new day arrives
  // ---------------------------------------------------------------------------
  const todayRef = useRef<string>(toLocalDateStr(new Date()));

  useEffect(() => {
    /**
     * Detects when local midnight rolls over to a new calendar day and reloads
     * planner date, tasks, and schedule items accordingly.
     */
    function checkDateRollover() {
      const todayNow = toLocalDateStr(new Date());
      if (todayNow !== todayRef.current) {
        todayRef.current = todayNow;
        setPlannerDate(todayNow);
        fetchTasks();
        fetchScheduleAndProfile(todayNow);
      }
    }

    /**
     * Checks for date rollover and refreshes tasks and schedule items when the
     * user returns to this browser tab.
     */
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        checkDateRollover();
        fetchTasks();
        fetchScheduleAndProfile(plannerDate);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    const handleExternalUpdate = () => {
      fetchTasks();
    };
    window.addEventListener('evolve:tasks-updated', handleExternalUpdate);
    const interval = setInterval(checkDateRollover, 60000);

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      window.removeEventListener('evolve:tasks-updated', handleExternalUpdate);
      clearInterval(interval);
    };
  }, [fetchTasks, fetchScheduleAndProfile, plannerDate]);

  // -------------------------------------------------------------------------
  // AI Daily Planner & Schedule Persistence Handlers
  // -------------------------------------------------------------------------

  /**
   * Deduplicates and persists schedule items for `plannerDate` (replacing the
   * day's rows) as well as any sessions rescheduled to other dates, then
   * refreshes schedule state from Supabase.
   *
   * @param newItems - Updated list of daily schedule sessions from the planner.
   */
  const handleSaveSchedule = async (newItems: DailyScheduleItem[]) => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const itemsForToday = newItems.filter((i) => !i.date || i.date === plannerDate);
      const itemsForOtherDates = newItems.filter((i) => i.date && i.date !== plannerDate);

      // Strictly deduplicate itemsForToday before database insertion
      const seenTaskIds = new Set<string>();
      const seenBreakSlots = new Set<string>();
      const cleanItemsForToday: DailyScheduleItem[] = [];

      for (const item of itemsForToday) {
        if (item.task_id) {
          if (seenTaskIds.has(item.task_id)) continue;
          seenTaskIds.add(item.task_id);
        } else if (item.session_type === 'break') {
          const slot = `${item.start_time}-${item.end_time}`;
          if (seenBreakSlots.has(slot)) continue;
          seenBreakSlots.add(slot);
        }
        cleanItemsForToday.push(item);
      }

      // 1. Wipe and re-save items for today's selected date
      await supabase
        .from('daily_schedule_items')
        .delete()
        .eq('user_id', user.id)
        .eq('date', plannerDate);

      if (cleanItemsForToday.length > 0) {
        const payload = cleanItemsForToday.map((item, idx) => ({
          user_id: user.id,
          date: plannerDate,
          task_id: item.task_id || null,
          session_type: item.session_type,
          start_time: item.start_time,
          end_time: item.end_time,
          duration_minutes: item.duration_minutes,
          title: item.title,
          difficulty: item.difficulty || 'medium',
          is_locked: Boolean(item.is_locked),
          is_completed: Boolean(item.is_completed),
          actual_duration_minutes: item.actual_duration_minutes || 0,
          sort_order: idx,
        }));

        const { data: inserted, error: insertErr } = await supabase
          .from('daily_schedule_items')
          .insert(payload)
          .select();

        if (insertErr) {
          console.error('Error saving schedule for today:', insertErr);
          setError(insertErr.message);
        } else if (inserted) {
          setScheduleItems(inserted as DailyScheduleItem[]);
        }
      } else {
        setScheduleItems([]);
      }

      // 2. Persist items moved to other dates (e.g. moved to tomorrow)
      if (itemsForOtherDates.length > 0) {
        const seenOther = new Set<string>();
        const cleanOther: DailyScheduleItem[] = [];
        for (const item of itemsForOtherDates) {
          const key = item.task_id
            ? `${item.date}-${item.task_id}`
            : `${item.date}-${item.start_time}-${item.end_time}`;
          if (seenOther.has(key)) continue;
          seenOther.add(key);
          cleanOther.push(item);
        }

        const payloadOther = cleanOther.map((item, idx) => ({
          user_id: user.id,
          date: item.date,
          task_id: item.task_id || null,
          session_type: item.session_type,
          start_time: item.start_time,
          end_time: item.end_time,
          duration_minutes: item.duration_minutes,
          title: item.title,
          difficulty: item.difficulty || 'medium',
          is_locked: false,
          is_completed: false,
          actual_duration_minutes: 0,
          sort_order: idx,
        }));

        const { error: otherErr } = await supabase
          .from('daily_schedule_items')
          .insert(payloadOther);

        if (otherErr) {
          console.error('Error saving moved schedule items:', otherErr);
        }
      }

      // Refresh both day schedule and all schedule items
      await fetchScheduleAndProfile(plannerDate);
    } catch (e) {
      console.error('handleSaveSchedule error:', e);
    }
  };

  /**
   * Updates a task's completion status in Supabase and local state when toggled
   * directly from the AI Daily Planner view.
   *
   * @param taskId - ID of the task to update.
   * @param completed - Whether the task is now completed (`done`) or open (`todo`).
   */
  const handleCompleteTaskFromPlanner = async (taskId: string, completed: boolean) => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      await supabase
        .from('tasks')
        .update({
          status: completed ? 'done' : 'todo',
          completed_at: completed ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', taskId)
        .eq('user_id', user.id);

      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: completed ? 'done' : 'todo' } : t))
      );
    } catch (e) {
      console.error('handleCompleteTaskFromPlanner error:', e);
    }
  };

  /**
   * Fast, targeted single-row completion toggle for AI Daily Planner sessions.
   * Avoids destructive delete/reinsert and guarantees 100% database & state sync.
   */
  const handleToggleSessionComplete = async (session: DailyScheduleItem, completed: boolean) => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const actualDuration =
        completed && (!session.actual_duration_minutes || session.actual_duration_minutes === 0)
          ? session.duration_minutes
          : session.actual_duration_minutes || 0;

      // 1. Optimistic updates in schedule items state
      setScheduleItems((prev) =>
        prev.map((s) =>
          s.id === session.id || (session.task_id && s.task_id === session.task_id && s.date === session.date)
            ? { ...s, is_completed: completed, actual_duration_minutes: actualDuration }
            : s
        )
      );

      setAllScheduleItems((prev) =>
        prev.map((s) =>
          s.id === session.id || (session.task_id && s.task_id === session.task_id && s.date === session.date)
            ? { ...s, is_completed: completed, actual_duration_minutes: actualDuration }
            : s
        )
      );

      // 2. Optimistic update in tasks list
      if (session.task_id) {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === session.task_id
              ? {
                  ...t,
                  status: completed ? 'done' : 'todo',
                  completed_at: completed ? new Date().toISOString() : null,
                  updated_at: new Date().toISOString(),
                }
              : t
          )
        );
      }

      // 3. Direct DB update on daily_schedule_items
      const isDbUuid = session.id && !session.id.startsWith('sched-');
      let scheduleUpdatePromise;
      if (isDbUuid) {
        scheduleUpdatePromise = supabase
          .from('daily_schedule_items')
          .update({
            is_completed: completed,
            actual_duration_minutes: actualDuration,
            updated_at: new Date().toISOString(),
          })
          .eq('id', session.id)
          .eq('user_id', user.id);
      } else if (session.task_id) {
        scheduleUpdatePromise = supabase
          .from('daily_schedule_items')
          .update({
            is_completed: completed,
            actual_duration_minutes: actualDuration,
            updated_at: new Date().toISOString(),
          })
          .eq('task_id', session.task_id)
          .eq('date', session.date)
          .eq('user_id', user.id);
      }

      // 4. Direct DB update on tasks
      let taskUpdatePromise;
      if (session.task_id) {
        taskUpdatePromise = supabase
          .from('tasks')
          .update({
            status: completed ? 'done' : 'todo',
            completed_at: completed ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', session.task_id)
          .eq('user_id', user.id);
      }

      await Promise.all([scheduleUpdatePromise, taskUpdatePromise].filter(Boolean));
    } catch (e) {
      console.error('handleToggleSessionComplete error:', e);
      await fetchScheduleAndProfile(plannerDate);
    }
  };

  /**
   * Saves the user's daily scheduling window, high-focus hours, break length,
   * and daily study cap to the `profiles` table and updates local profile state.
   *
   * @param prefs - Updated scheduling preferences from the planner settings form.
   */
  const handleSavePreferences = async (prefs: SchedulingPreferences) => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      await supabase
        .from('profiles')
        .update({
          daily_start_time: prefs.startTime,
          daily_end_time: prefs.endTime,
          high_focus_start: prefs.highFocusStart,
          high_focus_end: prefs.highFocusEnd,
          preferred_break_duration: prefs.preferredBreakDuration,
          max_daily_study_minutes: prefs.maxDailyStudyMinutes,
        })
        .eq('id', user.id);

      setUserProfile((prev: any) => ({
        ...prev,
        daily_start_time: prefs.startTime,
        daily_end_time: prefs.endTime,
        high_focus_start: prefs.highFocusStart,
        high_focus_end: prefs.highFocusEnd,
        preferred_break_duration: prefs.preferredBreakDuration,
        max_daily_study_minutes: prefs.maxDailyStudyMinutes,
      }));
    } catch (e) {
      console.error('handleSavePreferences error:', e);
    }
  };

  // ---------------------------------------------------------------------------
  // Automated 15s Task Reminder Dispatcher
  // ---------------------------------------------------------------------------

  useEffect(() => {
    if (tasks.length === 0) return;

    /**
     * Scans active tasks with pending reminders whose `reminder_at` timestamp
     * has arrived, dispatches local/in-app/push notifications, and marks
     * `reminder_sent = true` in Supabase.
     */
    async function checkTaskReminders() {
      const now = Date.now();
      for (const t of tasks) {
        if (t.status === 'done' || !t.reminder_at || t.reminder_sent) continue;
        const remTime = new Date(t.reminder_at).getTime();

        if (now >= remTime) {
          // Dispatch due reminder directly to the user's Telegram chat
          const {
            data: { user },
          } = await supabase.auth.getUser();

          if (user) {
            sendTelegramNotification({
              userId: user.id,
              title: `Task Reminder: ${t.title}`,
              message: `Time to finish your task: "${t.title}" (Priority: ${t.priority.toUpperCase()}).`,
              category: 'task',
              actionUrl: '/tasks',
            }).catch(() => {});
          }

          // 3. Mark reminder_sent in Supabase
          try {
            await supabase
              .from('tasks')
              .update({ reminder_sent: true, updated_at: new Date().toISOString() })
              .eq('id', t.id);

            setTasks((prev) =>
              prev.map((item) => (item.id === t.id ? { ...item, reminder_sent: true } : item))
            );
          } catch (err) {
            console.error('Failed to update reminder_sent:', err);
          }
        }
      }
    }

    const interval = setInterval(checkTaskReminders, 15000);
    checkTaskReminders();
    return () => clearInterval(interval);
  }, [tasks, supabase]);

  // ---------------------------------------------------------------------------
  // Task Actions (Quick, Easy, Optimistic)
  // ---------------------------------------------------------------------------

  /**
   * 1-Tap Complete Checkbox toggle:
   * Instant toggle between 'done' and 'todo', synchronized with daily schedule
   */
  const toggleTaskDone = async (task: Task) => {
    const nextStatus: TaskStatus = task.status === 'done' ? 'todo' : 'done';
    const isCompleted = nextStatus === 'done';

    // Optimistic update for tasks
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? {
              ...t,
              status: nextStatus,
              completed_at: isCompleted ? new Date().toISOString() : null,
              updated_at: new Date().toISOString(),
            }
          : t
      )
    );

    // Optimistic update for daily planner sessions
    setScheduleItems((prev) =>
      prev.map((s) => (s.task_id === task.id ? { ...s, is_completed: isCompleted } : s))
    );
    setAllScheduleItems((prev) =>
      prev.map((s) => (s.task_id === task.id ? { ...s, is_completed: isCompleted } : s))
    );

    try {
      const uid = currentUser?.id ?? (await supabase.auth.getUser()).data.user?.id;
      const nowIso = new Date().toISOString();

      const updateTaskPromise = supabase
        .from('tasks')
        .update({
          status: nextStatus,
          completed_at: isCompleted ? nowIso : null,
          updated_at: nowIso,
        })
        .eq('id', task.id);

      const syncSchedulePromise = uid
        ? supabase
            .from('daily_schedule_items')
            .update({
              is_completed: isCompleted,
              updated_at: nowIso,
            })
            .eq('task_id', task.id)
            .eq('user_id', uid)
        : Promise.resolve({ error: null });

      const syncReminderPromise =
        nextStatus === 'done' && task.reminder_at
          ? supabase
              .from('scheduled_notifications')
              .update({ status: 'delivered', updated_at: nowIso })
              .eq('status', 'pending')
              .like('idempotency_key', `task_reminder_${task.id}_%`)
          : Promise.resolve({ error: null });

      const [taskRes] = await Promise.all([
        updateTaskPromise,
        syncSchedulePromise,
        syncReminderPromise.then(() => null, () => null),
      ]);

      if (taskRes.error) throw taskRes.error;

      if (isCompleted && task.folder_id && uid) {
        const targetFolder = folders.find((f) => f.id === task.folder_id);
        const updatedFolderTasks = tasks
          .map((t) => (t.id === task.id ? { ...t, status: 'done' as const } : t))
          .filter((t) => t.folder_id === task.folder_id);
        if (
          targetFolder &&
          updatedFolderTasks.length > 0 &&
          updatedFolderTasks.every((t) => t.status === 'done')
        ) {
          const cleaned = await cleanupCompletedFoldersAndPastExams(supabase, uid, {
            folders: [targetFolder],
            tasks: updatedFolderTasks,
            countdowns,
            silent: true,
          });
          if (cleaned.removedFolderIds.length > 0) {
            const rFolderSet = new Set(cleaned.removedFolderIds);
            const rTaskSet = new Set(cleaned.removedTaskIds);
            setFolders((prev) => prev.filter((f) => !rFolderSet.has(f.id)));
            setTasks((prev) => prev.filter((t) => !rTaskSet.has(t.id)));
            setSelectedFolderId((prev) => (prev && rFolderSet.has(prev) ? null : prev));
            setCleanupNotice(`Completed & cleared folder "${targetFolder.name}" — all tasks done.`);
          }
        }
      }
    } catch (e: unknown) {
      console.error('toggleTaskDone error:', e);
      // Rollback on error
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, status: task.status } : t))
      );
      setScheduleItems((prev) =>
        prev.map((s) => (s.task_id === task.id ? { ...s, is_completed: task.status === 'done' } : s))
      );
      setAllScheduleItems((prev) =>
        prev.map((s) => (s.task_id === task.id ? { ...s, is_completed: task.status === 'done' } : s))
      );
      setError(e instanceof Error ? e.message : 'Failed to update task');
    }
  };

  /**
   * Toggle in_progress state
   */
  const toggleInProgress = async (task: Task, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextStatus: TaskStatus = task.status === 'in_progress' ? 'todo' : 'in_progress';

    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id ? { ...t, status: nextStatus, updated_at: new Date().toISOString() } : t
      )
    );

    try {
      const { error: err } = await supabase
        .from('tasks')
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', task.id);
      if (err) throw err;
    } catch (e: unknown) {
      console.error('toggleInProgress error:', e);
      fetchTasks();
    }
  };

  /**
   * Reorders tasks inside a visible active group according to user choice,
   * automatically switches sorting to `custom`, updates UI optimistically, and
   * persists `sort_order` to Supabase.
   */
  const handleReorderTasks = async (subset: Task[], fromIndex: number, toIndex: number) => {
    const activeSubset = subset.filter((t) => t.status !== 'done');
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= activeSubset.length ||
      toIndex >= activeSubset.length ||
      fromIndex === toIndex
    ) {
      return;
    }

    handleSortChange('custom');

    const reordered = [...activeSubset];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);

    const newOrderMap = new Map<string, number>();
    reordered.forEach((item, idx) => {
      newOrderMap.set(item.id, (idx + 1) * 10);
    });

    const nowIso = new Date().toISOString();
    setTasks((prev) =>
      prev.map((t) =>
        newOrderMap.has(t.id) ? { ...t, sort_order: newOrderMap.get(t.id)!, updated_at: nowIso } : t
      )
    );

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      await Promise.all(
        Array.from(newOrderMap.entries()).map(([taskId, orderVal]) =>
          supabase
            .from('tasks')
            .update({ sort_order: orderVal, updated_at: nowIso })
            .eq('id', taskId)
            .eq('user_id', user.id)
        )
      );
    } catch (e) {
      console.error('handleReorderTasks error:', e);
    }
  };

  /**
   * Launches full-screen Deep Study Lockdown + Noise Guard mic testing directly
   * for any task card by ensuring a today schedule block exists and immediately
   * starting its lockdown timer inside AI Daily Planner.
   */
  const handleStartTaskFocus = async (task: Task, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const todayStr = toLocalDateStr(new Date());
    setPlannerDate(todayStr);
    if (tasksViewMode === 'classic') {
      setTasksViewMode('ai_folders');
      if (typeof window !== 'undefined') {
        localStorage.setItem('tasks_view_mode', 'ai_folders');
        window.dispatchEvent(new CustomEvent('tasks_view_mode_changed', { detail: 'ai_folders' }));
      }
    }
    setActiveMainTab('planner');

    const todaySessions = allScheduleItems.filter((s) => s.date === todayStr);
    const existing = todaySessions.find((s) => !s.is_completed && s.task_id === task.id);
    if (existing) {
      setAutoStartSessionRequest({ session: existing, nonce: Date.now() });
      syncAndroidFocusBlock(
        true,
        Math.max(15, existing.duration_minutes || task.estimated_duration || 45) * 60,
        existing.title || task.title
      );
      return;
    }

    const duration = Math.max(15, task.estimated_duration || 45);
    const now = new Date();
    const startMin = now.getHours() * 60 + now.getMinutes();
    const endMin = startMin + duration;
    const fmt = (m: number) => {
      const n = ((m % 1440) + 1440) % 1440;
      return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
    };

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      let sessionItem: DailyScheduleItem = {
        id: crypto.randomUUID(),
        user_id: user?.id || activeUserId || 'local',
        task_id: task.id,
        date: todayStr,
        start_time: fmt(startMin),
        end_time: fmt(endMin),
        duration_minutes: duration,
        session_type: 'task',
        title: task.title,
        difficulty: task.difficulty || 'medium',
        is_completed: false,
        is_locked: false,
        actual_duration_minutes: 0,
        sort_order: todaySessions.length,
        task,
      };

      if (user) {
        const { data: inserted } = await supabase
          .from('daily_schedule_items')
          .insert({
            user_id: user.id,
            date: todayStr,
            task_id: task.id,
            session_type: 'task',
            start_time: sessionItem.start_time,
            end_time: sessionItem.end_time,
            duration_minutes: duration,
            title: task.title,
            difficulty: sessionItem.difficulty,
            is_locked: false,
            is_completed: false,
            actual_duration_minutes: 0,
            sort_order: todaySessions.length,
          })
          .select()
          .single();

        if (inserted) {
          sessionItem = { ...(inserted as DailyScheduleItem), task };
        }
      }

      setAllScheduleItems((prev) => [...prev, sessionItem]);
      setScheduleItems((prev) => [...prev, sessionItem]);
      setAutoStartSessionRequest({ session: sessionItem, nonce: Date.now() });
      syncAndroidFocusBlock(true, duration * 60, sessionItem.title || task.title);
    } catch (err) {
      console.error('handleStartTaskFocus error:', err);
    }
  };

  // ---------------------------------------------------------------------------
  // Folder Handlers (Create, Edit, Delete, Select)
  // ---------------------------------------------------------------------------

  /**
   * Opens the folder modal in create mode.
   */
  const handleOpenCreateFolder = () => {
    setEditingFolder(null);
    setIsFolderModalOpen(true);
  };

  /**
   * Opens the folder modal pre-populated with an existing folder for editing.
   *
   * @param folder - Folder record to edit.
   * @param e - Click event (stopped from bubbling to accordion toggle).
   */
  const handleOpenEditFolder = (folder: TaskFolder, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingFolder(folder);
    setIsFolderModalOpen(true);
  };

  /**
   * Opens the delete confirmation dialog for the specified subject folder.
   *
   * @param folder - Folder selected for deletion or clearing.
   * @param e - Click event (stopped from bubbling to accordion toggle).
   */
  const handleOpenDeleteFolder = (folder: TaskFolder, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletingFolder(folder);
  };

  /**
   * Prepares to add a new lesson/task inside the chosen folder: in `classic`
   * mode focuses the quick-add bar scoped to that folder; in `ai_folders` mode
   * opens the unified task modal pre-assigned to that folder.
   *
   * @param folder - Target subject folder.
   * @param e - Click event (stopped from bubbling to card selection).
   */
  const handleAddLessonToFolder = (folder: TaskFolder, e: React.MouseEvent) => {
    e.stopPropagation();
    if (tasksViewMode === 'classic') {
      setSelectedFolderId(folder.id);
      setQuickFolderId(folder.id);
      setShowQuickOptions(true);
      quickInputRef.current?.focus();
    } else {
      openCreateTaskModal(folder.id);
    }
  };

  /** Saves today's hours available & mood check-in to profiles for psychology-aware planning. */
  const handleSaveDailyCheckIn = async (nextMood: 'great' | 'normal' | 'low', nextHours: number) => {
    setDailyMood(nextMood);
    setDailyHoursAvailable(nextHours);
    if (!activeUserId) return;
    setSavingCheckIn(true);
    try {
      const todayIso = toLocalDateStr(new Date());
      await supabase
        .from('profiles')
        .update({
          daily_mood: nextMood,
          daily_mood_date: todayIso,
          daily_hours_available: nextHours,
          updated_at: new Date().toISOString(),
        })
        .eq('id', activeUserId);
    } finally {
      setSavingCheckIn(false);
    }
  };

  /**
   * Creates a new subject folder or updates `editingFolder` in Supabase and
   * syncs the `folders` state.
   *
   * @param data - Folder name, description, exam/due date, color, icon, and subject affinity.
   */
  const handleSaveFolder = async (data: {
    name: string;
    description: string;
    dueDate: string | null;
    color: string;
    icon: string;
    affinity: 'love' | 'neutral' | 'heavy';
    folderType: FolderType;
  }) => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error('You must be logged in to manage folders.');

    if (editingFolder) {
      const { data: updated, error: err } = await supabase
        .from('task_folders')
        .update({
          name: data.name,
          description: data.description || null,
          due_date: data.dueDate,
          color: data.color,
          icon: data.icon,
          folder_type: data.folderType,
          affinity: data.affinity,
          updated_at: new Date().toISOString(),
        })
        .eq('id', editingFolder.id)
        .select()
        .single();

      if (err) throw err;
      setFolders((prev) =>
        prev.map((f) => (f.id === editingFolder.id ? (updated as TaskFolder) : f))
      );
      setEditingFolder(null);
    } else {
      const { data: created, error: err } = await supabase
        .from('task_folders')
        .insert({
          user_id: user.id,
          name: data.name,
          description: data.description || null,
          due_date: data.dueDate,
          color: data.color,
          icon: data.icon,
          folder_type: data.folderType,
          affinity: data.affinity,
        })
        .select()
        .single();

      if (err) throw err;
      const newFolder = created as TaskFolder;
      setFolders((prev) => (prev.some((f) => f.id === newFolder.id) ? prev : [newFolder, ...prev]));
      setSelectedFolderId(newFolder.id);
      setTaskModalFolderId(newFolder.id);
    }
  };

  /**
   * Optimistically deletes or clears a subject folder (either deleting its tasks
   * and scheduled reminders/sessions or unlinking tasks to General) and rolls
   * back all state slices if the Supabase mutation fails.
   *
   * @param mode - Chosen deletion behavior (`clear_tasks_only`, `delete_folder_and_tasks`, or `delete_folder_keep_tasks`).
   */
  const handleDeleteFolder = async (mode: DeleteFolderMode) => {
    if (!deletingFolder) return;
    const folderId = deletingFolder.id;
    const shouldDeleteTasks = mode === 'clear_tasks_only' || mode === 'delete_folder_and_tasks';
    const shouldDeleteFolder = mode !== 'clear_tasks_only';

    const prevTasks = tasks;
    const prevFolders = folders;
    const prevScheduleItems = scheduleItems;
    const prevAllScheduleItems = allScheduleItems;
    const prevSelectedFolderId = selectedFolderId;

    const folderTasks = tasks.filter((t) => t.folder_id === folderId);
    const deletedTaskIds = new Set(folderTasks.map((t) => t.id));

    // Optimistic UI update before awaiting server mutations
    if (shouldDeleteTasks) {
      setTasks((prev) => prev.filter((t) => t.folder_id !== folderId));
      if (deletedTaskIds.size > 0) {
        setScheduleItems((prev) => prev.filter((s) => !s.task_id || !deletedTaskIds.has(s.task_id)));
        setAllScheduleItems((prev) => prev.filter((s) => !s.task_id || !deletedTaskIds.has(s.task_id)));
      }
    } else {
      setTasks((prev) =>
        prev.map((t) => (t.folder_id === folderId ? { ...t, folder_id: null } : t))
      );
    }
    if (shouldDeleteFolder) {
      setFolders((prev) => prev.filter((f) => f.id !== folderId));
      if (selectedFolderId === folderId) {
        setSelectedFolderId(null);
      }
    }
    setDeletingFolder(null);

    try {
      if (shouldDeleteTasks) {
        const { error: delTasksErr } = await supabase
          .from('tasks')
          .delete()
          .eq('folder_id', folderId);
        if (delTasksErr) throw delTasksErr;
        if (deletedTaskIds.size > 0) {
          const reminderTasks = folderTasks.filter((t) => Boolean(t.reminder_at));
          if (reminderTasks.length > 0) {
            await Promise.all(
              reminderTasks.map((rt) =>
                supabase
                  .from('scheduled_notifications')
                  .delete()
                  .like('idempotency_key', `task_reminder_${rt.id}_%`)
                  .then(
                    () => {},
                    () => {}
                  )
              )
            );
          }
        }
      } else {
        const { error: unlinkErr } = await supabase
          .from('tasks')
          .update({ folder_id: null, updated_at: new Date().toISOString() })
          .eq('folder_id', folderId);
        if (unlinkErr) throw unlinkErr;
      }

      if (shouldDeleteFolder) {
        try {
          const { data: matRows } = await supabase
            .from('curriculum_materials')
            .select('storage_path')
            .eq('folder_id', folderId);
          const storagePaths = ((matRows as Array<{ storage_path?: string | null }>) || [])
            .map((r) => r.storage_path)
            .filter((p): p is string => Boolean(p));
          if (storagePaths.length > 0) {
            await supabase.storage.from(CURRICULUM_STORAGE_BUCKET).remove(storagePaths);
          }
        } catch { }
        const { error: err } = await supabase.from('task_folders').delete().eq('id', folderId);
        if (err) throw err;
      }
    } catch (err: unknown) {
      // Rollback optimistic mutations on error
      setTasks(prevTasks);
      setFolders(prevFolders);
      setScheduleItems(prevScheduleItems);
      setAllScheduleItems(prevAllScheduleItems);
      setSelectedFolderId(prevSelectedFolderId);
      console.error('Delete folder error:', err);
      setError(err instanceof Error ? err.message : 'Failed to delete folder');
    }
  };

  /**
   * Quick Add Task (Classic Mode)
   */
  const handleQuickAdd = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const title = quickTitle.trim();
    if (!title || submittingQuick) return;

    setSubmittingQuick(true);
    setError(null);

    const savedQuickDesc = quickDescription;
    const savedQuickDue = quickDueDate;
    const savedQuickRem = quickReminderAt;
    const savedQuickPriority = quickPriority;
    const reminderDateISO = quickReminderAt ? new Date(quickReminderAt).toISOString() : null;
    const targetFolderId =
      quickFolderId || (selectedFolderId && selectedFolderId !== 'unfiled' ? selectedFolderId : null) || null;

    let tempId: string | null = null;
    try {
      const uid = currentUser?.id ?? (await supabase.auth.getUser()).data.user?.id;
      if (!uid) throw new Error('You must be logged in to create tasks.');

      const nowIso = new Date().toISOString();
      tempId = `temp-task-${Date.now()}`;
      const optimisticTask: Task = {
        id: tempId,
        user_id: uid,
        folder_id: targetFolderId,
        title,
        description: savedQuickDesc.trim() || null,
        priority: savedQuickPriority,
        difficulty: quickDifficulty,
        estimated_duration: Number(quickEstimatedDuration) || 30,
        status: 'todo' as TaskStatus,
        due_date: savedQuickDue || null,
        reminder_at: reminderDateISO,
        reminder_sent: false,
        completed_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      };

      // Optimistic insert + clear form right away
      setTasks((prev) => [optimisticTask, ...prev]);
      setQuickTitle('');
      setQuickDescription('');
      setQuickDueDate('');
      setQuickReminderAt('');
      setQuickPriority('medium');
      setShowQuickOptions(false);

      const { data, error: err } = await supabase
        .from('tasks')
        .insert({
          user_id: uid,
          folder_id: targetFolderId,
          title,
          description: savedQuickDesc.trim() || null,
          priority: savedQuickPriority,
          difficulty: quickDifficulty,
          estimated_duration: Number(quickEstimatedDuration) || 30,
          status: 'todo' as TaskStatus,
          due_date: savedQuickDue || null,
          reminder_at: reminderDateISO,
          reminder_sent: false,
        })
        .select()
        .single();

      if (err) throw err;

      const newTask = data as Task;
      setTasks((prev) => {
        const withoutTemp = prev.filter((t) => t.id !== tempId && t.id !== newTask.id);
        return [newTask, ...withoutTemp];
      });

      if (reminderDateISO && new Date(reminderDateISO).getTime() > Date.now()) {
        scheduleBackgroundNotification({
          userId: uid,
          idempotencyKey: `task_reminder_${newTask.id}_${reminderDateISO}`,
          title: `⏰ Task Reminder: ${newTask.title}`,
          message: `Time to finish your task: "${newTask.title}"! Priority: ${newTask.priority.toUpperCase()}`,
          category: 'task',
          actionUrl: '/tasks',
          scheduledFor: new Date(reminderDateISO),
        }).catch(() => { });
      }

      try {
        const folderName = targetFolderId ? foldersMap.get(targetFolderId)?.name : null;
        sendTelegramNotification({
          userId: uid,
          title: folderName ? `Lesson added to "${folderName}"` : 'Task Created',
          message: reminderDateISO
            ? `Task "${newTask.title}" added with Telegram reminder.`
            : `Task "${newTask.title}" added to your list.`,
          category: 'task',
          actionUrl: '/tasks',
        }).catch(() => {});
      } catch { }

      quickInputRef.current?.focus();
    } catch (err: unknown) {
      if (tempId) {
        const rollbackId = tempId;
        setTasks((prev) => prev.filter((t) => t.id !== rollbackId));
        setQuickTitle(title);
      }
      console.error('Create task error:', err);
      setError(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      setSubmittingQuick(false);
    }
  };

  // -------------------------------------------------------------------------
  // Quick-Add Presets & Unified Task Modal Handlers
  // -------------------------------------------------------------------------

  /**
   * Sets or clears `quickDueDate` in the Classic quick-add bar using relative
   * local calendar presets (`today`, `tomorrow`, or `clear`).
   *
   * @param preset - Date preset option.
   */
  const setQuickDatePreset = (preset: 'today' | 'tomorrow' | 'clear') => {
    const now = new Date();
    if (preset === 'today') {
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
        now.getDate()
      ).padStart(2, '0')}`;
      setQuickDueDate(todayStr);
    } else if (preset === 'tomorrow') {
      const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const tomorrowStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(tomorrow.getDate()).padStart(2, '0')}`;
      setQuickDueDate(tomorrowStr);
    } else {
      setQuickDueDate('');
    }
  };

  /**
   * Sets `quickReminderAt` using a relative time preset (`1h`, `tonight`, or
   * `tomorrow_9am`) formatted for `datetime-local`, and prompts for browser
   * notification permission if not yet granted.
   *
   * @param preset - Reminder preset option.
   */
  const setQuickReminderPreset = async (preset: '1h' | 'tonight' | 'tomorrow_9am') => {
    const now = new Date();
    let target = new Date();

    if (preset === '1h') {
      target = new Date(now.getTime() + 60 * 60 * 1000);
    } else if (preset === 'tonight') {
      target.setHours(20, 0, 0, 0);
      if (target.getTime() <= now.getTime()) {
        target = new Date(now.getTime() + 2 * 60 * 60 * 1000);
      }
    } else if (preset === 'tomorrow_9am') {
      target.setDate(target.getDate() + 1);
      target.setHours(9, 0, 0, 0);
    }

    const offset = target.getTimezoneOffset() * 60000;
    setQuickReminderAt(new Date(target.getTime() - offset).toISOString().slice(0, 16));
  };

  /**
   * Open Create Task Modal (Matching Image 2)
   */
  const openCreateTaskModal = (folderId?: string) => {
    setTaskModalMode('create');
    setEditingTaskId(null);
    setTaskModalFolderId(folderId || (selectedFolderId && selectedFolderId !== 'unfiled' ? selectedFolderId : ''));
    setTaskModalTitle('');
    setTaskModalDescription('');
    setTaskModalPriority('medium');
    setTaskModalDifficulty('medium');
    setTaskModalEstimatedDuration(30);
    setTaskModalDueDate('');
    setTaskModalReminderAt('');
    setTaskModalStatus('todo');
    setIsTaskModalOpen(true);
  };

  /**
   * Open Edit Task Modal (Matching Image 2)
   */
  const openEditModal = (task: Task, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setTaskModalMode('edit');
    setEditingTaskId(task.id);
    setTaskModalFolderId(task.folder_id || '');
    setTaskModalTitle(task.title);
    setTaskModalDescription(task.description || '');
    setTaskModalPriority(task.priority);
    setTaskModalDifficulty(task.difficulty || 'medium');
    setTaskModalEstimatedDuration(task.estimated_duration || 30);
    setTaskModalDueDate(task.due_date ? task.due_date.slice(0, 10) : '');
    setTaskModalStatus(task.status);

    if (task.reminder_at) {
      try {
        const d = new Date(task.reminder_at);
        const offset = d.getTimezoneOffset() * 60000;
        setTaskModalReminderAt(new Date(d.getTime() - offset).toISOString().slice(0, 16));
      } catch {
        setTaskModalReminderAt('');
      }
    } else {
      setTaskModalReminderAt('');
    }

    setIsTaskModalOpen(true);
  };

  /**
   * Unified Save Handler for Create & Edit Task Modal
   */
  const saveTaskModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskModalTitle.trim() || savingTaskModal) return;

    setSavingTaskModal(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error('You must be logged in to manage tasks.');

      const reminderDateISO = taskModalReminderAt ? new Date(taskModalReminderAt).toISOString() : null;
      const targetFolderId = taskModalFolderId || null;

      if (taskModalMode === 'create') {
        const payload = {
          user_id: user.id,
          folder_id: targetFolderId,
          title: taskModalTitle.trim(),
          description: taskModalDescription.trim() || null,
          priority: taskModalPriority,
          status: taskModalStatus,
          difficulty: taskModalDifficulty,
          estimated_duration: Number(taskModalEstimatedDuration) || 30,
          due_date: taskModalDueDate || null,
          reminder_at: reminderDateISO,
          reminder_sent: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        const { data, error: err } = await supabase
          .from('tasks')
          .insert(payload)
          .select()
          .single();

        if (err) throw err;

        const newTask = data as Task;
        setTasks((prev) => (prev.some((t) => t.id === newTask.id) ? prev : [newTask, ...prev]));

        // Auto-expand folder so the newly created task is visible
        if (targetFolderId) {
          setExpandedFolders((prev) => ({ ...prev, [targetFolderId]: true }));
        } else {
          setExpandedFolders((prev) => ({ ...prev, unfiled: true }));
        }

        if (reminderDateISO && new Date(reminderDateISO).getTime() > Date.now()) {
          scheduleBackgroundNotification({
            userId: user.id,
            idempotencyKey: `task_reminder_${newTask.id}_${reminderDateISO}`,
            title: `⏰ Task Reminder: ${newTask.title}`,
            message: `Time to finish: "${newTask.title}"! Priority: ${newTask.priority.toUpperCase()}`,
            category: 'task',
            actionUrl: '/tasks',
            scheduledFor: new Date(reminderDateISO),
          }).catch(() => { });
        }
      } else if (taskModalMode === 'edit' && editingTaskId) {
        const isCompleted = taskModalStatus === 'done';
        const existingTask = tasks.find((t) => t.id === editingTaskId);

        const { error: err } = await supabase
          .from('tasks')
          .update({
            folder_id: targetFolderId,
            title: taskModalTitle.trim(),
            description: taskModalDescription.trim() || null,
            priority: taskModalPriority,
            status: taskModalStatus,
            difficulty: taskModalDifficulty,
            estimated_duration: Number(taskModalEstimatedDuration) || 30,
            due_date: taskModalDueDate || null,
            reminder_at: reminderDateISO,
            reminder_sent:
              reminderDateISO !== existingTask?.reminder_at ? false : existingTask?.reminder_sent,
            completed_at: isCompleted
              ? existingTask?.completed_at || new Date().toISOString()
              : null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingTaskId)
          .eq('user_id', user.id);

        if (err) throw err;

        // Also update daily_schedule_items in DB
        await supabase
          .from('daily_schedule_items')
          .update({
            title: taskModalTitle.trim(),
            difficulty: taskModalDifficulty,
            duration_minutes: Number(taskModalEstimatedDuration) || 30,
            is_completed: isCompleted,
            updated_at: new Date().toISOString(),
          })
          .eq('task_id', editingTaskId)
          .eq('user_id', user.id);

        setTasks((prev) =>
          prev.map((t) =>
            t.id === editingTaskId
              ? {
                  ...t,
                  folder_id: targetFolderId,
                  title: taskModalTitle.trim(),
                  description: taskModalDescription.trim() || null,
                  priority: taskModalPriority,
                  status: taskModalStatus,
                  difficulty: taskModalDifficulty,
                  estimated_duration: Number(taskModalEstimatedDuration) || 30,
                  due_date: taskModalDueDate || null,
                  reminder_at: reminderDateISO,
                  reminder_sent:
                    reminderDateISO !== existingTask?.reminder_at ? false : existingTask?.reminder_sent,
                  completed_at: isCompleted ? new Date().toISOString() : null,
                  updated_at: new Date().toISOString(),
                }
              : t
          )
        );

        setScheduleItems((prev) =>
          prev.map((s) =>
            s.task_id === editingTaskId
              ? {
                  ...s,
                  title: taskModalTitle.trim(),
                  difficulty: taskModalDifficulty,
                  duration_minutes: Number(taskModalEstimatedDuration) || 30,
                  is_completed: isCompleted,
                }
              : s
          )
        );

        setAllScheduleItems((prev) =>
          prev.map((s) =>
            s.task_id === editingTaskId
              ? {
                  ...s,
                  title: taskModalTitle.trim(),
                  difficulty: taskModalDifficulty,
                  duration_minutes: Number(taskModalEstimatedDuration) || 30,
                  is_completed: isCompleted,
                }
              : s
          )
        );

        if (isCompleted && targetFolderId) {
          const targetFolder = folders.find((f) => f.id === targetFolderId);
          const updatedFolderTasks = tasks
            .map((t) =>
              t.id === editingTaskId
                ? { ...t, folder_id: targetFolderId, status: 'done' as const }
                : t
            )
            .filter((t) => t.folder_id === targetFolderId);
          if (
            targetFolder &&
            updatedFolderTasks.length > 0 &&
            updatedFolderTasks.every((t) => t.status === 'done')
          ) {
            const cleaned = await cleanupCompletedFoldersAndPastExams(supabase, user.id, {
              folders: [targetFolder],
              tasks: updatedFolderTasks,
              countdowns,
              silent: true,
            });
            if (cleaned.removedFolderIds.length > 0) {
              const rFolderSet = new Set(cleaned.removedFolderIds);
              const rTaskSet = new Set(cleaned.removedTaskIds);
              setFolders((prev) => prev.filter((f) => !rFolderSet.has(f.id)));
              setTasks((prev) => prev.filter((t) => !rTaskSet.has(t.id)));
              setSelectedFolderId((prev) => (prev && rFolderSet.has(prev) ? null : prev));
              setCleanupNotice(`Completed & cleared folder "${targetFolder.name}" — all tasks done.`);
            }
          }
        }
      }

      setIsTaskModalOpen(false);
    } catch (e: unknown) {
      console.error('saveTaskModal error:', e);
      setError(e instanceof Error ? e.message : 'Failed to save task');
    } finally {
      setSavingTaskModal(false);
    }
  };

  /**
   * Delete Task
   */
  const deleteTask = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (deletingTaskId === id) return;
    const taskToDelete = tasks.find((t) => t.id === id);
    const prevTasks = tasks;
    const prevScheduleItems = scheduleItems;
    const prevAllScheduleItems = allScheduleItems;
    setDeletingTaskId(id);
    try {
      setTasks((prev) => prev.filter((t) => t.id !== id));
      setScheduleItems((prev) => prev.filter((s) => s.task_id !== id));
      setAllScheduleItems((prev) => prev.filter((s) => s.task_id !== id));

      await supabase.from('daily_schedule_items').delete().eq('task_id', id);
      const { error: err } = await supabase.from('tasks').delete().eq('id', id);
      if (err) throw err;
      if (taskToDelete?.reminder_at) {
        try {
          await supabase
            .from('scheduled_notifications')
            .delete()
            .like('idempotency_key', `task_reminder_${id}_%`);
        } catch {}
      }
    } catch (e: unknown) {
      setTasks(prevTasks);
      setScheduleItems(prevScheduleItems);
      setAllScheduleItems(prevAllScheduleItems);
      setError(e instanceof Error ? e.message : 'Failed to delete task');
    } finally {
      setDeletingTaskId(null);
    }
  };

  /**
   * Delete all completed tasks
   */
  const clearCompletedTasks = async () => {
    if (isClearingCompleted) return;
    const doneIds = tasks.filter((t) => t.status === 'done').map((t) => t.id);
    if (doneIds.length === 0) {
      setConfirmClearDone(false);
      return;
    }

    const doneIdSet = new Set(doneIds);
    setConfirmClearDone(false);
    setIsClearingCompleted(true);
    try {
      setTasks((prev) => prev.filter((t) => t.status !== 'done'));
      setScheduleItems((prev) => prev.filter((s) => !s.task_id || !doneIdSet.has(s.task_id)));
      setAllScheduleItems((prev) => prev.filter((s) => !s.task_id || !doneIdSet.has(s.task_id)));
      const { error: err } = await supabase.from('tasks').delete().in('id', doneIds);
      if (err) throw err;
    } catch (e: unknown) {
      fetchTasks();
      fetchScheduleAndProfile(plannerDate);
      setError(e instanceof Error ? e.message : 'Failed to clear completed tasks');
    } finally {
      setIsClearingCompleted(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Folder Mappings & Stats
  // ---------------------------------------------------------------------------

  const foldersMap = useMemo(() => {
    const map = new Map<string, TaskFolder>();
    for (const f of folders) {
      map.set(f.id, f);
    }
    return map;
  }, [folders]);

  const folderStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { total: number; done: number; percent: number; remainingMinutes: number; totalMinutes: number }
    >();
    for (const f of folders) {
      const inFolder = tasks.filter((t) => t.folder_id === f.id);
      const done = inFolder.filter((t) => t.status === 'done').length;
      const total = inFolder.length;
      const percent = total > 0 ? Math.round((done / total) * 100) : 0;
      const durationSummary = computeFolderDurationSummary(inFolder);
      map.set(f.id, {
        total,
        done,
        percent,
        remainingMinutes: durationSummary.remainingMinutes,
        totalMinutes: durationSummary.totalMinutes,
      });
    }
    return map;
  }, [folders, tasks]);

  const unfiledCount = useMemo(
    () => tasks.filter((t) => !t.folder_id).length,
    [tasks]
  );

  const activeFolder = selectedFolderId && selectedFolderId !== 'unfiled' ? foldersMap.get(selectedFolderId) : null;

  // ---------------------------------------------------------------------------
  // Filtered & Smart Sorted Tasks
  // ---------------------------------------------------------------------------

  const taskStats = useMemo(() => {
    const relevantTasks = selectedFolderId
      ? selectedFolderId === 'unfiled'
        ? tasks.filter((t) => !t.folder_id)
        : tasks.filter((t) => t.folder_id === selectedFolderId)
      : tasks;

    const total = relevantTasks.length;
    const done = relevantTasks.filter((t) => t.status === 'done').length;
    const active = total - done;
    const overdue = relevantTasks.filter((t) => isTaskOverdue(t, t.folder_id ? foldersMap.get(t.folder_id) : undefined)).length;
    const today = relevantTasks.filter((t) => isTaskDueToday(t, t.folder_id ? foldersMap.get(t.folder_id) : undefined) || isTaskOverdue(t, t.folder_id ? foldersMap.get(t.folder_id) : undefined)).length;
    const upcoming = relevantTasks.filter(
      (t) => {
        const folder = t.folder_id ? foldersMap.get(t.folder_id) : undefined;
        const effDate = getEffectiveDueDate(t, folder);
        return t.status !== 'done' && effDate && !isTaskOverdue(t, folder) && !isTaskDueToday(t, folder);
      }
    ).length;
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;

    return { total, done, active, overdue, today, upcoming, percent, allTasksTotal: tasks.length };
  }, [tasks, selectedFolderId, foldersMap]);

  const displayedTasks = useMemo(() => {
    // 0. Folder Filter (if a folder is active)
    let list = tasks;
    if (selectedFolderId) {
      if (selectedFolderId === 'unfiled') {
        list = list.filter((t) => !t.folder_id);
      } else {
        list = list.filter((t) => t.folder_id === selectedFolderId);
      }
    }

    // 1. Priority Filter
    if (filterPriority) {
      list = list.filter((t) => t.priority === filterPriority);
    }

    // 2. Tab Filter
    if (activeTab === 'today') {
      list = list.filter((t) => {
        const folder = t.folder_id ? foldersMap.get(t.folder_id) : undefined;
        return t.status !== 'done' && (isTaskDueToday(t, folder) || isTaskOverdue(t, folder));
      });
    } else if (activeTab === 'upcoming') {
      list = list.filter((t) => {
        const folder = t.folder_id ? foldersMap.get(t.folder_id) : undefined;
        const effDate = getEffectiveDueDate(t, folder);
        return t.status !== 'done' && effDate && !isTaskOverdue(t, folder) && !isTaskDueToday(t, folder);
      });
    } else if (activeTab === 'done') {
      list = list.filter((t) => t.status === 'done');
    }

    // 3. Sorting Algorithm (clone first so state `tasks` is never mutated)
    return [...list].sort((a, b) => {
      // Keep done tasks at the very bottom unless in 'done' tab
      if (activeTab !== 'done') {
        if (a.status === 'done' && b.status !== 'done') return 1;
        if (a.status !== 'done' && b.status === 'done') return -1;
      }

      const folderA = a.folder_id ? foldersMap.get(a.folder_id) : undefined;
      const folderB = b.folder_id ? foldersMap.get(b.folder_id) : undefined;

      // PEDAGOGICAL LESSON SEQUENCING:
      // If both tasks belong to the same subject or study folder:
      if (sortBy === 'custom') {
        return compareTasksByCustomOrder(a, b);
      }

      // Earlier lessons MUST strictly precede later lessons (Lesson 1 < Lesson 2 < Lesson 5)
      const lessonA = extractLessonSequence(a.title, folderA?.name);
      const lessonB = extractLessonSequence(b.title, folderB?.name);

      if (
        lessonA.seriesKey === lessonB.seriesKey &&
        lessonA.sequenceNumber !== null &&
        lessonB.sequenceNumber !== null &&
        lessonA.sequenceNumber !== lessonB.sequenceNumber
      ) {
        return lessonA.sequenceNumber - lessonB.sequenceNumber;
      }

      if (sortBy === 'smart') {
        const scoreA = calculateTaskScore(a, folderA);
        const scoreB = calculateTaskScore(b, folderB);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }

      if (sortBy === 'due_date') {
        const dateA = getEffectiveDueDate(a, folderA);
        const dateB = getEffectiveDueDate(b, folderB);
        if (!dateA && !dateB) return 0;
        if (!dateA) return 1;
        if (!dateB) return -1;
        return dateA.localeCompare(dateB);
      }

      if (sortBy === 'priority') {
        const weight: Record<TaskPriority, number> = { urgent: 4, high: 3, medium: 2, low: 1 };
        return weight[b.priority] - weight[a.priority];
      }

      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [tasks, selectedFolderId, filterPriority, activeTab, sortBy, foldersMap]);

  // Separate active vs completed for clean sectioning in 'all' view
  const activeDisplayed = useMemo(
    () => displayedTasks.filter((t) => t.status !== 'done'),
    [displayedTasks]
  );
  const doneDisplayed = useMemo(
    () => displayedTasks.filter((t) => t.status === 'done'),
    [displayedTasks]
  );

  const overdueList = useMemo(
    () =>
      activeDisplayed.filter((t) =>
        isTaskOverdue(t, t.folder_id ? foldersMap.get(t.folder_id) : undefined)
      ),
    [activeDisplayed, foldersMap]
  );
  const nonOverdueList = useMemo(
    () =>
      activeDisplayed.filter(
        (t) => !isTaskOverdue(t, t.folder_id ? foldersMap.get(t.folder_id) : undefined)
      ),
    [activeDisplayed, foldersMap]
  );

  const examSurvival = useMemo(
    () => computeExamSurvivalState({ folders, tasks, countdowns }),
    [folders, tasks, countdowns]
  );

  // High-priority Focus Spotlight items (overdue, due today, or actively in progress)
  const focusSpotlightTasks = useMemo(() => {
    const scope = selectedFolderId
      ? selectedFolderId === 'unfiled'
        ? tasks.filter((t) => !t.folder_id)
        : tasks.filter((t) => t.folder_id === selectedFolderId)
      : tasks;

    return scope
      .filter((t) => {
        if (t.status === 'done') return false;
        const folder = t.folder_id ? foldersMap.get(t.folder_id) : undefined;
        return (
          t.status === 'in_progress' ||
          isTaskOverdue(t, folder) ||
          isTaskDueToday(t, folder)
        );
      })
      .sort((a, b) => {
        if (a.status === 'in_progress' && b.status !== 'in_progress') return -1;
        if (b.status === 'in_progress' && a.status !== 'in_progress') return 1;
        const fA = a.folder_id ? foldersMap.get(a.folder_id) : undefined;
        const fB = b.folder_id ? foldersMap.get(b.folder_id) : undefined;
        return calculateTaskScore(b, fB) - calculateTaskScore(a, fA);
      });
  }, [tasks, selectedFolderId, foldersMap]);

  const progressRingCircumference = 2 * Math.PI * 18;
  const progressRingOffset =
    progressRingCircumference - (taskStats.percent / 100) * progressRingCircumference;

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="text-slate-100 w-full max-w-6xl mx-auto pb-4">
      {/* ── HERO HEADER ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5 pt-1">
        <div className="flex items-center gap-3.5 min-w-0">
          {/* Circular Completion Ring */}
          <div
            className="relative w-12 h-12 shrink-0 flex items-center justify-center rounded-2xl bg-slate-900/90 border border-slate-800 shadow-sm"
            aria-label={`${taskStats.percent}% tasks completed`}
          >
            <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44">
              <circle
                cx="22"
                cy="22"
                r="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.5"
                className="text-slate-800"
              />
              <circle
                cx="22"
                cy="22"
                r="18"
                fill="none"
                stroke="url(#tasksHeroRingGrad)"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={progressRingCircumference}
                strokeDashoffset={progressRingOffset}
                className="transition-all duration-500"
              />
              <defs>
                <linearGradient id="tasksHeroRingGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#3b82f6" />
                  <stop offset="100%" stopColor="#10b981" />
                </linearGradient>
              </defs>
            </svg>
            <span className="absolute text-[10px] font-bold text-white tabular-nums">
              {taskStats.percent}%
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Tasks
              </h1>
              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800/90 text-slate-300 font-medium border border-slate-700/70">
                {taskStats.active} open
              </span>
              {taskStats.overdue > 0 && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-500/15 text-red-300 font-semibold border border-red-500/30">
                  {taskStats.overdue} overdue
                </span>
              )}
              {taskStats.today > 0 && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 font-semibold border border-blue-500/30 hidden sm:inline-flex">
                  {taskStats.today} due today
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5 truncate">
              {loading
                ? 'Syncing workspace...'
                : taskStats.total === 0
                ? 'Organize subjects, study plans & daily tasks cleanly'
                : `${taskStats.done} of ${taskStats.total} completed across ${folders.length} ${folders.length === 1 ? 'folder' : 'folders'}`}
            </p>
          </div>
        </div>

        {/* Consolidated Primary CTA + AI & Tools Menu */}
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-end shrink-0">
          {tasksViewMode === 'ai_folders' && (
            <div className="relative" ref={toolsMenuRef}>
              <button
                type="button"
                onClick={() => setIsToolsMenuOpen((prev) => !prev)}
                aria-expanded={isToolsMenuOpen}
                aria-haspopup="menu"
                className="px-3.5 py-2.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 text-slate-200 hover:text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition-all border border-slate-700/80 shadow-sm active:scale-95"
              >
                <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
                <span>AI &amp; Tools</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    isToolsMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {isToolsMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-60 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-lg p-1.5 z-40 space-y-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      setIsCurriculumModalOpen(true);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-cyan-500/15 text-left flex items-center gap-2.5 text-xs font-semibold text-cyan-200 transition-colors"
                  >
                    <GraduationCap className="w-4 h-4 text-cyan-400 shrink-0" />
                    <div>
                      <p className="leading-tight">AI Course Builder</p>
                      <p className="text-[10px] font-normal text-slate-400">
                        Generate full study curriculum
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      setIsSyllabusModalOpen(true);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-purple-500/15 text-left flex items-center gap-2.5 text-xs font-semibold text-purple-200 transition-colors"
                  >
                    <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
                    <div>
                      <p className="leading-tight">AI Syllabus Scanner</p>
                      <p className="text-[10px] font-normal text-slate-400">
                        Turn notes or PDFs into lessons
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      handleOpenCreateFolder();
                    }}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-blue-500/15 text-left flex items-center gap-2.5 text-xs font-semibold text-slate-200 transition-colors"
                  >
                    <FolderPlus className="w-4 h-4 text-blue-400 shrink-0" />
                    <span>New Subject Folder</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={isExportingPdf}
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      handleExportSchedulePdf();
                    }}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-slate-800 text-left flex items-center gap-2.5 text-xs font-semibold text-slate-200 transition-colors disabled:opacity-50"
                  >
                    {isExportingPdf ? (
                      <Loader2 className="w-4 h-4 animate-spin text-purple-400 shrink-0" />
                    ) : (
                      <FileDown className="w-4 h-4 text-purple-400 shrink-0" />
                    )}
                    <span>Export Schedule PDF</span>
                  </button>

                  {folders.length > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        if (Object.values(expandedFolders).some(Boolean)) {
                          handleCollapseAll();
                        } else {
                          handleExpandAll();
                        }
                      }}
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-slate-800 text-left flex items-center gap-2.5 text-xs font-semibold text-slate-300 border-t border-slate-800/80 mt-1 pt-2.5 transition-colors"
                    >
                      {Object.values(expandedFolders).some(Boolean) ? (
                        <>
                          <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                          <span>Collapse All Folders</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                          <span>Expand All Folders</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => openCreateTaskModal()}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all shadow-md shadow-blue-600/25 active:scale-95"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>New Task</span>
          </button>
        </div>
      </div>

      {/* ── EXAM SURVIVAL STRIP (AUTO-ACTIVE WHEN EXAM <= 5 DAYS AWAY) ── */}
      {examSurvival.isActive && examSurvival.primaryExam && (
        <div className="mb-4 p-3.5 rounded-xl border border-amber-500/30 bg-[var(--bg-surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertOctagon className="w-4 h-4 text-rose-400 shrink-0" strokeWidth={1.75} />
            <div className="min-w-0 text-xs">
              <p className="font-bold text-amber-200 truncate">
                Exam Survival Mode: {examSurvival.primaryExam.folder.name} (
                {examSurvival.primaryExam.daysLeft === 0
                  ? 'Today'
                  : examSurvival.primaryExam.daysLeft === 1
                  ? 'Tomorrow'
                  : `${examSurvival.primaryExam.daysLeft}d left`}
                )
              </p>
              <p className="text-[11px] text-slate-400 truncate">
                {examSurvival.primaryExam.remainingTasks.length} remaining ·{' '}
                {examSurvival.pausedChoresCount} non-urgent chore
                {examSurvival.pausedChoresCount === 1 ? '' : 's'} can wait
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCurriculumFolder(examSurvival.primaryExam!.folder)}
              className="px-2.5 py-1.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-300 text-xs font-semibold flex items-center gap-1 transition-colors"
              title={`Manage curriculum files for ${examSurvival.primaryExam.folder.name}`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>
                {(curriculumCountsByFolder[examSurvival.primaryExam.folder.id] || 0) > 0
                  ? `Curriculum (${curriculumCountsByFolder[examSurvival.primaryExam.folder.id]})`
                  : 'Add Curriculum'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                const examId = examSurvival.primaryExam!.folder.id;
                setSelectedFolderId((prev) => (prev === examId ? null : examId));
                setActiveMainTab('tasks');
              }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                selectedFolderId === examSurvival.primaryExam.folder.id
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-slate-900 text-amber-200 border-amber-500/40 hover:bg-slate-800'
              }`}
            >
              {selectedFolderId === examSurvival.primaryExam.folder.id
                ? 'Showing Exam Only'
                : 'Focus Exam Only'}
            </button>
            <button
              type="button"
              onClick={() => {
                setSurvivalRecallMaterialId(null);
                setSurvivalRecallFolder({
                  id: examSurvival.primaryExam!.folder.id,
                  name: examSurvival.primaryExam!.folder.name,
                });
                setSurvivalRecallTopic(
                  examSurvival.criticalLessons[0]?.title || examSurvival.primaryExam!.folder.name
                );
              }}
              className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-1 transition-colors"
            >
              <Brain className="w-3.5 h-3.5" />
              <span>Recall</span>
            </button>
          </div>
        </div>
      )}

      {/* ── AUTO-CLEANUP NOTICE ── */}
      {cleanupNotice && (
        <div
          role="status"
          className="mb-4 p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30 text-emerald-200 text-xs flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{cleanupNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setCleanupNotice(null)}
            aria-label="Dismiss cleanup notice"
            className="p-1 rounded-lg text-emerald-300/80 hover:text-white"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* ── ERROR ALERT ── */}
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-900/30 border border-red-800/80 text-red-300 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            title="Dismiss error"
            className="p-1.5 min-w-[28px] min-h-[28px] flex items-center justify-center rounded-lg hover:text-white"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* ── TOP-LEVEL VIEW SWITCHER + COMPACT CHECK-IN STRIP (AI FOLDERS MODE) ── */}
      {tasksViewMode === 'ai_folders' && (
        <div className="mb-5 space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
            <div
              className={`lg:col-span-7 flex items-center gap-1.5 p-1 rounded-2xl bg-slate-900/90 border border-slate-800 overflow-x-auto shadow-sm transition-all duration-200 ${
                isStudyLockdownActive ? 'pointer-events-none opacity-25 select-none grayscale cursor-not-allowed' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveMainTab('tasks')}
                className={`flex-1 whitespace-nowrap flex items-center justify-center gap-1.5 sm:gap-2 py-2.5 px-2.5 sm:px-3 rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                  activeMainTab === 'tasks'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="sm:hidden">Tasks</span>
                <span className="hidden sm:inline">Tasks &amp; Folders</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveMainTab('planner')}
                className={`flex-1 whitespace-nowrap flex items-center justify-center gap-1.5 sm:gap-2 py-2 px-2.5 sm:px-3 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
                  activeMainTab === 'planner'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-[var(--bg-elevated)]/60'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" strokeWidth={1.75} />
                <span className="sm:hidden">AI Planner</span>
                <span className="hidden sm:inline">AI Daily Planner</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveMainTab('forecast')}
                className={`flex-1 whitespace-nowrap flex items-center justify-center gap-1.5 sm:gap-2 py-2 px-2.5 sm:px-3 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
                  activeMainTab === 'forecast'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-[var(--bg-elevated)]/60'
                }`}
              >
                <BarChart2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" strokeWidth={1.75} />
                <span className="sm:hidden">Forecast</span>
                <span className="hidden sm:inline">Weekly Forecast</span>
              </button>
            </div>

            {/* Compact Mood & Hours Pill Strip */}
            <div className="lg:col-span-5 flex items-center justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <Brain className="w-4 h-4 text-[var(--accent-text)] shrink-0" strokeWidth={1.75} />
                <span className="text-xs font-medium text-zinc-100 truncate">
                  {dailyMood === 'great' ? 'Energized' : dailyMood === 'low' ? 'Low Energy' : 'Steady'}
                </span>
                <span className="text-zinc-600">·</span>
                <span className="text-xs font-semibold tabular-nums text-[var(--accent-text)] shrink-0">{dailyHoursAvailable}h</span>
                {savingCheckIn && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-text)] shrink-0" />}
              </div>

              <button
                type="button"
                onClick={() => setIsCheckInExpanded((prev) => !prev)}
                className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-zinc-700/70 border border-[var(--border-subtle)] text-xs font-medium text-zinc-200 transition-colors"
              >
                {isCheckInExpanded ? 'Done' : 'Tune'}
              </button>
            </div>
          </div>

          {isCheckInExpanded && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 mb-2">
                  Current energy level
                </p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'great' as const, label: 'Energized (Tackle heavy work)' },
                    { id: 'normal' as const, label: 'Steady (Balanced mix)' },
                    { id: 'low' as const, label: 'Low mood (Prioritize lighter wins)' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSaveDailyCheckIn(m.id, dailyHoursAvailable)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                        dailyMood === m.id
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-zinc-100'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  How many hours can you study / focus today?
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[1, 2, 3, 4, 6, 8].map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      onClick={() => handleSaveDailyCheckIn(dailyMood, hrs)}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition ${
                        dailyHoursAvailable === hrs
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                          : 'border-slate-700 bg-slate-950/60 text-slate-400 hover:text-white'
                      }`}
                    >
                      {hrs}h
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tasksViewMode === 'ai_folders' && activeMainTab === 'planner' && (
        <DailyPlannerView
          tasks={tasks}
          folders={folders}
          scheduleItems={scheduleItems}
          allScheduleItems={allScheduleItems}
          currentDate={plannerDate}
          onDateChange={(d) => setPlannerDate(d)}
          onSaveSchedule={handleSaveSchedule}
          onCompleteTask={handleCompleteTaskFromPlanner}
          onToggleSessionComplete={handleToggleSessionComplete}
          dailyMood={dailyMood}
          availableHoursToday={dailyHoursAvailable}
          autoStartSessionRequest={autoStartSessionRequest}
          onClearAutoStartSession={() => setAutoStartSessionRequest(null)}
          onCreateQuickTask={async (title) => {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;
            const { data } = await supabase
              .from('tasks')
              .insert({
                user_id: user.id,
                title,
                priority: 'high',
                difficulty: 'medium',
                estimated_duration: 20,
                status: 'todo',
                due_date: plannerDate,
              })
              .select()
              .single();
            if (data) {
              const created = data as Task;
              setTasks((prev) => (prev.some((t) => t.id === created.id) ? prev : [created, ...prev]));
            }
          }}
          userPreferences={{
            startTime: userProfile?.daily_start_time || '08:00',
            endTime: userProfile?.daily_end_time || '21:00',
            highFocusStart: userProfile?.high_focus_start || '09:00',
            highFocusEnd: userProfile?.high_focus_end || '12:00',
            preferredBreakDuration: userProfile?.preferred_break_duration || 15,
            maxDailyStudyMinutes: userProfile?.max_daily_study_minutes || 480,
          }}
          onSavePreferences={handleSavePreferences}
        />
      )}

      {tasksViewMode === 'ai_folders' && activeMainTab === 'forecast' && (
        <WeeklyForecastView
          tasks={tasks}
          folders={folders}
          scheduleItems={allScheduleItems}
          onSelectDate={(date) => {
            setPlannerDate(date);
            setActiveMainTab('planner');
          }}
          onNavigateToPlanner={() => setActiveMainTab('planner')}
          onRebalanceWeek={async (dayDates) => {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user || dayDates.length === 0) return 'Sign in required.';
            const weekSet = new Set(dayDates);
            const weekTasks = tasks.filter((t) => {
              if (t.status === 'done') return false;
              const folder = t.folder_id ? foldersMap.get(t.folder_id) : undefined;
              const eff = getEffectiveDueDate(t, folder);
              return Boolean(eff && weekSet.has(eff));
            });
            if (weekTasks.length === 0) return 'No open tasks in this week to rebalance.';
            const limit = userProfile?.max_daily_study_minutes || 360;
            const { rebalancedSchedule, explanation } = recoverUnfinishedTasks(
              weekTasks,
              folders,
              dayDates,
              limit
            );
            const updates: { id: string; due_date: string }[] = [];
            rebalancedSchedule.forEach((dayTasks, dateStr) => {
              for (const t of dayTasks) {
                updates.push({ id: t.id, due_date: dateStr });
              }
            });
            const nowIso = new Date().toISOString();
            await Promise.all(
              updates.map((u) =>
                supabase
                  .from('tasks')
                  .update({ due_date: u.due_date, updated_at: nowIso })
                  .eq('id', u.id)
                  .eq('user_id', user.id)
              )
            );
            const mapUpdates = new Map(updates.map((u) => [u.id, u.due_date]));
            setTasks((prev) =>
              prev.map((t) => (mapUpdates.has(t.id) ? { ...t, due_date: mapUpdates.get(t.id)! } : t))
            );
            return explanation;
          }}
        />
      )}

      {(tasksViewMode === 'classic' || activeMainTab === 'tasks') && (
        <div className="space-y-5">
          {tasksViewMode === 'ai_folders' ? (
            <div className="space-y-6">
              {/* ── QUICK-ADD CAPTURE BAR (FLUID ACROSS MOBILE / TABLET / DESKTOP) ── */}
              <form
                onSubmit={handleQuickAdd}
                className="p-2.5 sm:p-3 rounded-2xl bg-slate-900/85 border border-slate-800/90 shadow-sm flex flex-col md:flex-row md:items-center gap-2.5"
              >
                <div className="flex items-center gap-2.5 flex-1 min-w-0 px-2">
                  <Plus className="w-4 h-4 text-blue-400 shrink-0" />
                  <input
                    ref={quickInputRef}
                    type="text"
                    value={quickTitle}
                    onChange={(e) => setQuickTitle(e.target.value)}
                    placeholder="Quick-add a task or lesson (press Enter)..."
                    className="w-full min-w-0 bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none py-1.5"
                  />
                </div>

                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-end border-t border-slate-800/80 md:border-t-0 pt-2 md:pt-0">
                  <select
                    aria-label="Folder for quick-added task"
                    value={quickFolderId}
                    onChange={(e) => setQuickFolderId(e.target.value)}
                    className="flex-1 sm:flex-none max-w-full sm:max-w-[170px] rounded-xl bg-slate-950/80 border border-slate-800 px-2.5 py-2 text-xs text-slate-300 focus:outline-none focus:border-blue-500/60"
                  >
                    <option value="">General Tasks</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Priority for quick-added task"
                    value={quickPriority}
                    onChange={(e) => setQuickPriority(e.target.value as TaskPriority)}
                    className="rounded-xl bg-slate-950/80 border border-slate-800 px-2.5 py-2 text-xs text-slate-300 focus:outline-none focus:border-blue-500/60"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>

                  <select
                    aria-label="Estimated duration for quick-added task"
                    value={quickEstimatedDuration}
                    onChange={(e) => setQuickEstimatedDuration(Number(e.target.value))}
                    className="rounded-xl bg-slate-950/80 border border-slate-800 px-2.5 py-2 text-xs text-slate-300 focus:outline-none focus:border-blue-500/60"
                    title="Estimated time needed"
                  >
                    <option value={15}>15m</option>
                    <option value={30}>30m</option>
                    <option value={45}>45m</option>
                    <option value={60}>1h</option>
                    <option value={90}>1.5h</option>
                    <option value={120}>2h</option>
                  </select>

                  <button
                    type="submit"
                    disabled={!quickTitle.trim() || submittingQuick}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 active:scale-95"
                  >
                    {submittingQuick ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>Add</span>
                  </button>
                </div>
              </form>

              {/* ── TODAY & OVERDUE FOCUS SPOTLIGHT ── */}
              {focusSpotlightTasks.length > 0 && (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="p-1.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 shrink-0">
                        <Zap className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="text-sm font-bold text-white flex items-center gap-2">
                          <span>Focus Spotlight</span>
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-500/30 font-semibold">
                            {focusSpotlightTasks.length} priority
                          </span>
                        </h2>
                        <p className="text-[11px] text-slate-400">
                          Due today, overdue, or currently in progress across your folders
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveMainTab('planner')}
                      className="text-xs font-semibold text-purple-300 hover:text-white flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-purple-500/15 border border-purple-500/30 transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Open AI Planner</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {focusSpotlightTasks.slice(0, 6).map((task) => {
                      const taskFolder = task.folder_id ? foldersMap.get(task.folder_id) : undefined;
                      const overdue = isTaskOverdue(task, taskFolder);
                      const folderColor = taskFolder
                        ? FOLDER_COLORS[taskFolder.color] || FOLDER_COLORS.blue
                        : null;

                      return (
                        <div
                          key={task.id}
                          className={`group p-3 rounded-xl border transition-all flex items-start gap-2.5 ${
                            overdue
                              ? 'bg-red-950/20 border-red-500/35 hover:border-red-400/50'
                              : task.status === 'in_progress'
                              ? 'bg-blue-950/25 border-blue-500/35 hover:border-blue-400/50'
                              : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleTaskDone(task)}
                            aria-label={`Mark ${task.title} complete`}
                            className="mt-0.5 text-slate-400 hover:text-emerald-400 transition-colors shrink-0 min-w-[24px] min-h-[24px] flex items-center justify-center"
                          >
                            <Circle className="w-4 h-4" />
                          </button>

                          <div
                            onClick={() => openEditModal(task)}
                            className="min-w-0 flex-1 cursor-pointer"
                          >
                            <p className="text-xs font-semibold text-white line-clamp-2 leading-snug group-hover:text-blue-300 transition-colors">
                              {task.title}
                            </p>
                            <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                              {taskFolder && folderColor && (
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded border font-medium truncate max-w-[110px] ${folderColor.bg} ${folderColor.text} ${folderColor.border}`}
                                >
                                  {taskFolder.name}
                                </span>
                              )}
                              {overdue ? (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30 font-semibold">
                                  Overdue
                                </span>
                              ) : task.status === 'in_progress' ? (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30 font-semibold">
                                  In Progress
                                </span>
                              ) : (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                                  Due Today
                                </span>
                              )}
                              {task.estimated_duration && (
                                <span className="text-[10px] text-slate-400 flex items-center gap-0.5">
                                  <Clock className="w-2.5 h-2.5" />
                                  {task.estimated_duration}m
                                </span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => void handleStartTaskFocus(task, e)}
                            title="Start Focus Lockdown + Noise Guard"
                            aria-label={`Start Focus Lockdown for ${task.title}`}
                            className="shrink-0 px-2 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 text-[10px] font-semibold flex items-center gap-1 transition-colors"
                          >
                            <Lock className="w-3 h-3" />
                            <span>Focus</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── SUBJECT FOLDERS BENTO HEADER & FILTER CONTROLS ── */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Folder className="w-4 h-4 text-blue-400 shrink-0" />
                    <h2 className="text-sm sm:text-base font-bold text-white">Subject Folders</h2>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700/70 font-mono">
                      {folders.length}
                    </span>
                  </div>

                  {selectedFolderId && (
                    <button
                      type="button"
                      onClick={() => setSelectedFolderId(null)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-200 hover:text-white text-[11px] font-semibold transition-colors"
                    >
                      <X className="w-3 h-3" />
                      <span>Show All Folders</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div className="relative">
                    <select
                      value={sortBy}
                      onChange={(e) => handleSortChange(e.target.value as SortOption)}
                      className="bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 text-xs rounded-xl px-2.5 py-1.5 outline-none focus:border-blue-500 cursor-pointer pr-7 appearance-none font-medium"
                      title="Arrange folder tasks"
                    >
                      <option value="smart">Smart order</option>
                      <option value="custom">My Custom Order</option>
                      <option value="due_date">Due date</option>
                      <option value="priority">Priority</option>
                      <option value="newest">Newest</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500" />
                  </div>

                  <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-900 border border-slate-800">
                    {([
                      { id: 'all' as const, label: 'All' },
                      { id: 'active' as const, label: 'Active' },
                      { id: 'done' as const, label: 'Done' },
                    ]).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setAiFolderFilter(tab.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                          aiFolderFilter === tab.id
                            ? 'bg-slate-800 text-white shadow-sm'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleOpenCreateFolder}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-all border border-slate-700/80 active:scale-95"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-cyan-400" />
                    <span>New Folder</span>
                  </button>
                </div>
              </div>

              {/* ── EMPTY STATE WHEN NO FOLDERS ── */}
              {!loading && folders.length === 0 && (
                <div className="p-8 text-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-blue-500/10 text-blue-400 border border-blue-500/20 flex items-center justify-center mx-auto">
                    <FolderPlus className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Create your first subject folder</h3>
                    <p className="text-xs text-slate-400 max-w-md mx-auto mt-1">
                      Create folders for your subjects (e.g. Arabic, Math, English) with exam dates.
                      Then add lessons and study tasks to stay on track!
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
                    <button
                      type="button"
                      onClick={() => setIsCurriculumModalOpen(true)}
                      className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-200 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-all border border-cyan-500/30 shadow-sm active:scale-95"
                    >
                      <GraduationCap className="w-4 h-4 text-cyan-300" />
                      <span>AI Course Builder</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenCreateFolder}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md shadow-blue-500/20 transition-all"
                    >
                      <FolderPlus className="w-4 h-4" />
                      <span>Create Subject Folder</span>
                    </button>
                  </div>
                </div>
              )}

              {/* ── BENTO FOLDERS GRID (1-COL MOBILE, 2-COL TABLET/DESKTOP, FULL-SPAN WHEN OPEN) ── */}
              {(folders.length > 0 || tasks.some((t) => !t.folder_id)) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                  {folders
                    .filter((folder) => !selectedFolderId || folder.id === selectedFolderId)
                    .map((folder) => {
                      const folderTasks = tasks.filter((t) => t.folder_id === folder.id);
                      const filteredFolderTasks = folderTasks.filter((t) => {
                        if (aiFolderFilter === 'active') return t.status !== 'done';
                        if (aiFolderFilter === 'done') return t.status === 'done';
                        return true;
                      });
                      const completedCount = folderTasks.filter((t) => t.status === 'done').length;
                      const totalCount = folderTasks.length;
                      const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
                      const folderDuration = computeFolderDurationSummary(folderTasks);
                      const colorCfg = FOLDER_COLORS[folder.color] || FOLDER_COLORS.blue;
                      const countdown = folder.due_date
                        ? getFolderCountdown(
                            folder.due_date,
                            folder.folder_type === 'regular' ? 'regular' : 'exam'
                          )
                        : null;
                      const matCount = curriculumCountsByFolder[folder.id] || 0;
                      const isExpanded = Boolean(expandedFolders[folder.id]);
                      const isCollapsed = !isExpanded;
                      const IconComp = FOLDER_ICONS[folder.icon]?.icon || Folder;

                      const sortedFolderTasks = [...filteredFolderTasks].sort((a, b) => {
                        if (a.status === 'done' && b.status !== 'done') return 1;
                        if (a.status !== 'done' && b.status === 'done') return -1;

                        if (sortBy === 'custom') {
                          return compareTasksByCustomOrder(a, b);
                        }

                        const lessonA = extractLessonSequence(a.title, folder.name);
                        const lessonB = extractLessonSequence(b.title, folder.name);
                        if (
                          lessonA.seriesKey === lessonB.seriesKey &&
                          lessonA.sequenceNumber !== null &&
                          lessonB.sequenceNumber !== null &&
                          lessonA.sequenceNumber !== lessonB.sequenceNumber
                        ) {
                          return lessonA.sequenceNumber - lessonB.sequenceNumber;
                        }

                        const weight: Record<TaskPriority, number> = { urgent: 4, high: 3, medium: 2, low: 1 };
                        if (weight[b.priority] !== weight[a.priority]) {
                          return weight[b.priority] - weight[a.priority];
                        }

                        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
                      });

                      return (
                        <div
                          key={folder.id}
                          className={`group/folder rounded-2xl bg-slate-900/85 border overflow-hidden shadow-sm transition-all duration-200 ${
                            isExpanded
                              ? 'md:col-span-2 border-slate-700/90 shadow-lg'
                              : 'border-slate-800/90 hover:border-slate-700 hover:-translate-y-0.5'
                          }`}
                        >
                          {/* Top Colored Accent Hairline */}
                          <div className={`h-1 w-full bg-gradient-to-r ${colorCfg.gradient} opacity-85`} />

                          {/* Folder Header */}
                          <div className="p-3.5 sm:p-4 bg-slate-900/90 border-b border-slate-800/70 flex flex-col gap-2.5 sm:gap-3">
                            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                              <div className="flex flex-col gap-2 min-w-0 flex-1">
                                {/* Top row: Icon + full-width Title + Mobile Expand Chevron */}
                                <div
                                  onClick={() => toggleExpandFolder(folder.id)}
                                  className="flex items-center gap-3 cursor-pointer select-none group min-w-0"
                                >
                                  <div
                                    className={`p-2 sm:p-2.5 rounded-xl border shrink-0 transition-transform group-hover:scale-105 ${colorCfg.bg} ${colorCfg.border} ${colorCfg.text}`}
                                  >
                                    <IconComp className="w-4 h-4 sm:w-5 sm:h-5" />
                                  </div>

                                  <h3 className="font-bold text-sm sm:text-base text-white truncate flex-1 min-w-0 group-hover:text-blue-300 transition-colors">
                                    {folder.name}
                                  </h3>

                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleExpandFolder(folder.id);
                                    }}
                                    aria-label={isCollapsed ? `Expand ${folder.name}` : `Collapse ${folder.name}`}
                                    className="sm:hidden p-1.5 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
                                    title={isCollapsed ? 'Expand folder' : 'Collapse folder'}
                                  >
                                    {isCollapsed ? (
                                      <ChevronDown className="w-4 h-4" />
                                    ) : (
                                      <ChevronUp className="w-4 h-4" />
                                    )}
                                  </button>
                                </div>

                                {/* Full-width single-line badges row */}
                                <div
                                  onClick={() => toggleExpandFolder(folder.id)}
                                  className="flex items-center gap-1.5 flex-wrap cursor-pointer select-none"
                                >
                                  {countdown && (
                                    <span
                                      className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                                        countdown.isOverdue
                                          ? 'bg-red-500/15 text-red-300 border-red-500/30'
                                          : countdown.isToday
                                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/30 animate-pulse'
                                          : 'bg-blue-500/15 text-blue-200 border-blue-500/30'
                                      }`}
                                    >
                                      <Calendar className="w-3 h-3 shrink-0" />
                                      <span>{countdown.formattedDate}</span>
                                      <span className="text-[10px] opacity-80">({countdown.label})</span>
                                    </span>
                                  )}

                                  <span className="whitespace-nowrap shrink-0 text-[11px] px-2 py-0.5 rounded-md bg-slate-800/90 text-slate-300 border border-slate-700/60 font-medium font-mono">
                                    {completedCount}/{totalCount} ({progressPct}%)
                                  </span>

                                  {totalCount > 0 && folderDuration.remainingMinutes > 0 && (
                                    <span
                                      className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-[11px] px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-200 border border-amber-500/30 font-medium font-mono"
                                      title={`Total estimated time to finish remaining tasks in ${folder.name}`}
                                    >
                                      <Clock className="w-3 h-3 shrink-0 text-amber-400" />
                                      <span>{formatEstimatedMinutes(folderDuration.remainingMinutes)} left</span>
                                    </span>
                                  )}

                                  {totalCount > 0 && folderDuration.remainingMinutes === 0 && (
                                    <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-[11px] px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium font-mono">
                                      <Clock className="w-3 h-3 shrink-0" />
                                      <span>Done ({formatEstimatedMinutes(folderDuration.totalMinutes)})</span>
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Touch-Friendly Action Controls (bottom row on mobile, right-aligned on desktop) */}
                              <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0 border-t border-slate-800/60 pt-2.5 sm:border-t-0 sm:pt-0">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setCurriculumFolder(folder)}
                                    className="px-2.5 py-1.5 min-h-[34px] lg:min-h-[30px] rounded-xl bg-emerald-600/15 hover:bg-emerald-600/30 text-emerald-300 hover:text-white border border-emerald-500/30 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all active:scale-95"
                                    title={`Curriculum files for ${folder.name}`}
                                  >
                                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                                    <span>{matCount > 0 ? `Files (${matCount})` : 'Curriculum'}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => openCreateTaskModal(folder.id)}
                                    className="px-2.5 py-1.5 min-h-[34px] lg:min-h-[30px] rounded-xl bg-blue-600/20 hover:bg-blue-600/35 text-blue-300 hover:text-white border border-blue-500/30 text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-all active:scale-95"
                                    title={`Add task to ${folder.name}`}
                                  >
                                    <Plus className="w-3.5 h-3.5 shrink-0" />
                                    <span>Add</span>
                                  </button>
                                </div>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={(e) => handleOpenEditFolder(folder, e)}
                                    aria-label={`Edit folder ${folder.name}`}
                                    className="p-1.5 min-w-[34px] min-h-[34px] lg:min-w-[28px] lg:min-h-[28px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                                    title="Edit folder"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={(e) => handleOpenDeleteFolder(folder, e)}
                                    aria-label={`Delete folder ${folder.name}`}
                                    className="p-1.5 min-w-[34px] min-h-[34px] lg:min-w-[28px] lg:min-h-[28px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors"
                                    title="Delete folder"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => toggleExpandFolder(folder.id)}
                                    aria-label={isCollapsed ? `Expand ${folder.name}` : `Collapse ${folder.name}`}
                                    className="hidden sm:flex p-1.5 min-w-[34px] min-h-[34px] lg:min-w-[28px] lg:min-h-[28px] items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                                    title={isCollapsed ? 'Expand folder' : 'Collapse folder'}
                                  >
                                    {isCollapsed ? (
                                      <ChevronDown className="w-4 h-4" />
                                    ) : (
                                      <ChevronUp className="w-4 h-4" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* Full-Width Sleek Mini Progress Bar */}
                            <div className="w-full bg-slate-800/90 rounded-full h-1.5 overflow-hidden">
                              <div
                                className={`h-full transition-all duration-300 bg-gradient-to-r ${
                                  progressPct === 100
                                    ? 'from-emerald-500 to-teal-400'
                                    : colorCfg.gradient
                                }`}
                                style={{ width: `${totalCount > 0 ? progressPct : 0}%` }}
                              />
                            </div>
                          </div>

                          {/* Folder Content (Tasks List) */}
                          {!isCollapsed && (
                            <div className="p-3 sm:p-4 space-y-2 bg-slate-950/45">
                              {sortedFolderTasks.length === 0 ? (
                                <div className="py-6 px-4 text-center rounded-xl border border-dashed border-slate-800/80 bg-slate-900/30">
                                  <p className="text-xs text-slate-400">
                                    {folderTasks.length === 0 ? (
                                      <>
                                        No tasks or lessons in <strong className="text-slate-300">&quot;{folder.name}&quot;</strong> yet.
                                      </>
                                    ) : (
                                      `No ${aiFolderFilter === 'done' ? 'completed' : 'active'} tasks in this folder.`
                                    )}
                                  </p>
                                  {folderTasks.length === 0 && (
                                    <button
                                      type="button"
                                      onClick={() => openCreateTaskModal(folder.id)}
                                      className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 text-xs font-semibold border border-blue-500/30 transition-colors"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>Add First Lesson</span>
                                    </button>
                                  )}
                                </div>
                              ) : (
                                (() => {
                                  const activeInFolder = sortedFolderTasks.filter((t) => t.status !== 'done');
                                  return sortedFolderTasks.map((task) => {
                                    const activeIdx = activeInFolder.findIndex((t) => t.id === task.id);
                                    return (
                                      <TaskItem
                                        key={task.id}
                                        task={task}
                                        folder={folder}
                                        isDeleting={deletingTaskId === task.id}
                                        canReorder={activeInFolder.length > 1}
                                        canMoveUp={activeIdx > 0}
                                        canMoveDown={activeIdx >= 0 && activeIdx < activeInFolder.length - 1}
                                        isDragging={draggedTaskId === task.id}
                                        isDragTarget={dragOverTaskId === task.id}
                                        onToggleDone={toggleTaskDone}
                                        onToggleInProgress={toggleInProgress}
                                        onStartFocus={handleStartTaskFocus}
                                        onMoveUp={() => void handleReorderTasks(activeInFolder, activeIdx, activeIdx - 1)}
                                        onMoveDown={() => void handleReorderTasks(activeInFolder, activeIdx, activeIdx + 1)}
                                        onDragStart={() => setDraggedTaskId(task.id)}
                                        onDragOver={(e) => {
                                          e.preventDefault();
                                          if (dragOverTaskId !== task.id) setDragOverTaskId(task.id);
                                        }}
                                        onDrop={() => {
                                          const fromIdx = activeInFolder.findIndex((t) => t.id === draggedTaskId);
                                          setDraggedTaskId(null);
                                          setDragOverTaskId(null);
                                          if (fromIdx >= 0 && activeIdx >= 0) {
                                            void handleReorderTasks(activeInFolder, fromIdx, activeIdx);
                                          }
                                        }}
                                        onDragEnd={() => {
                                          setDraggedTaskId(null);
                                          setDragOverTaskId(null);
                                        }}
                                        onEdit={openEditModal}
                                        onDelete={deleteTask}
                                      />
                                    );
                                  });
                                })()
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                  {/* ── GENERAL / UNFILED TASKS (MATCHING BENTO CARD) ── */}
                  {(!selectedFolderId || selectedFolderId === 'unfiled') &&
                    (() => {
                      const unfiledTasks = tasks.filter((t) => !t.folder_id);
                      if (unfiledTasks.length === 0 && folders.length > 0) return null;
                      const filteredUnfiled = unfiledTasks.filter((t) => {
                        if (aiFolderFilter === 'active') return t.status !== 'done';
                        if (aiFolderFilter === 'done') return t.status === 'done';
                        return true;
                      });
                      const completedCount = unfiledTasks.filter((t) => t.status === 'done').length;
                      const totalCount = unfiledTasks.length;
                      const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
                      const unfiledDuration = computeFolderDurationSummary(unfiledTasks);
                      const isExpanded = Boolean(expandedFolders['unfiled']);
                      const isCollapsed = !isExpanded;

                      return (
                        <div
                          className={`rounded-2xl bg-slate-900/85 border overflow-hidden shadow-sm transition-all duration-200 ${
                            isExpanded
                              ? 'md:col-span-2 border-slate-700/90 shadow-lg'
                              : 'border-slate-800/90 hover:border-slate-700 hover:-translate-y-0.5'
                          }`}
                        >
                          <div className="h-1 w-full bg-gradient-to-r from-slate-500 to-slate-400 opacity-60" />

                          <div className="p-3.5 sm:p-4 bg-slate-900/90 border-b border-slate-800/70 flex flex-col gap-3">
                            <div className="flex items-start justify-between gap-2.5">
                              <div
                                onClick={() => toggleExpandFolder('unfiled')}
                                className="flex items-center gap-3 cursor-pointer select-none group min-w-0 flex-1"
                              >
                                <div className="p-2.5 rounded-xl border border-slate-700 bg-slate-800 text-slate-300 shrink-0">
                                  <Layers className="w-4 h-4 sm:w-5 sm:h-5" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <h3 className="font-bold text-sm sm:text-base text-white group-hover:text-blue-300 transition-colors truncate">
                                    General Tasks
                                  </h3>
                                  <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                    <span className="whitespace-nowrap shrink-0 text-[11px] px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700/60 font-medium font-mono">
                                      {completedCount}/{totalCount} ({progressPct}%)
                                    </span>
                                    {totalCount > 0 && unfiledDuration.remainingMinutes > 0 && (
                                      <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-[11px] px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-200 border border-amber-500/30 font-medium font-mono">
                                        <Clock className="w-3 h-3 shrink-0 text-amber-400" />
                                        <span>{formatEstimatedMinutes(unfiledDuration.remainingMinutes)} left</span>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openCreateTaskModal('')}
                                  className="px-2.5 py-1.5 min-h-[34px] lg:min-h-[30px] rounded-xl bg-blue-600/20 hover:bg-blue-600/35 text-blue-300 hover:text-white border border-blue-500/30 text-xs font-semibold flex items-center gap-1 transition-all active:scale-95"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">Add</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleExpandFolder('unfiled')}
                                  aria-label={isCollapsed ? 'Expand General Tasks' : 'Collapse General Tasks'}
                                  className="p-1.5 min-w-[34px] min-h-[34px] lg:min-w-[28px] lg:min-h-[28px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                                  title={isCollapsed ? 'Expand section' : 'Collapse section'}
                                >
                                  {isCollapsed ? (
                                    <ChevronDown className="w-4 h-4" />
                                  ) : (
                                    <ChevronUp className="w-4 h-4" />
                                  )}
                                </button>
                              </div>
                            </div>

                            <div className="w-full bg-slate-800/90 rounded-full h-1.5 overflow-hidden">
                              <div
                                className="h-full transition-all duration-300 bg-gradient-to-r from-slate-400 to-emerald-400"
                                style={{ width: `${totalCount > 0 ? progressPct : 0}%` }}
                              />
                            </div>
                          </div>

                          {!isCollapsed && (
                            <div className="p-3 sm:p-4 space-y-2 bg-slate-950/45">
                              {filteredUnfiled.length === 0 ? (
                                <div className="py-6 px-4 text-center rounded-xl border border-dashed border-slate-800/80 bg-slate-900/30">
                                  <p className="text-xs text-slate-400">
                                    {unfiledTasks.length === 0
                                      ? 'No general unfiled tasks.'
                                      : `No ${aiFolderFilter === 'done' ? 'completed' : 'active'} general tasks.`}
                                  </p>
                                </div>
                              ) : (
                                (() => {
                                  const sortedUnfiled = [...filteredUnfiled].sort((a, b) => {
                                    if (a.status === 'done' && b.status !== 'done') return 1;
                                    if (a.status !== 'done' && b.status === 'done') return -1;
                                    if (sortBy === 'custom') return compareTasksByCustomOrder(a, b);
                                    return 0;
                                  });
                                  const activeUnfiled = sortedUnfiled.filter((t) => t.status !== 'done');
                                  return sortedUnfiled.map((task) => {
                                    const activeIdx = activeUnfiled.findIndex((t) => t.id === task.id);
                                    return (
                                      <TaskItem
                                        key={task.id}
                                        task={task}
                                        isDeleting={deletingTaskId === task.id}
                                        canReorder={activeUnfiled.length > 1}
                                        canMoveUp={activeIdx > 0}
                                        canMoveDown={activeIdx >= 0 && activeIdx < activeUnfiled.length - 1}
                                        isDragging={draggedTaskId === task.id}
                                        isDragTarget={dragOverTaskId === task.id}
                                        onToggleDone={toggleTaskDone}
                                        onToggleInProgress={toggleInProgress}
                                        onStartFocus={handleStartTaskFocus}
                                        onMoveUp={() => void handleReorderTasks(activeUnfiled, activeIdx, activeIdx - 1)}
                                        onMoveDown={() => void handleReorderTasks(activeUnfiled, activeIdx, activeIdx + 1)}
                                        onDragStart={() => setDraggedTaskId(task.id)}
                                        onDragOver={(e) => {
                                          e.preventDefault();
                                          if (dragOverTaskId !== task.id) setDragOverTaskId(task.id);
                                        }}
                                        onDrop={() => {
                                          const fromIdx = activeUnfiled.findIndex((t) => t.id === draggedTaskId);
                                          setDraggedTaskId(null);
                                          setDragOverTaskId(null);
                                          if (fromIdx >= 0 && activeIdx >= 0) {
                                            void handleReorderTasks(activeUnfiled, fromIdx, activeIdx);
                                          }
                                        }}
                                        onDragEnd={() => {
                                          setDraggedTaskId(null);
                                          setDragOverTaskId(null);
                                        }}
                                        onEdit={openEditModal}
                                        onDelete={deleteTask}
                                      />
                                    );
                                  });
                                })()
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                </div>
              )}
            </div>
          ) : (
            <div>
      <div className="mb-5 bg-slate-900/85 sm:bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 shadow-sm sm:backdrop-blur-sm">
        <div className={`flex items-center justify-between ${showFoldersSection ? 'mb-3' : ''}`}>
          <div
            onClick={() => setShowFoldersSection(!showFoldersSection)}
            className="flex items-center gap-2.5 cursor-pointer select-none group"
          >
            <div className="p-1.5 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400 group-hover:bg-blue-500/25 transition-colors">
              <Folder className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <span>Folders & Exams</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700/80 font-mono">
                  {folders.length}
                </span>
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenCreateFolder}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>New Folder</span>
            </button>
            <button
              type="button"
              onClick={() => setShowFoldersSection(!showFoldersSection)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              title={showFoldersSection ? 'Collapse folders' : 'Expand folders'}
            >
              {showFoldersSection ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {showFoldersSection && (
          <div>
            {folders.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-800 bg-slate-950/40 text-center space-y-2">
                <div className="w-10 h-10 rounded-2xl bg-blue-500/10 text-blue-400 border border-blue-500/20 flex items-center justify-center mx-auto">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-white">Create your first subject or exam folder</h3>
                  <p className="text-[11px] text-slate-400 max-w-sm mx-auto mt-0.5">
                    For example, create an <strong>&quot;English&quot;</strong> folder with your exam date to keep all your lessons and study topics organized in one place!
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenCreateFolder}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 text-xs font-semibold border border-blue-500/30 transition-colors mt-1"
                >
                  <Plus className="w-3 h-3" /> Create &quot;English&quot; Folder
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {folders.map((folder) => {
                  const stats = folderStatsMap.get(folder.id) || {
                    total: 0,
                    done: 0,
                    percent: 0,
                    remainingMinutes: 0,
                    totalMinutes: 0,
                  };
                  const isSelected = selectedFolderId === folder.id;
                  return (
                    <TaskFolderCard
                      key={folder.id}
                      folder={folder}
                      totalTasks={stats.total}
                      completedTasks={stats.done}
                      remainingMinutes={stats.remainingMinutes}
                      totalMinutes={stats.totalMinutes}
                      curriculumCount={curriculumCountsByFolder[folder.id] || 0}
                      isSelected={isSelected}
                      onSelect={(fId) => {
                        setSelectedFolderId(selectedFolderId === fId ? null : fId);
                      }}
                      onEdit={handleOpenEditFolder}
                      onDelete={handleOpenDeleteFolder}
                      onAddLesson={handleAddLessonToFolder}
                      onOpenCurriculum={(f, e) => {
                        e.stopPropagation();
                        setCurriculumFolder(f);
                      }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── ACTIVE FOLDER BANNER ── */}
      {activeFolder && (
        <div className="mb-4 p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--accent)]/35 flex items-center justify-between gap-3 animate-in fade-in duration-150">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`p-2 rounded-lg border shrink-0 ${
                FOLDER_COLORS[activeFolder.color]?.bg || 'bg-blue-500/20'
              } ${FOLDER_COLORS[activeFolder.color]?.border || 'border-blue-500/40'} ${
                FOLDER_COLORS[activeFolder.color]?.text || 'text-blue-300'
              }`}
            >
              {(() => {
                const IconC = FOLDER_ICONS[activeFolder.icon]?.icon || Folder;
                return <IconC className="w-4 h-4 sm:w-5 sm:h-5" />;
              })()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-[var(--accent-text)] font-medium">
                  Folder
                </span>
                <span className="text-sm font-semibold text-zinc-100 truncate">
                  {activeFolder.name}
                </span>
                {activeFolder.due_date && (
                  <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--border-subtle)] font-medium tabular-nums">
                    {activeFolder.folder_type === 'regular' ? 'Due' : 'Exam'}:{' '}
                    {new Date(activeFolder.due_date).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">
                Lessons added below are automatically organized in &quot;{activeFolder.name}&quot;.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => setCurriculumFolder(activeFolder)}
              className="px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 text-xs font-semibold border border-emerald-500/30 flex items-center gap-1.5 transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>
                {(curriculumCountsByFolder[activeFolder.id] || 0) > 0
                  ? `Curriculum (${curriculumCountsByFolder[activeFolder.id]})`
                  : 'Add Curriculum'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedFolderId(null)}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition-colors"
            >
              Show All Tasks
            </button>
          </div>
        </div>
      )}

      {/* ── EASY UI: INSTANT QUICK-ADD BAR ── */}
      <div className="mb-6 bg-slate-900/90 border border-slate-800 rounded-2xl p-3 shadow-lg shadow-black/20 focus-within:border-blue-500/60 focus-within:ring-2 focus-within:ring-blue-500/20 transition-all">
        <form onSubmit={handleQuickAdd}>
          <div className="flex items-center gap-2.5">
            <div className="text-slate-500 pl-1">
              <Plus className="w-5 h-5 text-blue-400" />
            </div>
            <input
              ref={quickInputRef}
              type="text"
              disabled={submittingQuick}
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              onFocus={() => setShowQuickOptions(true)}
              placeholder={
                submittingQuick
                  ? 'Adding task...'
                  : activeFolder
                  ? `Add lesson or topic to "${activeFolder.name}"... (press Enter)`
                  : 'What needs to be done? Type and press Enter...'
              }
              className="w-full bg-transparent text-sm sm:text-base text-white placeholder-slate-500 outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!quickTitle.trim() || submittingQuick}
              className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-md shadow-blue-600/30 shrink-0"
            >
              {submittingQuick ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span className="hidden sm:inline">Adding...</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Add</span>
                </>
              )}
            </button>
          </div>

          {/* Quick-Options Bar (Pills & Controls) */}
          {showQuickOptions && (
            <div className="mt-3 pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                {/* Target Folder Selector */}
                {folders.length > 0 && (
                  <div className="relative inline-flex items-center">
                    <select
                      value={quickFolderId}
                      onChange={(e) => setQuickFolderId(e.target.value)}
                      className="text-[11px] font-medium py-1 px-2.5 rounded-lg border border-slate-700/60 bg-slate-800/80 text-slate-300 outline-none cursor-pointer appearance-none pr-5 hover:bg-slate-700"
                    >
                      <option value="">General (No Folder)</option>
                      {folders.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} {f.due_date ? `(Exam: ${new Date(f.due_date).toLocaleDateString([], { month: 'short', day: 'numeric' })})` : ''}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3 h-3 absolute right-1.5 pointer-events-none opacity-60 text-slate-400" />
                  </div>
                )}

                {/* Priority Selector Pill */}
                <div className="relative inline-flex items-center">
                  <select
                    value={quickPriority}
                    onChange={(e) => setQuickPriority(e.target.value as TaskPriority)}
                    className={`text-[11px] font-medium py-1 px-2.5 rounded-lg border outline-none cursor-pointer appearance-none pr-5 ${PRIORITY_CONFIG[quickPriority].badge}`}
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p} className="bg-slate-900 text-white">
                        {p.toUpperCase()} Priority
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3 h-3 absolute right-1.5 pointer-events-none opacity-60" />
                </div>

                {/* Due Date Presets */}
                <button
                  type="button"
                  onClick={() => setQuickDatePreset('today')}
                  className={`py-1 px-2.5 rounded-lg border text-[11px] transition-colors flex items-center gap-1 ${quickDueDate === toLocalDateStr(new Date())
                    ? 'bg-blue-600/30 border-blue-500 text-blue-300 font-semibold'
                    : 'bg-slate-800/80 border-slate-700/60 text-slate-300 hover:bg-slate-700'
                    }`}
                >
                  <Calendar className="w-3 h-3" /> Today
                </button>

                <button
                  type="button"
                  onClick={() => setQuickDatePreset('tomorrow')}
                  className="py-1 px-2.5 rounded-lg border border-slate-700/60 bg-slate-800/80 text-slate-300 hover:bg-slate-700 text-[11px] transition-colors"
                >
                  Tomorrow
                </button>

                {/* Date Picker input */}
                <input
                  type="date"
                  value={quickDueDate}
                  onChange={(e) => setQuickDueDate(e.target.value)}
                  className="bg-slate-800/80 border border-slate-700/60 text-slate-300 text-[11px] rounded-lg py-1 px-2 outline-none focus:border-blue-500"
                />

                {/* Reminder Preset Button */}
                <button
                  type="button"
                  onClick={() => setQuickReminderPreset('1h')}
                  className={`py-1 px-2.5 rounded-lg border text-[11px] transition-colors flex items-center gap-1 ${quickReminderAt
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-300 font-medium'
                    : 'bg-slate-800/80 border-slate-700/60 text-slate-300 hover:bg-slate-700'
                    }`}
                  title="Set reminder for 1 hour from now"
                >
                  <Bell className="w-3 h-3" />
                  {quickReminderAt ? 'Remind Set' : 'Remind 1h'}
                </button>
              </div>

              {/* Extra details toggle */}
              <button
                type="button"
                onClick={() => setShowQuickOptions(!showQuickOptions)}
                className="text-[11px] text-slate-500 hover:text-slate-400 py-1"
              >
                Hide
              </button>
            </div>
          )}
        </form>
      </div>

      {/* ── FOLDER FILTER PILLS ── */}
      {folders.length > 0 && (
        <div className="flex items-center gap-1.5 mb-3.5 overflow-x-auto pb-1 text-xs">
          <span className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider shrink-0 flex items-center gap-1 mr-1">
            <Layers className="w-3.5 h-3.5 text-blue-400" /> Filter:
          </span>
          <button
            type="button"
            onClick={() => setSelectedFolderId(null)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all shrink-0 flex items-center gap-1.5 border ${
              selectedFolderId === null
                ? 'bg-blue-600/30 text-blue-200 border-blue-500 font-bold shadow-sm'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
            }`}
          >
            <span>All Tasks</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 font-mono">
              {tasks.length}
            </span>
          </button>

          {folders.map((f) => {
            const stats = folderStatsMap.get(f.id);
            const isFSelected = selectedFolderId === f.id;
            const colorCfg = FOLDER_COLORS[f.color] || FOLDER_COLORS.blue;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedFolderId(isFSelected ? null : f.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all shrink-0 flex items-center gap-1.5 border ${
                  isFSelected
                    ? `${colorCfg.border} ${colorCfg.bg} ${colorCfg.text} font-bold ring-2 ${colorCfg.ring} shadow-sm`
                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-800/60'
                }`}
              >
                <Folder className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                <span>{f.name}</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/30 font-mono">
                  {stats?.done || 0}/{stats?.total || 0}
                </span>
              </button>
            );
          })}

          {unfiledCount > 0 && (
            <button
              type="button"
              onClick={() => setSelectedFolderId(selectedFolderId === 'unfiled' ? null : 'unfiled')}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all shrink-0 flex items-center gap-1.5 border ${
                selectedFolderId === 'unfiled'
                  ? 'bg-slate-700 text-white border-slate-500 font-bold'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <span>Unfiled</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 font-mono">
                {unfiledCount}
              </span>
            </button>
          )}
        </div>
      )}

      {/* ── TOOLBAR: TABS, SEARCH & SMART SORT ── */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 mb-4">
        {/* Segmented Filter Tabs */}
        <div className="flex items-center bg-slate-900 border border-slate-800 p-1 rounded-xl overflow-x-auto text-xs">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-lg font-medium transition-all flex items-center gap-1.5 whitespace-nowrap ${activeTab === 'all'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
          >
            All
            <span className="text-[10px] bg-black/20 px-1.5 py-0.2 rounded-full">
              {taskStats.active}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('today')}
            className={`px-3 py-1.5 rounded-lg font-medium transition-all flex items-center gap-1.5 whitespace-nowrap ${activeTab === 'today'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
          >
            Today
            {taskStats.today > 0 && (
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${taskStats.overdue > 0 ? 'bg-red-500 text-white' : 'bg-black/20'
                  }`}
              >
                {taskStats.today}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('upcoming')}
            className={`px-3 py-1.5 rounded-lg font-medium transition-all flex items-center gap-1.5 whitespace-nowrap ${activeTab === 'upcoming'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
          >
            Upcoming
            <span className="text-[10px] bg-black/20 px-1.5 py-0.2 rounded-full">
              {taskStats.upcoming}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('done')}
            className={`px-3 py-1.5 rounded-lg font-medium transition-all flex items-center gap-1.5 whitespace-nowrap ${activeTab === 'done'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`}
          >
            Completed
            <span className="text-[10px] bg-black/20 px-1.5 py-0.2 rounded-full">
              {taskStats.done}
            </span>
          </button>
        </div>

        {/* Sorting & Smart Distribute Controls */}
        <div className="flex items-center gap-2">
          {/* Smart Algorithm / Sorting Selector */}
          <div className="relative">
            <select
              value={sortBy}
              onChange={(e) => handleSortChange(e.target.value as SortOption)}
              className="bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 text-xs rounded-xl px-2.5 py-1.5 outline-none focus:border-blue-500 cursor-pointer pr-7 appearance-none font-medium"
              title="Change task sorting algorithm"
            >
              <option value="smart">Smart order</option>
              <option value="custom">My Custom Order</option>
              <option value="due_date">Due date</option>
              <option value="priority">Priority (Urgent first)</option>
              <option value="newest">Newest first</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500" />
          </div>

          {/* Clear Completed button (two-step inline confirmation) */}
          {taskStats.done > 0 && activeTab === 'done' && (
            confirmClearDone ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={clearCompletedTasks}
                  disabled={isClearingCompleted}
                  className="px-2.5 py-1.5 min-h-[36px] rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
                >
                  {isClearingCompleted ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>{isClearingCompleted ? 'Clearing...' : `Confirm (${taskStats.done})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearDone(false)}
                  className="px-2.5 py-1.5 min-h-[36px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearDone(true)}
                disabled={isClearingCompleted}
                className="px-2.5 py-1.5 min-h-[36px] rounded-xl bg-red-950/40 border border-red-800/60 hover:bg-red-900/60 disabled:opacity-50 disabled:pointer-events-none text-red-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Done</span>
              </button>
            )
          )}
        </div>
      </div>

      {/* ── TASKS LIST CONTAINER ── */}
      {loading ? (
        <div className="space-y-2.5 animate-pulse" aria-busy="true" aria-label="Loading tasks">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <div className="h-5 w-5 rounded-md bg-slate-800 shrink-0" />
                <div className="space-y-2 flex-1 min-w-0">
                  <div className="h-4 w-56 max-w-full rounded bg-slate-800" />
                  <div className="h-3 w-32 rounded bg-slate-800/60" />
                </div>
              </div>
              <div className="h-6 w-16 rounded-full bg-slate-800 shrink-0" />
            </div>
          ))}
        </div>
      ) : displayedTasks.length === 0 ? (
        <div className="p-12 text-center bg-slate-900/40 border border-slate-800/80 rounded-2xl">
          <CheckSquare className="w-10 h-10 mx-auto text-slate-600 mb-2 stroke-1" />
          <h3 className="text-sm font-semibold text-slate-300">
            {selectedFolderId
              ? `No lessons found in this folder`
              : 'No tasks found'}
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
            {selectedFolderId
              ? 'Type in the box above to add lessons to this folder!'
              : activeTab === 'today'
                ? 'No tasks due today. Great job keeping on top of your schedule!'
                : activeTab === 'upcoming'
                  ? 'No upcoming scheduled tasks.'
                  : activeTab === 'done'
                    ? 'No completed tasks yet. Finish a task to see it here!'
                    : 'Add your first task using the box above to get organized.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* SECTION 1: OVERDUE TASKS (HIGH URGENCY ALERT) */}
          {activeTab === 'all' && overdueList.length > 0 && (
            <div className="bg-red-950/20 border border-red-900/40 rounded-2xl p-3">
              <div className="flex items-center gap-2 mb-2 px-1 text-red-400 font-semibold text-xs tracking-wider uppercase">
                <AlertCircle className="w-3.5 h-3.5" />
                <span>Overdue ({overdueList.length})</span>
              </div>
              <div className="space-y-2">
                {overdueList.map((task, idx) => (
                  <TaskItem
                    key={task.id}
                    task={task}
                    folder={task.folder_id ? foldersMap.get(task.folder_id) : undefined}
                    isDeleting={deletingTaskId === task.id}
                    canReorder={overdueList.length > 1}
                    canMoveUp={idx > 0}
                    canMoveDown={idx < overdueList.length - 1}
                    onToggleDone={toggleTaskDone}
                    onToggleInProgress={toggleInProgress}
                    onStartFocus={handleStartTaskFocus}
                    onMoveUp={() => void handleReorderTasks(overdueList, idx, idx - 1)}
                    onMoveDown={() => void handleReorderTasks(overdueList, idx, idx + 1)}
                    onEdit={openEditModal}
                    onDelete={deleteTask}
                    onSelectFolder={(fId) => setSelectedFolderId(fId)}
                  />
                ))}
              </div>
            </div>
          )}

          {/* SECTION 2: ACTIVE TASKS (SMART RANKED) */}
          {activeTab === 'all' ? (
            nonOverdueList.length > 0 && (
              <div className="space-y-2">
                {overdueList.length > 0 && (
                  <div className="flex items-center gap-2 px-1 text-slate-400 font-semibold text-xs tracking-wider uppercase pt-1">
                    <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                    <span>Up Next</span>
                  </div>
                )}
                {nonOverdueList.map((task, idx) => (
                  <TaskItem
                    key={task.id}
                    task={task}
                    folder={task.folder_id ? foldersMap.get(task.folder_id) : undefined}
                    isDeleting={deletingTaskId === task.id}
                    canReorder={nonOverdueList.length > 1}
                    canMoveUp={idx > 0}
                    canMoveDown={idx < nonOverdueList.length - 1}
                    onToggleDone={toggleTaskDone}
                    onToggleInProgress={toggleInProgress}
                    onStartFocus={handleStartTaskFocus}
                    onMoveUp={() => void handleReorderTasks(nonOverdueList, idx, idx - 1)}
                    onMoveDown={() => void handleReorderTasks(nonOverdueList, idx, idx + 1)}
                    onEdit={openEditModal}
                    onDelete={deleteTask}
                    onSelectFolder={(fId) => setSelectedFolderId(fId)}
                  />
                ))}
              </div>
            )
          ) : (
            <div className="space-y-2">
              {displayedTasks.map((task) => {
                const activeSubset = displayedTasks.filter((t) => t.status !== 'done');
                const activeIdx = activeSubset.findIndex((t) => t.id === task.id);
                return (
                  <TaskItem
                    key={task.id}
                    task={task}
                    folder={task.folder_id ? foldersMap.get(task.folder_id) : undefined}
                    isDeleting={deletingTaskId === task.id}
                    canReorder={activeSubset.length > 1}
                    canMoveUp={activeIdx > 0}
                    canMoveDown={activeIdx >= 0 && activeIdx < activeSubset.length - 1}
                    onToggleDone={toggleTaskDone}
                    onToggleInProgress={toggleInProgress}
                    onStartFocus={handleStartTaskFocus}
                    onMoveUp={() => void handleReorderTasks(activeSubset, activeIdx, activeIdx - 1)}
                    onMoveDown={() => void handleReorderTasks(activeSubset, activeIdx, activeIdx + 1)}
                    onEdit={openEditModal}
                    onDelete={deleteTask}
                    onSelectFolder={(fId) => setSelectedFolderId(fId)}
                  />
                );
              })}
            </div>
          )}

          {/* SECTION 3: COMPLETED TASKS (COLLAPSIBLE IN 'ALL' VIEW) */}
          {activeTab === 'all' && doneDisplayed.length > 0 && (
            <div className="pt-4 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => setShowCompletedSection(!showCompletedSection)}
                className="flex items-center justify-between w-full p-2 rounded-xl text-xs text-slate-400 hover:text-slate-200 hover:bg-slate-900/60 transition-colors"
              >
                <div className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Completed ({doneDisplayed.length})</span>
                </div>
                {showCompletedSection ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>

              {showCompletedSection && (
                <div className="space-y-2 mt-2">
                  {doneDisplayed.map((task) => (
                    <TaskItem
                      key={task.id}
                      task={task}
                      folder={task.folder_id ? foldersMap.get(task.folder_id) : undefined}
                      isDeleting={deletingTaskId === task.id}
                      onToggleDone={toggleTaskDone}
                      onToggleInProgress={toggleInProgress}
                      onEdit={openEditModal}
                      onDelete={deleteTask}
                      onSelectFolder={(fId) => setSelectedFolderId(fId)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
            </div>
          )}
        </div>
      )}

      {/* ── UNIFIED TASK MODAL (ADD & EDIT - MATCHING IMAGE 2/3) ── */}
      {isTaskModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain p-5 pb-6 shadow-lg animate-in fade-in duration-150 my-auto">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-semibold text-base text-white flex items-center gap-2">
                {taskModalMode === 'create' ? (
                  <>
                    <Plus className="w-4 h-4 text-blue-400" />
                    <span>Add Task</span>
                  </>
                ) : (
                  <>
                    <Edit3 className="w-4 h-4 text-blue-400" />
                    <span>Edit Task</span>
                  </>
                )}
              </h3>
              <button
                type="button"
                onClick={() => setIsTaskModalOpen(false)}
                aria-label="Close task modal"
                title="Close"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={saveTaskModal} className="space-y-4 mt-4">
              {/* FOLDER / SUBJECT GROUP */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1 flex items-center justify-between">
                  <span>FOLDER / SUBJECT GROUP</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFolder(null);
                      setIsFolderModalOpen(true);
                    }}
                    className="text-[11px] text-blue-400 hover:text-blue-300 hover:underline flex items-center gap-1 font-normal lowercase"
                  >
                    <Plus className="w-3 h-3" /> new folder
                  </button>
                </label>
                <div className="relative">
                  <select
                    value={taskModalFolderId}
                    onChange={(e) => setTaskModalFolderId(e.target.value)}
                    className="w-full bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer appearance-none pr-8"
                  >
                    <option value="">General (No Folder)</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} {f.due_date ? `(Exam: ${new Date(f.due_date).toLocaleDateString([], { month: 'short', day: 'numeric' })})` : ''}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500" />
                </div>
              </div>

              {/* Task Title * */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Task Title *
                </label>
                <input
                  type="text"
                  value={taskModalTitle}
                  onChange={(e) => setTaskModalTitle(e.target.value)}
                  placeholder="e.g. Lesson 3 - Grammar"
                  className="w-full bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-blue-500 placeholder-slate-500"
                  required
                  autoFocus
                />
              </div>

              {/* Description (optional) */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Description (optional)
                </label>
                <textarea
                  value={taskModalDescription}
                  onChange={(e) => setTaskModalDescription(e.target.value)}
                  rows={2}
                  className="w-full bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:ring-2 focus:ring-blue-500 resize-none placeholder-slate-500"
                  placeholder="Notes, links, or context..."
                />
              </div>

              {/* Priority & Status Grid */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Priority</label>
                  <div className="relative">
                    <select
                      value={taskModalPriority}
                      onChange={(e) => setTaskModalPriority(e.target.value as TaskPriority)}
                      className="w-full bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer appearance-none pr-7"
                    >
                      <option value="urgent">Urgent</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Status</label>
                  <div className="relative">
                    <select
                      value={taskModalStatus}
                      onChange={(e) => setTaskModalStatus(e.target.value as TaskStatus)}
                      className="w-full bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer appearance-none pr-7"
                    >
                      <option value="todo">To Do</option>
                      <option value="in_progress">In Progress</option>
                      <option value="done">Completed</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500" />
                  </div>
                </div>
              </div>

              {/* Difficulty & Est. Duration Grid */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Difficulty (AI Planning)
                  </label>
                  <div className="relative">
                    <select
                      value={taskModalDifficulty}
                      onChange={(e) => setTaskModalDifficulty(e.target.value as TaskDifficulty)}
                      className="w-full bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer appearance-none pr-7"
                    >
                      <option value="medium">Medium (Standard)</option>
                      <option value="easy">Easy (Low effort)</option>
                      <option value="hard">Hard (Deep focus)</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Est. Duration
                  </label>
                  <div className="relative">
                    <select
                      value={taskModalEstimatedDuration}
                      onChange={(e) => setTaskModalEstimatedDuration(Number(e.target.value))}
                      className="w-full bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer appearance-none pr-7"
                    >
                      <option value={15}>⏱️ 15 mins</option>
                      <option value={30}>⏱️ 30 mins</option>
                      <option value={45}>⏱️ 45 mins</option>
                      <option value={60}>⏱️ 60 mins (1 hr)</option>
                      <option value={90}>⏱️ 90 mins (1.5 hrs)</option>
                      <option value={120}>⏱️ 120 mins (2 hrs)</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500" />
                  </div>
                </div>
              </div>

              {/* Due Date & Notification Reminder Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={taskModalDueDate}
                    onChange={(e) => setTaskModalDueDate(e.target.value)}
                    className="w-full bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1 flex items-center justify-between">
                    <span>Telegram Reminder</span>
                    {taskModalReminderAt && (
                      <button
                        type="button"
                        onClick={() => setTaskModalReminderAt('')}
                        className="text-[10px] text-red-400 hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </label>
                  <input
                    type="datetime-local"
                    value={taskModalReminderAt}
                    onChange={(e) => setTaskModalReminderAt(e.target.value)}
                    className="w-full bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  disabled={savingTaskModal}
                  onClick={() => setIsTaskModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-50 disabled:pointer-events-none text-slate-300 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!taskModalTitle.trim() || savingTaskModal}
                  className="px-4 py-2 rounded-xl text-xs bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:pointer-events-none disabled:cursor-not-allowed text-white font-medium flex items-center gap-1.5 transition-colors shadow-md shadow-blue-500/20"
                >
                  {savingTaskModal ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : taskModalMode === 'create' ? (
                    <Plus className="w-3.5 h-3.5" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {savingTaskModal
                      ? (taskModalMode === 'create' ? 'Adding Task...' : 'Saving Changes...')
                      : (taskModalMode === 'create' ? 'Add Task' : 'Save Changes')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── FOLDER CREATE / EDIT MODAL ── */}
      <TaskFolderModal
        isOpen={isFolderModalOpen}
        onClose={() => {
          setIsFolderModalOpen(false);
          setEditingFolder(null);
        }}
        onSave={handleSaveFolder}
        initialFolder={editingFolder}
      />

      {isSyllabusModalOpen && (
        <SyllabusImportModal
          isOpen={isSyllabusModalOpen}
          onClose={() => setIsSyllabusModalOpen(false)}
          onImported={(newFolder, newTasks) => {
            setFolders((prev) =>
              prev.some((f) => f.id === newFolder.id) ? prev : [newFolder, ...prev]
            );
            setTasks((prev) => {
              const existingIds = new Set(prev.map((t) => t.id));
              const uniqueNew = newTasks.filter((t) => !existingIds.has(t.id));
              return [...uniqueNew, ...prev];
            });
            setExpandedFolders((prev) => ({ ...prev, [newFolder.id]: true }));
          }}
        />
      )}

      {isCurriculumModalOpen && (
        <CurriculumBuilderModal
          isOpen={isCurriculumModalOpen}
          onClose={() => setIsCurriculumModalOpen(false)}
          onCommitted={({ folder }) => {
            setFolders((prev) => (prev.some((f) => f.id === folder.id) ? prev : [folder, ...prev]));
            setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
            fetchTasks();
            fetchScheduleAndProfile(plannerDate, { fullLookback: true });
          }}
        />
      )}

      {/* ── FOLDER DELETE CONFIRMATION DIALOG ── */}
      {deletingFolder && (
        <DeleteFolderDialog
          isOpen={Boolean(deletingFolder)}
          folder={deletingFolder}
          taskCount={
            deletingFolder ? folderStatsMap.get(deletingFolder.id)?.total || 0 : 0
          }
          onClose={() => setDeletingFolder(null)}
          onConfirm={handleDeleteFolder}
        />
      )}

      {survivalRecallTopic && (
        <RecallQuizModal
          isOpen={Boolean(survivalRecallTopic)}
          taskTitle={survivalRecallTopic}
          folderId={survivalRecallFolder?.id ?? examSurvival.primaryExam?.folder.id ?? null}
          folderName={survivalRecallFolder?.name ?? examSurvival.primaryExam?.folder.name ?? null}
          materialId={survivalRecallMaterialId}
          onClose={() => {
            setSurvivalRecallTopic(null);
            setSurvivalRecallMaterialId(null);
            setSurvivalRecallFolder(null);
          }}
        />
      )}

      {curriculumFolder && (
        <CurriculumMaterialsModal
          isOpen={Boolean(curriculumFolder)}
          folderId={curriculumFolder.id}
          folderName={curriculumFolder.name}
          onClose={() => setCurriculumFolder(null)}
          onMaterialsChanged={(count) =>
            setCurriculumCountsByFolder((prev) =>
              prev[curriculumFolder.id] === count
                ? prev
                : { ...prev, [curriculumFolder.id]: count }
            )
          }
          onQuizTopic={(topicTitle, matId) => {
            setSurvivalRecallFolder({ id: curriculumFolder.id, name: curriculumFolder.name });
            setSurvivalRecallMaterialId(matId || null);
            setSurvivalRecallTopic(topicTitle);
          }}
        />
      )}

      {/* ── NO SCHEDULE ALERT POPUP MODAL ── */}
      {isNoScheduleAlertOpen && (
        <div className="fixed inset-0 z-[100000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto overscroll-contain animate-in fade-in">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-lg space-y-5 text-center my-auto">
            <div className="mx-auto w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300">
              <Calendar className="w-6 h-6" strokeWidth={1.75} />
            </div>

            <div className="space-y-3">
              <p className="text-xs font-medium text-amber-300">
                AI Daily Planner
              </p>

              {/* Exact user-requested message */}
              <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <p className="text-sm sm:text-base font-semibold text-amber-200 leading-snug">
                  &ldquo;there is no schadual for today go to the (ai daily planner) first.&rdquo;
                </p>
              </div>

              <p className="text-xs text-zinc-400 max-w-sm mx-auto leading-relaxed">
                Generate your daily schedule with study blocks and break intervals before exporting your schedule PDF.
              </p>
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsNoScheduleAlertOpen(false);
                  setActiveMainTab('planner');
                }}
                className="w-full py-2.5 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-medium text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Sparkles className="w-4 h-4" strokeWidth={1.75} />
                <span>Go to AI Daily Planner</span>
              </button>

              <button
                type="button"
                onClick={() => setIsNoScheduleAlertOpen(false)}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 text-xs font-semibold transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
