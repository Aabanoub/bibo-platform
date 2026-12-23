'use client';

import { useMemo, useState } from 'react';
import { Activity, Flame, ShieldAlert, Sparkles, Timer, Wallet } from 'lucide-react';
import type {
  DailyCorrelationCell,
  SpendFocusCorrelationMatrix,
  SpendFocusQuadrant,
} from '@/lib/spend-focus-correlation';

type FilterMode = 'all' | 'golden' | 'impulse';

const QUADRANT_STYLES: Record<
  SpendFocusQuadrant,
  { bg: string; border: string; label: string }
> = {
  high_focus_low_spend: {
    bg: 'bg-emerald-500/25 hover:bg-emerald-500/35',
    border: 'border-emerald-400/60',
    label: 'Golden Day (High Focus + Controlled Spend)',
  },
  high_focus_high_spend: {
    bg: 'bg-indigo-500/25 hover:bg-indigo-500/35',
    border: 'border-indigo-400/60',
    label: 'Focused + High Spend',
  },
  low_focus_high_spend: {
    bg: 'bg-rose-500/25 hover:bg-rose-500/35',
    border: 'border-rose-400/60',
    label: 'Impulse Watch (Low Focus + High Spend)',
  },
  low_focus_low_spend: {
    bg: 'bg-zinc-800/80 hover:bg-zinc-700/80',
    border: 'border-zinc-700',
    label: 'Light Activity',
  },
  quiet: {
    bg: 'bg-zinc-900/60 hover:bg-zinc-800/60',
    border: 'border-zinc-800/80',
    label: 'Quiet Day',
  },
};

/** Props for {@link SpendFocusHeatmapCard}. */
export interface SpendFocusHeatmapCardProps {
  matrix: SpendFocusCorrelationMatrix | null;
}

/**
 * Interactive 30-day behavioral heatmap showing the relationship between daily
 * deep focus, habit check-ins, completed tasks, and daily spending on `/review`.
 * Clicking or hovering any day reveals exact per-day breakdown metrics.
 *
 * @param props - Precomputed 30-day correlation matrix.
 * @returns Rendered heatmap card or `null` when unavailable.
 */
export default function SpendFocusHeatmapCard({ matrix }: SpendFocusHeatmapCardProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const selectedCell: DailyCorrelationCell | null = useMemo(() => {
    if (!matrix || matrix.days.length === 0) return null;
    if (selectedDate) {
      const match = matrix.days.find((d) => d.dateStr === selectedDate);
      if (match) return match;
    }
    return matrix.days[matrix.days.length - 1];
  }, [matrix, selectedDate]);

  if (!matrix || matrix.days.length === 0) return null;

  /** Determines whether a heatmap tile should remain highlighted under the active filter. */
  const isHighlighted = (cell: DailyCorrelationCell): boolean => {
    if (filterMode === 'golden') return cell.quadrant === 'high_focus_low_spend';
    if (filterMode === 'impulse') return cell.quadrant === 'low_focus_high_spend';
    return true;
  };

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4 shadow-md">
      {/* Header & Summary Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="space-y-0.5">
          <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider">
            <Activity size={15} className="text-emerald-400" />
            <span>30-Day Spend &amp; Focus Correlation Heatmap</span>
          </h3>
          <p className="text-xs text-zinc-400">
            {matrix.spendDeltaPct !== null ? (
              matrix.spendDeltaPct <= 0 ? (
                <>
                  You spend{' '}
                  <span className="text-emerald-400 font-semibold">
                    {Math.abs(matrix.spendDeltaPct)}% less
                  </span>{' '}
                  on days with ≥25m deep focus (${matrix.focusedDayAvgSpend?.toFixed(0)} vs $
                  {matrix.unfocusedDayAvgSpend?.toFixed(0)}/day).
                </>
              ) : (
                <>
                  Average spend is{' '}
                  <span className="text-amber-300 font-semibold">
                    +{matrix.spendDeltaPct}%
                  </span>{' '}
                  on focus days (${matrix.focusedDayAvgSpend?.toFixed(0)} vs $
                  {matrix.unfocusedDayAvgSpend?.toFixed(0)}/day).
                </>
              )
            ) : (
              'Tap any day tile below to compare deep focus, habits, and daily expenses.'
            )}
          </p>
        </div>

        {/* Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
              filterMode === 'all'
                ? 'bg-zinc-200 text-zinc-950 border-white'
                : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white'
            }`}
          >
            All (30d)
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('golden')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border flex items-center gap-1 transition-colors ${
              filterMode === 'golden'
                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20'
            }`}
          >
            <Sparkles size={11} />
            <span>Golden ({matrix.sweetSpotDaysCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('impulse')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border flex items-center gap-1 transition-colors ${
              filterMode === 'impulse'
                ? 'bg-rose-500 text-white border-rose-400'
                : 'bg-rose-500/10 text-rose-300 border-rose-500/30 hover:bg-rose-500/20'
            }`}
          >
            <ShieldAlert size={11} />
            <span>Impulse ({matrix.impulseWatchDaysCount})</span>
          </button>
        </div>
      </div>

      {/* 30-Day Grid (10 cols desktop / 6 cols mobile) */}
      <div className="grid grid-cols-6 sm:grid-cols-10 gap-1.5">
        {matrix.days.map((cell) => {
          const style = QUADRANT_STYLES[cell.quadrant];
          const active = selectedCell?.dateStr === cell.dateStr;
          const dimmed = !isHighlighted(cell);

          return (
            <button
              key={cell.dateStr}
              type="button"
              onClick={() => setSelectedDate(cell.dateStr)}
              title={`${cell.dateStr} — ${style.label} | Focus: ${cell.focusMinutes}m | Spend: $${cell.spendAmount.toFixed(0)}`}
              className={`group rounded-xl border p-2 text-left transition-all ${style.bg} ${
                active ? 'ring-2 ring-white scale-[1.03]' : style.border
              } ${dimmed ? 'opacity-25' : 'opacity-100'}`}
            >
              <div className="flex items-center justify-between text-[10px] text-zinc-300 font-semibold">
                <span>{cell.dayNumber}</span>
                <span className="text-[9px] text-zinc-400">{cell.weekdayShort.slice(0, 2)}</span>
              </div>
              <div className="mt-1.5 space-y-0.5 text-[10px] font-mono">
                <p className="text-indigo-300 truncate">
                  {cell.focusMinutes > 0 ? `${cell.focusMinutes}m` : '—'}
                </p>
                <p
                  className={`truncate ${
                    cell.spendAmount > 0 ? 'text-rose-300' : 'text-zinc-500'
                  }`}
                >
                  {cell.spendAmount > 0 ? `$${Math.round(cell.spendAmount)}` : '$0'}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Legend + Selected Day Detail Strip */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-zinc-800/80 text-xs">
        {selectedCell && (
          <div className="flex flex-wrap items-center gap-3 text-zinc-200">
            <span className="font-mono font-bold text-white bg-zinc-800 px-2 py-0.5 rounded-md">
              {selectedCell.dateStr}
            </span>
            <span className="inline-flex items-center gap-1 text-indigo-300">
              <Timer size={13} />
              {selectedCell.focusMinutes}m focus
            </span>
            <span className="inline-flex items-center gap-1 text-rose-300">
              <Wallet size={13} />
              ${selectedCell.spendAmount.toFixed(2)} spent
            </span>
            <span className="inline-flex items-center gap-1 text-amber-300">
              <Flame size={13} />
              {selectedCell.habitCount} habits
            </span>
            <span className="text-emerald-300">
              {selectedCell.tasksCompletedCount} tasks done
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 text-[10px] text-zinc-400">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/50 border border-emerald-400" />
            Golden Day
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-indigo-500/50 border border-indigo-400" />
            Focus + Spend
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/50 border border-rose-400" />
            Impulse Watch
          </span>
        </div>
      </div>
    </div>
  );
}
