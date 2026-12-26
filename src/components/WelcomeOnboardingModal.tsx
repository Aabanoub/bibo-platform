'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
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
} from 'lucide-react';
import { THEMES, type ThemeId, useTheme } from '@/context/ThemeContext';

export interface WelcomeOnboardingModalProps {
  isOpen: boolean;
  userName: string;
  onComplete: () => void;
}

const SLIDE_COUNT = 5;

/**
 * Interactive 5-slide first-run "Mission Briefing" modal introducing Evolve
 * Life OS features with animated module previews, live theme customization,
 * and direct jump-off points into key workflows.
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
      aria-label="Welcome to Evolve Life OS"
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md p-0 sm:p-4 overflow-y-auto overscroll-contain animate-fade-in"
    >
      <div className="relative w-full max-w-2xl max-h-[92dvh] sm:max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-3xl border border-slate-700/80 bg-[#0b1120] text-slate-100 shadow-2xl sm:my-auto">
        {/* Top Ambient Accent Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-blue-500 via-purple-500 to-cyan-400" />

        {/* Modal Top Controls */}
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/15 border border-blue-500/30 px-2.5 py-0.5 text-[11px] font-bold text-blue-300">
              <Sparkles size={12} />
              Evolve Tour
            </span>
            <span className="text-xs font-mono text-slate-400">
              {step + 1} / {SLIDE_COUNT}
            </span>
          </div>

          <button
            type="button"
            onClick={onComplete}
            className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:bg-slate-800 hover:text-white transition"
          >
            <span>Skip</span>
            <X size={15} />
          </button>
        </div>

        {/* Step Progress Dots */}
        <div className="px-5 pb-3 flex items-center gap-1.5">
          {Array.from({ length: SLIDE_COUNT }).map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Go to slide ${i + 1}`}
              onClick={() => setStep(i)}
              className={`h-1.5 flex-1 rounded-full transition-all ${
                i === step
                  ? 'bg-gradient-to-r from-blue-500 to-cyan-400'
                  : i < step
                  ? 'bg-blue-500/45'
                  : 'bg-slate-800 hover:bg-slate-700'
              }`}
            />
          ))}
        </div>

        {/* Slide Body */}
        <div className="px-5 py-3 sm:px-7 sm:py-4 space-y-5">
          {step === 0 && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-blue-500/25 bg-gradient-to-br from-blue-950/40 via-slate-900 to-purple-950/35 p-5 space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                  Welcome, {firstName}
                </p>
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                  Your All-in-One AI Life OS
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Evolve brings together your <strong>Study &amp; Tasks</strong>,{' '}
                  <strong>Finance &amp; Habits</strong>, <strong>Voice Notes</strong>, and{' '}
                  <strong>2-Way Telegram Assistant</strong> into one calm, fast workspace across
                  phone, tablet, and laptop.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {[
                  {
                    icon: <CheckSquare size={17} className="text-blue-400" />,
                    title: 'Study & Tasks',
                    desc: 'Folders, exam countdowns & AI daily schedules',
                  },
                  {
                    icon: <Wallet size={17} className="text-emerald-400" />,
                    title: 'Money & Treats',
                    desc: 'Receipt OCR, cashflow forecast & dopamine rewards',
                  },
                  {
                    icon: <Mic size={17} className="text-purple-400" />,
                    title: 'Arabic + English Voice',
                    desc: 'Speak naturally to create tasks, notes & expenses',
                  },
                  {
                    icon: <Send size={17} className="text-cyan-400" />,
                    title: 'Telegram Bot',
                    desc: 'Full control + custom daily briefings on Telegram',
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-white">
                      {item.icon}
                      <span>{item.title}</span>
                    </div>
                    <p className="text-[11px] sm:text-xs text-slate-400 leading-snug">
                      {item.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-400">
                  <Brain size={14} /> Smart Study &amp; Tasks Engine
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-white">
                  AI Plans Your Workload Around Your Energy
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Organize lessons inside Subject Folders, generate full learning roadmaps with{' '}
                  <strong>AI Course Builder</strong>, or snap a photo of a syllabus/exam table.
                </p>
              </div>

              <div className="space-y-2.5">
                <div className="rounded-2xl border border-amber-500/35 bg-gradient-to-r from-rose-950/35 via-slate-900 to-amber-950/30 p-3.5 flex items-start gap-3">
                  <ShieldCheck size={18} className="text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-amber-200">
                      Automatic Exam Survival Mode
                    </p>
                    <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5">
                      When an exam folder is &lt;= 5 days away, Evolve spotlights urgent lessons and
                      lets you pause non-urgent chores automatically.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-1">
                    <p className="text-xs font-bold text-cyan-300">Mood &amp; Hours Check-In</p>
                    <p className="text-[11px] text-slate-400">
                      Tell Evolve if you feel Energized or Low Energy + how many hours you have—the AI
                      Planner adjusts today&apos;s blocks using study psychology.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-1">
                    <p className="text-xs font-bold text-purple-300">Focus Spotlight &amp; PDFs</p>
                    <p className="text-[11px] text-slate-400">
                      Overdue and due-today tasks surface right at the top, and you can export your
                      entire daily schedule as a clean PDF.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
                  <Wallet size={14} /> Finance, Habits &amp; Dopamine Economy
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-white">
                  Master Your Money &amp; Earn Real Rewards
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Track every dollar effortlessly, split paydays with interactive checklists, and turn
                  your finished study blocks and habits into guilt-free reward budgets.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="rounded-2xl border border-emerald-500/25 bg-emerald-950/15 p-3.5 space-y-1">
                  <Camera size={16} className="text-emerald-400" />
                  <p className="text-xs font-bold text-white">Receipt Scanner</p>
                  <p className="text-[11px] text-slate-400">
                    Snap any receipt and Gemini Vision extracts amount, date &amp; category.
                  </p>
                </div>
                <div className="rounded-2xl border border-blue-500/25 bg-blue-950/15 p-3.5 space-y-1">
                  <Sparkles size={16} className="text-blue-400" />
                  <p className="text-xs font-bold text-white">AI CFO Forecast</p>
                  <p className="text-[11px] text-slate-400">
                    See daily burn rate, safe daily spend &amp; top spending alerts at a glance.
                  </p>
                </div>
                <div className="rounded-2xl border border-purple-500/25 bg-purple-950/15 p-3.5 space-y-1">
                  <Flame size={16} className="text-orange-400" />
                  <p className="text-xs font-bold text-white">Habit + XP Economy</p>
                  <p className="text-[11px] text-slate-400">
                    Consistent streaks &amp; deep focus sessions unlock treat spending.
                  </p>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-cyan-400">
                  <Send size={14} /> Telegram Chief, Voice &amp; Built-In Studios
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-white">
                  Control Evolve From Anywhere—Even Without Opening the App
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  Link your personal Telegram chat in 1 tap under <strong>Settings</strong> to log
                  tasks, mixed Arabic/English voice notes, exam tables, or custom scheduled briefings.
                </p>
              </div>

              <div className="rounded-2xl border border-cyan-500/30 bg-slate-900/90 p-4 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                  Try Saying in a Voice Note (Web or Telegram):
                </p>
                <p className="rounded-xl bg-slate-950/80 border border-slate-800 px-3 py-2 text-xs text-slate-200 font-mono" dir="auto">
                  &quot;Add to Arabic folder video مراجعة نحو 70 minutes and I spent 60 on coffee&quot;
                </p>
                <p className="text-[11px] text-slate-400">
                  Plus enjoy built-in tools: <strong>Focus Rain Studio</strong>,{' '}
                  <strong>Photo Enhancer Pro</strong>, <strong>QR Studio</strong>,{' '}
                  <strong>Sunday AI Review</strong>, and <strong>WiFi Speed Diagnostics</strong>.
                </p>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-purple-300">
                  <Palette size={14} /> Make It Yours
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-white">
                  Pick Your Theme &amp; Choose Your Starting Point
                </h2>
                <p className="text-xs text-slate-400">
                  Changes apply live across the entire platform (you can update anytime in Settings).
                </p>
              </div>

              {/* Live Theme Picker */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(Object.keys(THEMES) as ThemeId[]).map((tId) => {
                  const cfg = THEMES[tId];
                  const active = theme === tId;
                  return (
                    <button
                      key={tId}
                      type="button"
                      onClick={() => setTheme(tId)}
                      className={`p-2.5 rounded-xl border text-left transition flex items-center justify-between gap-2 ${
                        active
                          ? 'border-cyan-400 bg-cyan-500/15 text-white shadow-sm'
                          : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{cfg.name}</p>
                        <p className="text-[10px] text-slate-400 truncate">{cfg.style}</p>
                      </div>
                      {active && <Check size={14} className="text-cyan-300 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              {/* Direct Jump-Off Actions */}
              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Jump Straight In:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => navigateAfterComplete('/tasks')}
                    className="p-3 rounded-xl border border-blue-500/35 bg-blue-600/15 hover:bg-blue-600/25 text-left flex items-center justify-between gap-2 transition"
                  >
                    <div>
                      <p className="text-xs font-bold text-white">Add First Task / Course</p>
                      <p className="text-[10px] text-blue-200/80">Open Tasks &amp; AI Planner</p>
                    </div>
                    <ArrowRight size={15} className="text-blue-300 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateAfterComplete('/settings')}
                    className="p-3 rounded-xl border border-cyan-500/35 bg-cyan-600/15 hover:bg-cyan-600/25 text-left flex items-center justify-between gap-2 transition"
                  >
                    <div>
                      <p className="text-xs font-bold text-white">Link Telegram Bot</p>
                      <p className="text-[10px] text-cyan-200/80">1-Tap connect in Settings</p>
                    </div>
                    <ArrowRight size={15} className="text-cyan-300 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateAfterComplete('/chat')}
                    className="p-3 rounded-xl border border-purple-500/35 bg-purple-600/15 hover:bg-purple-600/25 text-left flex items-center justify-between gap-2 transition"
                  >
                    <div>
                      <p className="text-xs font-bold text-white">Chat With AI Assistant</p>
                      <p className="text-[10px] text-purple-200/80">Ask anything about your week</p>
                    </div>
                    <ArrowRight size={15} className="text-purple-300 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateAfterComplete('/guide')}
                    className="p-3 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-left flex items-center justify-between gap-2 transition"
                  >
                    <div className="flex items-center gap-2">
                      <Compass size={15} className="text-amber-300 shrink-0" />
                      <div>
                        <p className="text-xs font-bold text-white">Full Feature Map</p>
                        <p className="text-[10px] text-slate-400">Browse all 11 platform tools</p>
                      </div>
                    </div>
                    <ArrowRight size={15} className="text-slate-300 shrink-0" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-800/90 px-5 py-4 sm:px-7">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-35 disabled:pointer-events-none transition"
          >
            <ArrowLeft size={14} />
            <span>Back</span>
          </button>

          {step < SLIDE_COUNT - 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(SLIDE_COUNT - 1, s + 1))}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-lg shadow-blue-600/25 hover:brightness-110 transition active:scale-95"
            >
              <span>Next</span>
              <ArrowRight size={15} />
            </button>
          ) : (
            <button
              type="button"
              onClick={onComplete}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-5 py-2.5 text-xs sm:text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/25 hover:brightness-110 transition active:scale-95"
            >
              <Check size={16} strokeWidth={2.5} />
              <span>Start Using Evolve</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
