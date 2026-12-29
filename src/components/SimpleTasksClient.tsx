'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  CheckSquare,
  Plus,
  Trash2,
  Calendar,
  Clock,
  BookOpen,
  Search,
  AlertCircle,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import type { Task, TaskFolder, TaskPriority } from '@/types';
import { toLocalDateStr } from '@/lib/date-utils';
import { formatEstimatedMinutes } from '@/lib/task-utils';

type FilterTab = 'general' | 'today' | 'all' | 'completed';

const PRIORITY_DOT: Record<TaskPriority, string> = {
  urgent: 'bg-rose-500',
  high: 'bg-amber-500',
  medium: 'bg-blue-500',
  low: 'bg-zinc-500',
};

const PRIORITY_LABEL: Record<TaskPriority, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

/**
 * Clean, distraction-free personal Tasks tab (`/my-tasks`), connected to the
 * same Supabase `tasks` table as Study Mode (`/tasks`) without AI folders or
 * study lockdown clutter.
 */
export default function SimpleTasksClient() {
  const supabase = useMemo(() => createClient(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [folders, setFolders] = useState<TaskFolder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filter, setFilter] = useState<FilterTab>('general');
  const [search, setSearch] = useState('');

  // Quick-add form state
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [estimatedMin, setEstimatedMin] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setLoading(false);
        return;
      }
      setUserId(user.id);

      const [tasksRes, foldersRes] = await Promise.all([
        supabase
          .from('tasks')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(300),
        supabase
          .from('task_folders')
          .select('id, name, folder_type, is_archived')
          .eq('user_id', user.id)
          .eq('is_archived', false),
      ]);

      if (tasksRes.error) {
        setError('Could not load tasks right now.');
      } else {
        setTasks((tasksRes.data as Task[]) || []);
      }
      if (!foldersRes.error) {
        setFolders((foldersRes.data as TaskFolder[]) || []);
      }
    } catch {
      setError('Could not load tasks right now.');
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Live Supabase Realtime sync
  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`simple-tasks-live-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks', filter: `user_id=eq.${userId}` },
        () => {
          void loadData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, userId, loadData]);

  const foldersMap = useMemo(
    () => new Map(folders.map((f) => [f.id, f])),
    [folders]
  );

  const todayStr = toLocalDateStr(new Date());

  const counts = useMemo(() => {
    let general = 0;
    let today = 0;
    let all = 0;
    let completed = 0;

    for (const t of tasks) {
      if (t.status === 'done') {
        completed += 1;
        continue;
      }
      all += 1;
      const folder = t.folder_id ? foldersMap.get(t.folder_id) : undefined;
      if (!folder || folder.folder_type !== 'exam') {
        general += 1;
      }
      if (t.due_date && t.due_date.slice(0, 10) <= todayStr) {
        today += 1;
      }
    }
    return { general, today, all, completed };
  }, [tasks, foldersMap, todayStr]);

  const visibleTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks
      .filter((t) => {
        if (filter === 'completed') return t.status === 'done';
        if (t.status === 'done') return false;
        if (filter === 'general') {
          const folder = t.folder_id ? foldersMap.get(t.folder_id) : undefined;
          return !folder || folder.folder_type !== 'exam';
        }
        if (filter === 'today') {
          return Boolean(t.due_date && t.due_date.slice(0, 10) <= todayStr);
        }
        return true;
      })
      .filter((t) => {
        if (!q) return true;
        return t.title.toLowerCase().includes(q);
      });
  }, [tasks, filter, foldersMap, todayStr, search]);

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle || !userId || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      const est = Number(estimatedMin);
      const payload = {
        user_id: userId,
        title: cleanTitle,
        priority,
        status: 'todo' as const,
        folder_id: null,
        due_date: dueDate ? `${dueDate}T23:59:00` : null,
        estimated_duration: Number.isFinite(est) && est > 0 ? Math.round(est) : null,
      };
      const { data, error: insertErr } = await supabase
        .from('tasks')
        .insert(payload)
        .select('*')
        .single();

      if (insertErr) {
        setError('Could not add task. Please try again.');
        return;
      }
      if (data) {
        setTasks((prev) => [data as Task, ...prev]);
      }
      setTitle('');
      setDueDate('');
      setEstimatedMin('');
      setPriority('medium');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleDone = async (task: Task) => {
    const nextDone = task.status !== 'done';
    const nowIso = new Date().toISOString();
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id
          ? {
              ...t,
              status: nextDone ? 'done' : 'todo',
              completed_at: nextDone ? nowIso : null,
              updated_at: nowIso,
            }
          : t
      )
    );
    const { error: updErr } = await supabase
      .from('tasks')
      .update({
        status: nextDone ? 'done' : 'todo',
        completed_at: nextDone ? nowIso : null,
        updated_at: nowIso,
      })
      .eq('id', task.id)
      .eq('user_id', userId || task.user_id);

    if (updErr) {
      void loadData();
    }
  };

  const handleDeleteTask = async (task: Task) => {
    setTasks((prev) => prev.filter((t) => t.id !== task.id));
    const { error: delErr } = await supabase
      .from('tasks')
      .delete()
      .eq('id', task.id)
      .eq('user_id', userId || task.user_id);

    if (delErr) {
      void loadData();
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 pb-8 text-zinc-100">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
            <CheckSquare size={20} strokeWidth={1.75} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              Tasks
            </h1>
            <p className="text-xs text-zinc-400">
              {counts.general} open · fast personal to-do list
            </p>
          </div>
        </div>

        <Link
          href="/tasks"
          className="inline-flex items-center gap-1.5 rounded-xl border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-300 transition hover:bg-blue-500/20"
        >
          <BookOpen size={14} />
          <span>Study Mode</span>
        </Link>
      </header>

      {/* Inline Quick-Add Form */}
      <form
        onSubmit={handleAddTask}
        className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
      >
        <div className="flex gap-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add a task..."
            className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!title.trim() || submitting}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
          >
            <Plus size={16} />
            <span className="hidden sm:inline">Add</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
            aria-label="Task priority"
            className="rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-zinc-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="low">Low priority</option>
            <option value="medium">Medium priority</option>
            <option value="high">High priority</option>
            <option value="urgent">Urgent</option>
          </select>

          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            aria-label="Due date"
            className="rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-zinc-200 focus:border-blue-500 focus:outline-none"
          />

          <input
            type="number"
            min={5}
            max={600}
            value={estimatedMin}
            onChange={(e) => setEstimatedMin(e.target.value)}
            placeholder="Minutes"
            aria-label="Estimated minutes"
            className="w-24 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-zinc-200 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
      </form>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-300">
          <AlertCircle size={15} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter Pills & Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'general', label: `General (${counts.general})` },
              { id: 'today', label: `Today (${counts.today})` },
              { id: 'all', label: `All (${counts.all})` },
              { id: 'completed', label: `Done (${counts.completed})` },
            ] as Array<{ id: FilterTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                filter === tab.id
                  ? 'border-blue-500 bg-blue-500/20 text-blue-200'
                  : 'border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-52">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks..."
            className="w-full rounded-xl border border-zinc-800 bg-zinc-900/60 py-1.5 pl-8 pr-3 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Task List */}
      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-14 animate-pulse rounded-xl border border-zinc-800/80 bg-zinc-900/50"
            />
          ))}
        </div>
      ) : visibleTasks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-10 text-center">
          <p className="text-sm font-medium text-zinc-300">
            {filter === 'completed'
              ? 'No completed tasks yet.'
              : 'All clear — add a task above.'}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Exam folders &amp; Study Lockdown live in{' '}
            <Link href="/tasks" className="text-blue-400 hover:underline">
              Study Mode
            </Link>
            .
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {visibleTasks.map((task) => {
            const isDone = task.status === 'done';
            const folder = task.folder_id ? foldersMap.get(task.folder_id) : undefined;
            const dueStr = task.due_date ? task.due_date.slice(0, 10) : null;
            const overdue = Boolean(!isDone && dueStr && dueStr < todayStr);

            return (
              <li
                key={task.id}
                className={`group flex items-center gap-3 rounded-xl border px-3.5 py-3 transition ${
                  isDone
                    ? 'border-zinc-800/60 bg-zinc-900/30 opacity-70'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-zinc-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => void handleToggleDone(task)}
                  aria-label={isDone ? 'Mark as not done' : 'Mark as done'}
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                    isDone
                      ? 'border-emerald-500 bg-emerald-500 text-zinc-950'
                      : 'border-zinc-600 hover:border-blue-400'
                  }`}
                >
                  {isDone && <Check size={12} strokeWidth={3} />}
                </button>

                <div className="min-w-0 flex-1">
                  <p
                    className={`truncate text-sm font-medium ${
                      isDone ? 'text-zinc-500 line-through' : 'text-zinc-100'
                    }`}
                  >
                    {task.title}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${PRIORITY_DOT[task.priority]}`}
                      />
                      <span>{PRIORITY_LABEL[task.priority]}</span>
                    </span>
                    {dueStr && (
                      <span
                        className={`inline-flex items-center gap-1 ${
                          overdue ? 'font-semibold text-rose-400' : ''
                        }`}
                      >
                        <Calendar size={11} />
                        <span>{overdue ? `Overdue · ${dueStr}` : dueStr}</span>
                      </span>
                    )}
                    {task.estimated_duration && task.estimated_duration > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Clock size={11} />
                        <span>{formatEstimatedMinutes(task.estimated_duration)}</span>
                      </span>
                    )}
                    {folder && (
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                        {folder.name}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleDeleteTask(task)}
                  aria-label="Delete task"
                  className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-rose-500/15 hover:text-rose-400"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
