import type { DailyScheduleItem, HabitLog, Task, TaskDifficulty, Transaction } from '@/types';
import type { SalaryCycle, SalaryPlan } from '@/lib/salary-distribution';
import { parseLocalDate, toLocalDateStr } from './date-utils';

// ---------------------------------------------------------------------------
// 1. Self-Calibrating Study Duration Bias Engine
// ---------------------------------------------------------------------------

export interface DifficultyCalibration {
  difficulty: TaskDifficulty;
  sampleCount: number;
  avgPlannedMinutes: number;
  avgActualMinutes: number;
  biasRatio: number; // >1 means user takes longer than estimated
  recommendedMultiplier: number;
}

export interface DurationCalibrationSummary {
  totalSamples: number;
  overallBiasRatio: number;
  hasSignificantBias: boolean;
  byDifficulty: Record<TaskDifficulty, DifficultyCalibration>;
  headline: string;
}

/**
 * Analyzes completed study schedule items to detect systematic estimation bias
 * (e.g., taking 30% longer on hard tasks than planned) and recommends a safe duration multiplier.
 *
 * @param scheduleItems - Historical daily schedule items containing planned and actual durations.
 * @returns Calibration summary broken down by difficulty tier (`easy`, `medium`, `hard`) plus a headline insight.
 */
export function computeDurationCalibration(
  scheduleItems: DailyScheduleItem[]
): DurationCalibrationSummary {
  const buckets: Record<TaskDifficulty, { planned: number[]; actual: number[] }> = {
    easy: { planned: [], actual: [] },
    medium: { planned: [], actual: [] },
    hard: { planned: [], actual: [] },
  };

  for (const s of scheduleItems) {
    if (
      s.session_type !== 'task' ||
      !s.is_completed ||
      !s.actual_duration_minutes ||
      s.actual_duration_minutes <= 0 ||
      !s.duration_minutes ||
      s.duration_minutes <= 0
    ) {
      continue;
    }
    const diff: TaskDifficulty = s.difficulty || 'medium';
    // Ignore extreme outliers (>3.5x or <0.2x) caused by forgotten running timers
    const ratio = s.actual_duration_minutes / s.duration_minutes;
    if (ratio < 0.2 || ratio > 3.5) continue;

    buckets[diff].planned.push(s.duration_minutes);
    buckets[diff].actual.push(s.actual_duration_minutes);
  }

  /**
   * Aggregates planned vs. actual session minutes for a single difficulty tier.
   *
   * @param diff - Task difficulty tier (`easy`, `medium`, or `hard`).
   * @returns Per-difficulty calibration metrics including bias ratio and clamped multiplier.
   */
  const buildStat = (diff: TaskDifficulty): DifficultyCalibration => {
    const p = buckets[diff].planned;
    const a = buckets[diff].actual;
    if (p.length === 0) {
      return {
        difficulty: diff,
        sampleCount: 0,
        avgPlannedMinutes: 0,
        avgActualMinutes: 0,
        biasRatio: 1,
        recommendedMultiplier: 1,
      };
    }
    const avgP =
      p.reduce(
        /**
         * Sums planned minutes across samples in this difficulty tier.
         * @param x - Running total.
         * @param y - Next sample's planned minutes.
         * @returns Updated sum.
         */
        (x, y) => x + y,
        0
      ) / p.length;
    const avgA =
      a.reduce(
        /**
         * Sums actual minutes spent across samples in this difficulty tier.
         * @param x - Running total.
         * @param y - Next sample's actual minutes.
         * @returns Updated sum.
         */
        (x, y) => x + y,
        0
      ) / a.length;
    const ratio = Number((avgA / avgP).toFixed(2));
    return {
      difficulty: diff,
      sampleCount: p.length,
      avgPlannedMinutes: Math.round(avgP),
      avgActualMinutes: Math.round(avgA),
      biasRatio: ratio,
      // Require at least 2 samples and clamp the multiplier to [0.75, 1.75] so single outliers never skew future plans
      recommendedMultiplier: p.length >= 2 ? Number(Math.max(0.75, Math.min(1.75, ratio)).toFixed(2)) : 1,
    };
  };

  const byDifficulty: Record<TaskDifficulty, DifficultyCalibration> = {
    easy: buildStat('easy'),
    medium: buildStat('medium'),
    hard: buildStat('hard'),
  };

  const allP = [...buckets.easy.planned, ...buckets.medium.planned, ...buckets.hard.planned];
  const allA = [...buckets.easy.actual, ...buckets.medium.actual, ...buckets.hard.actual];
  const totalSamples = allP.length;
  const overallBiasRatio =
    totalSamples > 0
      ? Number(
          (
            allA.reduce(
              /**
               * Sums all actual durations across every difficulty bucket.
               * @param x - Running total.
               * @param y - Next actual duration in minutes.
               * @returns Updated sum.
               */
              (x, y) => x + y,
              0
            ) /
            Math.max(
              1,
              allP.reduce(
                /**
                 * Sums all planned durations across every difficulty bucket.
                 * @param x - Running total.
                 * @param y - Next planned duration in minutes.
                 * @returns Updated sum.
                 */
                (x, y) => x + y,
                0
              )
            )
          ).toFixed(2)
        )
      : 1;

  // Prioritize flagging the highest-difficulty tier that shows >=15% overestimation or >=18% underestimation
  const hardestBiased = (['hard', 'medium', 'easy'] as TaskDifficulty[])
    .map(
      /**
       * Looks up the calibration record for a difficulty tier.
       * @param d - Difficulty tier key.
       * @returns Corresponding `DifficultyCalibration` object.
       */
      (d) => byDifficulty[d]
    )
    .find(
      /**
       * Selects the first tier with enough samples and a meaningful estimation bias.
       * @param c - Calibration stats for one difficulty tier.
       * @returns True if sampleCount >= 2 and biasRatio is outside (0.82, 1.15).
       */
      (c) => c.sampleCount >= 2 && (c.biasRatio >= 1.15 || c.biasRatio <= 0.82)
    );

  const hasSignificantBias = Boolean(
    hardestBiased || (totalSamples >= 3 && (overallBiasRatio >= 1.15 || overallBiasRatio <= 0.85))
  );

  let headline = 'Not enough completed timed blocks yet to calibrate your pace.';
  if (hardestBiased) {
    const pct = Math.round((hardestBiased.biasRatio - 1) * 100);
    headline =
      pct > 0
        ? `Your "${hardestBiased.difficulty}" tasks average ${hardestBiased.avgActualMinutes}m vs ${hardestBiased.avgPlannedMinutes}m planned (+${pct}%).`
        : `Your "${hardestBiased.difficulty}" tasks finish ${Math.abs(pct)}% faster than estimated.`;
  } else if (totalSamples >= 2) {
    headline = `Your time estimates match reality closely (${overallBiasRatio}x ratio across ${totalSamples} sessions).`;
  }

  return {
    totalSamples,
    overallBiasRatio,
    hasSignificantBias,
    byDifficulty,
    headline,
  };
}

// ---------------------------------------------------------------------------
// 2. Personal CFO Finance Cashflow & Burn-Rate Forecast
// ---------------------------------------------------------------------------

export interface FinanceForecastInsights {
  daysElapsedInMonth: number;
  daysRemainingInMonth: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  dailyBurnRate: number;
  projectedMonthExpenses: number;
  projectedMonthNet: number;
  safeDailySpend: number;
  topCategory: { name: string; amount: number; sharePct: number } | null;
  weekendSpikePct: number | null;
  myMoneyRemaining: number | null;
  myMoneyDaysLeft: number | null;
  cfoHeadline: string;
  riskLevel: 'healthy' | 'caution' | 'alert';
}

/**
 * Acts as a Personal CFO engine by computing month-to-date cashflow, daily burn rate,
 * end-of-month projections, safe discretionary spend pace, weekend vs. weekday spending spikes,
 * and remaining "My Money" salary-plan runway.
 *
 * @param transactions - Full list of user income and expense transactions.
 * @param salaryPlan - Optional configured salary distribution template used for discretionary allowance fallback.
 * @param activeCycle - Optional active salary cycle checklist containing allocated amounts.
 * @param now - Reference date for the current month calculation (defaults to `new Date()`).
 * @returns Comprehensive financial forecast and risk-level assessment.
 */
export function computeFinanceForecast(
  transactions: Transaction[],
  salaryPlan?: SalaryPlan | null,
  activeCycle?: SalaryCycle | null,
  now: Date = new Date()
): FinanceForecastInsights {
  const year = now.getFullYear();
  const month = now.getMonth();
  // Day 0 of next month returns the exact total number of days in the current month
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysElapsedInMonth = Math.max(1, now.getDate());
  const daysRemainingInMonth = Math.max(0, daysInMonth - now.getDate());
  const currentMonthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;

  const monthlyTx = transactions.filter(
    /**
     * Retains only transactions belonging to the current `YYYY-MM` calendar month.
     * @param t - Transaction record.
     * @returns True if the transaction date prefix matches `currentMonthPrefix`.
     */
    (t) => t.date?.slice(0, 7) === currentMonthPrefix
  );
  let monthlyIncome = 0;
  let monthlyExpenses = 0;

  const categoryTotals = new Map<string, number>();
  let weekdaySpend = 0;
  let weekdayCount = 0;
  let weekendSpend = 0;
  let weekendCount = 0;

  for (const t of monthlyTx) {
    const amt = Math.abs(Number(t.amount) || 0);
    if (t.type === 'income') {
      monthlyIncome += amt;
    } else if (t.type === 'expense') {
      monthlyExpenses += amt;
      const cat = t.category || 'Other';
      categoryTotals.set(cat, (categoryTotals.get(cat) || 0) + amt);

      const dt = parseLocalDate((t.date || toLocalDateStr(now)).slice(0, 10));
      const dow = dt.getDay();
      // Egypt/MENA weekend convention: Friday (5) and Saturday (6)
      if (dow === 5 || dow === 6) {
        weekendSpend += amt;
        weekendCount++;
      } else {
        weekdaySpend += amt;
        weekdayCount++;
      }
    }
  }

  const dailyBurnRate = Number((monthlyExpenses / daysElapsedInMonth).toFixed(2));
  const projectedMonthExpenses = Number(
    (monthlyExpenses + dailyBurnRate * daysRemainingInMonth).toFixed(2)
  );
  const projectedMonthNet = Number((monthlyIncome - projectedMonthExpenses).toFixed(2));

  const remainingBudget = Math.max(0, monthlyIncome - monthlyExpenses);
  const safeDailySpend =
    daysRemainingInMonth > 0
      ? Number((remainingBudget / daysRemainingInMonth).toFixed(2))
      : remainingBudget;

  let topCategory: FinanceForecastInsights['topCategory'] = null;
  if (categoryTotals.size > 0 && monthlyExpenses > 0) {
    const [topName, topAmt] = Array.from(categoryTotals.entries()).sort(
      /**
       * Orders expense categories from highest total spend to lowest.
       * @param a - First `[category, total]` entry.
       * @param b - Second `[category, total]` entry.
       * @returns Positive if `b` spent more than `a`.
       */
      (a, b) => b[1] - a[1]
    )[0];
    topCategory = {
      name: topName,
      amount: Number(topAmt.toFixed(2)),
      sharePct: Math.round((topAmt / monthlyExpenses) * 100),
    };
  }

  let weekendSpikePct: number | null = null;
  if (weekdayCount >= 2 && weekendCount >= 1) {
    const avgWeekday = weekdaySpend / weekdayCount;
    const avgWeekend = weekendSpend / weekendCount;
    if (avgWeekday > 0) {
      weekendSpikePct = Math.round(((avgWeekend - avgWeekday) / avgWeekday) * 100);
    }
  }

  let myMoneyRemaining: number | null = null;
  let myMoneyDaysLeft: number | null = null;
  if (activeCycle || salaryPlan) {
    // Prefer the active cycle's explicit "My Money" allocation; otherwise compute from salaryPlan percentage (defaulting to 20%)
    const myMoneyTarget =
      activeCycle?.checklist?.find(
        /**
         * Finds the "My Money" discretionary bucket in the active salary cycle checklist.
         * @param c - Salary cycle checklist item.
         * @returns True if the item ID or name represents "My Money".
         */
        (c) => c.id === 'my_money' || c.name?.toLowerCase().includes('my money')
      )?.allocated_amount ??
      (salaryPlan
        ? (Number(salaryPlan.salary_amount) *
            (salaryPlan.allocations.find(
              /**
               * Finds the "My Money" allocation percentage in the base salary plan template.
               * @param a - Salary allocation rule.
               * @returns True if the allocation ID or name represents "My Money".
               */
              (a) => a.id === 'my_money' || a.name?.toLowerCase().includes('my money')
            )?.percentage ?? 20)) /
          100
        : null);

    if (myMoneyTarget !== null && myMoneyTarget > 0) {
      myMoneyRemaining = Number(Math.max(0, myMoneyTarget - monthlyExpenses).toFixed(2));
      if (dailyBurnRate > 0) {
        myMoneyDaysLeft = Math.round(myMoneyRemaining / dailyBurnRate);
      }
    }
  }

  let riskLevel: FinanceForecastInsights['riskLevel'] = 'healthy';
  let cfoHeadline = 'Spending is well balanced against your monthly income.';
  if (monthlyExpenses > 0 && monthlyIncome > 0 && projectedMonthExpenses > monthlyIncome) {
    riskLevel = 'alert';
    cfoHeadline = `At ${dailyBurnRate.toFixed(0)}/day burn rate, projected month spend (${projectedMonthExpenses.toFixed(
      0
    )}) exceeds income (${monthlyIncome.toFixed(0)}).`;
  } else if (myMoneyDaysLeft !== null && myMoneyDaysLeft < daysRemainingInMonth && dailyBurnRate > 0) {
    riskLevel = 'caution';
    cfoHeadline = `Your My Money allowance lasts ~${myMoneyDaysLeft} more days at current burn (${dailyBurnRate.toFixed(
      0
    )}/day).`;
  } else if (monthlyIncome > 0 && daysRemainingInMonth > 0) {
    cfoHeadline = `Safe discretionary pace: ~${safeDailySpend.toFixed(0)}/day for the remaining ${daysRemainingInMonth} days.`;
  }

  return {
    daysElapsedInMonth,
    daysRemainingInMonth,
    monthlyIncome,
    monthlyExpenses,
    dailyBurnRate,
    projectedMonthExpenses,
    projectedMonthNet,
    safeDailySpend,
    topCategory,
    weekendSpikePct,
    myMoneyRemaining,
    myMoneyDaysLeft,
    cfoHeadline,
    riskLevel,
  };
}

// ---------------------------------------------------------------------------
// 3. Cross-Domain Life Correlation Engine (Habits × Focus × Spending)
// ---------------------------------------------------------------------------

export interface LifeCorrelationInsights {
  habitDaysCompletionPct: number | null;
  nonHabitDaysCompletionPct: number | null;
  habitProductivityLiftPct: number | null;
  bestStudyWindow: { label: string; completedCount: number } | null;
  heavyStudyDaySpendAvg: number | null;
  lightStudyDaySpendAvg: number | null;
  bullets: string[];
}

/**
 * Discovers cross-domain behavioral patterns linking habit consistency, study focus windows,
 * and daily spending behavior.
 *
 * @param tasks - User tasks used as a fallback overall completion metric when habit-day samples are sparse.
 * @param scheduleItems - Planned and completed daily study blocks.
 * @param habitLogs - Logged habit completions used to distinguish habit days from non-habit days.
 * @param transactions - Financial transactions used to compare spending on heavy vs. light study days.
 * @returns Computed correlation metrics and human-readable summary bullet points.
 */
export function computeLifeCorrelations(
  tasks: Task[],
  scheduleItems: DailyScheduleItem[],
  habitLogs: HabitLog[],
  transactions: Transaction[]
): LifeCorrelationInsights {
  const habitDates = new Set(
    habitLogs.map(
      /**
       * Extracts the `YYYY-MM-DD` date portion from a habit log completion timestamp.
       * @param l - Habit log entry.
       * @returns Date string in `YYYY-MM-DD` format.
       */
      (l) => l.completed_at.slice(0, 10)
    )
  );

  // Correlate daily_schedule_items completion rate on habit vs non-habit days
  const habitDaySessions: DailyScheduleItem[] = [];
  const nonHabitDaySessions: DailyScheduleItem[] = [];

  const windowCounts: Record<string, number> = {
    'Morning (06:00–12:00)': 0,
    'Afternoon (12:00–17:00)': 0,
    'Evening (17:00–22:00)': 0,
    'Late Night (22:00–05:00)': 0,
  };

  const studyMinutesByDate = new Map<string, number>();

  for (const s of scheduleItems) {
    if (s.session_type !== 'task') continue;
    if (habitDates.has(s.date)) habitDaySessions.push(s);
    else nonHabitDaySessions.push(s);

    if (s.is_completed) {
      const hour = Number((s.start_time || '12:00').split(':')[0]);
      if (hour >= 6 && hour < 12) windowCounts['Morning (06:00–12:00)']++;
      else if (hour >= 12 && hour < 17) windowCounts['Afternoon (12:00–17:00)']++;
      else if (hour >= 17 && hour < 22) windowCounts['Evening (17:00–22:00)']++;
      else windowCounts['Late Night (22:00–05:00)']++;

      const mins = s.actual_duration_minutes > 0 ? s.actual_duration_minutes : s.duration_minutes;
      studyMinutesByDate.set(s.date, (studyMinutesByDate.get(s.date) || 0) + mins);
    }
  }

  /**
   * Computes the integer completion percentage for a group of schedule sessions,
   * requiring at least 2 sessions to avoid noisy 0%/100% single-sample readings.
   *
   * @param arr - Array of daily schedule sessions.
   * @returns Completion percentage `[0..100]`, or `null` if fewer than 2 sessions exist.
   */
  const pctDone = (arr: DailyScheduleItem[]) =>
    arr.length >= 2
      ? Math.round(
          (arr.filter(
            /**
             * Checks whether a schedule session was marked completed.
             * @param x - Schedule item.
             * @returns True if `is_completed` is truthy.
             */
            (x) => x.is_completed
          ).length /
            arr.length) *
            100
        )
      : null;

  const habitDaysCompletionPct = pctDone(habitDaySessions);
  const nonHabitDaysCompletionPct = pctDone(nonHabitDaySessions);
  const habitProductivityLiftPct =
    habitDaysCompletionPct !== null && nonHabitDaysCompletionPct !== null
      ? habitDaysCompletionPct - nonHabitDaysCompletionPct
      : null;

  const topWindowEntry = Object.entries(windowCounts).sort(
    /**
     * Sorts time-of-day focus buckets from highest completed session count to lowest.
     * @param a - First `[windowLabel, count]` pair.
     * @param b - Second `[windowLabel, count]` pair.
     * @returns Positive if `b` has more completed blocks than `a`.
     */
    (a, b) => b[1] - a[1]
  )[0];
  const bestStudyWindow =
    topWindowEntry && topWindowEntry[1] > 0
      ? { label: topWindowEntry[0], completedCount: topWindowEntry[1] }
      : null;

  // Spending on heavy study days (>= 120 mins) vs light days (< 120 mins)
  const expenseByDate = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== 'expense') continue;
    const d = (t.date || '').slice(0, 10);
    if (!d) continue;
    expenseByDate.set(d, (expenseByDate.get(d) || 0) + Math.abs(Number(t.amount) || 0));
  }

  const heavySpends: number[] = [];
  const lightSpends: number[] = [];
  for (const [d, spend] of Array.from(expenseByDate.entries())) {
    const mins = studyMinutesByDate.get(d) || 0;
    if (mins >= 120) heavySpends.push(spend);
    else lightSpends.push(spend);
  }

  /**
   * Calculates the arithmetic mean of a numeric array rounded to 2 decimal places.
   *
   * @param arr - Array of numeric values.
   * @returns Rounded average, or `null` when the array is empty.
   */
  const avg = (arr: number[]) =>
    arr.length > 0
      ? Number(
          (
            arr.reduce(
              /**
               * Accumulates the sum of numeric values in the array.
               * @param a - Running sum.
               * @param b - Next numeric value.
               * @returns Updated sum.
               */
              (a, b) => a + b,
              0
            ) / arr.length
          ).toFixed(2)
        )
      : null;

  const heavyStudyDaySpendAvg = avg(heavySpends);
  const lightStudyDaySpendAvg = avg(lightSpends);

  const bullets: string[] = [];
  if (habitProductivityLiftPct !== null) {
    bullets.push(
      habitProductivityLiftPct >= 0
        ? `On days with a logged habit, planned session completion reaches ${habitDaysCompletionPct}% (${
            habitProductivityLiftPct > 0 ? `+${habitProductivityLiftPct}% higher` : 'matching baseline'
          } vs ${nonHabitDaysCompletionPct}%).`
        : `Session completion on habit days is ${habitDaysCompletionPct}% vs ${nonHabitDaysCompletionPct}% on other days.`
    );
  } else if (tasks.length > 0) {
    const doneTasks = tasks.filter(
      /**
       * Counts tasks whose status is `'done'`.
       * @param t - Task record.
       * @returns True if completed.
       */
      (t) => t.status === 'done'
    ).length;
    bullets.push(`Overall task completion stands at ${Math.round((doneTasks / tasks.length) * 100)}% (${doneTasks}/${tasks.length}).`);
  }

  if (bestStudyWindow) {
    bullets.push(
      `Peak focus window: ${bestStudyWindow.label} with ${bestStudyWindow.completedCount} completed deep blocks.`
    );
  }

  if (heavyStudyDaySpendAvg !== null && lightStudyDaySpendAvg !== null) {
    bullets.push(
      `Heavy study days (>=2h) average ${heavyStudyDaySpendAvg.toFixed(0)} in expenses vs ${lightStudyDaySpendAvg.toFixed(
        0
      )} on lighter days.`
    );
  }

  return {
    habitDaysCompletionPct,
    nonHabitDaysCompletionPct,
    habitProductivityLiftPct,
    bestStudyWindow,
    heavyStudyDaySpendAvg,
    lightStudyDaySpendAvg,
    bullets,
  };
}
