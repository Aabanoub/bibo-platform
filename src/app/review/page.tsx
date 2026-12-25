'use client';

import { useState, useEffect, useCallback, Fragment } from 'react';
import { createClient } from '@/lib/supabase';
import { getLocalDayOffsetStr } from '@/lib/date-utils';
import {
  computeLifeCorrelations,
  computeDurationCalibration,
  type LifeCorrelationInsights,
  type DurationCalibrationSummary,
} from '@/lib/ai-intelligence';
import {
  parseReviewMarkdown,
  tokenizeInlineMarkdown,
} from '@/lib/review-markdown';
import {
  getWeeklyReviewWindow,
  filterAndComputeWeeklyStats,
  type WeeklyStatsSummary,
} from '@/lib/review-stats';
import {
  buildSpendFocusMatrix,
  type SpendFocusCorrelationMatrix,
} from '@/lib/spend-focus-correlation';
import SpendFocusHeatmapCard from '@/components/SpendFocusHeatmapCard';
import LifeWallCard from '@/components/LifeWallCard';
import CollapsibleSection from '@/components/ui/CollapsibleSection';
import {
  Sparkles,
  CheckCircle2,
  Wallet,
  Activity,
  StickyNote,
  Award,
  RefreshCw,
  Download,
  ListTodo,
  Receipt,
} from 'lucide-react';

// ---------------------------------------------------------------------------
// Rich Markdown Renderer (Bold, Italic, Code, Tables, Lists, HR, Arabic dir="auto")
// ---------------------------------------------------------------------------

/**
 * Converts a line of inline markdown text into styled React nodes (bold, italic,
 * inline code, and plain text fragments).
 *
 * @param text - Raw inline markdown string.
 * @returns An array of React elements representing each inline token.
 */
function renderInlineNodes(text: string): React.ReactNode {
  const tokens = tokenizeInlineMarkdown(text);
  return tokens.map((token, idx) => {
    if (token.type === 'bold') {
      return (
        <strong key={idx} className="font-semibold text-white">
          {token.value}
        </strong>
      );
    }
    if (token.type === 'italic') {
      return (
        <em key={idx} className="italic text-zinc-200">
          {token.value}
        </em>
      );
    }
    if (token.type === 'code') {
      return (
        <code
          key={idx}
          className="rounded bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[11px] text-indigo-300 border border-zinc-700/80"
        >
          {token.value}
        </code>
      );
    }
    return <Fragment key={idx}>{token.value}</Fragment>;
  });
}

/**
 * Parses a full markdown document (headings, tables, bullet/ordered lists,
 * horizontal rules, and paragraphs) and renders it with responsive Tailwind styles
 * and automatic RTL/LTR direction support.
 *
 * @param text - Full markdown string returned by the AI coach.
 * @returns A React element tree rendering all parsed markdown blocks.
 */
function renderMarkdownWithTables(text: string) {
  const blocks = parseReviewMarkdown(text);

  return (
    <div className="space-y-3">
      {blocks.map((block, idx) => {
        if (block.type === 'hr') {
          return <hr key={idx} className="border-zinc-800 my-4" />;
        }

        if (block.type === 'heading') {
          if (block.level <= 2) {
            return (
              <h2
                key={idx}
                dir="auto"
                className="mt-5 mb-2 text-base font-bold text-white border-b border-zinc-800 pb-1.5"
              >
                {renderInlineNodes(block.text)}
              </h2>
            );
          }
          return (
            <h3
              key={idx}
              dir="auto"
              className="mt-4 mb-1.5 text-sm font-bold text-indigo-300"
            >
              {renderInlineNodes(block.text)}
            </h3>
          );
        }

        if (block.type === 'table') {
          return (
            <div
              key={idx}
              className="my-3 overflow-x-auto rounded-xl border border-zinc-700/80 bg-zinc-950/80 shadow-md"
            >
              <table className="w-full text-left text-xs text-zinc-200">
                <thead className="bg-zinc-800/90 text-zinc-300 uppercase text-[10px] font-semibold border-b border-zinc-700">
                  <tr>
                    {block.headers.map((h, hIdx) => (
                      <th key={hIdx} dir="auto" className="px-3.5 py-2.5 font-bold tracking-wider">
                        {renderInlineNodes(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {block.rows.map((cells, rIdx) => (
                    <tr key={rIdx} className="hover:bg-zinc-800/40 transition">
                      {block.headers.map((_, cIdx) => (
                        <td key={cIdx} dir="auto" className="px-3.5 py-2.5 text-zinc-300 align-top">
                          {renderInlineNodes(cells[cIdx] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        if (block.type === 'bullet') {
          return (
            <div key={idx} dir="auto" className="flex items-start gap-2 pl-2 text-xs sm:text-sm text-zinc-300">
              <span className="text-indigo-400 mt-1 text-[10px]">●</span>
              <span className="leading-relaxed">{renderInlineNodes(block.text)}</span>
            </div>
          );
        }

        if (block.type === 'ordered') {
          return (
            <div key={idx} dir="auto" className="flex items-start gap-2 pl-1 text-xs sm:text-sm text-zinc-200">
              <span className="font-mono font-bold text-indigo-400 shrink-0">{block.index}.</span>
              <span className="leading-relaxed">{renderInlineNodes(block.text)}</span>
            </div>
          );
        }

        return (
          <p key={idx} dir="auto" className="my-1.5 text-xs sm:text-sm text-zinc-200 leading-relaxed">
            {renderInlineNodes(block.text)}
          </p>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

/**
 * WeeklyReviewPage
 *
 * Displays the user's 7-day Sunday Life Review across finances, tasks, habits,
 * and notes, along with 30-day AI cross-domain correlations, on-demand AI
 * Executive Coach synthesis (cached per week in localStorage), and lazy-loaded
 * PDF report export.
 */
export default function WeeklyReviewPage() {
  const supabase = createClient();

  // -------------------------------------------------------------------------
  // Component State
  // -------------------------------------------------------------------------
  const [loading, setLoading] = useState(true);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [aiReview, setAiReview] = useState<string | null>(null);
  const [userName, setUserName] = useState('Evolve User');
  const [userId, setUserId] = useState<string | null>(null);
  const [dateRange, setDateRange] = useState<{ start: string; end: string }>(() => {
    const w = getWeeklyReviewWindow();
    return { start: w.startDateStr, end: w.endDateStr };
  });

  const [weeklyTransactions, setWeeklyTransactions] = useState<any[]>([]);
  const [weeklyTasks, setWeeklyTasks] = useState<any[]>([]);
  const [stats, setStats] = useState<WeeklyStatsSummary>({
    income: 0,
    expense: 0,
    netSavings: 0,
    savingsRate: 0,
    completedTasks: 0,
    totalTasks: 0,
    taskCompletionRate: 0,
    habitLogsCount: 0,
    activeHabitsCount: 0,
    notesCreated: 0,
  });
  const [correlations, setCorrelations] = useState<LifeCorrelationInsights | null>(null);
  const [calibration, setCalibration] = useState<DurationCalibrationSummary | null>(null);
  const [spendFocusMatrix, setSpendFocusMatrix] = useState<SpendFocusCorrelationMatrix | null>(null);

  // -------------------------------------------------------------------------
  // Data Fetching & Weekly Analytics
  // -------------------------------------------------------------------------

  /**
   * Fetches the user's last 30 days of tasks, habits, habit logs, schedule
   * items, transactions, and this week's notes in parallel, restores any cached
   * AI review for the current week window, and computes summary stats plus
   * cross-domain life correlations.
   */
  const loadWeeklyData = useCallback(async () => {
    try {
      setLoading(true);
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      setUserId(user.id);
      setUserName(
        user.user_metadata?.full_name ||
          user.user_metadata?.name ||
          user.email?.split('@')[0] ||
          'Evolve User'
      );

      const windowInfo = getWeeklyReviewWindow(new Date());
      setDateRange({ start: windowInfo.startDateStr, end: windowInfo.endDateStr });

      // Restore cached AI review for this user & week window if present
      if (typeof window !== 'undefined') {
        try {
          const cached = localStorage.getItem(
            `evolve_weekly_review_${user.id}_${windowInfo.startDateStr}_${windowInfo.endDateStr}`
          );
          if (cached) setAiReview(cached);
        } catch {
          // ignore storage access issues
        }
      }

      const thirtyDaysAgoDate = getLocalDayOffsetStr(-30);

      const [
        { data: allTasks },
        { data: habits },
        { data: allHabitLogs },
        { data: scheduleRows },
        { data: monthTx },
        { data: notes },
      ] = await Promise.all([
        supabase
          .from('tasks')
          .select('id, title, priority, status, due_date, completed_at, created_at, updated_at')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        supabase.from('habits').select('id, name, frequency').eq('user_id', user.id),
        supabase
          .from('habit_logs')
          .select('id, habit_id, completed_at')
          .eq('user_id', user.id)
          .gte('completed_at', thirtyDaysAgoDate),
        supabase
          .from('daily_schedule_items')
          .select('id, date, start_time, end_time, duration_minutes, actual_duration_minutes, session_type, difficulty, is_completed')
          .eq('user_id', user.id)
          .gte('date', thirtyDaysAgoDate),
        supabase
          .from('transactions')
          .select('id, amount, type, category, description, date')
          .eq('user_id', user.id)
          .gte('date', thirtyDaysAgoDate)
          .order('date', { ascending: false }),
        supabase
          .from('notes')
          .select('id, created_at')
          .eq('user_id', user.id)
          .gte('created_at', windowInfo.weekStartIso),
      ]);

      const computed = filterAndComputeWeeklyStats({
        window: windowInfo,
        transactions: monthTx || [],
        tasks: allTasks || [],
        habits: habits || [],
        habitLogs: allHabitLogs || [],
        notes: notes || [],
      });

      setWeeklyTransactions(computed.weeklyTransactions);
      setWeeklyTasks(computed.weeklyTasks);
      setStats(computed.stats);

      setCorrelations(
        computeLifeCorrelations(
          (allTasks || []) as any,
          (scheduleRows || []) as any,
          (allHabitLogs || []) as any,
          (monthTx || []) as any
        )
      );
      setCalibration(computeDurationCalibration((scheduleRows || []) as any));
      setSpendFocusMatrix(
        buildSpendFocusMatrix({
          scheduleItems: (scheduleRows || []) as any,
          habitLogs: (allHabitLogs || []) as any,
          transactions: (monthTx || []) as any,
          tasks: (allTasks || []) as any,
        })
      );
    } catch (err) {
      console.error('Failed to load weekly review data:', err);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    loadWeeklyData();
  }, [loadWeeklyData]);

  // -------------------------------------------------------------------------
  // AI Synthesis & PDF Report Export
  // -------------------------------------------------------------------------

  /**
   * Sends the computed 7-day metrics and 30-day correlation insights to `/api/ai`
   * using the `accountability-coach` persona to generate a structured markdown
   * weekly review, then caches the result in `localStorage`.
   */
  const generateAiSynthesis = async () => {
    setGeneratingAi(true);
    try {
      const prompt = `
Generate an executive, professional Sunday Life OS Review for ${userName} covering the 7-day period ${dateRange.start} to ${dateRange.end} using these exact weekly metrics:
- Total Income (this week): $${stats.income.toFixed(2)}
- Total Expenses (this week): $${stats.expense.toFixed(2)}
- Net Cash Flow / Savings: $${stats.netSavings.toFixed(2)} (${stats.savingsRate}% savings rate)
- Weekly Tasks (${dateRange.start} to ${dateRange.end}): ${stats.completedTasks} completed out of ${stats.totalTasks} weekly tasks (${stats.taskCompletionRate}% completion rate — note: use these weekly counts for the weekly review, not all-time totals)
- Habits: ${stats.habitLogsCount} habit check-ins completed across ${stats.activeHabitsCount} active habits
- Notes: ${stats.notesCreated} new notes captured this week
${
  correlations && correlations.bullets.length > 0
    ? `\nCROSS-DOMAIN LIFE PATTERNS (Last 30 days):\n${correlations.bullets.map((b) => `- ${b}`).join('\n')}`
    : ''
}
${calibration && calibration.totalSamples >= 2 ? `- Study Pace Calibration: ${calibration.headline}` : ''}

IMPORTANT: Format your review cleanly using standard Markdown headings and tables:
## 1. Weekly Wins & Key Accomplishments
## 2. Financial & Productivity Health
| Performance Metric | Recorded Value | Status | Assessment |
## 3. Strategic Priorities For Next Week
| Priority Area | Concrete Action Item | Target Impact |
## 4. Executive Diagnosis & Coaching Advice
(Bullet points with clear, direct, actionable coaching)
## 5. Productivity Rating
Score out of 10 with brief justification based specifically on this 7-day window.
`;

      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: prompt }],
          persona: 'accountability-coach',
        }),
      });

      if (!res.ok) throw new Error('AI failed to generate review');
      const data = await res.json();
      setAiReview(data.reply);

      if (typeof window !== 'undefined' && userId) {
        try {
          localStorage.setItem(
            `evolve_weekly_review_${userId}_${dateRange.start}_${dateRange.end}`,
            data.reply
          );
        } catch {
          // ignore
        }
      }
    } catch (err: any) {
      console.error('AI review generation error:', err);
      alert(err.message || 'Could not generate AI review');
    } finally {
      setGeneratingAi(false);
    }
  };

  /**
   * Lazily imports `@/lib/pdf-report` after yielding one animation frame and
   * downloads an executive weekly summary PDF including transactions, tasks,
   * correlations, calibration, and any generated AI synthesis.
   */
  const handleDownloadPdf = async () => {
    if (exportingPdf) return;
    setPdfError(null);
    setExportingPdf(true);
    try {
      // Yield a paint frame before lazy-loading jspdf and rendering the report
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const { generateWeeklyReportPdf } = await import('@/lib/pdf-report');
      await generateWeeklyReportPdf({
        userName,
        startDate: dateRange.start,
        endDate: dateRange.end,
        stats,
        transactions: weeklyTransactions.map((t) => ({
          date: t.date,
          description: t.description || t.category || 'Transaction',
          category: t.category || 'Other',
          type: t.type,
          amount: Number(t.amount),
        })),
        tasks: weeklyTasks.map((t) => ({
          title: t.title,
          priority: t.priority || 'medium',
          status: t.status || 'todo',
          dueDate: t.due_date || null,
        })),
        correlations: correlations?.bullets || [],
        calibration: calibration
          ? {
              headline: calibration.headline,
              overallBiasRatio: calibration.overallBiasRatio,
              totalSamples: calibration.totalSamples,
            }
          : null,
        aiSynthesis: aiReview || undefined,
      });
    } catch (err: any) {
      console.error('Failed to export weekly report PDF:', err);
      setPdfError(err?.message || 'Could not generate PDF report. Please try again.');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="text-zinc-100 space-y-6 w-full max-w-6xl mx-auto pb-4">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-md shadow-indigo-500/20">
            <Award size={18} />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight truncate">Sunday Life Review</h1>
            <p className="text-[11px] sm:text-xs text-zinc-400">
              {dateRange.start} to {dateRange.end} • Habits, Tasks & Financial Synthesis
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Download PDF Button */}
          <button
            onClick={handleDownloadPdf}
            disabled={exportingPdf || loading}
            className="flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold text-zinc-200 hover:border-zinc-600 hover:bg-zinc-800 hover:text-white transition shadow-sm active:scale-95 disabled:opacity-50"
            title="Download executive weekly review as PDF"
          >
            {exportingPdf ? (
              <RefreshCw size={14} className="animate-spin text-blue-400" />
            ) : (
              <Download size={14} className="text-blue-400" />
            )}
            <span>{exportingPdf ? 'Exporting...' : 'PDF Report'}</span>
          </button>

          {/* AI Generator Button */}
          <button
            onClick={generateAiSynthesis}
            disabled={generatingAi || loading}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-3.5 py-1.5 sm:px-4 sm:py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 active:scale-95"
          >
            {generatingAi ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Sparkles size={14} />
            )}
            <span>{generatingAi ? 'Analyzing...' : 'Generate AI Review'}</span>
          </button>
        </div>
      </header>

      {pdfError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {pdfError}
        </div>
      )}

      {/* Main Content */}
      <div className="space-y-6">
        {/* Top 4 Metric Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* Net Savings */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Weekly Net Cash</span>
              <Wallet size={16} className="text-emerald-400" />
            </div>
            <p
              className={`text-2xl font-bold tracking-tight ${
                stats.netSavings >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {stats.netSavings < 0 ? '-' : ''}${Math.abs(stats.netSavings).toFixed(2)}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Income: ${stats.income.toFixed(2)} | Expense: ${stats.expense.toFixed(2)}
            </p>
          </div>

          {/* Task Completion */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Task Completion</span>
              <CheckCircle2 size={16} className="text-blue-400" />
            </div>
            <p className="text-2xl font-bold tracking-tight text-white">
              {stats.totalTasks > 0 ? `${stats.taskCompletionRate}%` : '—'}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {stats.totalTasks > 0
                ? `${stats.completedTasks} completed of ${stats.totalTasks} tasks`
                : 'No tasks active in past 7 days'}
            </p>
          </div>

          {/* Habit Consistency */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Habit Consistency</span>
              <Activity size={16} className="text-purple-400" />
            </div>
            <p className="text-2xl font-bold tracking-tight text-white">
              {stats.habitLogsCount} {stats.habitLogsCount === 1 ? 'check-in' : 'check-ins'}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Across {stats.activeHabitsCount} active daily {stats.activeHabitsCount === 1 ? 'habit' : 'habits'}
            </p>
          </div>

          {/* Notes & Knowledge */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Knowledge Captured</span>
              <StickyNote size={16} className="text-amber-400" />
            </div>
            <p className="text-2xl font-bold tracking-tight text-white">
              {stats.notesCreated} {stats.notesCreated === 1 ? 'note' : 'notes'}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Insights and thoughts saved this week
            </p>
          </div>
        </div>

        {/* Deep Analytics Drawer (Heatmaps, 365-Day Life Wall & Cross-Domain AI Correlations) */}
        <CollapsibleSection
          storageKey="review_deep_analytics"
          title="30-Day Heatmaps, 365-Day Life Wall & Correlations"
          summary={
            correlations?.bullets?.[0] ||
            'Spend & focus correlation grid, yearly visual activity wall & study pace calibration'
          }
          icon={<Sparkles size={16} />}
          accent="purple"
        >
          <div className="space-y-6">
            {/* 30-Day Spend & Focus Correlation Heatmap */}
            <SpendFocusHeatmapCard matrix={spendFocusMatrix} />

            {/* 365-Day Visual Study & Life Wall + Shareable Snapshot Card */}
            <LifeWallCard userName={userName} />

            {/* Cross-Domain Life Correlations */}
            {correlations && correlations.bullets.length > 0 && (
              <div className="rounded-2xl border border-purple-500/30 bg-gradient-to-br from-purple-950/25 via-zinc-900 to-zinc-900 p-4 sm:p-5 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="text-xs sm:text-sm font-bold text-purple-300 flex items-center gap-2 uppercase tracking-wider">
                    <Sparkles size={15} className="text-purple-400" />
                    <span>Cross-Domain Life Correlations (30-Day AI Intelligence)</span>
                  </h3>
                  {calibration && calibration.totalSamples >= 2 && (
                    <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-300">
                      Study Pace: {calibration.overallBiasRatio}x
                    </span>
                  )}
                </div>
                <ul className="space-y-1.5 text-xs sm:text-sm text-zinc-200">
                  {correlations.bullets.map((b, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-purple-400 mt-0.5">•</span>
                      <span>{b}</span>
                    </li>
                  ))}
                  {calibration && calibration.totalSamples >= 2 && (
                    <li className="flex items-start gap-2">
                      <span className="text-indigo-400 mt-0.5">•</span>
                      <span>{calibration.headline}</span>
                    </li>
                  )}
                </ul>
              </div>
            )}
          </div>
        </CollapsibleSection>

        {/* AI Review Output with Rich Markdown + Tables */}
        {aiReview && (
          <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-indigo-950/30 via-zinc-900 to-purple-950/20 p-4 sm:p-6 shadow-xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2 text-indigo-400 font-semibold text-sm">
                <Sparkles size={18} />
                <span>AI Executive Coach Synthesis</span>
              </div>
              <button
                onClick={handleDownloadPdf}
                disabled={exportingPdf}
                className="flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-indigo-500/40 bg-indigo-600/20 px-3 py-1.5 text-xs font-medium text-indigo-300 hover:bg-indigo-600/30 transition disabled:opacity-50"
              >
                <Download size={14} />
                <span>{exportingPdf ? 'Exporting PDF...' : 'Export Synthesis to PDF'}</span>
              </button>
            </div>

            <div className="max-w-none text-sm leading-relaxed text-zinc-200">
              {renderMarkdownWithTables(aiReview)}
            </div>
          </div>
        )}

        {/* Weekly Ledger & Health Summaries */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Financial Health Summary */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Wallet size={16} className="text-emerald-400" />
                <span>Financial Health Breakdown</span>
              </span>
              <span className="text-[11px] font-normal text-zinc-400">
                {weeklyTransactions.length} {weeklyTransactions.length === 1 ? 'record' : 'records'}
              </span>
            </h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between items-center py-2 border-b border-zinc-800">
                <span className="text-zinc-400">Total Money In (Income)</span>
                <span className="font-semibold text-emerald-400">+${stats.income.toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-zinc-800">
                <span className="text-zinc-400">Total Money Out (Expenses)</span>
                <span className="font-semibold text-rose-400">-${stats.expense.toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-zinc-800">
                <span className="text-zinc-400">Savings Rate</span>
                <span className="font-semibold text-white">{stats.savingsRate}%</span>
              </div>
            </div>

            {weeklyTransactions.length > 0 && (
              <div className="pt-1">
                <p className="text-[11px] font-medium text-zinc-400 mb-2 flex items-center gap-1.5">
                  <Receipt size={12} className="text-zinc-500" />
                  <span>Recent Weekly Activity</span>
                </p>
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {weeklyTransactions.slice(0, 6).map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950/60 px-2.5 py-1.5 text-xs border border-zinc-800/70"
                    >
                      <div className="min-w-0">
                        <p dir="auto" className="text-zinc-200 truncate font-medium">
                          {t.description || t.category || 'Transaction'}
                        </p>
                        <p className="text-[10px] text-zinc-500">
                          {t.date} • {t.category || 'Other'}
                        </p>
                      </div>
                      <span
                        className={`font-semibold whitespace-nowrap ${
                          t.type === 'income' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {t.type === 'income' ? '+' : '-'}${Math.abs(Number(t.amount)).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Productivity Health Summary */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Activity size={16} className="text-blue-400" />
                <span>Execution & Consistency</span>
              </span>
              <span className="text-[11px] font-normal text-zinc-400">
                {weeklyTasks.length} {weeklyTasks.length === 1 ? 'task' : 'tasks'}
              </span>
            </h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between items-center py-2 border-b border-zinc-800">
                <span className="text-zinc-400">Task Execution Rate</span>
                <span className="font-semibold text-blue-400">
                  {stats.totalTasks > 0 ? `${stats.taskCompletionRate}%` : '—'}
                </span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-zinc-800">
                <span className="text-zinc-400">Total Habit Logs</span>
                <span className="font-semibold text-purple-400">
                  {stats.habitLogsCount} {stats.habitLogsCount === 1 ? 'session' : 'sessions'}
                </span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-zinc-800">
                <span className="text-zinc-400">Notes Documented</span>
                <span className="font-semibold text-amber-400">
                  {stats.notesCreated} {stats.notesCreated === 1 ? 'entry' : 'entries'}
                </span>
              </div>
            </div>

            {weeklyTasks.length > 0 && (
              <div className="pt-1">
                <p className="text-[11px] font-medium text-zinc-400 mb-2 flex items-center gap-1.5">
                  <ListTodo size={12} className="text-zinc-500" />
                  <span>Weekly Task Snapshot</span>
                </p>
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {weeklyTasks.slice(0, 6).map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950/60 px-2.5 py-1.5 text-xs border border-zinc-800/70"
                    >
                      <span dir="auto" className="text-zinc-200 truncate font-medium">
                        {t.title}
                      </span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          t.status === 'done'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : t.status === 'in_progress'
                            ? 'bg-blue-500/15 text-blue-400'
                            : 'bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        {t.status === 'done' ? 'Done' : t.status === 'in_progress' ? 'Active' : 'Todo'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
