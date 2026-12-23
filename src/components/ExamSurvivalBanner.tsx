'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertOctagon,
  ArrowRight,
  Brain,
  Clock,
  Flame,
  ShieldCheck,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import type { Task, TaskFolder } from '@/types';
import { computeExamSurvivalState, type ExamSurvivalState } from '@/lib/exam-survival';

const RecallQuizModal = dynamic(() => import('@/components/RecallQuizModal'), {
  ssr: false,
});

const SURVIVAL_DISMISS_KEY = 'evolve_exam_survival_dismissed_v1';

/**
 * Formats remaining days until an exam into a short, urgent label.
 *
 * @param daysLeft - Whole calendar days until the exam (`0` = today).
 * @returns Human-readable countdown badge label.
 */
function formatDaysBadge(daysLeft: number): string {
  if (daysLeft === 0) return 'EXAM TODAY';
  if (daysLeft === 1) return 'EXAM TOMORROW';
  return `${daysLeft} DAYS LEFT`;
}

/**
 * Dashboard Exam Survival Mode Auto-Pilot banner.
 * Queries subject folders & tasks for the signed-in user and activates
 * automatically whenever any active subject folder's exam is within 5 days,
 * highlighting critical sequential lessons and 1-tap Active Recall warmups.
 * Renders `null` during normal non-exam weeks or when paused for the session.
 */
export default function ExamSurvivalBanner() {
  const supabase = createClient();
  const [survival, setSurvival] = useState<ExamSurvivalState | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [recallTopic, setRecallTopic] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setDismissed(window.sessionStorage.getItem(SURVIVAL_DISMISS_KEY) === 'true');
    }
  }, []);

  /** Fetches active folders with exam deadlines and pending tasks in parallel. */
  const loadExamStatus = useCallback(async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const [foldersRes, tasksRes] = await Promise.all([
        supabase
          .from('task_folders')
          .select('id, user_id, name, description, due_date, color, icon, is_archived, created_at, updated_at')
          .eq('user_id', user.id)
          .eq('is_archived', false)
          .not('due_date', 'is', null),
        supabase
          .from('tasks')
          .select('id, user_id, folder_id, title, description, priority, status, due_date, reminder_at, reminder_sent, difficulty, estimated_duration, completed_at, created_at, updated_at')
          .eq('user_id', user.id)
          .neq('status', 'done'),
      ]);

      const state = computeExamSurvivalState({
        folders: (foldersRes.data as TaskFolder[]) || [],
        tasks: (tasksRes.data as Task[]) || [],
        dismissed: false,
      });
      setSurvival(state);
    } catch (err) {
      console.warn('[ExamSurvivalBanner] Status check notice:', err);
    }
  }, [supabase]);

  useEffect(() => {
    loadExamStatus();
  }, [loadExamStatus]);

  /** Pauses Exam Survival Mode for the rest of the current browser session. */
  const handleDismiss = () => {
    setDismissed(true);
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(SURVIVAL_DISMISS_KEY, 'true');
    }
  };

  if (!survival?.isActive || !survival.primaryExam || dismissed) {
    return null;
  }

  const { primaryExam, criticalLessons, urgentExams } = survival;
  const quizTarget = criticalLessons[0]?.title || primaryExam.folder.name;

  return (
    <>
      <section
        aria-label="Exam Survival Mode"
        className="relative overflow-hidden rounded-2xl border border-amber-500/40 bg-gradient-to-br from-rose-950/45 via-slate-900/95 to-amber-950/35 p-4 sm:p-5 shadow-xl shadow-rose-950/20"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse">
                <AlertOctagon className="w-3.5 h-3.5" />
                <span>Exam Survival Mode</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono">
                <Clock className="w-3 h-3" />
                <span>{formatDaysBadge(primaryExam.daysLeft)}</span>
              </span>
              {urgentExams.length > 1 && (
                <span className="text-[11px] text-slate-400">
                  +{urgentExams.length - 1} more upcoming exam
                </span>
              )}
            </div>

            <div>
              <h2 className="text-base sm:text-lg font-bold text-white truncate">
                Lock in on: <span className="text-amber-300">{primaryExam.folder.name}</span>
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {primaryExam.remainingTasks.length} remaining lesson
                {primaryExam.remainingTasks.length === 1 ? '' : 's'} ({primaryExam.completedCount}/
                {primaryExam.totalCount} completed). Non-essential clutter stays tucked out of your way.
              </p>
            </div>

            {/* Next 2 Critical Sequential Lessons */}
            {criticalLessons.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {criticalLessons.slice(0, 2).map((lesson, idx) => (
                  <Link
                    key={lesson.id}
                    href="/tasks"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-700/80 hover:border-amber-400/50 text-xs text-slate-200 hover:text-white transition-colors max-w-xs"
                  >
                    <span className="text-[10px] font-bold text-amber-400">#{idx + 1}</span>
                    <span className="truncate">{lesson.title}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setRecallTopic(quizTarget)}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 hover:from-amber-400 hover:to-rose-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-md transition-all"
            >
              <Brain className="w-4 h-4" />
              <span>Active Recall Warmup</span>
            </button>

            <Link
              href="/focus"
              className="px-3.5 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Flame className="w-3.5 h-3.5 text-amber-400" />
              <span>Deep Focus</span>
            </Link>

            <Link
              href="/tasks"
              className="px-3 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Plan Exam</span>
              <ArrowRight className="w-3 h-3" />
            </Link>

            <button
              type="button"
              onClick={handleDismiss}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors"
              title="Pause Exam Survival Mode for this session"
              aria-label="Pause Exam Survival Mode"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {recallTopic && (
        <RecallQuizModal
          isOpen={Boolean(recallTopic)}
          taskTitle={recallTopic}
          onClose={() => setRecallTopic(null)}
        />
      )}
    </>
  );
}
