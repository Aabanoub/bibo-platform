import { getLocalDayOffsetStr, toLocalDateStr } from '@/lib/date-utils';

export type LifeWallLevel = 0 | 1 | 2 | 3 | 4;

export interface LifeWallCell {
  dateStr: string;
  weekday: number; // 0 (Sun) - 6 (Sat)
  tasksDone: number;
  habitsCount: number;
  focusMinutes: number;
  score: number;
  level: LifeWallLevel;
}

export interface LifeWallSummary {
  days: LifeWallCell[];
  weeks: Array<Array<LifeWallCell | null>>;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  totalTasksDone: number;
  totalHabitCheckins: number;
  totalFocusHours: number;
}

/**
 * Converts a weighted daily activity score into a GitHub-style `0..4` heat level.
 *
 * @param score - Combined daily activity score across tasks, habits, and focus.
 * @returns Discrete intensity tier (`0` = idle, `4` = peak consistency).
 */
export function resolveLifeWallLevel(score: number): LifeWallLevel {
  if (score <= 0) return 0;
  if (score <= 2) return 1;
  if (score <= 5) return 2;
  if (score <= 9) return 3;
  return 4;
}

/**
 * Aggregates up to `dayCount` trailing calendar days (`365` by default) across
 * completed tasks, habit logs, and completed focus blocks into a weekday-aligned
 * 53-week Pixel Year consistency grid plus streak and total statistics.
 *
 * @param input - Historical task, habit-log, and daily schedule rows.
 * @returns Structured {@link LifeWallSummary} for grid rendering and PNG snapshot export.
 */
export function buildLifeWall365(input: {
  tasks: Array<{
    status?: string | null;
    completed_at?: string | null;
    updated_at?: string | null;
  }>;
  habitLogs: Array<{ completed_at?: string | null }>;
  scheduleItems: Array<{
    date?: string | null;
    session_type?: string | null;
    is_completed?: boolean | null;
    actual_duration_minutes?: number | null;
    duration_minutes?: number | null;
  }>;
  dayCount?: number;
  now?: Date;
}): LifeWallSummary {
  const now = input.now ?? new Date();
  const dayCount = Math.max(7, Math.min(371, input.dayCount ?? 365));

  const bucketMap = new Map<
    string,
    { tasksDone: number; habitsCount: number; focusMinutes: number }
  >();

  const orderedDates: string[] = [];
  for (let offset = -(dayCount - 1); offset <= 0; offset++) {
    const dStr = getLocalDayOffsetStr(offset, now);
    orderedDates.push(dStr);
    bucketMap.set(dStr, { tasksDone: 0, habitsCount: 0, focusMinutes: 0 });
  }

  for (const t of input.tasks || []) {
    if (t.status !== 'done') continue;
    const raw = t.completed_at || t.updated_at;
    if (!raw) continue;
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) continue;
    const dStr = toLocalDateStr(dt);
    const b = bucketMap.get(dStr);
    if (b) b.tasksDone++;
  }

  for (const h of input.habitLogs || []) {
    const dStr = String(h.completed_at || '').slice(0, 10);
    const b = bucketMap.get(dStr);
    if (b) b.habitsCount++;
  }

  for (const s of input.scheduleItems || []) {
    if (!s.is_completed || s.session_type !== 'task') continue;
    const dStr = String(s.date || '').slice(0, 10);
    const b = bucketMap.get(dStr);
    if (!b) continue;
    const mins = Number(
      (s.actual_duration_minutes && s.actual_duration_minutes > 0
        ? s.actual_duration_minutes
        : s.duration_minutes) || 0
    );
    if (mins > 0) b.focusMinutes += mins;
  }

  let activeDays = 0;
  let longestStreak = 0;
  let runningStreak = 0;
  let totalTasksDone = 0;
  let totalHabitCheckins = 0;
  let totalFocusMinutes = 0;

  const days: LifeWallCell[] = orderedDates.map((dateStr) => {
    const b = bucketMap.get(dateStr)!;
    const [y, m, d] = dateStr.split('-').map(Number);
    const weekday = new Date(y, m - 1, d).getDay();
    const score = b.tasksDone * 2 + b.habitsCount + Math.floor(b.focusMinutes / 20);
    const level = resolveLifeWallLevel(score);

    totalTasksDone += b.tasksDone;
    totalHabitCheckins += b.habitsCount;
    totalFocusMinutes += b.focusMinutes;

    if (score > 0) {
      activeDays++;
      runningStreak++;
      if (runningStreak > longestStreak) longestStreak = runningStreak;
    } else {
      runningStreak = 0;
    }

    return {
      dateStr,
      weekday,
      tasksDone: b.tasksDone,
      habitsCount: b.habitsCount,
      focusMinutes: Math.round(b.focusMinutes),
      score,
      level,
    };
  });

  // Compute current streak allowing today to still be in progress if yesterday was active
  let currentStreak = 0;
  const lastIdx = days.length - 1;
  const startCursor =
    lastIdx >= 1 && days[lastIdx].score === 0 && days[lastIdx - 1].score > 0
      ? lastIdx - 1
      : lastIdx;
  for (let i = startCursor; i >= 0; i--) {
    if (days[i].score > 0) currentStreak++;
    else break;
  }

  // Group into Sunday-start 7-row week columns for classic GitHub contribution alignment
  const weeks: Array<Array<LifeWallCell | null>> = [];
  let currentWeek: Array<LifeWallCell | null> = [];
  if (days.length > 0 && days[0].weekday > 0) {
    for (let pad = 0; pad < days[0].weekday; pad++) {
      currentWeek.push(null);
    }
  }
  for (const cell of days) {
    currentWeek.push(cell);
    if (currentWeek.length === 7) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
  }
  if (currentWeek.length > 0) {
    while (currentWeek.length < 7) currentWeek.push(null);
    weeks.push(currentWeek);
  }

  return {
    days,
    weeks,
    activeDays,
    currentStreak,
    longestStreak,
    totalTasksDone,
    totalHabitCheckins,
    totalFocusHours: Math.round((totalFocusMinutes / 60) * 10) / 10,
  };
}
