'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Calendar,
  Download,
  Flame,
  Grid,
  Loader2,
  QrCode,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import { getLocalDayOffsetStr, toLocalDateStr } from '@/lib/date-utils';
import {
  buildLifeWall365,
  type LifeWallCell,
  type LifeWallLevel,
  type LifeWallSummary,
} from '@/lib/life-wall';

const LEVEL_TILE_CLASSES: Record<LifeWallLevel, string> = {
  0: 'bg-zinc-800/80 border-zinc-800',
  1: 'bg-emerald-950/90 border-emerald-800/70',
  2: 'bg-emerald-700/75 border-emerald-500/60',
  3: 'bg-emerald-500/85 border-emerald-400/80',
  4: 'bg-emerald-400 border-emerald-200 shadow-sm shadow-emerald-400/40',
};

const LEVEL_HEX_COLORS: Record<LifeWallLevel, string> = {
  0: '#1e293b',
  1: '#064e3b',
  2: '#047857',
  3: '#10b981',
  4: '#34d399',
};

/** Props for {@link LifeWallCard}. */
export interface LifeWallCardProps {
  userName?: string;
}

/**
 * Interactive 365-Day "Visual Study & Life Wall" displaying a GitHub-style
 * Pixel Year heatmap across tasks, habits, and deep focus, paired with a
 * client-side Canvas PNG + QR Snapshot exporter.
 *
 * @param props - Optional display name rendered on exported Snapshot cards.
 * @returns Rendered Life Wall card.
 */
export default function LifeWallCard({ userName = 'Evolve User' }: LifeWallCardProps) {
  const supabase = createClient();
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [summary, setSummary] = useState<LifeWallSummary | null>(null);
  const [selectedCell, setSelectedCell] = useState<LifeWallCell | null>(null);

  /** Loads trailing 365 days of completed tasks, habit check-ins, and focus sessions. */
  const loadYearData = useCallback(async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setLoading(false);
        return;
      }

      const start365Date = getLocalDayOffsetStr(-364);
      const start365Iso = new Date(`${start365Date}T00:00:00`).toISOString();

      const [tasksRes, habitsRes, scheduleRes] = await Promise.all([
        supabase
          .from('tasks')
          .select('status, completed_at, updated_at')
          .eq('user_id', user.id)
          .eq('status', 'done')
          .gte('updated_at', start365Iso),
        supabase
          .from('habit_logs')
          .select('completed_at')
          .eq('user_id', user.id)
          .gte('completed_at', start365Date),
        supabase
          .from('daily_schedule_items')
          .select('date, session_type, is_completed, actual_duration_minutes, duration_minutes')
          .eq('user_id', user.id)
          .eq('is_completed', true)
          .gte('date', start365Date),
      ]);

      const wall = buildLifeWall365({
        tasks: (tasksRes.data as any[]) || [],
        habitLogs: (habitsRes.data as any[]) || [],
        scheduleItems: (scheduleRes.data as any[]) || [],
      });
      setSummary(wall);
      setSelectedCell(wall.days[wall.days.length - 1] ?? null);
    } catch (err) {
      console.warn('[LifeWallCard] Load notice:', err);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    loadYearData();
  }, [loadYearData]);

  const activeCell = useMemo(
    () => selectedCell ?? summary?.days[summary.days.length - 1] ?? null,
    [selectedCell, summary]
  );

  /**
   * Renders a high-resolution 1200×630 PNG snapshot card on an offscreen canvas
   * containing 365-day statistics, the Pixel Year heatmap grid, and a QR code,
   * then triggers an immediate PNG file download.
   */
  const handleDownloadSnapshot = async () => {
    if (!summary || exporting) return;
    setExporting(true);
    try {
      const width = 1200;
      const height = 630;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Background gradient
      const bg = ctx.createLinearGradient(0, 0, width, height);
      bg.addColorStop(0, '#070b14');
      bg.addColorStop(0.55, '#0f172a');
      bg.addColorStop(1, '#111827');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Subtle border frame
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 24, width - 48, height - 48);

      // Header branding
      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
      ctx.fillText('EVOLVE PERSONAL AI PLATFORM • 365-DAY STUDY & LIFE WALL', 56, 72);

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 36px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${userName}'s Consistency Snapshot`, 56, 118);

      const startLabel = summary.days[0]?.dateStr || '';
      const endLabel = summary.days[summary.days.length - 1]?.dateStr || '';
      ctx.fillStyle = '#94a3b8';
      ctx.font = '16px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${startLabel}  →  ${endLabel}`, 56, 148);

      // Stats Strip
      const statCards = [
        { label: 'ACTIVE DAYS', value: `${summary.activeDays} / 365`, color: '#34d399' },
        { label: 'CURRENT STREAK', value: `${summary.currentStreak}d`, color: '#fbbf24' },
        { label: 'LONGEST STREAK', value: `${summary.longestStreak}d`, color: '#60a5fa' },
        {
          label: 'OUTPUT TOTALS',
          value: `${summary.totalTasksDone} tasks • ${summary.totalFocusHours}h`,
          color: '#c084fc',
        },
      ];

      statCards.forEach((sc, idx) => {
        const x = 56 + idx * 240;
        const y = 178;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(x, y, 224, 78);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, 224, 78);

        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
        ctx.fillText(sc.label, x + 16, y + 26);

        ctx.fillStyle = sc.color;
        ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
        ctx.fillText(sc.value, x + 16, y + 58);
      });

      // Pixel Year 53x7 Heatmap Grid
      const gridStartX = 56;
      const gridStartY = 294;
      const cellSize = 15;
      const gap = 4;

      summary.weeks.forEach((week, wIdx) => {
        week.forEach((cell, dIdx) => {
          if (!cell) return;
          const x = gridStartX + wIdx * (cellSize + gap);
          const y = gridStartY + dIdx * (cellSize + gap);
          ctx.fillStyle = LEVEL_HEX_COLORS[cell.level];
          ctx.fillRect(x, y, cellSize, cellSize);
        });
      });

      // QR Code Badge (bottom right)
      const qrCanvas = document.createElement('canvas');
      const shareUrl =
        typeof window !== 'undefined' && window.location.origin
          ? window.location.origin
          : 'https://bibo-platform.vercel.app';
      await QRCode.toCanvas(qrCanvas, shareUrl, {
        width: 120,
        margin: 1,
        color: { dark: '#0f172a', light: '#f8fafc' },
      });

      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(width - 178, height - 188, 128, 128);
      ctx.drawImage(qrCanvas, width - 174, height - 184, 120, 120);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '12px system-ui, -apple-system, sans-serif';
      ctx.fillText('Built with Evolve AI OS', 56, height - 52);

      // Trigger PNG download
      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = url;
      link.download = `evolve-life-wall-${toLocalDateStr()}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('[LifeWallCard] PNG snapshot export failed:', err);
    } finally {
      setExporting(false);
    }
  };

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5 space-y-4 shadow-md">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-xs sm:text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider">
            <Grid size={15} className="text-emerald-400" />
            <span>365-Day Visual Study &amp; Life Wall</span>
          </h3>
          <p className="text-xs text-zinc-400">
            Pixel-by-pixel consistency across completed tasks, deep focus blocks, and daily habits.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadSnapshot}
          disabled={loading || !summary || exporting}
          className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all shrink-0 self-start sm:self-auto"
        >
          {exporting ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <QrCode size={14} />
          )}
          <span>{exporting ? 'Rendering Snapshot...' : 'Share Snapshot (PNG + QR)'}</span>
          <Download size={13} />
        </button>
      </div>

      {loading ? (
        <div className="h-32 rounded-xl bg-zinc-950/60 border border-zinc-800 flex items-center justify-center text-xs text-zinc-400 gap-2">
          <Loader2 size={15} className="animate-spin text-emerald-400" />
          <span>Building 365-day activity wall...</span>
        </div>
      ) : summary ? (
        <>
          {/* Headline Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-xl bg-zinc-950/70 border border-zinc-800/80 p-3">
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                <Calendar size={11} className="text-emerald-400" /> Active Days
              </span>
              <p className="text-lg font-extrabold text-white mt-0.5">
                {summary.activeDays} <span className="text-xs font-normal text-zinc-500">/ 365</span>
              </p>
            </div>
            <div className="rounded-xl bg-zinc-950/70 border border-zinc-800/80 p-3">
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                <Flame size={11} className="text-amber-400" /> Current Streak
              </span>
              <p className="text-lg font-extrabold text-amber-300 mt-0.5">
                {summary.currentStreak}d
              </p>
            </div>
            <div className="rounded-xl bg-zinc-950/70 border border-zinc-800/80 p-3">
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                <Trophy size={11} className="text-blue-400" /> Best Streak
              </span>
              <p className="text-lg font-extrabold text-blue-300 mt-0.5">
                {summary.longestStreak}d
              </p>
            </div>
            <div className="rounded-xl bg-zinc-950/70 border border-zinc-800/80 p-3">
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                <Sparkles size={11} className="text-purple-400" /> Year Output
              </span>
              <p className="text-sm sm:text-base font-extrabold text-purple-300 mt-1 truncate">
                {summary.totalTasksDone} tasks • {summary.totalFocusHours}h
              </p>
            </div>
          </div>

          {/* 53-Week Contribution Grid */}
          <div className="overflow-x-auto pb-1">
            <div className="inline-flex gap-[3px] min-w-max p-2 rounded-xl bg-zinc-950/70 border border-zinc-800/80">
              {summary.weeks.map((week, wIdx) => (
                <div key={wIdx} className="flex flex-col gap-[3px]">
                  {week.map((cell, dIdx) =>
                    cell ? (
                      <button
                        key={cell.dateStr}
                        type="button"
                        onClick={() => setSelectedCell(cell)}
                        onMouseEnter={() => setSelectedCell(cell)}
                        title={`${cell.dateStr}: ${cell.tasksDone} tasks, ${cell.habitsCount} habits, ${cell.focusMinutes}m focus`}
                        className={`w-[11px] h-[11px] rounded-[2px] border transition-transform hover:scale-125 ${
                          LEVEL_TILE_CLASSES[cell.level]
                        } ${activeCell?.dateStr === cell.dateStr ? 'ring-1 ring-white' : ''}`}
                      />
                    ) : (
                      <span key={`pad-${wIdx}-${dIdx}`} className="w-[11px] h-[11px]" />
                    )
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Selected Day Inspector + Intensity Legend */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-zinc-800/80 text-xs">
            {activeCell ? (
              <div className="flex flex-wrap items-center gap-2.5 text-zinc-300">
                <span className="font-mono font-bold text-white bg-zinc-800 px-2 py-0.5 rounded-md">
                  {activeCell.dateStr}
                </span>
                <span className="text-blue-300">{activeCell.tasksDone} tasks done</span>
                <span className="text-amber-300">{activeCell.habitsCount} habits</span>
                <span className="text-emerald-300">{activeCell.focusMinutes}m focus</span>
              </div>
            ) : (
              <span className="text-zinc-500">Tap any day pixel to inspect details</span>
            )}

            <div className="flex items-center gap-1.5 text-[10px] text-zinc-400">
              <span>Less</span>
              {([0, 1, 2, 3, 4] as LifeWallLevel[]).map((lvl) => (
                <span
                  key={lvl}
                  className={`w-[10px] h-[10px] rounded-[2px] border ${LEVEL_TILE_CLASSES[lvl]}`}
                />
              ))}
              <span>More</span>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
