'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Coffee,
  AlertTriangle,
  Check,
  Sparkles,
  CalendarClock,
  X,
  GraduationCap,
} from 'lucide-react';
import type { DailyScheduleItem, Task, TaskFolder } from '@/types';
import {
  buildMorningScheduleItems,
  classifyTasksForMorningSetup,
  getSmartStartTime,
  getWindowMinutes,
  type MorningTabKey,
  type MorningTaskCandidate,
} from '@/lib/morning-setup';

interface StudyModeMorningSetupModalProps {
  isOpen: boolean;
  date: string;
  userId: string;
  defaultStartTime: string;
  defaultEndTime: string;
  defaultBreakMinutes: number;
  tasks: Task[];
  folders: TaskFolder[];
  onSave: (payload: {
    startTime: string;
    endTime: string;
    breakMinutes: number;
    items: DailyScheduleItem[];
  }) => Promise<void>;
  onSkipToday: () => Promise<void>;
  onClose?: () => void;
  isFirstTimeToday?: boolean;
}

const BREAK_CHOICES = [5, 10, 15, 20, 30] as const;

function fmtHoursMin(min: number): string {
  const safe = Math.max(0, Math.round(min));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export default function StudyModeMorningSetupModal({
  isOpen,
  date,
  userId,
  defaultStartTime,
  defaultEndTime,
  defaultBreakMinutes,
  tasks,
  folders,
  onSave,
  onSkipToday,
  onClose,
  isFirstTimeToday = false,
}: StudyModeMorningSetupModalProps) {
  const [startTime, setStartTime] = useState(() => getSmartStartTime(defaultStartTime || '09:00'));
  const [endTime, setEndTime] = useState(defaultEndTime || '20:00');
  const [breakMinutes, setBreakMinutes] = useState(defaultBreakMinutes || 15);
  const [activeTab, setActiveTab] = useState<MorningTabKey>('tomorrow');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmRemoveExamTask, setConfirmRemoveExamTask] = useState<MorningTaskCandidate | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const buckets = useMemo(
    () => classifyTasksForMorningSetup({ tasks, folders }),
    [tasks, folders]
  );

  useEffect(() => {
    if (!isOpen) return;
    const smartStart = getSmartStartTime(defaultStartTime || '09:00');
    setStartTime(smartStart);
    setEndTime(
      getWindowMinutes(smartStart, defaultEndTime || '20:00') >= 30
        ? defaultEndTime || '20:00'
        : '23:00'
    );
    setBreakMinutes(BREAK_CHOICES.includes(defaultBreakMinutes as any) ? defaultBreakMinutes : 15);

    // Pre-check all Exam Tomorrow tasks automatically
    setSelectedIds(new Set(buckets.examTomorrowIds));
    setConfirmRemoveExamTask(null);

    if (buckets.tomorrow.length > 0) setActiveTab('tomorrow');
    else if (buckets.soon.length > 0) setActiveTab('soon');
    else setActiveTab('later');
  }, [isOpen, defaultStartTime, defaultEndTime, defaultBreakMinutes, buckets.examTomorrowIds, buckets.tomorrow.length, buckets.soon.length]);

  const windowMin = useMemo(() => getWindowMinutes(startTime, endTime), [startTime, endTime]);

  const allCandidatesMap = useMemo(() => {
    const m = new Map<string, MorningTaskCandidate>();
    for (const c of [...buckets.tomorrow, ...buckets.soon, ...buckets.later]) {
      m.set(c.task.id, c);
    }
    return m;
  }, [buckets]);

  const selectedCandidates = useMemo(() => {
    const list: MorningTaskCandidate[] = [];
    for (const id of Array.from(selectedIds)) {
      const c = allCandidatesMap.get(id);
      if (c) list.push(c);
    }
    // Keep Tomorrow's exam tasks first, then overdue, then soon/later
    return list.sort((a, b) => {
      if (a.isExamTomorrow !== b.isExamTomorrow) return a.isExamTomorrow ? -1 : 1;
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      const tabOrder = { tomorrow: 0, soon: 1, later: 2 };
      return tabOrder[a.tab] - tabOrder[b.tab];
    });
  }, [selectedIds, allCandidatesMap]);

  const selectedStudyMin = selectedCandidates.reduce((s, c) => s + c.durationMin, 0);
  const selectedBreakMin = Math.max(0, selectedCandidates.length - 1) * breakMinutes;
  const totalSelectedMin = selectedStudyMin + selectedBreakMin;
  const capacityPct = windowMin > 0 ? Math.min(140, Math.round((totalSelectedMin / windowMin) * 100)) : 0;
  const isOverCapacity = windowMin > 0 && totalSelectedMin > windowMin;
  const isExamOverloaded =
    buckets.examTomorrowTotalMin > 0 && windowMin > 0 && buckets.examTomorrowTotalMin > windowMin;

  const toggleCandidate = (cand: MorningTaskCandidate) => {
    if (selectedIds.has(cand.task.id)) {
      if (cand.isExamTomorrow) {
        setConfirmRemoveExamTask(cand);
        return;
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(cand.task.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => new Set(prev).add(cand.task.id));
    }
  };

  const handleConfirmSave = async () => {
    setIsSubmitting(true);
    try {
      const items = buildMorningScheduleItems({
        userId,
        date,
        startTime,
        breakMinutes,
        selectedCandidates,
      });
      await onSave({ startTime, endTime, breakMinutes, items });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSkip = async () => {
    setIsSubmitting(true);
    try {
      await onSkipToday();
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const visibleList = buckets[activeTab];

  return (
    <div
      className="fixed inset-0 z-[100000] bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Plan Your Study Day"
    >
      <div className="w-full h-full sm:h-auto sm:max-h-[92dvh] sm:max-w-2xl bg-[#0b1220] sm:border border-slate-800 sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-800 bg-[#070b14] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-blue-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                {isFirstTimeToday ? 'Plan Your Day' : 'Edit Today’s Study Plan'}
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Set your window, break length, and choose what to finish today.
              </p>
            </div>
          </div>
          {onClose && !isFirstTimeToday && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              aria-label="Close setup"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Step 1: Time Window + Break Chips */}
          <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-blue-400" />
                1. Your Time Window
              </span>
              <span className="text-xs font-semibold text-blue-300 tabular-nums">
                Window: {fmtHoursMin(windowMin)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="text-[11px] text-slate-400">Start Time</span>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-[11px] text-slate-400">End Time</span>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Coffee className="w-3.5 h-3.5 text-amber-400" />
                Break between lessons
              </span>
              <div className="flex flex-wrap gap-1.5">
                {BREAK_CHOICES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setBreakMinutes(m)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      breakMinutes === m
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : 'bg-slate-950 border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Exam Tomorrow Overload Alert */}
          {isExamOverloaded && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-100">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <p>
                <span className="font-bold">Exam tomorrow ({buckets.examTomorrowNames.join(', ')})</span>{' '}
                needs <span className="font-semibold">{fmtHoursMin(buckets.examTomorrowTotalMin)}</span>, but your window only has{' '}
                <span className="font-semibold">{fmtHoursMin(windowMin)}</span>. Consider extending your end time so you finish everything calmly.
              </p>
            </div>
          )}

          {/* Warning if user tries to uncheck a Tomorrow Exam lesson */}
          {confirmRemoveExamTask && (
            <div className="rounded-xl bg-rose-500/12 border border-rose-500/40 p-3 space-y-2">
              <p className="text-xs text-rose-100 font-semibold">
                “{confirmRemoveExamTask.task.title}” is part of tomorrow’s exam ({confirmRemoveExamTask.examFolderName}). Remove it from today anyway?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmRemoveExamTask(null)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                >
                  Keep it
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = confirmRemoveExamTask.task.id;
                    setSelectedIds((prev) => {
                      const next = new Set(prev);
                      next.delete(id);
                      return next;
                    });
                    setConfirmRemoveExamTask(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-rose-200 text-xs font-semibold border border-rose-500/30"
                >
                  Remove anyway
                </button>
              </div>
            </div>
          )}

          {/* Step 2: 3 Task Picker Tabs */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-emerald-400" />
                2. Pick Tasks for Today
              </span>
              <span className="text-[11px] text-slate-400">
                {selectedIds.size} selected
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-900 border border-slate-800">
              {([
                { id: 'tomorrow' as const, label: 'Tomorrow', count: buckets.tomorrow.length },
                { id: 'soon' as const, label: '2–3 Days', count: buckets.soon.length },
                { id: 'later' as const, label: '> 3 Days', count: buckets.later.length },
              ]).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    activeTab === t.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <span className="truncate">{t.label}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full tabular-nums ${
                      activeTab === t.id ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {t.count}
                  </span>
                </button>
              ))}
            </div>

            <div className="space-y-1.5 max-h-[34vh] overflow-y-auto pr-0.5">
              {visibleList.length === 0 ? (
                <div className="rounded-xl bg-slate-900/50 border border-slate-800/80 py-8 text-center text-xs text-slate-400">
                  No open tasks in this bucket.
                </div>
              ) : (
                visibleList.map((cand) => {
                  const checked = selectedIds.has(cand.task.id);
                  return (
                    <button
                      key={cand.task.id}
                      type="button"
                      onClick={() => toggleCandidate(cand)}
                      className={`w-full text-left p-3 rounded-xl border flex items-center gap-3 transition-colors ${
                        checked
                          ? cand.isExamTomorrow
                            ? 'bg-amber-500/10 border-amber-500/40'
                            : 'bg-blue-500/10 border-blue-500/40'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border transition-colors ${
                          checked
                            ? cand.isExamTomorrow
                              ? 'bg-amber-500 border-amber-400 text-slate-950'
                              : 'bg-blue-600 border-blue-500 text-white'
                            : 'bg-slate-950 border-slate-600'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs sm:text-sm font-semibold text-white truncate">
                            {cand.task.title}
                          </span>
                          {cand.isExamTomorrow && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-200 border border-amber-500/30">
                              <GraduationCap className="w-3 h-3" />
                              Exam Tomorrow
                            </span>
                          )}
                          {cand.overdueFromLabel && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-rose-500/20 text-rose-200 border border-rose-500/30">
                              {cand.overdueFromLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                          {cand.folderName || 'General'} · ~{cand.durationMin}m
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Sticky Bottom Capacity + Actions */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-800 bg-[#070b14] space-y-2.5 shrink-0">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">
                Selected: <span className="font-bold text-white tabular-nums">{fmtHoursMin(totalSelectedMin)}</span>
                {selectedBreakMin > 0 && <span className="text-slate-500"> (incl. {selectedBreakMin}m breaks)</span>}
              </span>
              <span
                className={`font-semibold tabular-nums ${
                  isOverCapacity ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {isOverCapacity
                  ? `+${fmtHoursMin(totalSelectedMin - windowMin)} over window`
                  : `${fmtHoursMin(Math.max(0, windowMin - totalSelectedMin))} free`}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  isOverCapacity ? 'bg-rose-500' : capacityPct > 85 ? 'bg-amber-400' : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.min(100, capacityPct)}%` }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2.5">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleSkip}
              className="px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              Not studying today
            </button>

            <button
              type="button"
              disabled={isSubmitting || windowMin < 15}
              onClick={handleConfirmSave}
              className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <Sparkles className="w-4 h-4" />
              <span>{isSubmitting ? 'Saving...' : 'Save & Build My Day'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
