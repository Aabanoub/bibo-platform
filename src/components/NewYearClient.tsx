'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Sparkles,
  Upload,
  Brain,
  CheckCircle2,
  Flame,
  CheckSquare,
  FolderPlus,
  Loader2,
  RefreshCw,
  FileText,
  Clock,
  Rocket,
  Wand2,
  Send,
  Calendar,
  Award,
  TrendingUp,
  StickyNote,
  AlertCircle,
  Lock,
  Trash2,
  Edit3,
} from 'lucide-react';
import VoiceRecorderButton from '@/components/VoiceRecorderButton';
import { FOLDER_COLORS } from '@/lib/folder-styles';
import { invalidateSwrCache } from '@/lib/swr-cache';
import {
  NEW_YEAR_PILLARS,
  getNewYearCountdown,
  type CommitBlueprintResult,
  type NewYearCountdownState,
  type NewYearPlanBlueprint,
  type QueuedNewYearPlanRecord,
  type Wrapped2026Stats,
} from '@/lib/new-year';

export interface NewYearClientProps {
  initialStats: Wrapped2026Stats | null;
  initialUserName?: string;
  initialQueuedPlans?: QueuedNewYearPlanRecord[];
  initialNewYearStarted?: boolean;
  initialTimezone?: string;
}

type StudioTab = 'co_think' | 'import_pdf' | 'wrapped';

/**
 * Interactive 2027 New Year Transformation Studio.
 * Combines a live 2027 countdown, real 2026 Wrapped stats & AI reflection,
 * interactive AI goal co-thinking, external Plan PDF/Markdown upload, and a
 * Midnight Vault that holds 2027 goals safely until Jan 1, 2027 00:00 before
 * adding Tasks, Habits, and sending the full Telegram kickoff message.
 */
export default function NewYearClient({
  initialStats,
  initialUserName = 'Achiever',
  initialQueuedPlans = [],
  initialNewYearStarted = false,
  initialTimezone = 'Africa/Cairo',
}: NewYearClientProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>('co_think');
  const [countdown, setCountdown] = useState<NewYearCountdownState>(() =>
    getNewYearCountdown(new Date(), 2027)
  );
  const [queuedPlans, setQueuedPlans] = useState<QueuedNewYearPlanRecord[]>(initialQueuedPlans);
  const [editingQueuedId, setEditingQueuedId] = useState<string | null>(null);
  const [newYearStarted, setNewYearStarted] = useState<boolean>(initialNewYearStarted);
  const [userTimezone, setUserTimezone] = useState<string>(initialTimezone);
  const [queuedBanner, setQueuedBanner] = useState<string | null>(null);
  const midnightReleaseAttemptedRef = useRef(false);

  // Wrapped state
  const [stats, setStats] = useState<Wrapped2026Stats | null>(initialStats);
  const [wrappedReflection, setWrappedReflection] = useState<string>('');
  const [loadingWrapped, setLoadingWrapped] = useState(false);

  // AI Co-Think inputs
  const [selectedPillars, setSelectedPillars] = useState<string[]>(['Study & Exams', 'Fitness & Sleep']);
  const [goalsText, setGoalsText] = useState('');
  const [challengesText, setChallengesText] = useState('');
  const [dailyMinutesBudget, setDailyMinutesBudget] = useState<number>(60);
  const [generatingBlueprint, setGeneratingBlueprint] = useState(false);

  // PDF / File upload inputs
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadInstructions, setUploadInstructions] = useState('');
  const [importingPdf, setImportingPdf] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Interactive Blueprint & Refinement
  const [blueprint, setBlueprint] = useState<NewYearPlanBlueprint | null>(null);
  const [refinementPrompt, setRefinementPrompt] = useState('');
  const [refining, setRefining] = useState(false);

  // Commit state
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<CommitBlueprintResult | null>(null);
  const [saveBlueprintNote, setSaveBlueprintNote] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Live 1-second New Year 2027 countdown tick + automatic midnight vault check
  useEffect(() => {
    setCountdown(getNewYearCountdown(new Date(), 2027));
    const timer = setInterval(() => {
      const next = getNewYearCountdown(new Date(), 2027);
      setCountdown(next);
      if (next.isPostNewYear && !midnightReleaseAttemptedRef.current) {
        midnightReleaseAttemptedRef.current = true;
        fetch('/api/ai/new-year')
          .then((r) => r.json())
          .then((json) => {
            if (typeof json.newYearStarted === 'boolean') {
              setNewYearStarted(json.newYearStarted);
            }
            if (Array.isArray(json.queuedPlans)) {
              setQueuedPlans(json.queuedPlans);
            }
            if (json.justReleasedCount > 0) {
              invalidateSwrCache('tasks_state_');
              invalidateSwrCache('notes_list');
              invalidateSwrCache('dashboard_');
            }
          })
          .catch(() => {});
      }
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  /** Toggles selection of a 2027 focus pillar chip. */
  const togglePillar = (label: string) => {
    setSelectedPillars((prev) =>
      prev.includes(label) ? prev.filter((p) => p !== label) : [...prev, label]
    );
  };

  /** Fetches fresh 2026 Wrapped metrics + AI mentor reflection. */
  const handleGenerateWrappedReflection = async () => {
    setLoadingWrapped(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/new-year', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'wrapped' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not load 2026 reflection.');
      if (json.stats) setStats(json.stats);
      if (json.reflection) setWrappedReflection(json.reflection);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load 2026 Wrapped.');
    } finally {
      setLoadingWrapped(false);
    }
  };

  /** Calls `/api/ai/new-year` (`co_think`) to design the interactive 2027 Blueprint. */
  const handleCoThinkGenerate = async () => {
    setGeneratingBlueprint(true);
    setError(null);
    setCommitResult(null);
    try {
      const res = await fetch('/api/ai/new-year', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'co_think',
          pillars: selectedPillars,
          goalsText,
          challengesText,
          dailyMinutesBudget,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'AI planning failed.');
      setBlueprint(json.blueprint);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not build 2027 plan.');
    } finally {
      setGeneratingBlueprint(false);
    }
  };

  /** Iteratively adjusts the current Blueprint based on user feedback. */
  const handleRefineBlueprint = async () => {
    if (!blueprint || !refinementPrompt.trim()) return;
    setRefining(true);
    setError(null);
    setCommitResult(null);
    try {
      const res = await fetch('/api/ai/new-year', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'co_think',
          refinementPrompt,
          previousBlueprint: blueprint,
          dailyMinutesBudget,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Refinement failed.');
      setBlueprint(json.blueprint);
      setRefinementPrompt('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to refine blueprint.');
    } finally {
      setRefining(false);
    }
  };

  /** Sends an uploaded external PDF/Markdown/Text Year Plan file for extraction. */
  const handleImportPdf = async () => {
    if (!selectedFile) {
      setError('Choose a .pdf, .md, or .txt Year Plan file first.');
      return;
    }
    setImportingPdf(true);
    setError(null);
    setCommitResult(null);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      if (uploadInstructions.trim()) {
        fd.append('instructions', uploadInstructions.trim());
      }
      const res = await fetch('/api/ai/new-year', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to parse Year Plan document.');
      setBlueprint(json.blueprint);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to import Year Plan file.');
    } finally {
      setImportingPdf(false);
    }
  };

  /** Toggle helpers inside the interactive Blueprint preview. */
  const toggleFolderSelected = (folderId: string) => {
    setBlueprint((prev) =>
      prev
        ? {
            ...prev,
            folders: prev.folders.map((f) =>
              f.id === folderId ? { ...f, selected: !f.selected } : f
            ),
          }
        : prev
    );
  };

  const toggleTaskSelected = (folderId: string, taskId: string) => {
    setBlueprint((prev) =>
      prev
        ? {
            ...prev,
            folders: prev.folders.map((f) =>
              f.id === folderId
                ? {
                    ...f,
                    tasks: f.tasks.map((t) =>
                      t.id === taskId ? { ...t, selected: !t.selected } : t
                    ),
                  }
                : f
            ),
          }
        : prev
    );
  };

  const updateTaskTitle = (folderId: string, taskId: string, title: string) => {
    setBlueprint((prev) =>
      prev
        ? {
            ...prev,
            folders: prev.folders.map((f) =>
              f.id === folderId
                ? {
                    ...f,
                    tasks: f.tasks.map((t) => (t.id === taskId ? { ...t, title } : t)),
                  }
                : f
            ),
          }
        : prev
    );
  };

  const toggleHabitSelected = (habitId: string) => {
    setBlueprint((prev) =>
      prev
        ? {
            ...prev,
            habits: prev.habits.map((h) =>
              h.id === habitId ? { ...h, selected: !h.selected } : h
            ),
          }
        : prev
    );
  };

  const toggleHabitFrequency = (habitId: string) => {
    setBlueprint((prev) =>
      prev
        ? {
            ...prev,
            habits: prev.habits.map((h) =>
              h.id === habitId
                ? { ...h, frequency: h.frequency === 'daily' ? 'weekly' : 'daily' }
                : h
            ),
          }
        : prev
    );
  };

  const selectionCounts = useMemo(() => {
    if (!blueprint) return { folders: 0, tasks: 0, habits: 0 };
    const activeFolders = blueprint.folders.filter((f) => f.selected !== false);
    const activeTasks = activeFolders.reduce(
      (sum, f) => sum + f.tasks.filter((t) => t.selected !== false).length,
      0
    );
    const activeHabits = blueprint.habits.filter((h) => h.selected !== false).length;
    return {
      folders: activeFolders.length,
      tasks: activeTasks,
      habits: activeHabits,
    };
  }, [blueprint]);

  /** Commits immediately if 2027 has started, or locks safely in the 2027 Midnight Vault beforehand. */
  const handleCommitPlan = async () => {
    if (!blueprint) return;
    if (selectionCounts.tasks === 0 && selectionCounts.habits === 0) {
      setError('Select at least one task or habit to save.');
      return;
    }

    setCommitting(true);
    setError(null);
    setQueuedBanner(null);
    try {
      const res = await fetch('/api/ai/new-year', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'commit',
          blueprint,
          saveNote: saveBlueprintNote,
          queuedId: editingQueuedId,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not save 2027 Blueprint.');

      if (json.timezone) setUserTimezone(json.timezone);

      if (json.status === 'queued' && json.queuedPlan) {
        setQueuedPlans((prev) => {
          const exists = prev.some((q) => q.id === json.queuedPlan.id);
          return exists
            ? prev.map((q) => (q.id === json.queuedPlan.id ? json.queuedPlan : q))
            : [json.queuedPlan, ...prev];
        });
        setEditingQueuedId(null);
        setQueuedBanner(
          `Locked in your 2027 Vault! Nothing has been added to your 2026 Tasks or Habits yet. At 00:00 on Jan 1, 2027 (${json.timezone || userTimezone}), all folders, tasks, and habits will unlock automatically and a full kickoff list will be sent to Telegram.`
        );
      } else {
        invalidateSwrCache('tasks_state_');
        invalidateSwrCache('notes_list');
        invalidateSwrCache('dashboard_');
        setCommitResult(json.result);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save 2027 plan.');
    } finally {
      setCommitting(false);
    }
  };

  /** Removes a queued blueprint from the 2027 Midnight Vault. */
  const handleDeleteQueuedPlan = async (id: string) => {
    try {
      const res = await fetch(`/api/ai/new-year?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Could not remove queued plan.');
      setQueuedPlans((prev) => prev.filter((q) => q.id !== id));
      if (editingQueuedId === id) setEditingQueuedId(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Hero Banner with Live 2027 Countdown */}
      <section className="relative overflow-hidden rounded-2xl border border-amber-500/30 bg-gradient-to-br from-[#13172b] via-[#171229] to-[#0f172a] p-6 shadow-xl shadow-amber-950/20">
        <div className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-amber-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-indigo-500/15 blur-3xl" />

        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              <span>2027 Transformation Studio · {initialUserName}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              {countdown.isPostNewYear
                ? 'Welcome to 2027 — Build Your Best Year Yet'
                : 'Design Your 2027 Transformation Before Midnight'}
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Co-think new 2027 goals with AI or upload a ready-made Year Plan PDF (from ChatGPT,
              Claude, Gemini, or Telegram) — Evolve turns it directly into your live{' '}
              <span className="text-amber-300 font-semibold">Folders</span>,{' '}
              <span className="text-blue-300 font-semibold">Tasks</span>, and{' '}
              <span className="text-emerald-300 font-semibold">Daily Habits</span>.
            </p>
          </div>

          <div className="grid grid-cols-4 gap-2 sm:gap-3 shrink-0">
            {[
              { label: 'Days', value: countdown.days },
              { label: 'Hours', value: countdown.hours },
              { label: 'Mins', value: countdown.minutes },
              { label: 'Secs', value: countdown.seconds },
            ].map((unit) => (
              <div
                key={unit.label}
                className="flex flex-col items-center justify-center rounded-xl border border-amber-500/25 bg-slate-950/60 px-3 py-2.5 min-w-[64px]"
              >
                <span className="text-xl sm:text-2xl font-black tabular-nums text-amber-300">
                  {String(unit.value).padStart(2, '0')}
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {unit.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Studio Mode Switcher */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => setActiveTab('co_think')}
          className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition ${
            activeTab === 'co_think'
              ? 'border-amber-400/50 bg-amber-500/15 text-amber-200 shadow-lg shadow-amber-950/20'
              : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-white'
          }`}
        >
          <Brain className="h-4 w-4 text-amber-400" />
          <span>Co-Think 2027 Plan with AI</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('import_pdf')}
          className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition ${
            activeTab === 'import_pdf'
              ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200 shadow-lg shadow-cyan-950/20'
              : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-white'
          }`}
        >
          <Upload className="h-4 w-4 text-cyan-400" />
          <span>Upload External AI PDF</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('wrapped')}
          className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition ${
            activeTab === 'wrapped'
              ? 'border-purple-400/50 bg-purple-500/15 text-purple-200 shadow-lg shadow-purple-950/20'
              : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-white'
          }`}
        >
          <Award className="h-4 w-4 text-purple-400" />
          <span>2026 Wrapped Recap</span>
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {queuedBanner && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-3.5 text-sm text-amber-100">
          <Lock className="h-4 w-4 mt-0.5 shrink-0 text-amber-400" />
          <span>{queuedBanner}</span>
        </div>
      )}

      {/* 2027 Midnight Vault (Queued Blueprints held safely until Jan 1 00:00) */}
      {queuedPlans.length > 0 && !newYearStarted && (
        <section className="rounded-2xl border border-amber-500/30 bg-slate-900/75 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-amber-400 shrink-0" />
              <h2 className="text-sm font-bold text-white">
                2027 Midnight Vault ({queuedPlans.length} Locked)
              </h2>
            </div>
            <span className="text-[11px] text-amber-300/90">
              Unlocks automatically at 00:00 Jan 1, 2027 ({userTimezone}) + Telegram kickoff
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {queuedPlans.map((qp) => {
              const fCount = qp.blueprint?.folders?.filter((f) => f.selected !== false).length || 0;
              const tCount =
                qp.blueprint?.folders
                  ?.filter((f) => f.selected !== false)
                  .reduce(
                    (s, f) => s + (f.tasks?.filter((t) => t.selected !== false).length || 0),
                    0
                  ) || 0;
              const hCount = qp.blueprint?.habits?.filter((h) => h.selected !== false).length || 0;
              return (
                <div
                  key={qp.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <p dir="auto" className="text-xs font-bold text-white truncate">
                      {qp.blueprint?.vision_title || '2027 Blueprint'}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {fCount} folders · {tCount} tasks · {hCount} habits
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setBlueprint(qp.blueprint);
                        setEditingQueuedId(qp.id);
                        setCommitResult(null);
                        setQueuedBanner(null);
                      }}
                      title="Edit queued plan"
                      className="p-1.5 rounded-lg bg-slate-800 text-amber-300 hover:bg-slate-700"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteQueuedPlan(qp.id)}
                      title="Remove from vault"
                      className="p-1.5 rounded-lg bg-slate-800 text-rose-400 hover:bg-rose-950/50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 1: Co-Think 2027 Plan with AI */}
      {activeTab === 'co_think' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-amber-400" />
              What do you want to change or achieve in 2027?
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Select focus pillars and describe your dreams in English, Arabic, or both. AI will
              balance your plan around your realistic daily budget.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {NEW_YEAR_PILLARS.map((pillar) => {
              const active = selectedPillars.includes(pillar.label);
              return (
                <button
                  key={pillar.id}
                  type="button"
                  onClick={() => togglePillar(pillar.label)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <span>{pillar.emoji}</span>
                  <span>{pillar.label}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Your 2027 Goals & New Changes (Text or Voice)
              </label>
              <VoiceRecorderButton
                onTranscribed={(spoken: string) =>
                  setGoalsText((prev) => (prev ? `${prev}\n${spoken}` : spoken))
                }
              />
            </div>
            <textarea
              dir="auto"
              rows={4}
              value={goalsText}
              onChange={(e) => setGoalsText(e.target.value)}
              placeholder="Example: عايز أخلص الفيزياء والنحو قبل الامتحانات، أروح الجيم 3 أيام في الأسبوع، أقرأ 15 دقيقة كل يوم، وأوفر جزء من مصروفي..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                What held you back in 2026? (Optional)
              </label>
              <input
                type="text"
                dir="auto"
                value={challengesText}
                onChange={(e) => setChallengesText(e.target.value)}
                placeholder="Procrastination, too many tasks at once, inconsistent sleep..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Daily Time Budget for New 2027 Habits & Roadmap
              </label>
              <div className="grid grid-cols-4 gap-2">
                {[30, 60, 90, 120].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setDailyMinutesBudget(mins)}
                    className={`rounded-xl border py-2 text-xs font-bold transition ${
                      dailyMinutesBudget === mins
                        ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-slate-950/50 text-slate-400 hover:text-white'
                    }`}
                  >
                    {mins} min
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleCoThinkGenerate}
              disabled={generatingBlueprint}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:brightness-110 disabled:opacity-50"
            >
              {generatingBlueprint ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>AI is designing your 2027 Blueprint...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Think With AI & Build My 2027 Plan</span>
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* TAB 2: Upload External AI Plan PDF */}
      {activeTab === 'import_pdf' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <FileText className="h-4 w-4 text-cyan-400" />
              Import a 2027 Year Plan PDF from Any External AI
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Already built a 2027 plan using ChatGPT, Claude, Gemini, or Notion? Upload the{' '}
              <code className="text-cyan-300">.pdf</code>, <code className="text-cyan-300">.md</code>,
              or <code className="text-cyan-300">.txt</code> file here — Evolve will extract your
              folders, dated tasks, and habits automatically (supports Arabic &amp; English).
            </p>
          </div>

          <div className="rounded-xl border border-cyan-500/25 bg-cyan-950/20 p-4 text-xs text-cyan-200 flex items-start gap-3">
            <Send className="h-4 w-4 mt-0.5 shrink-0 text-cyan-400" />
            <div>
              <p className="font-semibold">Works directly in Telegram too!</p>
              <p className="mt-0.5 text-cyan-300/80">
                Send any <span className="font-semibold">.pdf</span> Year Plan file to your Evolve
                Telegram bot (<code className="text-white">@bibo_platform1522_bot</code>) and it
                will automatically parse and add all goals, tasks, and habits to your account.
              </p>
            </div>
          </div>

          <div
            onClick={() => fileInputRef.current?.click()}
            className="cursor-pointer rounded-2xl border-2 border-dashed border-slate-700 bg-slate-950/50 p-8 text-center transition hover:border-cyan-400/60 hover:bg-slate-950/80"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.md,.txt,application/pdf,text/markdown,text/plain"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0] || null;
                setSelectedFile(picked);
                setError(null);
              }}
            />
            <Upload className="mx-auto h-9 w-9 text-cyan-400 mb-3" />
            {selectedFile ? (
              <div className="space-y-1">
                <p className="text-sm font-bold text-white">{selectedFile.name}</p>
                <p className="text-xs text-cyan-300">
                  {(selectedFile.size / 1024).toFixed(1)} KB · Click to change file
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-sm font-semibold text-white">
                  Click to select your 2027 Plan PDF / Markdown / Text file
                </p>
                <p className="text-xs text-slate-400">Up to 15 MB · Arabic &amp; English supported</p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Optional Extraction Instructions
            </label>
            <input
              type="text"
              dir="auto"
              value={uploadInstructions}
              onChange={(e) => setUploadInstructions(e.target.value)}
              placeholder="e.g., Focus on Q1 priorities and convert daily routines into habits"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleImportPdf}
              disabled={importingPdf || !selectedFile}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-500 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:opacity-50"
            >
              {importingPdf ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Reading Plan Document...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Extract Tasks &amp; Habits for Review</span>
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* TAB 3: 2026 Wrapped Recap */}
      {activeTab === 'wrapped' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Award className="h-4 w-4 text-purple-400" />
                Your Real 2026 Evolve Wrapped
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Live numbers from your 2026 tasks, habit check-ins, focus sessions, notes, and
                finance records.
              </p>
            </div>
            <button
              type="button"
              onClick={handleGenerateWrappedReflection}
              disabled={loadingWrapped}
              className="inline-flex items-center gap-2 rounded-xl border border-purple-400/40 bg-purple-500/20 px-4 py-2 text-xs font-bold text-purple-200 hover:bg-purple-500/30 disabled:opacity-50"
            >
              {loadingWrapped ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>Generate AI 2026 Reflection</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              {
                label: 'Tasks Done',
                value: stats?.tasksCompleted ?? 0,
                icon: <CheckSquare className="h-4 w-4 text-blue-400" />,
              },
              {
                label: 'Habit Check-ins',
                value: stats?.habitCheckins ?? 0,
                icon: <Flame className="h-4 w-4 text-emerald-400" />,
              },
              {
                label: 'Focus Minutes',
                value: stats?.focusMinutes ?? 0,
                icon: <Clock className="h-4 w-4 text-amber-400" />,
              },
              {
                label: 'Notes Written',
                value: stats?.notesWritten ?? 0,
                icon: <StickyNote className="h-4 w-4 text-yellow-400" />,
              },
              {
                label: 'Folders Created',
                value: stats?.foldersCreated ?? 0,
                icon: <FolderPlus className="h-4 w-4 text-cyan-400" />,
              },
              {
                label: '2026 Net Saved',
                value: `$${Math.round(stats?.netSaved ?? 0).toLocaleString('en-US')}`,
                icon: <TrendingUp className="h-4 w-4 text-purple-400" />,
              },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-400">{item.label}</span>
                  {item.icon}
                </div>
                <p className="text-xl font-black text-white">{item.value}</p>
              </div>
            ))}
          </div>

          {wrappedReflection && (
            <div className="rounded-xl border border-purple-500/30 bg-purple-950/25 p-4 text-sm text-slate-200 leading-relaxed whitespace-pre-line">
              {wrappedReflection}
            </div>
          )}
        </section>
      )}

      {/* Interactive Blueprint Review, AI Refinement & 1-Click Launch */}
      {blueprint && (
        <section className="rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-5 sm:p-6 space-y-6 shadow-xl">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                2027 Interactive Blueprint Ready
              </span>
              <h2 dir="auto" className="text-xl font-black text-white">
                {blueprint.vision_title}
              </h2>
              <p dir="auto" className="text-xs italic text-amber-300">
                &ldquo;{blueprint.mantra}&rdquo;
              </p>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2 text-xs text-slate-300 shrink-0">
              <span>Selected:</span>
              <strong className="text-blue-300">{selectionCounts.folders} folders</strong>
              <span>·</span>
              <strong className="text-cyan-300">{selectionCounts.tasks} tasks</strong>
              <span>·</span>
              <strong className="text-emerald-300">{selectionCounts.habits} habits</strong>
            </div>
          </div>

          {/* AI Coach Strategy Note + Identity Shifts */}
          <div className="rounded-xl border border-amber-500/20 bg-amber-950/15 p-4 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <Brain className="h-3.5 w-3.5" /> AI Strategy Note
            </p>
            <p dir="auto" className="text-sm text-slate-200 leading-relaxed">
              {blueprint.ai_coach_note}
            </p>
            {blueprint.identity_shifts.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {blueprint.identity_shifts.map((shift, idx) => (
                  <span
                    key={idx}
                    dir="auto"
                    className="rounded-lg border border-amber-400/20 bg-slate-950/60 px-2.5 py-1 text-xs text-amber-200"
                  >
                    ✨ {shift}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Co-Think Iterative Refinement Bar */}
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              dir="auto"
              value={refinementPrompt}
              onChange={(e) => setRefinementPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && refinementPrompt.trim() && !refining) {
                  handleRefineBlueprint();
                }
              }}
              placeholder="Ask AI to refine this plan (e.g., 'Make tasks shorter', 'أضف عادات يومية للقراءة')..."
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleRefineBlueprint}
              disabled={refining || !refinementPrompt.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              {refining ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>Refine with AI</span>
            </button>
          </div>

          {/* Editable Goal Folders & Tasks */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
              <CheckSquare className="h-3.5 w-3.5 text-blue-400" />
              Goal Folders &amp; Actionable Tasks
            </h3>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {blueprint.folders.map((folder) => {
                const colorCfg = FOLDER_COLORS[folder.color] || FOLDER_COLORS.blue;
                return (
                  <div
                    key={folder.id}
                    className={`rounded-xl border p-4 space-y-3 transition ${
                      folder.selected === false
                        ? 'border-slate-800 bg-slate-950/30 opacity-50'
                        : 'border-slate-700/80 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={folder.selected !== false}
                          onChange={() => toggleFolderSelected(folder.id)}
                          className="h-4 w-4 rounded accent-amber-500"
                        />
                        <span
                          dir="auto"
                          className={`rounded-lg border px-2.5 py-0.5 text-xs font-bold ${colorCfg.bg} ${colorCfg.text} ${colorCfg.border}`}
                        >
                          {folder.name}
                        </span>
                      </label>
                      {folder.due_date && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <Calendar className="h-3 w-3" />
                          {folder.due_date}
                        </span>
                      )}
                    </div>

                    {folder.description && (
                      <p dir="auto" className="text-xs text-slate-400">
                        {folder.description}
                      </p>
                    )}

                    <div className="space-y-2">
                      {folder.tasks.map((task) => (
                        <div
                          key={task.id}
                          className="flex items-center gap-2 rounded-lg border border-slate-800/80 bg-slate-900/60 px-2.5 py-2"
                        >
                          <input
                            type="checkbox"
                            checked={task.selected !== false && folder.selected !== false}
                            disabled={folder.selected === false}
                            onChange={() => toggleTaskSelected(folder.id, task.id)}
                            className="h-3.5 w-3.5 shrink-0 rounded accent-blue-500"
                          />
                          <input
                            type="text"
                            dir="auto"
                            value={task.title}
                            onChange={(e) => updateTaskTitle(folder.id, task.id, e.target.value)}
                            className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 focus:outline-none"
                          />
                          <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                            {task.estimated_duration}m
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Editable Daily & Weekly Habits */}
          {blueprint.habits.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                <Flame className="h-3.5 w-3.5 text-emerald-400" />
                2027 Habits to Build
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {blueprint.habits.map((habit) => (
                  <div
                    key={habit.id}
                    className={`flex items-start justify-between gap-2 rounded-xl border p-3 transition ${
                      habit.selected === false
                        ? 'border-slate-800 bg-slate-950/30 opacity-50'
                        : 'border-emerald-500/25 bg-slate-950/60'
                    }`}
                  >
                    <label className="flex items-start gap-2.5 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        checked={habit.selected !== false}
                        onChange={() => toggleHabitSelected(habit.id)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded accent-emerald-500"
                      />
                      <div className="min-w-0">
                        <p dir="auto" className="text-xs font-semibold text-white truncate">
                          {habit.icon} {habit.name}
                        </p>
                        {habit.description && (
                          <p dir="auto" className="mt-0.5 text-[11px] text-slate-400 line-clamp-2">
                            {habit.description}
                          </p>
                        )}
                      </div>
                    </label>
                    <button
                      type="button"
                      onClick={() => toggleHabitFrequency(habit.id)}
                      className="shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-bold uppercase text-emerald-300 hover:border-emerald-400/50"
                    >
                      {habit.frequency}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Commit Actions or Success State */}
          {commitResult ? (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-white">
                    2027 Plan Launched Successfully!
                  </p>
                  <p className="text-xs text-emerald-200">
                    Added {commitResult.foldersCreated} folder(s), {commitResult.tasksCreated}{' '}
                    task(s) ({commitResult.sessionsScheduled} auto-scheduled onto your calendar), and{' '}
                    {commitResult.habitsCreated} new habit(s)
                    {commitResult.noteId ? ' + pinned your 2027 Blueprint note.' : '.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/tasks"
                  className="rounded-lg bg-blue-500/20 border border-blue-400/40 px-3 py-1.5 text-xs font-bold text-blue-200 hover:bg-blue-500/30"
                >
                  Open Tasks
                </Link>
                <Link
                  href="/habits"
                  className="rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-3 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30"
                >
                  Open Habits
                </Link>
                <Link
                  href="/notes"
                  className="rounded-lg bg-amber-500/20 border border-amber-400/40 px-3 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/30"
                >
                  View Notes
                </Link>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3 border-t border-slate-800 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-1">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveBlueprintNote}
                    onChange={(e) => setSaveBlueprintNote(e.target.checked)}
                    className="h-4 w-4 rounded accent-amber-500"
                  />
                  <span>Also pin full 2027 Blueprint summary inside Notes</span>
                </label>
                {!newYearStarted && (
                  <span className="text-[11px] text-amber-300/80 pl-6">
                    Tasks &amp; habits stay locked until 00:00 Jan 1, 2027 ({userTimezone}), then launch with a Telegram kickoff message.
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleCommitPlan}
                disabled={committing || (selectionCounts.tasks === 0 && selectionCounts.habits === 0)}
                className={`inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-black text-slate-950 shadow-lg transition hover:brightness-110 disabled:opacity-50 ${
                  newYearStarted
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-500 shadow-emerald-500/20'
                    : 'bg-gradient-to-r from-amber-400 to-orange-500 shadow-amber-500/20'
                }`}
              >
                {committing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{newYearStarted ? 'Launching 2027 Plan...' : 'Locking into Vault...'}</span>
                  </>
                ) : newYearStarted ? (
                  <>
                    <Rocket className="h-4 w-4" />
                    <span>Launch My 2027 Plan into Tasks &amp; Habits</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4" />
                    <span>
                      {editingQueuedId
                        ? 'Update 2027 Vault Plan'
                        : 'Lock into 2027 Vault (Unlocks Midnight Jan 1)'}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
