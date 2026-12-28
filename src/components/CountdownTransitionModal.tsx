'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Coffee,
  Flame,
  ListChecks,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import {
  computeWakingHoursRemaining,
  formatShortDurationSummary,
  getCountdownUrgencyGuidance,
  getReflectionEncouragement,
  type ExamMoodReflection,
  type FolderWorkloadMatch,
  type PendingCountdownTransition,
} from '@/lib/countdown-utils';

interface CountdownTransitionModalProps {
  transition: PendingCountdownTransition | null;
  nextWorkload: FolderWorkloadMatch | null;
  onDismiss: () => void;
  onStartFocus: () => void;
  onOpenTasks: () => void;
  onCreateNewCountdown: () => void;
}

const MOOD_OPTIONS: { id: ExamMoodReflection; label: string }[] = [
  { id: 'well', label: 'Went well' },
  { id: 'mixed', label: 'Mixed' },
  { id: 'tough', label: 'Tough' },
];

/**
 * One-time post-exam / post-milestone transition modal shown when an active
 * countdown finishes and advances to the next upcoming countdown (or celebrates
 * finishing the entire gauntlet when none remain).
 */
export default function CountdownTransitionModal({
  transition,
  nextWorkload,
  onDismiss,
  onStartFocus,
  onOpenTasks,
  onCreateNewCountdown,
}: CountdownTransitionModalProps) {
  const [selectedMood, setSelectedMood] = useState<ExamMoodReflection | null>(null);

  useEffect(() => {
    setSelectedMood(null);
  }, [transition?.createdAt, transition?.finishedTitle]);

  if (!transition) return null;

  const hasNext = Boolean(transition.nextTitle && transition.nextTargetDate);
  const totalInGauntlet = transition.clearedTotal + transition.remainingTotal;
  const gauntletPercent =
    totalInGauntlet > 0
      ? Math.min(100, Math.round((transition.clearedTotal / totalInGauntlet) * 100))
      : 100;

  const nextDiffMs = transition.nextTargetDate
    ? Math.max(0, new Date(transition.nextTargetDate).getTime() - Date.now())
    : 0;
  const nextTimeLabel = formatShortDurationSummary(transition.nextTargetDate);
  const wakingHoursLeft = computeWakingHoursRemaining(nextDiffMs);
  const guidance = getCountdownUrgencyGuidance(nextDiffMs, transition.nextCategory);

  const moodReply = selectedMood
    ? getReflectionEncouragement(
        selectedMood,
        transition.finishedTitle,
        transition.nextTitle,
        nextTimeLabel
      )
    : null;

  const nextDateFormatted = transition.nextTargetDate
    ? new Date(transition.nextTargetDate).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '';

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={hasNext ? 'Milestone complete and next exam handoff' : 'All countdowns complete'}
      className="fixed inset-0 z-[95] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4 animate-fade-in"
      onClick={onDismiss}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-y-auto rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 pb-6 shadow-xl sm:rounded-2xl sm:p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                hasNext
                  ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400'
                  : 'border-[var(--border-strong)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
              }`}
            >
              {hasNext ? (
                <CheckCircle2 size={22} strokeWidth={1.75} />
              ) : (
                <Award size={22} strokeWidth={1.75} />
              )}
            </div>
            <div className="min-w-0">
              <span className="inline-block rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                {hasNext ? 'Milestone Cleared' : 'All Countdowns Complete'}
              </span>
              <h2 className="mt-1 text-lg font-semibold tracking-[-0.02em] text-zinc-100">
                {hasNext
                  ? `${transition.finishedTitle} is behind you`
                  : 'You cleared every countdown'}
              </h2>
              {transition.extraFinishedCount > 0 && (
                <p className="mt-0.5 text-xs text-zinc-400">
                  Plus {transition.extraFinishedCount} earlier milestone
                  {transition.extraFinishedCount === 1 ? '' : 's'} completed.
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close popup"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-[var(--bg-elevated)] hover:text-zinc-100"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        {/* Gauntlet Progress Bar */}
        {totalInGauntlet > 1 && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-300">
                Sprint progress: {transition.clearedTotal} of {totalInGauntlet} cleared
              </span>
              <span className="font-semibold tabular-nums text-[var(--accent-text)]">
                {gauntletPercent}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-500"
                style={{ width: `${gauntletPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Quick 1-Tap Reflection Check-In */}
        <div className="space-y-2.5">
          <p className="text-xs font-medium text-zinc-300">
            How did {transition.finishedTitle} go?
          </p>
          <div className="grid grid-cols-3 gap-2">
            {MOOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedMood(opt.id)}
                className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                  selectedMood === opt.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-zinc-300 hover:border-[var(--border-strong)] hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {moodReply && (
            <div className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)]/70 p-3 text-xs leading-relaxed text-zinc-200">
              {moodReply}
            </div>
          )}
        </div>

        {/* Next Target Spotlight OR Grand Finale Card */}
        {hasNext ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
                <Sparkles size={13} strokeWidth={1.75} />
                <span>Up Next</span>
              </span>
              <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-200">
                {nextTimeLabel}
              </span>
            </div>

            <div>
              <h3 className="text-base font-semibold text-zinc-100">{transition.nextTitle}</h3>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <Calendar size={12} strokeWidth={1.75} />
                  <span>{nextDateFormatted}</span>
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <Clock size={12} strokeWidth={1.75} />
                  <span>~{wakingHoursLeft} waking study hours left</span>
                </span>
              </p>
            </div>

            {nextWorkload && (
              <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
                <span className="text-zinc-300">
                  Folder <strong className="text-zinc-100">{nextWorkload.folderName}</strong>
                </span>
                <span className="font-medium tabular-nums text-[var(--accent-text)]">
                  {nextWorkload.pendingCount} pending task{nextWorkload.pendingCount === 1 ? '' : 's'} (~
                  {Math.max(1, Math.round(nextWorkload.totalMinutes / 60))}h)
                </span>
              </div>
            )}

            <p className="flex items-start gap-2 text-xs leading-relaxed text-zinc-400">
              <Flame size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[var(--accent-text)]" />
              <span>
                <strong className="text-zinc-200">{guidance.label}:</strong> {guidance.cue}
              </span>
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 space-y-1.5">
            <p className="text-sm font-semibold text-emerald-300">
              Finals Complete — Zero Countdowns Left
            </p>
            <p className="text-xs leading-relaxed text-zinc-300">
              You finished {transition.finishedTitle} and cleared all{' '}
              {Math.max(1, transition.clearedTotal)} scheduled countdown
              {transition.clearedTotal === 1 ? '' : 's'}. Step away, recharge properly, and start
              your next goal whenever you are ready.
            </p>
          </div>
        )}

        {/* Footer Actions */}
        {hasNext ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={onStartFocus}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
            >
              <span>Start 25m Sprint</span>
              <ArrowRight size={14} strokeWidth={1.75} />
            </button>
            {nextWorkload ? (
              <button
                type="button"
                onClick={onOpenTasks}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-[var(--bg-elevated)]"
              >
                <ListChecks size={14} strokeWidth={1.75} />
                <span>View Tasks</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={onDismiss}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-[var(--bg-elevated)] hover:text-zinc-200"
            >
              <Coffee size={14} strokeWidth={1.75} />
              <span>Take a Break First</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onDismiss}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
            >
              <span>Done &amp; Rest</span>
            </button>
            <button
              type="button"
              onClick={onCreateNewCountdown}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-[var(--bg-elevated)]"
            >
              <Plus size={14} strokeWidth={1.75} />
              <span>Plan Next Goal</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalContent, document.body);
}
