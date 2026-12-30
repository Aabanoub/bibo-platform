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
  ArrowRight,
  Calendar,
} from 'lucide-react';
import type { DailyScheduleItem, Task, TaskFolder } from '@/types';
import { parseLocalDate } from '@/lib/date-utils';
import {
  addCalendarDays,
  buildDailyPlannedMinutesMap,
  buildMorningScheduleItems,
  buildScheduledTaskDateMap,
  classifyTasksForMorningSetup,
  computeCurriculumBalance,
  getSmartStartTime,
  getUpcomingDays,
  getWindowMinutes,
  type MorningTabKey,
  type MorningTaskCandidate,
} from '@/lib/morning-setup';

interface StudyModeMorningSetupModalProps {
  isOpen: boolean;
  todayDate: string;
  initialDate?: string;
  userId: string;
  defaultStartTime: string;
  defaultEndTime: string;
  defaultBreakMinutes: number;
  tasks: Task[];
  folders: TaskFolder[];
  allScheduleItems: DailyScheduleItem[];
  onSave: (payload: {
    targetDate: string;
    startTime: string;
    endTime: string;
    breakMinutes: number;
    items: DailyScheduleItem[];
    keepOpenNextDay: boolean;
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

function fmtShortDayHeader(dateStr: string, todayStr: string): string {
  if (dateStr === todayStr) return 'Today';
  const dt = parseLocalDate(dateStr);
  return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export default function StudyModeMorningSetupModal({
  isOpen,
  todayDate,
  initialDate,
  userId,
  defaultStartTime,
  defaultEndTime,
  defaultBreakMinutes,
  tasks,
  folders,
  allScheduleItems,
  onSave,
  onSkipToday,
  onClose,
  isFirstTimeToday = false,
}: StudyModeMorningSetupModalProps) {
  const [targetDate, setTargetDate] = useState(initialDate || todayDate);
  const [startTime, setStartTime] = useState(() =>
    getSmartStartTime(defaultStartTime || '09:00', new Date(), initialDate || todayDate)
  );
  const [endTime, setEndTime] = useState(defaultEndTime || '20:00');
  const [breakMinutes, setBreakMinutes] = useState(defaultBreakMinutes || 15);
  const [activeTab, setActiveTab] = useState<MorningTabKey>('tomorrow');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [hideAlreadyPlanned, setHideAlreadyPlanned] = useState(false);
  const [confirmRemoveExamTask, setConfirmRemoveExamTask] = useState<MorningTaskCandidate | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const upcomingDays = useMemo(() => getUpcomingDays(todayDate, 7), [todayDate]);

  const dailyPlannedMap = useMemo(
    () => buildDailyPlannedMinutesMap(allScheduleItems),
    [allScheduleItems]
  );

  const scheduledTaskDates = useMemo(
    () => buildScheduledTaskDateMap(allScheduleItems, todayDate),
    [allScheduleItems, todayDate]
  );

  const balance = useMemo(
    () => computeCurriculumBalance({ tasks, allScheduleItems, todayDateStr: todayDate }),
    [tasks, allScheduleItems, todayDate]
  );

  const buckets = useMemo(
    () =>
      classifyTasksForMorningSetup({
        tasks,
        folders,
        targetDateStr: targetDate,
        scheduledTaskDates,
      }),
    [tasks, folders, targetDate, scheduledTaskDates]
  );

  // Reset target day when opening modal
  useEffect(() => {
    if (isOpen) {
      setTargetDate(initialDate && initialDate >= todayDate ? initialDate : todayDate);
      setSavedToast(null);
    }
  }, [isOpen, initialDate, todayDate]);

  // Sync window & pre-selected tasks whenever targetDate changes
  useEffect(() => {
    if (!isOpen) return;
    const smartStart = getSmartStartTime(defaultStartTime || '09:00', new Date(), targetDate);
    setStartTime(smartStart);
    setEndTime(
      getWindowMinutes(smartStart, defaultEndTime || '20:00') >= 30
        ? defaultEndTime || '20:00'
        : '23:00'
    );
    setBreakMinutes(BREAK_CHOICES.includes(defaultBreakMinutes as any) ? defaultBreakMinutes : 15);

    // Pre-check tasks already scheduled on this day + unscheduled Exam Next Day tasks
    const initial = new Set<string>(buckets.alreadyOnTargetIds);
    for (const examId of buckets.examTomorrowIds) {
      const plannedElsewhere = scheduledTaskDates.get(examId);
      if (!plannedElsewhere || plannedElsewhere === targetDate) {
        initial.add(examId);
      }
    }
    setSelectedIds(initial);
    setConfirmRemoveExamTask(null);

    if (buckets.tomorrow.length > 0) setActiveTab('tomorrow');
    else if (buckets.soon.length > 0) setActiveTab('soon');
    else setActiveTab('later');
  }, [
    isOpen,
    targetDate,
    defaultStartTime,
    defaultEndTime,
    defaultBreakMinutes,
    buckets.alreadyOnTargetIds,
    buckets.examTomorrowIds,
    buckets.tomorrow.length,
    buckets.soon.length,
    scheduledTaskDates,
  ]);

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

  const handleSaveAction = async (keepOpenNextDay: boolean) => {
    setIsSubmitting(true);
    try {
      const items = buildMorningScheduleItems({
        userId,
        date: targetDate,
        startTime,
        breakMinutes,
        selectedCandidates,
      });
      await onSave({
        targetDate,
        startTime,
        endTime,
        breakMinutes,
        items,
        keepOpenNextDay,
      });
      if (keepOpenNextDay) {
        const nextDate = addCalendarDays(targetDate, 1);
        setSavedToast(`Saved ${fmtShortDayHeader(targetDate, todayDate)} (${fmtHoursMin(selectedStudyMin)}) — now planning ${fmtShortDayHeader(nextDate, todayDate)}`);
        setTargetDate(nextDate);
      }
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

  const visibleList = hideAlreadyPlanned
    ? buckets[activeTab].filter((c) => !c.scheduledOnLabel)
    : buckets[activeTab];
  const hiddenCount = buckets[activeTab].length - visibleList.length;

  const curriculumPlannedPct =
    balance.totalRemainingMin > 0
      ? Math.min(100, Math.round((balance.scheduledAcrossDaysMin / balance.totalRemainingMin) * 100))
      : 0;

  return (
    <div
      className="fixed inset-0 z-[100000] bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Plan Your Study Days"
    >
      <div className="w-full h-full sm:h-auto sm:max-h-[93dvh] sm:max-w-2xl bg-[#0b1220] sm:border border-slate-800 sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-slate-800 bg-[#070b14] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4 text-blue-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                Plan Your Days · {fmtShortDayHeader(targetDate, todayDate)}
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Pick any upcoming day to spread your curriculum cleanly.
              </p>
            </div>
          </div>
          {onClose && !isFirstTimeToday && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              aria-label="Close planner"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
          {/* 7-Day Multi-Day Selector Strip */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {upcomingDays.map((d) => {
                const isActive = targetDate === d.dateStr;
                const plannedMin = dailyPlannedMap.get(d.dateStr) || 0;
                return (
                  <button
                    key={d.dateStr}
                    type="button"
                    onClick={() => {
                      setSavedToast(null);
                      setTargetDate(d.dateStr);
                    }}
                    className={`shrink-0 min-w-[66px] px-2.5 py-2 rounded-xl border text-center transition-colors ${
                      isActive
                        ? 'bg-blue-600 border-blue-400 text-white'
                        : 'bg-slate-900/90 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <p className={`text-[10px] font-semibold uppercase ${isActive ? 'text-blue-100' : 'text-slate-400'}`}>
                      {d.weekdayShort}
                    </p>
                    <p className="text-sm font-bold leading-tight mt-0.5 tabular-nums">
                      {d.dayNum}
                    </p>
                    <p className={`text-[9.5px] mt-0.5 font-semibold tabular-nums ${
                      plannedMin > 0
                        ? isActive ? 'text-emerald-200' : 'text-emerald-400'
                        : isActive ? 'text-blue-200' : 'text-slate-500'
                    }`}>
                      {plannedMin > 0 ? fmtHoursMin(plannedMin) : 'Empty'}
                    </p>
                  </button>
                );
              })}
              <label className="shrink-0 min-w-[68px] px-2 py-2 rounded-xl border border-dashed border-slate-700 bg-slate-900/50 text-center cursor-pointer hover:border-blue-500/60 flex flex-col items-center justify-center">
                <span className="text-[9.5px] font-semibold text-slate-400">More</span>
                <input
                  type="date"
                  min={todayDate}
                  value={targetDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      setSavedToast(null);
                      setTargetDate(e.target.value);
                    }
                  }}
                  className="w-12 bg-transparent text-[9px] text-blue-300 focus:outline-none mt-0.5"
                  aria-label="Pick another date"
                />
              </label>
            </div>

            {/* Curriculum Balance Bar (across all days) */}
            <div className="rounded-xl bg-slate-900/60 border border-slate-800 px-3 py-2 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-300">
                  Curriculum left: <strong className="text-white tabular-nums">{fmtHoursMin(balance.totalRemainingMin)}</strong>
                  <span className="text-slate-500"> ({balance.remainingTaskCount} tasks)</span>
                </span>
                <span className="tabular-nums font-semibold">
                  <span className="text-emerald-400">{fmtHoursMin(balance.scheduledAcrossDaysMin)} planned</span>
                  <span className="text-slate-600"> · </span>
                  <span className={balance.unscheduledMin > 0 ? 'text-amber-300' : 'text-emerald-300'}>
                    {fmtHoursMin(balance.unscheduledMin)} unscheduled
                  </span>
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${curriculumPlannedPct}%` }}
                />
              </div>
            </div>

            {savedToast && (
              <div className="rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 text-[11px] font-medium text-emerald-200 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{savedToast}</span>
              </div>
            )}
          </div>

          {/* Step 1: Time Window + Break Chips */}
          <section className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-blue-400" />
                1. Time Window for {fmtShortDayHeader(targetDate, todayDate)}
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

          {/* Exam Next-Day Overload Alert */}
          {isExamOverloaded && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-100">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <p>
                <span className="font-bold">Exam next day ({buckets.examTomorrowNames.join(', ')})</span>{' '}
                needs <span className="font-semibold">{fmtHoursMin(buckets.examTomorrowTotalMin)}</span>, but this day&apos;s window has{' '}
                <span className="font-semibold">{fmtHoursMin(windowMin)}</span>. Consider extending your end time.
              </p>
            </div>
          )}

          {/* Warning if user tries to uncheck an Exam Next Day lesson */}
          {confirmRemoveExamTask && (
            <div className="rounded-xl bg-rose-500/12 border border-rose-500/40 p-3 space-y-2">
              <p className="text-xs text-rose-100 font-semibold">
                “{confirmRemoveExamTask.task.title}” is part of the next-day exam ({confirmRemoveExamTask.examFolderName}). Remove it anyway?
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
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-emerald-400" />
                2. Assign Tasks to {fmtShortDayHeader(targetDate, todayDate)}
              </span>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hideAlreadyPlanned}
                  onChange={(e) => setHideAlreadyPlanned(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-blue-600"
                />
                <span>Hide already planned on other days</span>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-900 border border-slate-800">
              {([
                { id: 'tomorrow' as const, label: targetDate === todayDate ? 'Tomorrow' : 'Next Day', count: buckets.tomorrow.length },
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

            <div className="space-y-1.5 max-h-[30vh] overflow-y-auto pr-0.5">
              {visibleList.length === 0 ? (
                <div className="rounded-xl bg-slate-900/50 border border-slate-800/80 py-7 text-center text-xs text-slate-400">
                  {hiddenCount > 0
                    ? `All ${hiddenCount} task(s) here are already planned on another day.`
                    : 'No open tasks in this bucket.'}
                </div>
              ) : (
                visibleList.map((cand) => {
                  const checked = selectedIds.has(cand.task.id);
                  const plannedOther = Boolean(cand.scheduledOnLabel);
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
                          : plannedOther
                          ? 'bg-slate-900/35 border-slate-800/70 opacity-75 hover:opacity-100'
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
                              Exam Next Day
                            </span>
                          )}
                          {cand.overdueFromLabel && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-rose-500/20 text-rose-200 border border-rose-500/30">
                              {cand.overdueFromLabel}
                            </span>
                          )}
                          {cand.scheduledOnLabel && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              {cand.scheduledOnLabel}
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

        {/* Sticky Bottom Capacity + Multi-Day Actions */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-800 bg-[#070b14] space-y-2.5 shrink-0">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">
                {fmtShortDayHeader(targetDate, todayDate)}:{' '}
                <span className="font-bold text-white tabular-nums">{fmtHoursMin(totalSelectedMin)}</span>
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

          <div className="flex items-center justify-between gap-2 flex-wrap">
            {targetDate === todayDate && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleSkip}
                className="px-2.5 py-2 rounded-xl text-[11px] font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                Skip today
              </button>
            )}

            <div className="flex items-center gap-2 ml-auto w-full sm:w-auto">
              <button
                type="button"
                disabled={isSubmitting || windowMin < 15}
                onClick={() => handleSaveAction(true)}
                className="flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-blue-200 text-xs font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                <span>Save &amp; Next Day</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                disabled={isSubmitting || windowMin < 15}
                onClick={() => handleSaveAction(false)}
                className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Saving...' : 'Save & View'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
