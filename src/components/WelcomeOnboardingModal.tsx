'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckSquare,
  Wallet,
  Send,
  Palette,
  ArrowRight,
  ArrowLeft,
  X,
  Brain,
  Mic,
  Camera,
  Flame,
  Compass,
  Check,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { THEMES, type ThemeId, useTheme } from '@/context/ThemeContext';

export interface WelcomeOnboardingModalProps {
  isOpen: boolean;
  userName: string;
  onComplete: () => void;
}

const SLIDE_COUNT = 5;

/**
 * Interactive 5-slide walkthrough introducing Evolve features, theme picker,
 * and quick starting points into key workflows.
 */
export default function WelcomeOnboardingModal({
  isOpen,
  userName,
  onComplete,
}: WelcomeOnboardingModalProps) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setStep(0);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onComplete();
      if (e.key === 'ArrowRight') setStep((s) => Math.min(SLIDE_COUNT - 1, s + 1));
      if (e.key === 'ArrowLeft') setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onComplete]);

  if (!isOpen) return null;

  const navigateAfterComplete = (href: string) => {
    onComplete();
    router.push(href);
  };

  const firstName = userName?.trim().split(' ')[0] || 'Friend';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to Evolve"
      className="fixed inset-0 z-[120] flex items-end justify-center overflow-y-auto overscroll-contain bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4 animate-fade-in"
    >
      <div className="relative w-full max-w-2xl max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-zinc-100 shadow-lg sm:my-auto sm:max-h-[90dvh] sm:rounded-2xl">
        {/* Top Controls */}
        <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-2">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span className="font-medium text-zinc-200">Workspace walkthrough</span>
            <span className="text-zinc-600">·</span>
            <span className="font-mono tabular-nums">
              {step + 1} / {SLIDE_COUNT}
            </span>
          </div>

          <button
            type="button"
            onClick={onComplete}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-400 hover:bg-[var(--bg-elevated)] hover:text-zinc-100 transition-colors"
          >
            <span>Skip</span>
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>

        {/* Step Progress Track */}
        <div className="flex items-center gap-1.5 px-6 pb-3">
          {Array.from({ length: SLIDE_COUNT }).map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Go to slide ${i + 1}`}
              onClick={() => setStep(i)}
              className={`h-1 flex-1 rounded-full transition-colors ${
                i === step
                  ? 'bg-[var(--accent)]'
                  : i < step
                  ? 'bg-[var(--accent)]/40'
                  : 'bg-[var(--bg-elevated)] hover:bg-zinc-700'
              }`}
            />
          ))}
        </div>

        {/* Slide Body */}
        <div className="space-y-5 px-6 py-4">
          {step === 0 && (
            <div className="space-y-5">
              <div className="space-y-2 border-b border-[var(--border-subtle)] pb-4">
                <p className="text-xs font-medium text-[var(--accent-text)]">
                  Welcome, {firstName}
                </p>
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-2xl">
                  Your Personal Life Workspace
                </h2>
                <p className="max-w-[65ch] text-sm leading-relaxed text-zinc-300">
                  Evolve connects your study plan, daily tasks, personal finances, voice notes, and
                  Telegram assistant in one focused system across mobile and desktop.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[
                  {
                    icon: <CheckSquare size={17} strokeWidth={1.75} />,
                    title: 'Study & Tasks',
                    desc: 'Course folders, exam countdowns, and daily schedules.',
                  },
                  {
                    icon: <Wallet size={17} strokeWidth={1.75} />,
                    title: 'Finance & Budgets',
                    desc: 'Receipt OCR, cashflow forecasts, and reward budgets.',
                  },
                  {
                    icon: <Mic size={17} strokeWidth={1.75} />,
                    title: 'Arabic & English Voice',
                    desc: 'Dictate notes, expenses, and tasks naturally in either language.',
                  },
                  {
                    icon: <Send size={17} strokeWidth={1.75} />,
                    title: 'Telegram Bot',
                    desc: 'Log activity and receive scheduled daily briefings.',
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="flex items-start gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3.5"
                  >
                    <div className="mt-0.5 text-[var(--accent-text)]">{item.icon}</div>
                    <div>
                      <p className="text-sm font-medium text-zinc-100">{item.title}</p>
                      <p className="mt-0.5 text-xs leading-snug text-zinc-400">{item.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-text)]">
                  <Brain size={14} strokeWidth={1.75} />
                  Study &amp; tasks
                </span>
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-2xl">
                  Plan Your Workload Around Real Energy
                </h2>
                <p className="max-w-[65ch] text-sm leading-relaxed text-zinc-300">
                  Organize lessons inside subject folders, build learning roadmaps with AI Course
                  Builder, or scan a syllabus photo directly into tasks.
                </p>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60">
                <div className="flex items-start gap-3 p-3.5">
                  <ShieldCheck size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber-400" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">Automatic Exam Survival Mode</p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      When an exam folder is 5 days or fewer away, urgent lessons surface at the top
                      while optional chores pause.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3.5">
                  <Brain size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[var(--accent-text)]" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">Energy &amp; Hours Check-In</p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Log whether you have high or low energy plus available hours so the planner adjusts block sizing.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3.5">
                  <CheckSquare size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-zinc-400" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">Focus Spotlight &amp; PDF Export</p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Overdue and due-today items stay pinned up top, with clean daily schedule PDF exports.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-text)]">
                  <Wallet size={14} strokeWidth={1.75} />
                  Finance &amp; habits
                </span>
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-2xl">
                  Track Cashflow and Consistent Habits
                </h2>
                <p className="max-w-[65ch] text-sm leading-relaxed text-zinc-300">
                  Record income or expenses in seconds, split paydays across planned buckets, and
                  pair study output with sustainable reward budgets.
                </p>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60">
                <div className="flex items-start gap-3 p-3.5">
                  <Camera size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-emerald-400" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">Receipt Scanner</p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Upload a receipt photo to extract amount, date, merchant, and category automatically.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3.5">
                  <TrendingUp size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[var(--accent-text)]" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">Cashflow Forecast</p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Inspect daily burn rate, safe daily spend, and category trends at a glance.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3.5">
                  <Flame size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber-400" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">Habits &amp; Reward Budget</p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Completed habits and focus minutes contribute toward guilt-free discretionary treats.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-text)]">
                  <Send size={14} strokeWidth={1.75} />
                  Telegram &amp; voice
                </span>
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-2xl">
                  Update Your Workspace From Telegram
                </h2>
                <p className="max-w-[65ch] text-sm leading-relaxed text-zinc-300">
                  Link your Telegram account in Settings to log bilingual Arabic and English voice
                  notes, scan exam tables, or customize scheduled daily briefings.
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4 space-y-2.5">
                <p className="text-xs font-medium text-zinc-300">
                  Example mixed-language voice command:
                </p>
                <p
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-zinc-200"
                  dir="auto"
                >
                  &ldquo;Add to Arabic folder video مراجعة نحو 70 minutes and I spent 60 on coffee&rdquo;
                </p>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Also included: Focus Rain Studio, Photo Enhancer, QR Studio, Weekly Review, and Wi-Fi Speed diagnostics.
                </p>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-text)]">
                  <Palette size={14} strokeWidth={1.75} />
                  Appearance &amp; quick start
                </span>
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-2xl">
                  Choose an Accent Theme
                </h2>
                <p className="text-xs text-zinc-400">
                  Changes apply immediately and can be updated anytime in Settings.
                </p>
              </div>

              {/* Live Theme Picker */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {(Object.keys(THEMES) as ThemeId[]).map((tId) => {
                  const cfg = THEMES[tId];
                  const active = theme === tId;
                  return (
                    <button
                      key={tId}
                      type="button"
                      onClick={() => setTheme(tId)}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-zinc-100'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 text-zinc-300 hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium">{cfg.name}</p>
                        <p className="truncate text-[11px] text-zinc-400">{cfg.style}</p>
                      </div>
                      {active && <Check size={14} strokeWidth={1.75} className="shrink-0 text-[var(--accent-text)]" />}
                    </button>
                  );
                })}
              </div>

              {/* Direct Jump-Off Actions */}
              <div className="space-y-2 pt-1">
                <p className="text-xs font-medium text-zinc-400">Start in a workspace:</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    { label: 'Add a task or course', sub: 'Open Tasks & AI Planner', href: '/tasks' },
                    { label: 'Link Telegram bot', sub: 'Connect in Settings', href: '/settings' },
                    { label: 'Open AI Chat', sub: 'Plan or organize your week', href: '/chat' },
                    { label: 'Browse all tools', sub: 'View full feature directory', href: '/guide', icon: true },
                  ].map((dest) => (
                    <button
                      key={dest.href}
                      type="button"
                      onClick={() => navigateAfterComplete(dest.href)}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {dest.icon && <Compass size={15} strokeWidth={1.75} className="shrink-0 text-zinc-400" />}
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-zinc-100">{dest.label}</p>
                          <p className="truncate text-[11px] text-zinc-400">{dest.sub}</p>
                        </div>
                      </div>
                      <ArrowRight size={14} strokeWidth={1.75} className="shrink-0 text-zinc-400" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-6 py-4">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-[var(--bg-elevated)] hover:text-zinc-100 disabled:pointer-events-none disabled:opacity-35"
          >
            <ArrowLeft size={14} strokeWidth={1.75} />
            <span>Back</span>
          </button>

          {step < SLIDE_COUNT - 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(SLIDE_COUNT - 1, s + 1))}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] sm:text-sm"
            >
              <span>Next</span>
              <ArrowRight size={14} strokeWidth={1.75} />
            </button>
          ) : (
            <button
              type="button"
              onClick={onComplete}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)] sm:text-sm"
            >
              <Check size={15} strokeWidth={1.75} />
              <span>Get started</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
