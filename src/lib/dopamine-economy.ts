import { toLocalDateStr } from '@/lib/date-utils';
import { getWeeklyReviewWindow, type WeeklyReviewWindow } from '@/lib/review-stats';

/** Priority-to-XP reward mapping for completed tasks. */
export const TASK_XP_BY_PRIORITY: Record<string, number> = {
  urgent: 40,
  high: 25,
  medium: 15,
  low: 8,
};

/** XP awarded per completed deep-work minute and per habit check-in. */
export const FOCUS_XP_PER_MINUTE = 2;
export const HABIT_LOG_XP = 15;

export interface DopamineTier {
  name: string;
  minXp: number;
  nextXp: number | null;
  progressPct: number;
}

export interface DopamineEconomySummary {
  window: WeeklyReviewWindow;
  tasksCompletedCount: number;
  tasksXp: number;
  focusMinutes: number;
  focusXp: number;
  habitCheckinsCount: number;
  habitsXp: number;
  totalXp: number;
  rewardPerXp: number;
  unlockedAmount: number;
  spentFunAmount: number;
  remainingFunAmount: number;
  tier: DopamineTier;
}

export interface DopamineEconomyInput {
  tasks: Array<{
    status?: string | null;
    priority?: string | null;
    completed_at?: string | null;
    updated_at?: string | null;
    created_at?: string | null;
  }>;
  scheduleItems: Array<{
    is_completed?: boolean | null;
    session_type?: string | null;
    date?: string | null;
    actual_duration_minutes?: number | null;
    duration_minutes?: number | null;
  }>;
  habitLogs: Array<{
    completed_at?: string | null;
  }>;
  transactions: Array<{
    type?: string | null;
    category?: string | null;
    amount?: number | string | null;
    date?: string | null;
  }>;
  standaloneFocusMinutes?: number;
  rewardPerXp?: number;
  now?: Date;
}

const POMODORO_LOG_STORAGE_KEY = 'evolve_pomodoro_xp_log_v1';
const REWARD_RATE_STORAGE_KEY = 'evolve_dopamine_rate_v1';

const TIERS: Array<{ name: string; minXp: number }> = [
  { name: 'Warming Up', minXp: 0 },
  { name: 'Momentum Builder', minXp: 75 },
  { name: 'Locked In', minXp: 200 },
  { name: 'Monk Mode', minXp: 400 },
  { name: 'Legendary Discipline', minXp: 700 },
];

/**
 * Resolves the user's current discipline tier and normalized progress toward
 * the next milestone based on trailing 7-day XP.
 *
 * @param totalXp - Total earned XP across tasks, focus, and habits.
 * @returns Tier metadata with progress percentage (`0` to `100`).
 */
export function resolveDopamineTier(totalXp: number): DopamineTier {
  let current = TIERS[0];
  let next: { name: string; minXp: number } | null = TIERS[1] ?? null;

  for (let i = 0; i < TIERS.length; i++) {
    if (totalXp >= TIERS[i].minXp) {
      current = TIERS[i];
      next = TIERS[i + 1] ?? null;
    }
  }

  if (!next) {
    return { name: current.name, minXp: current.minXp, nextXp: null, progressPct: 100 };
  }

  const span = Math.max(1, next.minXp - current.minXp);
  const progressPct = Math.min(100, Math.max(0, Math.round(((totalXp - current.minXp) / span) * 100)));
  return {
    name: current.name,
    minXp: current.minXp,
    nextXp: next.minXp,
    progressPct,
  };
}

/**
 * Aggregates trailing 7-day discipline XP from completed tasks, completed
 * focus blocks, and habit check-ins, then converts XP into a guilt-free fun
 * spending budget net of trailing 7-day `Entertainment` expenses.
 *
 * @param input - Cross-module activity arrays, optional Pomodoro minutes, and XP conversion rate.
 * @returns Complete XP breakdown, tier status, and unlocked vs. remaining treat budget.
 */
export function calculateDopamineEconomy(input: DopamineEconomyInput): DopamineEconomySummary {
  const now = input.now ?? new Date();
  const window = getWeeklyReviewWindow(now);
  const { startDateStr, endDateStr, weekStartMs, weekEndMs } = window;
  const rewardPerXp =
    typeof input.rewardPerXp === 'number' && Number.isFinite(input.rewardPerXp) && input.rewardPerXp >= 0
      ? input.rewardPerXp
      : 0.5;

  let tasksCompletedCount = 0;
  let tasksXp = 0;
  for (const t of input.tasks || []) {
    if (t.status !== 'done') continue;
    const doneMs = Date.parse(t.completed_at || t.updated_at || t.created_at || '');
    if (Number.isNaN(doneMs) || doneMs < weekStartMs || doneMs > weekEndMs) continue;
    tasksCompletedCount++;
    tasksXp += TASK_XP_BY_PRIORITY[t.priority || 'medium'] ?? TASK_XP_BY_PRIORITY.medium;
  }

  let focusMinutes = Math.max(0, Math.round(input.standaloneFocusMinutes || 0));
  for (const item of input.scheduleItems || []) {
    if (!item.is_completed || item.session_type !== 'task') continue;
    const dateStr = String(item.date || '').slice(0, 10);
    if (dateStr < startDateStr || dateStr > endDateStr) continue;
    const mins =
      item.actual_duration_minutes != null
        ? Number(item.actual_duration_minutes)
        : Number(item.duration_minutes || 0);
    if (mins > 0) focusMinutes += mins;
  }
  const focusXp = focusMinutes * FOCUS_XP_PER_MINUTE;

  let habitCheckinsCount = 0;
  for (const log of input.habitLogs || []) {
    const d = String(log.completed_at || '').slice(0, 10);
    if (d >= startDateStr && d <= endDateStr) {
      habitCheckinsCount++;
    }
  }
  const habitsXp = habitCheckinsCount * HABIT_LOG_XP;

  const totalXp = tasksXp + focusXp + habitsXp;
  const unlockedAmount = Math.round(totalXp * rewardPerXp * 100) / 100;

  let spentFunAmount = 0;
  for (const tx of input.transactions || []) {
    if (tx.type !== 'expense') continue;
    if ((tx.category || '').toLowerCase() !== 'entertainment') continue;
    const txDate = String(tx.date || '').slice(0, 10);
    if (txDate >= startDateStr && txDate <= endDateStr) {
      spentFunAmount += Math.abs(Number(tx.amount) || 0);
    }
  }
  spentFunAmount = Math.round(spentFunAmount * 100) / 100;

  const remainingFunAmount = Math.max(
    0,
    Math.round((unlockedAmount - spentFunAmount) * 100) / 100
  );

  return {
    window,
    tasksCompletedCount,
    tasksXp,
    focusMinutes,
    focusXp,
    habitCheckinsCount,
    habitsXp,
    totalXp,
    rewardPerXp,
    unlockedAmount,
    spentFunAmount,
    remainingFunAmount,
    tier: resolveDopamineTier(totalXp),
  };
}

/**
 * Records completed standalone `/focus` Pomodoro minutes for today in `localStorage`
 * so deep-work timers contribute immediately to the weekly Dopamine Economy pool.
 *
 * @param minutes - Duration of the finished focus session in minutes.
 * @param now - Optional timestamp override for testing.
 */
export function recordPomodoroFocusMinutes(minutes: number, now: Date = new Date()): void {
  if (typeof window === 'undefined' || minutes <= 0) return;
  try {
    const todayStr = toLocalDateStr(now);
    const raw = window.localStorage.getItem(POMODORO_LOG_STORAGE_KEY);
    const parsed: Record<string, number> = raw ? JSON.parse(raw) : {};
    parsed[todayStr] = (Number(parsed[todayStr]) || 0) + Math.round(minutes);

    // Retain only the trailing 14 days so localStorage stays tiny
    const entries = Object.entries(parsed)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 14);
    window.localStorage.setItem(POMODORO_LOG_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota / private-browsing failures
  }
}

/**
 * Reads accumulated standalone `/focus` Pomodoro minutes within `[startDateStr, endDateStr]`.
 *
 * @param startDateStr - Inclusive `YYYY-MM-DD` start boundary.
 * @param endDateStr - Inclusive `YYYY-MM-DD` end boundary.
 * @returns Total logged Pomodoro minutes in that window.
 */
export function getWeeklyPomodoroMinutes(startDateStr: string, endDateStr: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(POMODORO_LOG_STORAGE_KEY);
    if (!raw) return 0;
    const parsed: Record<string, number> = JSON.parse(raw);
    let total = 0;
    for (const [dateStr, mins] of Object.entries(parsed)) {
      if (dateStr >= startDateStr && dateStr <= endDateStr) {
        total += Number(mins) || 0;
      }
    }
    return Math.max(0, Math.round(total));
  } catch {
    return 0;
  }
}

/**
 * Loads the user's saved XP-to-currency conversion rate (default `0.5`).
 *
 * @returns Non-negative numeric multiplier.
 */
export function getSavedRewardRate(): number {
  if (typeof window === 'undefined') return 0.5;
  try {
    const raw = window.localStorage.getItem(REWARD_RATE_STORAGE_KEY);
    const n = raw ? Number(raw) : 0.5;
    return Number.isFinite(n) && n > 0 ? n : 0.5;
  } catch {
    return 0.5;
  }
}

/**
 * Persists the user's chosen XP-to-currency conversion rate locally.
 *
 * @param rate - Currency units unlocked per earned XP point.
 */
export function saveRewardRate(rate: number): void {
  if (typeof window === 'undefined' || !Number.isFinite(rate) || rate <= 0) return;
  try {
    window.localStorage.setItem(REWARD_RATE_STORAGE_KEY, String(rate));
  } catch {
    // Ignore storage errors
  }
}
