'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Flame,
  Gift,
  Sparkles,
  Timer,
  CheckSquare,
  Zap,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import type { Transaction } from '@/types';
import {
  calculateDopamineEconomy,
  getSavedRewardRate,
  getWeeklyPomodoroMinutes,
  saveRewardRate,
} from '@/lib/dopamine-economy';
import { getWeeklyReviewWindow } from '@/lib/review-stats';

const RATE_PRESETS = [0.25, 0.5, 1, 2];

/** Props for {@link DopamineEconomyCard}. */
export interface DopamineEconomyCardProps {
  transactions: Transaction[];
  currency?: string;
  onRedeemTreat: (suggestedAmount: number) => void;
}

/**
 * Displays the user's trailing 7-day cross-module discipline score (from
 * completed tasks, deep-focus sessions, and habit check-ins) converted into
 * an unlocked "Guilt-Free Fun" spending budget on the Finance page.
 *
 * @param props - Live finance transactions, active currency code, and quick-redeem callback.
 * @returns Interactive Dopamine Economy card or `null` while unauthenticated/loading initially.
 */
export default function DopamineEconomyCard({
  transactions,
  currency = 'EGP',
  onRedeemTreat,
}: DopamineEconomyCardProps) {
  const supabase = createClient();
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [rewardPerXp, setRewardPerXp] = useState<number>(0.5);
  const [tasks, setTasks] = useState<any[]>([]);
  const [scheduleItems, setScheduleItems] = useState<any[]>([]);
  const [habitLogs, setHabitLogs] = useState<any[]>([]);
  const [pomodoroMinutes, setPomodoroMinutes] = useState(0);

  useEffect(() => {
    setRewardPerXp(getSavedRewardRate());
  }, []);

  /**
   * Fetches trailing 7-day completed tasks, study blocks, and habit logs in parallel
   * from Supabase alongside locally logged Pomodoro focus minutes.
   */
  const loadActivity = useCallback(async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setLoaded(true);
        return;
      }

      const win = getWeeklyReviewWindow();
      setPomodoroMinutes(getWeeklyPomodoroMinutes(win.startDateStr, win.endDateStr));

      const [tasksRes, scheduleRes, habitsRes] = await Promise.all([
        supabase
          .from('tasks')
          .select('status, priority, completed_at, updated_at')
          .eq('user_id', user.id)
          .eq('status', 'done')
          .gte('updated_at', win.weekStartIso),
        supabase
          .from('daily_schedule_items')
          .select('is_completed, session_type, date, actual_duration_minutes, duration_minutes')
          .eq('user_id', user.id)
          .eq('is_completed', true)
          .gte('date', win.startDateStr)
          .lte('date', win.endDateStr),
        supabase
          .from('habit_logs')
          .select('completed_at')
          .eq('user_id', user.id)
          .gte('completed_at', win.startDateStr)
          .lte('completed_at', win.endDateStr),
      ]);

      setTasks(tasksRes.data || []);
      setScheduleItems(scheduleRes.data || []);
      setHabitLogs(habitsRes.data || []);
    } catch (err) {
      console.warn('[DopamineEconomyCard] Activity load notice:', err);
    } finally {
      setLoaded(true);
    }
  }, [supabase]);

  useEffect(() => {
    loadActivity();
  }, [loadActivity]);

  const summary = useMemo(
    () =>
      calculateDopamineEconomy({
        tasks,
        scheduleItems,
        habitLogs,
        transactions,
        standaloneFocusMinutes: pomodoroMinutes,
        rewardPerXp,
      }),
    [tasks, scheduleItems, habitLogs, transactions, pomodoroMinutes, rewardPerXp]
  );

  /** Updates and persists the currency value unlocked per discipline XP point. */
  const handleSelectRate = (rate: number) => {
    setRewardPerXp(rate);
    saveRewardRate(rate);
  };

  if (!loaded) return null;

  const suggestedTreat =
    summary.remainingFunAmount >= 10
      ? Math.min(Math.round(summary.remainingFunAmount), 100)
      : Math.max(0, Math.round(summary.remainingFunAmount));

  return (
    <div className="mb-4 rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-indigo-950/35 via-slate-900/90 to-purple-950/25 p-3.5 sm:p-4 shadow-md transition-all">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Left: Status & Earned Fun Budget */}
        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              <span>Dopamine Economy (7d)</span>
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
              {summary.tier.name}
            </span>
            <span className="text-[11px] font-mono text-amber-300 font-semibold">
              {summary.totalXp} XP
            </span>
          </div>

          <p className="text-xs sm:text-sm text-slate-200">
            Guilt-free treat balance:{' '}
            <span className="font-extrabold text-emerald-400">
              {summary.remainingFunAmount.toLocaleString('en-US', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 2,
              })}{' '}
              {currency}
            </span>{' '}
            <span className="text-slate-400 text-[11px]">
              ({summary.unlockedAmount.toFixed(0)} {currency} earned − {summary.spentFunAmount.toFixed(0)} spent)
            </span>
          </p>

          {/* Next Tier Progress Bar */}
          <div className="flex items-center gap-2 max-w-md">
            <div className="h-1.5 flex-1 rounded-full bg-slate-800/90 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-purple-400 to-emerald-400 transition-all duration-500"
                style={{ width: `${summary.tier.progressPct}%` }}
              />
            </div>
            <span className="text-[10px] text-slate-400 whitespace-nowrap font-mono">
              {summary.tier.nextXp ? `Next: ${summary.tier.nextXp} XP` : 'Max Tier'}
            </span>
          </div>
        </div>

        {/* Right: Quick Redeem & Expand Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {summary.remainingFunAmount > 0 && (
            <button
              type="button"
              onClick={() => onRedeemTreat(suggestedTreat)}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all"
              title="Log an Entertainment expense funded by your earned discipline XP"
            >
              <Gift className="w-3.5 h-3.5" />
              <span>Redeem Treat</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="px-2.5 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-slate-300 text-xs font-medium flex items-center gap-1 transition-colors"
            aria-expanded={expanded}
          >
            <span>Breakdown</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Expandable Breakdown & Multiplier Controls */}
      {expanded && (
        <div className="mt-3 pt-3 border-t border-indigo-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in duration-150">
          <div className="grid grid-cols-3 gap-2 flex-1">
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 px-3 py-2">
              <p className="text-[10px] text-slate-400 flex items-center gap-1">
                <CheckSquare className="w-3 h-3 text-blue-400" /> Tasks Done
              </p>
              <p className="text-xs sm:text-sm font-bold text-white mt-0.5">
                {summary.tasksCompletedCount}{' '}
                <span className="text-[11px] font-mono text-indigo-300">(+{summary.tasksXp} XP)</span>
              </p>
            </div>
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 px-3 py-2">
              <p className="text-[10px] text-slate-400 flex items-center gap-1">
                <Timer className="w-3 h-3 text-purple-400" /> Deep Focus
              </p>
              <p className="text-xs sm:text-sm font-bold text-white mt-0.5">
                {summary.focusMinutes}m{' '}
                <span className="text-[11px] font-mono text-purple-300">(+{summary.focusXp} XP)</span>
              </p>
            </div>
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 px-3 py-2">
              <p className="text-[10px] text-slate-400 flex items-center gap-1">
                <Flame className="w-3 h-3 text-amber-400" /> Habits Kept
              </p>
              <p className="text-xs sm:text-sm font-bold text-white mt-0.5">
                {summary.habitCheckinsCount}{' '}
                <span className="text-[11px] font-mono text-amber-300">(+{summary.habitsXp} XP)</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10px] text-slate-400 flex items-center gap-1 mr-1">
              <Sparkles className="w-3 h-3 text-indigo-400" /> Rate/{currency}:
            </span>
            {RATE_PRESETS.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => handleSelectRate(rate)}
                className={`px-2 py-1 rounded-lg text-[11px] font-mono font-semibold border transition-colors ${
                  rewardPerXp === rate
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
