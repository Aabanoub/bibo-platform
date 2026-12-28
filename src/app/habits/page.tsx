'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createClient } from '@/lib/supabase';
import { sendTelegramNotification } from '@/lib/notifications';
import { toLocalDateStr, parseLocalDate } from '@/lib/date-utils';
import type { CountdownEvent, Habit, HabitLog, HabitFrequency, Task, TaskFolder } from '@/types';
import { computeExamSurvivalState, isEssentialExamHabit } from '@/lib/exam-survival';
import CollapsibleSection from '@/components/ui/CollapsibleSection';
import UiIcon, { HABIT_ICON_OPTIONS } from '@/components/UiIcon';
import {
  Plus,
  Trash2,
  AlertCircle,
  AlertOctagon,
  Loader2,
  X,
  Check,
  CheckCircle2,
  Circle,
  Flame,
  BarChart3,
  CalendarDays,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Returns a local `YYYY-MM-DD` date string offset by `offset` calendar days
 * from today (`0` = today, `-1` = yesterday).
 */
function getDayStr(offset = 0): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return toLocalDateStr(d);
}

/**
 * Shifts a local `YYYY-MM-DD` string by `offsetDays` and returns the new
 * `YYYY-MM-DD` string without UTC timezone drift.
 */
function shiftLocalDateStr(dateStr: string, offsetDays: number): string {
  const dt = parseLocalDate(dateStr);
  const shifted = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + offsetDays);
  return toLocalDateStr(shifted);
}

/**
 * Builds an ordered 7-element array covering the trailing 6 days through today,
 * each paired with its short English weekday label (e.g. `Mon`).
 */
function getWeekDays(): { date: string; label: string }[] {
  const days = [];
  for (let i = -6; i <= 0; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    days.push({
      date: getDayStr(i),
      label: d.toLocaleDateString('en-US', { weekday: 'short' }),
    });
  }
  return days;
}

/**
 * Computes the current consecutive completion streak for a habit, supporting
 * both `'daily'` (allowing today to still be pending if yesterday was logged)
 * and `'weekly'` (Sunday–Saturday calendar weeks) frequencies.
 */
function computeStreak(logs: HabitLog[], frequency: HabitFrequency): number {
  if (logs.length === 0) return 0;

  const uniqueDays = Array.from(new Set(logs.map((l) => l.completed_at.slice(0, 10))))
    .sort()
    .reverse();

  if (frequency === 'daily') {
    let streak = 0;
    const today = getDayStr();
    let expected = today;

    for (const day of uniqueDays) {
      if (day > expected) continue;
      if (day === expected) {
        streak++;
        expected = shiftLocalDateStr(expected, -1);
      } else if (day < expected) {
        // Allow today to be missing — start from yesterday
        if (streak === 0 && day === getDayStr(-1)) {
          streak = 1;
          expected = shiftLocalDateStr(day, -1);
        } else {
          break;
        }
      }
    }
    return streak;
  }

  // weekly: count consecutive Sunday-Saturday local weeks (allows current week to be pending)
  /**
   * Maps a `YYYY-MM-DD` string to the Sunday (`YYYY-MM-DD`) starting its local week.
   */
  const toWeekStart = (dateStr: string) => {
    const dt = parseLocalDate(dateStr);
    const start = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - dt.getDay());
    return toLocalDateStr(start);
  };

  const weeks = Array.from(new Set(uniqueDays.map(toWeekStart))).sort().reverse();
  const thisWeek = toWeekStart(getDayStr());
  const lastWeek = shiftLocalDateStr(thisWeek, -7);

  let streak = 0;
  let expected = thisWeek;

  for (const w of weeks) {
    if (w > expected) continue;
    if (w === expected) {
      streak++;
      expected = shiftLocalDateStr(expected, -7);
    } else if (streak === 0 && w === lastWeek) {
      streak = 1;
      expected = shiftLocalDateStr(lastWeek, -7);
    } else {
      break;
    }
  }
  return streak;
}

// ---------------------------------------------------------------------------
// Default colors & emojis
// ---------------------------------------------------------------------------

const COLOR_OPTIONS = [
  '#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f97316',
  '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#64748b',
];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * Habit tracking page supporting daily and weekly habits, optimistic log
 * toggling with rollback/upsert conflict recovery, streak calculation, and
 * Supabase Realtime synchronization.
 */
export default function HabitsPage() {
  const supabase = createClient();

  // ---- state --------------------------------------------------------------
  const [habits, setHabits] = useState<Habit[]>([]);
  const [logs, setLogs] = useState<HabitLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // form
  const [showForm, setShowForm] = useState(false);
  const [formName, setFormName] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formFreq, setFormFreq] = useState<HabitFrequency>('daily');
  const [formEmoji, setFormEmoji] = useState('dumbbell');
  const [formColor, setFormColor] = useState('#6366f1');
  const [submitting, setSubmitting] = useState(false);

  // view
  const [view, setView] = useState<'today' | 'week'>('today');
  const [togglingKeys, setTogglingKeys] = useState<Set<string>>(new Set());
  const [urgentExamName, setUrgentExamName] = useState<string | null>(null);
  const [urgentExamDays, setUrgentExamDays] = useState<number | null>(null);
  const [essentialsOnly, setEssentialsOnly] = useState(false);

  // ---- fetch data ---------------------------------------------------------
  /**
   * Fetches all habits and the past 365 days of `habit_logs` in parallel from
   * Supabase and updates local state.
   */
  const fetchData = useCallback(async () => {
    try {
      setError(null);
      const [habitsRes, logsRes, foldersRes, tasksRes, countdownsRes] = await Promise.all([
        supabase
          .from('habits')
          .select('id, user_id, name, description, frequency, icon, color, created_at')
          .order('created_at', { ascending: true }),
        supabase
          .from('habit_logs')
          .select('id, habit_id, user_id, completed_at, notes')
          .gte('completed_at', getDayStr(-365))
          .order('completed_at', { ascending: false }),
        supabase
          .from('task_folders')
          .select('id, user_id, name, description, due_date, color, icon, is_archived, created_at, updated_at')
          .eq('is_archived', false)
          .not('due_date', 'is', null),
        supabase
          .from('tasks')
          .select('id, user_id, folder_id, title, status, due_date, priority, created_at, updated_at'),
        supabase
          .from('countdown_events')
          .select('title, target_date, category'),
      ]);
      if (habitsRes.error) throw habitsRes.error;
      if (logsRes.error) throw logsRes.error;
      setHabits((habitsRes.data as Habit[]) ?? []);
      setLogs((logsRes.data as HabitLog[]) ?? []);

      const survival = computeExamSurvivalState({
        folders: (foldersRes.data as TaskFolder[]) ?? [],
        tasks: (tasksRes.data as Task[]) ?? [],
        countdowns:
          (countdownsRes.data as Pick<CountdownEvent, 'title' | 'target_date' | 'category'>[]) ??
          [],
      });

      if (survival.isActive && survival.primaryExam) {
        setUrgentExamName(survival.primaryExam.folder.name);
        setUrgentExamDays(survival.primaryExam.daysLeft);
      } else {
        setUrgentExamName(null);
        setUrgentExamDays(null);
        setEssentialsOnly(false);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load habits');
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    fetchData();
    const handleRefresh = () => {
      void fetchData();
    };
    window.addEventListener('evolve:tasks-updated', handleRefresh);
    return () => {
      window.removeEventListener('evolve:tasks-updated', handleRefresh);
    };
  }, [fetchData]);

  // ---------------------------------------------------------------------------
  // Supabase Realtime Subscriptions for Habits & Daily Logs
  // ---------------------------------------------------------------------------
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;

    /**
     * Subscribes to `postgres_changes` on both `habits` and `habit_logs` for
     * the authenticated user to keep multi-tab state synchronized.
     */
    async function setupRealtime() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      channel = supabase
        .channel(`habits-live-${user.id}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'habits', filter: `user_id=eq.${user.id}` },
          () => fetchData()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'habit_logs', filter: `user_id=eq.${user.id}` },
          () => fetchData()
        )
        .subscribe();
    }

    setupRealtime();

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [supabase, fetchData]);

  // ---------------------------------------------------------------------------
  // Daily Date Rollover & Tab Visibility Check
  // ---------------------------------------------------------------------------
  const todayRef = useRef<string>(getDayStr());

  useEffect(() => {
    /**
     * Detects midnight date rollover by comparing `getDayStr()` to `todayRef`
     * and refreshes habit completion data when a new day starts.
     */
    function checkDateRollover() {
      const current = getDayStr();
      if (current !== todayRef.current) {
        todayRef.current = current;
        fetchData();
      }
    }

    /**
     * Re-checks rollover and refreshes habits when the tab regains visibility.
     */
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        checkDateRollover();
        fetchData();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    const interval = setInterval(checkDateRollover, 60000);

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      clearInterval(interval);
    };
  }, [fetchData]);

  // ---- create habit -------------------------------------------------------
  /**
   * Validates the form, ensures a `profiles` row exists on first habit creation,
   * inserts the new habit into Supabase, and resets the creation form.
   */
  const createHabit = async () => {
    if (!formName.trim() || submitting) return;
    setSubmitting(true);
    try {
      setError(null);
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        setError('Please sign in to create habits.');
        return;
      }

      // Ensure profile row exists when creating first habit
      if (habits.length === 0) {
        try {
          await supabase.from('profiles').upsert(
            {
              id: user.id,
              full_name: user.user_metadata?.full_name || user.email?.split('@')[0] || 'User',
            },
            { onConflict: 'id' }
          );
        } catch {}
      }

      const { data, error: err } = await supabase
        .from('habits')
        .insert({
          user_id: user.id,
          name: formName.trim(),
          description: formDesc.trim() || null,
          frequency: formFreq,
          icon: formEmoji,
          color: formColor,
        })
        .select()
        .single();
      if (err) throw err;
      setHabits((prev) => [...prev, data as Habit]);
      setFormName('');
      setFormDesc('');
      setShowForm(false);
    } catch (e: any) {
      console.error('createHabit error:', e);
      const msg = e?.message || e?.error_description || (e instanceof Error ? e.message : 'Failed to create habit');
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // ---- delete habit -------------------------------------------------------
  /**
   * Optimistically removes a habit and its logs from state, deletes child
   * `habit_logs` and the `habits` row in Supabase, and rolls back on error.
   */
  const deleteHabit = async (id: string) => {
    const prevHabits = habits;
    const prevLogs = logs;
    try {
      setError(null);
      setHabits((prev) => prev.filter((h) => h.id !== id));
      setLogs((prev) => prev.filter((l) => l.habit_id !== id));
      // delete logs first
      await supabase.from('habit_logs').delete().eq('habit_id', id);
      const { error: err } = await supabase.from('habits').delete().eq('id', id);
      if (err) throw err;
    } catch (e: unknown) {
      setHabits(prevHabits);
      setLogs(prevLogs);
      setError(e instanceof Error ? e.message : 'Failed to delete habit');
    }
  };

  // ---- toggle habit -------------------------------------------------------
  /**
   * Optimistically toggles a habit's completion log for `rawDate`, guarding
   * against double-clicks via `togglingKeys`, rolling back deletions on error,
   * and using upsert + `23505` conflict recovery on insertions.
   */
  const toggleHabit = async (habit: Habit, rawDate: string) => {
    const date = rawDate.slice(0, 10);
    const toggleKey = `${habit.id}_${date}`;
    if (togglingKeys.has(toggleKey)) return;

    setTogglingKeys((prev) => new Set(prev).add(toggleKey));

    const existing = logs.find(
      (l) => l.habit_id === habit.id && l.completed_at.slice(0, 10) === date,
    );

    try {
      setError(null);
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        setError('Please sign in to update habits.');
        return;
      }

      if (existing) {
        // Optimistically remove from logs
        setLogs((prev) =>
          prev.filter((l) => !(l.habit_id === habit.id && l.completed_at.slice(0, 10) === date))
        );

        const { error: err } = await supabase
          .from('habit_logs')
          .delete()
          .eq('habit_id', habit.id)
          .eq('completed_at', date);

        if (err) {
          // Rollback on failure
          setLogs((prev) => [...prev, existing]);
          throw err;
        }
      } else {
        const optimisticId = `temp-${habit.id}-${date}`;
        const optimisticLog: HabitLog = {
          id: optimisticId,
          habit_id: habit.id,
          user_id: user.id,
          completed_at: date,
          notes: null,
        };
        setLogs((prev) => [
          optimisticLog,
          ...prev.filter(
            (l) => !(l.habit_id === habit.id && l.completed_at.slice(0, 10) === date)
          ),
        ]);

        // Upsert handles race conditions & duplicate key constraint gracefully
        const { data, error: err } = await supabase
          .from('habit_logs')
          .upsert(
            {
              user_id: user.id,
              habit_id: habit.id,
              completed_at: date,
            },
            { onConflict: 'habit_id,completed_at' }
          )
          .select()
          .single();

        if (err) {
          // If a unique constraint violation occurs anyway, fetch the existing log rather than throwing
          if (err.code === '23505' || err.message?.includes('habit_logs_habit_id_completed_at_key')) {
            const { data: fetchedLog } = await supabase
              .from('habit_logs')
              .select('id, habit_id, user_id, completed_at, notes')
              .eq('habit_id', habit.id)
              .eq('completed_at', date)
              .maybeSingle();

            if (fetchedLog) {
              setLogs((prev) => [
                fetchedLog as HabitLog,
                ...prev.filter(
                  (l) => !(l.habit_id === habit.id && l.completed_at.slice(0, 10) === date)
                ),
              ]);
              return;
            }
          }
          setLogs((prev) => prev.filter((l) => l.id !== optimisticId));
          throw err;
        }

        if (data) {
          setLogs((prev) => [
            data as HabitLog,
            ...prev.filter(
              (l) =>
                l.id !== optimisticId &&
                !(l.habit_id === habit.id && l.completed_at.slice(0, 10) === date)
            ),
          ]);
        }

        // Deliver habit completion streak alert to Telegram
        sendTelegramNotification({
          userId: user.id,
          title: 'Habit Completed!',
          message: `You completed "${habit.name}" for today. Keep the streak going!`,
          category: 'habit',
          actionUrl: '/habits',
        }).catch(() => {});
      }
    } catch (e: any) {
      console.error('toggleHabit error:', e);
      if (e?.code === '23505' || e?.message?.includes('habit_logs_habit_id_completed_at_key')) {
        // Silently recover by refreshing data
        fetchData();
      } else {
        const msg =
          e?.message || e?.error_description || (e instanceof Error ? e.message : 'Failed to update habit log');
        setError(msg);
      }
    } finally {
      setTogglingKeys((prev) => {
        const next = new Set(prev);
        next.delete(toggleKey);
        return next;
      });
    }
  };

  // ---- computed -----------------------------------------------------------
  const today = getDayStr();
  const weekDays = useMemo(() => getWeekDays(), []);

  /**
   * Returns `true` if `habitId` has a completion log matching `date` (`YYYY-MM-DD`).
   */
  const isCompletedOn = (habitId: string, date: string): boolean =>
    logs.some((l) => l.habit_id === habitId && l.completed_at.slice(0, 10) === date.slice(0, 10));

  /**
   * Filters `logs` down to entries belonging to `habitId`.
   */
  const habitLogs = (habitId: string) => logs.filter((l) => l.habit_id === habitId);

  /**
   * Computes a capped 0–100% completion rate over the past 30 days (`30` targets
   * for daily habits, `4` targets for weekly habits).
   */
  const completionPct = (habit: Habit): number => {
    const last30 = habit.frequency === 'daily' ? 30 : 4;
    const cutoff = getDayStr(-29);
    const completed = habitLogs(habit.id).filter(
      (l) => l.completed_at.slice(0, 10) >= cutoff
    ).length;
    return Math.min(100, Math.round((completed / last30) * 100));
  };

  const displayedHabits = useMemo(() => {
    if (!essentialsOnly) return habits;
    return habits.filter((h) => isEssentialExamHabit(h.name));
  }, [habits, essentialsOnly]);

  const pausedNonEssentialCount = habits.length - displayedHabits.length;

  const todayCompleted = displayedHabits.filter((h) => isCompletedOn(h.id, today)).length;
  const todayTotal = displayedHabits.length;

  // ---- render -------------------------------------------------------------
  const todayRate = todayTotal > 0 ? Math.round((todayCompleted / todayTotal) * 100) : 0;
  const habitsRingCircumference = 2 * Math.PI * 18;
  const habitsRingOffset = habitsRingCircumference - (todayRate / 100) * habitsRingCircumference;

  return (
    <div className="text-slate-100 w-full max-w-6xl mx-auto pb-4">
      <div>
        {/* Hero Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5 pt-1">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className="relative w-12 h-12 shrink-0 flex items-center justify-center rounded-2xl bg-slate-900/90 border border-slate-800 shadow-sm"
              aria-label={`${todayRate}% habits completed today`}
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
                  stroke="url(#habitsHeroRingGrad)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray={habitsRingCircumference}
                  strokeDashoffset={habitsRingOffset}
                  className="transition-all duration-500"
                />
                <defs>
                  <linearGradient id="habitsHeroRingGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#a855f7" />
                    <stop offset="100%" stopColor="#ec4899" />
                  </linearGradient>
                </defs>
              </svg>
              <span className="absolute text-[10px] font-bold text-white tabular-nums">
                {todayRate}%
              </span>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">Habits</h1>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-purple-500/15 text-purple-200 font-semibold border border-purple-500/30">
                  {todayCompleted}/{todayTotal} today
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5 truncate">
                Build daily consistency streaks with zero-friction check-ins
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
            <div className="flex rounded-xl overflow-hidden border border-slate-800 bg-slate-900 p-0.5">
              <button
                type="button"
                onClick={() => setView('today')}
                className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${view === 'today' ? 'bg-purple-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'}`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setView('week')}
                className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${view === 'week' ? 'bg-purple-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'}`}
              >
                Week
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowForm(!showForm)}
              className="px-3.5 py-2 rounded-xl text-xs sm:text-sm bg-purple-600 hover:bg-purple-500 text-white transition-colors flex items-center gap-1.5 font-semibold shadow-md shadow-purple-600/25 active:scale-95"
            >
              <Plus className="w-4 h-4" /> <span>New Habit</span>
            </button>
          </div>
        </div>

        {/* Exam Survival Notice (Only when an exam is <= 5 days away) */}
        {urgentExamName && urgentExamDays !== null && (
          <div className="mb-4 p-3 rounded-xl border border-amber-500/30 bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <AlertOctagon className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="text-slate-200">
                <strong className="text-amber-300">Exam Survival:</strong> {urgentExamName}{' '}
                {urgentExamDays === 0
                  ? 'is today'
                  : urgentExamDays === 1
                  ? 'in 1 day'
                  : `in ${urgentExamDays} days`}
                {essentialsOnly && pausedNonEssentialCount > 0
                  ? ` · ${pausedNonEssentialCount} non-essential habit${pausedNonEssentialCount === 1 ? '' : 's'} paused`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setEssentialsOnly((prev) => !prev)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
                essentialsOnly
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-slate-900 text-amber-200 border-amber-500/40 hover:bg-slate-800'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{essentialsOnly ? 'Show All Habits' : 'Essentials Only'}</span>
            </button>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-900/30 border border-red-800 text-red-300 text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            {error}
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg hover:bg-red-500/20"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Secondary Stats Bar (Collapsed by Default with Live Peek Summary) */}
        <CollapsibleSection
          storageKey="habits_stats_drawer"
          className="mb-5"
          title="Habit Metrics & Best Streaks"
          summary={`${todayCompleted}/${todayTotal} today (${todayRate}%) · Best streak: ${habits.length > 0 ? Math.max(...habits.map((h) => computeStreak(habitLogs(h.id), h.frequency))) : 0}d`}
          icon={<BarChart3 className="w-4 h-4" />}
          accent="purple"
        >
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-900/90 border border-slate-800/90 flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">Total Habits</p>
                <p className="text-xl sm:text-2xl font-bold text-purple-400 mt-0.5 tabular-nums">{habits.length}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-purple-500/15 border border-purple-500/25 text-purple-300 shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
            </div>
            <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-900/90 border border-slate-800/90 flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">Done Today</p>
                <p className="text-xl sm:text-2xl font-bold text-emerald-400 mt-0.5 tabular-nums">{todayCompleted}/{todayTotal}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/25 text-emerald-300 shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
            </div>
            <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-900/90 border border-slate-800/90 flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">Today&apos;s Rate</p>
                <p className="text-xl sm:text-2xl font-bold text-cyan-400 mt-0.5 tabular-nums">{todayRate}%</p>
              </div>
              <div className="p-2.5 rounded-xl bg-cyan-500/15 border border-cyan-500/25 text-cyan-300 shrink-0">
                <BarChart3 className="w-4 h-4" />
              </div>
            </div>
            <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-900/90 border border-slate-800/90 flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">Best Streak</p>
                <p className="text-xl sm:text-2xl font-bold text-amber-400 mt-0.5 tabular-nums">
                  {habits.length > 0 ? Math.max(...habits.map((h) => computeStreak(habitLogs(h.id), h.frequency))) : 0}d
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/25 text-amber-300 shrink-0">
                <Flame className="w-4 h-4" />
              </div>
            </div>
          </div>
        </CollapsibleSection>

        {/* Add Habit Form */}
        {showForm && (
          <div className="mb-6 p-4 rounded-lg bg-slate-900 border border-slate-800">
            <h2 className="text-lg font-semibold mb-3">New Habit</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Habit name *"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500 placeholder-slate-500"
              />
              <input
                type="text"
                placeholder="Description (optional)"
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500 placeholder-slate-500"
              />
              <select
                value={formFreq}
                onChange={(e) => setFormFreq(e.target.value as HabitFrequency)}
                aria-label="Habit frequency"
                className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>

            {/* Icon picker */}
            <div className="mt-3">
              <label className="block text-xs text-zinc-400 mb-1.5">Icon</label>
              <div className="flex flex-wrap gap-2">
                {HABIT_ICON_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.label}
                    aria-label={opt.label}
                    onClick={() => setFormEmoji(opt.id)}
                    className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors ${
                      formEmoji === opt.id
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-zinc-400 hover:border-[var(--border-strong)] hover:text-zinc-100'
                    }`}
                  >
                    <UiIcon value={opt.id} size={17} />
                  </button>
                ))}
              </div>
            </div>

            {/* Color picker */}
            <div className="mt-3">
              <label className="block text-xs text-slate-400 mb-1.5">Color</label>
              <div className="flex flex-wrap gap-2">
                {COLOR_OPTIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Select color ${c}`}
                    title={`Color ${c}`}
                    onClick={() => setFormColor(c)}
                    className={`w-7 h-7 rounded-full transition-all ${
                      formColor === c ? 'ring-2 ring-white scale-110' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-4">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowForm(false)}
                className="px-4 py-2 rounded-lg text-sm bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={createHabit}
                disabled={!formName.trim() || submitting}
                className="px-4 py-2 rounded-lg text-sm bg-purple-600 hover:bg-purple-500 disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none transition-colors flex items-center gap-1.5"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>{submitting ? 'Creating Habit...' : 'Create'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Content */}
        {loading ? (
          <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Loading habits">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 flex-1">
                  <div className="h-10 w-10 rounded-xl bg-slate-800 shrink-0" />
                  <div className="space-y-2 flex-1">
                    <div className="h-4 w-36 rounded bg-slate-800" />
                    <div className="h-3 w-24 rounded bg-slate-800/60" />
                  </div>
                </div>
                <div className="h-9 w-9 rounded-lg bg-slate-800 shrink-0" />
              </div>
            ))}
          </div>
        ) : habits.length === 0 ? (
          <div className="text-center py-16">
            <Sparkles className="w-14 h-14 text-slate-700 mx-auto mb-3" />
            <p className="text-lg font-medium text-slate-500">No habits yet</p>
            <p className="text-sm text-slate-600 mt-1">Start building great habits — add your first one above!</p>
          </div>
        ) : view === 'today' ? (
          /* ---- Today's View (Responsive Bento Grid) ----------------------- */
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {displayedHabits.map((habit) => {
              const done = isCompletedOn(habit.id, today);
              const streak = computeStreak(habitLogs(habit.id), habit.frequency);
              const pct = completionPct(habit);
              const accentColor = habit.color ?? '#6366f1';

              return (
                <div
                  key={habit.id}
                  className={`group relative rounded-2xl border overflow-hidden transition-all duration-200 ${
                    done
                      ? 'bg-slate-900/50 border-slate-800/70'
                      : 'bg-slate-900/90 border-slate-800/90 hover:border-slate-700 hover:-translate-y-0.5'
                  }`}
                >
                  {/* Colored Top Accent Hairline */}
                  <div className="h-1 w-full opacity-80" style={{ backgroundColor: accentColor }} />

                  <div className="p-4 flex flex-col justify-between gap-3">
                    <div className="flex items-start gap-3">
                      {/* Touch-Friendly Toggle */}
                      <button
                        type="button"
                        onClick={() => toggleHabit(habit, today)}
                        disabled={togglingKeys.has(`${habit.id}_${today.slice(0, 10)}`)}
                        aria-label={done ? `Mark "${habit.name}" incomplete for today` : `Mark "${habit.name}" complete for today`}
                        title={done ? 'Completed today' : 'Mark complete'}
                        className="flex-shrink-0 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl transition-transform hover:scale-110 active:scale-95 disabled:opacity-50"
                      >
                        {done ? (
                          <CheckCircle2 className="w-7 h-7" style={{ color: accentColor }} />
                        ) : (
                          <Circle className="w-7 h-7 text-slate-500 hover:text-slate-300" />
                        )}
                      </button>

                      {/* Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <UiIcon
                            value={habit.icon}
                            fallback="target"
                            size={17}
                            className="shrink-0 text-zinc-400"
                          />
                          <p className={`text-sm sm:text-base font-semibold truncate ${done ? 'line-through text-slate-500' : 'text-white'}`}>
                            {habit.name}
                          </p>
                        </div>
                        {habit.description && (
                          <p className="text-xs text-slate-400 line-clamp-2 mt-1">
                            {habit.description}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => deleteHabit(habit.id)}
                        aria-label={`Delete habit ${habit.name}`}
                        title={`Delete ${habit.name}`}
                        className="min-w-[34px] min-h-[34px] lg:min-w-[28px] lg:min-h-[28px] flex items-center justify-center rounded-lg opacity-90 lg:opacity-0 lg:group-hover:opacity-100 hover:bg-red-500/15 text-slate-500 hover:text-red-400 transition-all shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    {/* Footer Badges & Completion Bar */}
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-slate-800/90 border border-slate-700/60 text-[11px] font-medium text-slate-300 capitalize">
                            {habit.frequency}
                          </span>
                          {streak > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-500/15 border border-orange-500/30 text-[11px] font-semibold text-orange-300">
                              <Flame className="w-3 h-3" />
                              {streak}d streak
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1">
                          <BarChart3 className="w-3 h-3" />
                          {pct}%
                        </span>
                      </div>

                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${pct}%`, backgroundColor: accentColor }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* ---- Weekly Matrix View (Sticky Habit Name Column on Mobile) ---- */
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 overflow-x-auto shadow-sm">
            <div className="min-w-[560px]">
              {/* Week header */}
              <div className="grid grid-cols-[minmax(140px,1fr)_repeat(7,48px)_76px] gap-1 p-3 border-b border-slate-800 text-center items-center">
                <div className="sticky left-0 z-10 bg-slate-900/95 backdrop-blur-sm text-left text-xs text-slate-400 font-semibold pl-2 py-1">
                  Habit
                </div>
                {weekDays.map((d) => {
                  const isToday = d.date === today;
                  return (
                    <div
                      key={d.date}
                      className={`text-[10px] py-1 rounded-lg ${
                        isToday ? 'bg-purple-500/15 text-purple-300 font-bold' : 'text-slate-500'
                      }`}
                    >
                      <div>{d.label}</div>
                      <div className={isToday ? 'text-purple-200' : 'text-slate-600'}>
                        {parseLocalDate(d.date).getDate()}
                      </div>
                    </div>
                  );
                })}
                <div className="text-xs text-slate-400 font-medium">Streak</div>
              </div>

              {/* Habit rows */}
              {displayedHabits.map((habit) => {
                const streak = computeStreak(habitLogs(habit.id), habit.frequency);

                return (
                  <div
                    key={habit.id}
                    className="grid grid-cols-[minmax(140px,1fr)_repeat(7,48px)_76px] gap-1 p-3 border-b border-slate-800/50 items-center hover:bg-slate-800/30 transition-colors"
                  >
                    <div className="sticky left-0 z-10 bg-slate-900/95 backdrop-blur-sm flex items-center gap-2 min-w-0 pr-2 py-1">
                      <UiIcon value={habit.icon} fallback="target" size={15} className="shrink-0 text-zinc-400" />
                      <span className="text-sm font-medium truncate text-slate-200">{habit.name}</span>
                    </div>
                    {weekDays.map((d) => {
                      const done = isCompletedOn(habit.id, d.date);
                      return (
                        <div key={d.date} className="flex justify-center">
                          <button
                            type="button"
                            onClick={() => toggleHabit(habit, d.date)}
                            disabled={togglingKeys.has(`${habit.id}_${d.date.slice(0, 10)}`)}
                            aria-label={`Toggle ${habit.name} for ${d.label}`}
                            title={`${habit.name} — ${d.label}`}
                            className="w-8 h-8 rounded-full flex items-center justify-center transition-colors disabled:opacity-50"
                            style={{
                              backgroundColor: done ? (habit.color ?? '#6366f1') : 'transparent',
                              border: done ? 'none' : '2px solid rgb(51 65 85)',
                            }}
                          >
                            {done && <Check className="w-3.5 h-3.5 text-white" strokeWidth={2.5} aria-hidden="true" />}
                          </button>
                        </div>
                      );
                    })}
                    <div className="flex items-center justify-center gap-1 text-xs font-semibold">
                      <Flame className={`w-3.5 h-3.5 ${streak > 0 ? 'text-orange-400' : 'text-slate-700'}`} />
                      <span className={streak > 0 ? 'text-orange-400' : 'text-slate-600'}>{streak}d</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
