'use client';

import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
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
  BookOpen,
  Paperclip,
  Volume2,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { THEMES, type ThemeId, useTheme } from '@/context/ThemeContext';

export interface WelcomeOnboardingModalProps {
  isOpen: boolean;
  userName: string;
  onComplete: () => void;
}

const SLIDE_COUNT = 6;

/**
 * Interactive 6-slide walkthrough introducing Evolve workflows: Tasks & Curriculum Library,
 * Exam Survival & Active Recall, AI Chat attachments & Voice Notes, Finance & Habits,
 * Telegram Briefings & Utility Studios, and Theme selection.
 */
export default function WelcomeOnboardingModal({
  isOpen,
  userName,
  onComplete,
}: WelcomeOnboardingModalProps) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [step, setStep] = useState(0);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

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

  if (!isOpen || !mounted) return null;

  const navigateAfterComplete = (href: string) => {
    onComplete();
    router.push(href);
  };

  const firstName = userName?.trim().split(' ')[0] || 'Friend';

  return createPortal(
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
                  Your Personal Life &amp; Study Workspace
                </h2>
                <p className="max-w-[65ch] text-sm leading-relaxed text-zinc-300">
                  Evolve unites exam planning, curriculum-grounded Active Recall, AI chat with
                  document uploads, personal finances, bilingual voice notes, and Telegram in one
                  clean workspace.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[
                  {
                    icon: <BookOpen size={17} strokeWidth={1.75} />,
                    title: 'Study, Exams & Curriculum',
                    desc: 'Upload PDFs or textbook pages so Active Recall quizzes your real syllabus.',
                  },
                  {
                    icon: <Wallet size={17} strokeWidth={1.75} />,
                    title: 'Finance & Payday Splits',
                    desc: 'Receipt OCR, cashflow burn rate, and earned reward budgets.',
                  },
                  {
                    icon: <Mic size={17} strokeWidth={1.75} />,
                    title: 'AI Chat & Voice Notes',
                    desc: 'Attach camera photos or PDFs in chat and dictate Arabic + English.',
                  },
                  {
                    icon: <Send size={17} strokeWidth={1.75} />,
                    title: 'Telegram Bot Briefings',
                    desc: 'Schedule custom daily briefings, log expenses, and receive alerts.',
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
                  Study, exams &amp; curriculum
                </span>
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-2xl">
                  Curriculum-Grounded Exam Prep
                </h2>
                <p className="max-w-[65ch] text-sm leading-relaxed text-zinc-300">
                  Separate Exam Subject folders from Normal task folders, upload your actual
                  course files, and focus without distractions when exam day approaches.
                </p>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60">
                <div className="flex items-start gap-3 p-3.5">
                  <BookOpen size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-emerald-400" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">
                      Curriculum Library &amp; Active Recall Warmup
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Attach PDFs, book-page photos, or pasted notes inside any subject folder.
                      Active Recall quizzes test your exact material with chapter source citations.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3.5">
                  <ShieldCheck size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber-400" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">
                      Exam Countdowns, Survival Mode &amp; Clean Handoff
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Exams trigger Survival Mode within 5 days and auto-clear once finished to hand
                      off to your next exam. Normal folders &amp; tasks stay Overdue until you finish them.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3.5">
                  <Volume2 size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[var(--accent-text)]" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">
                      Daily Planner, Deep Study Lockdown &amp; Noise Guard
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Check in with energy &amp; hours, lock navigation during study blocks (breaks
                      stay free), and let the green-to-red Noise Guard pause when the room gets loud.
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
                  <Paperclip size={14} strokeWidth={1.75} />
                  AI chat, notes &amp; 2027 vault
                </span>
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-2xl">
                  Multimodal AI Assistant &amp; Planning
                </h2>
                <p className="max-w-[65ch] text-sm leading-relaxed text-zinc-300">
                  Keep clean separate chat threads, attach files from your phone or laptop, and turn
                  spoken Arabic/English ideas or Year Plan PDFs into action.
                </p>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60">
                <div className="flex items-start gap-3 p-3.5">
                  <Paperclip size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[var(--accent-text)]" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">
                      + Attachment Menu in AI Chat
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Tap <span className="font-mono text-zinc-200">+</span> in AI Chat to take a
                      photo, pick an image, or upload a PDF so the assistant can extract tasks,
                      notes, or study schedules.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3.5">
                  <Mic size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-purple-400" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">
                      Bilingual Voice Notes &amp; Semantic Search
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Record Arabic and English together in Notes, or scan documents by camera—AI
                      Chat searches across your indexed notes automatically.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3.5">
                  <Sparkles size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber-400" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">
                      Weekly Review &amp; New Year 2027 Vault
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Inspect 30-day Spend vs. Focus analytics + 365-day Life Wall, or import a Year
                      Plan PDF queued cleanly until midnight Jan 1.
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
                    <p className="text-sm font-medium text-zinc-100">Payday Splits &amp; Cashflow Forecast</p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Inspect daily burn rate, safe daily spend, and paycheck allocation checklists.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-3.5">
                  <Flame size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber-400" />
                  <div>
                    <p className="text-sm font-medium text-zinc-100">Habits &amp; Reward Budget</p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Non-essential habits tuck away during exam survival weeks while study consistency earns discretionary treats.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-text)]">
                  <Send size={14} strokeWidth={1.75} />
                  Telegram &amp; utility studios
                </span>
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-2xl">
                  Telegram Briefings &amp; Built-In Studios
                </h2>
                <p className="max-w-[65ch] text-sm leading-relaxed text-zinc-300">
                  Link your Telegram account in Settings to customize scheduled briefings and trigger
                  actions on the go—plus use built-in client-side studios anytime.
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4 space-y-2.5">
                <p className="text-xs font-medium text-zinc-300">
                  Example mixed-language voice command on Telegram:
                </p>
                <p
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-zinc-200"
                  dir="auto"
                >
                  &ldquo;Add to Arabic folder video مراجعة نحو 70 minutes and I spent 60 on coffee&rdquo;
                </p>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Install the Android APK in Settings to add Exam Countdown &amp; Today&apos;s Tasks
                  Home Screen widgets, native app alerts, and automatic live updates.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="flex items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3">
                  <Flame size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber-400" />
                  <div>
                    <p className="text-xs font-medium text-zinc-100">Focus &amp; Photo Enhancer</p>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Ambient Rain Focus timer, Noise Guard, and 4x Web Worker image upscaler.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-3">
                  <Wifi size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-emerald-400" />
                  <div>
                    <p className="text-xs font-medium text-zinc-100">QR Studio &amp; Speed Test</p>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      QR codes saved to Notes and live download/upload/ping Wi-Fi diagnostics.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 5 && (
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
                    { label: 'Upload subject curriculum', sub: 'Open Tasks & Curriculum Library', href: '/tasks' },
                    { label: 'Link Telegram & briefings', sub: 'Customize schedule in Settings', href: '/settings' },
                    { label: 'Open AI Chat', sub: 'Use + to attach photos or PDFs', href: '/chat' },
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
    </div>,
    document.body
  );
}
