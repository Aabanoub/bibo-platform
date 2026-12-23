import { getLocalDayOffsetStr } from '@/lib/date-utils';

export type SpendFocusQuadrant =
  | 'high_focus_low_spend'
  | 'high_focus_high_spend'
  | 'low_focus_low_spend'
  | 'low_focus_high_spend'
  | 'quiet';

export interface DailyCorrelationCell {
  dateStr: string;
  weekdayShort: string;
  dayNumber: number;
  focusMinutes: number;
  habitCount: number;
  spendAmount: number;
  tasksCompletedCount: number;
  quadrant: SpendFocusQuadrant;
}

export interface SpendFocusCorrelationMatrix {
  days: DailyCorrelationCell[];
  focusedDaysCount: number;
  unfocusedDaysCount: number;
  focusedDayAvgSpend: number | null;
  unfocusedDayAvgSpend: number | null;
  spendDeltaPct: number | null;
  sweetSpotDaysCount: number;
  impulseWatchDaysCount: number;
  avgNonZeroSpend: number;
}

/**
 * Builds a trailing `dayCount`-day calendar matrix correlating deep-focus
 * study minutes, completed tasks, and habit check-ins against daily spending.
 * Identifies `"high_focus_low_spend"` Golden Days vs `"low_focus_high_spend"`
 * Impulse Watch days and compares average spending across focus vs non-focus days.
 *
 * @param input - 30-day arrays of schedule items, habit logs, transactions, and tasks.
 * @returns Full {@link SpendFocusCorrelationMatrix} with daily cells and aggregate comparisons.
 */
export function buildSpendFocusMatrix(input: {
  scheduleItems: Array<{
    date?: string | null;
    session_type?: string | null;
    is_completed?: boolean | null;
    actual_duration_minutes?: number | null;
    duration_minutes?: number | null;
  }>;
  habitLogs: Array<{ completed_at?: string | null }>;
  transactions: Array<{
    date?: string | null;
    type?: string | null;
    amount?: number | string | null;
  }>;
  tasks?: Array<{
    status?: string | null;
    completed_at?: string | null;
    updated_at?: string | null;
  }>;
  dayCount?: number;
  now?: Date;
}): SpendFocusCorrelationMatrix {
  const now = input.now ?? new Date();
  const dayCount = Math.max(7, Math.min(60, input.dayCount ?? 30));

  const dateMap = new Map<
    string,
    { focusMinutes: number; habitCount: number; spendAmount: number; tasksCompletedCount: number }
  >();

  const dateList: string[] = [];
  for (let offset = -(dayCount - 1); offset <= 0; offset++) {
    const dStr = getLocalDayOffsetStr(offset, now);
    dateList.push(dStr);
    dateMap.set(dStr, {
      focusMinutes: 0,
      habitCount: 0,
      spendAmount: 0,
      tasksCompletedCount: 0,
    });
  }

  for (const s of input.scheduleItems || []) {
    if (!s.is_completed || s.session_type !== 'task') continue;
    const dStr = String(s.date || '').slice(0, 10);
    const bucket = dateMap.get(dStr);
    if (!bucket) continue;
    const mins = Number(
      (s.actual_duration_minutes && s.actual_duration_minutes > 0
        ? s.actual_duration_minutes
        : s.duration_minutes) || 0
    );
    if (mins > 0) bucket.focusMinutes += mins;
  }

  for (const h of input.habitLogs || []) {
    const dStr = String(h.completed_at || '').slice(0, 10);
    const bucket = dateMap.get(dStr);
    if (bucket) bucket.habitCount++;
  }

  for (const tx of input.transactions || []) {
    if (tx.type !== 'expense') continue;
    const dStr = String(tx.date || '').slice(0, 10);
    const bucket = dateMap.get(dStr);
    if (!bucket) continue;
    bucket.spendAmount += Math.abs(Number(tx.amount) || 0);
  }

  for (const t of input.tasks || []) {
    if (t.status !== 'done') continue;
    const raw = t.completed_at || t.updated_at;
    if (!raw) continue;
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) continue;
    const dStr = getLocalDayOffsetStr(0, parsed);
    const bucket = dateMap.get(dStr);
    if (bucket) bucket.tasksCompletedCount++;
  }

  const nonZeroSpends = Array.from(dateMap.values())
    .map((b) => b.spendAmount)
    .filter((v) => v > 0);
  const avgNonZeroSpend =
    nonZeroSpends.length > 0
      ? nonZeroSpends.reduce((a, b) => a + b, 0) / nonZeroSpends.length
      : 0;
  const highSpendThreshold = Math.max(1, avgNonZeroSpend);

  let focusedSpendSum = 0;
  let focusedDaysCount = 0;
  let unfocusedSpendSum = 0;
  let unfocusedDaysCount = 0;
  let sweetSpotDaysCount = 0;
  let impulseWatchDaysCount = 0;

  const days: DailyCorrelationCell[] = dateList.map((dStr) => {
    const b = dateMap.get(dStr)!;
    const [y, m, d] = dStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const weekdayShort = dt.toLocaleDateString('en-US', { weekday: 'short' });

    const hasFocus = b.focusMinutes >= 25 || b.tasksCompletedCount >= 2 || b.habitCount >= 2;
    const isHighSpend = b.spendAmount > highSpendThreshold;

    let quadrant: SpendFocusQuadrant = 'quiet';
    if (hasFocus && !isHighSpend) {
      quadrant = 'high_focus_low_spend';
      sweetSpotDaysCount++;
    } else if (hasFocus && isHighSpend) {
      quadrant = 'high_focus_high_spend';
    } else if (!hasFocus && isHighSpend) {
      quadrant = 'low_focus_high_spend';
      impulseWatchDaysCount++;
    } else if (b.spendAmount > 0 || b.habitCount > 0 || b.tasksCompletedCount > 0) {
      quadrant = 'low_focus_low_spend';
    }

    if (b.focusMinutes >= 25) {
      focusedDaysCount++;
      focusedSpendSum += b.spendAmount;
    } else {
      unfocusedDaysCount++;
      unfocusedSpendSum += b.spendAmount;
    }

    return {
      dateStr: dStr,
      weekdayShort,
      dayNumber: d,
      focusMinutes: Math.round(b.focusMinutes),
      habitCount: b.habitCount,
      spendAmount: Math.round(b.spendAmount * 100) / 100,
      tasksCompletedCount: b.tasksCompletedCount,
      quadrant,
    };
  });

  const focusedDayAvgSpend =
    focusedDaysCount >= 2
      ? Math.round((focusedSpendSum / focusedDaysCount) * 100) / 100
      : null;
  const unfocusedDayAvgSpend =
    unfocusedDaysCount >= 2
      ? Math.round((unfocusedSpendSum / unfocusedDaysCount) * 100) / 100
      : null;

  const spendDeltaPct =
    focusedDayAvgSpend !== null && unfocusedDayAvgSpend !== null && unfocusedDayAvgSpend > 0
      ? Math.round(((focusedDayAvgSpend - unfocusedDayAvgSpend) / unfocusedDayAvgSpend) * 100)
      : null;

  return {
    days,
    focusedDaysCount,
    unfocusedDaysCount,
    focusedDayAvgSpend,
    unfocusedDayAvgSpend,
    spendDeltaPct,
    sweetSpotDaysCount,
    impulseWatchDaysCount,
    avgNonZeroSpend: Math.round(avgNonZeroSpend * 100) / 100,
  };
}
