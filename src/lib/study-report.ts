import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailyScheduleItem } from '@/types';

export type StudyEventType =
  | 'start'
  | 'pause'
  | 'resume'
  | 'finish'
  | 'break_start'
  | 'break_end'
  | 'time_added';

export type StudyPauseSource = 'manual' | 'noise_guard' | 'webcam_away' | 'system';

export interface StudySessionEventRow {
  id: string;
  user_id: string;
  session_id: string;
  task_title: string;
  subject_name: string | null;
  event_date: string;
  event_type: StudyEventType;
  pause_source: StudyPauseSource | null;
  pause_reason: string | null;
  planned_minutes: number | null;
  duration_seconds: number | null;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface StudyPauseEpisode {
  timeLabel: string;
  taskTitle: string;
  durationMin: number;
  source: StudyPauseSource;
  sourceLabel: string;
  reason: string;
  offsetMinFromStart: number;
}

export interface StudyTimeAddedEpisode {
  timeLabel: string;
  taskTitle: string;
  addedMin: number;
}

export interface StudyReportTaskSummary {
  id: string;
  title: string;
  subject: string;
  status: 'Finished' | 'In Progress' | 'Deferred';
  plannedMin: number;
  addedMin: number;
  addedCount: number;
  startMinOfDay: number | null;
  endMinOfDay: number | null;
  startLabel: string;
  finishLabel: string;
  elapsedMin: number;
  concentratedMin: number;
  pausedMin: number;
  pauseCount: number;
  idleMin: number;
  focusPct: number;
  pauses: StudyPauseEpisode[];
}

export interface StudyReportBreakSummary {
  label: string;
  plannedMin: number;
  actualMin: number;
  overrunMin: number;
}

export interface DailyStudyReportData {
  studentName: string;
  date: string;
  dateLabel: string;
  shortDate: string;
  examContext: string | null;
  studyWindow: string;
  focusScore: number;
  scoreLabel: string;
  totalPlannedAllMin: number;
  totalPlannedDoneMin: number;
  totalElapsedMin: number;
  totalConcentratedMin: number;
  totalPausedMin: number;
  totalPauseCount: number;
  totalIdleMin: number;
  totalAddedMin: number;
  totalAddedCount: number;
  totalBreakOverrunMin: number;
  finishedCount: number;
  totalTaskCount: number;
  tasks: StudyReportTaskSummary[];
  pauseLog: StudyPauseEpisode[];
  timeAddedLog: StudyTimeAddedEpisode[];
  breaks: StudyReportBreakSummary[];
  pauseByReason: Array<{
    key: StudyPauseSource;
    label: string;
    minutes: number;
    count: number;
    pct: number;
  }>;
  hourlyFocus: Array<{ label: string; pct: number }>;
  subjects: Array<{
    name: string;
    focusedMin: number;
    pausedMin: number;
    finished: number;
    total: number;
    focusPct: number;
  }>;
  recommendations: Array<{ num: string; title: string; body: string; tone: 'emerald' | 'rose' | 'blue' }>;
  hasEventLogs: boolean;
}

export const MANUAL_PAUSE_REASONS = [
  'Water / Drink',
  'Bathroom',
  'Phone / Message',
  'Family Check-in',
  'Short Rest / Tired',
  'Other',
] as const;

export function formatMinutesHM(min: number): string {
  const safe = Math.max(0, Math.round(min));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function pauseSourceLabel(source: StudyPauseSource): string {
  switch (source) {
    case 'noise_guard':
      return 'Noise Guard (Red)';
    case 'webcam_away':
      return 'Webcam: Left Desk';
    case 'system':
      return 'System Pause';
    default:
      return 'Manual Pause';
  }
}

function parseClockToMin(clock?: string | null): number | null {
  if (!clock || typeof clock !== 'string') return null;
  const match = clock.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function formatIsoClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
}

function isoToMinOfDay(iso: string): number {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 0;
  return d.getHours() * 60 + d.getMinutes();
}

function formatDateHeading(dateStr: string): { long: string; short: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = y && m && d ? new Date(y, m - 1, d) : new Date();
  return {
    long: dt.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }),
    short: dt.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
  };
}

function formatMinOfDay(min: number): string {
  const safe = ((Math.round(min) % 1440) + 1440) % 1440;
  const h24 = Math.floor(safe / 60);
  const m = safe % 60;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`;
}

function getScoreLabel(score: number): string {
  if (score >= 90) return 'Exceptional Focus Day';
  if (score >= 80) return 'Strong Focus Day';
  if (score >= 65) return 'Steady Progress Day';
  if (score >= 50) return 'Mixed Focus Day';
  return 'Needs Reset Tomorrow';
}

/**
 * Deterministically builds a complete Daily Study Mode Report from real
 * `daily_schedule_items` rows and chronological `study_session_events`.
 */
export function buildDailyStudyReportData(params: {
  date: string;
  studentName: string;
  sessions: DailyScheduleItem[];
  events: StudySessionEventRow[];
  examContext?: string | null;
  subjectLookup?: Record<string, string>;
}): DailyStudyReportData {
  const { date, studentName, sessions, events, examContext = null, subjectLookup = {} } = params;
  const { long: dateLabel, short: shortDate } = formatDateHeading(date);

  const studySessions = sessions.filter((s) => s.session_type !== 'break');
  const plannedBreakSessions = sessions.filter((s) => s.session_type === 'break');

  const eventsBySession = new Map<string, StudySessionEventRow[]>();
  const sortedEvents = [...events].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
  for (const ev of sortedEvents) {
    const list = eventsBySession.get(ev.session_id) || [];
    list.push(ev);
    eventsBySession.set(ev.session_id, list);
  }

  const allPauses: StudyPauseEpisode[] = [];
  const allTimeAdded: StudyTimeAddedEpisode[] = [];
  const tasks: StudyReportTaskSummary[] = [];

  for (const sess of studySessions) {
    const evs = eventsBySession.get(sess.id) || [];
    const subject =
      subjectLookup[sess.id] ||
      evs.find((e) => e.subject_name)?.subject_name ||
      (sess.session_type === 'review' ? 'Revision' : 'Study Session');
    const plannedMin = Math.max(1, sess.duration_minutes || 30);

    const startEv = evs.find((e) => e.event_type === 'start');
    const finishEv = [...evs].reverse().find((e) => e.event_type === 'finish');

    // Collect +5m / +10m timer extension events for this task
    const addedEvents = evs.filter((e) => e.event_type === 'time_added');
    let addedMin = 0;
    for (const ae of addedEvents) {
      const metaMin =
        ae.metadata && typeof (ae.metadata as { addedMinutes?: unknown }).addedMinutes === 'number'
          ? (ae.metadata as { addedMinutes: number }).addedMinutes
          : null;
      const mins = Math.max(
        1,
        Math.round(metaMin ?? (ae.duration_seconds ? ae.duration_seconds / 60 : 5))
      );
      addedMin += mins;
      allTimeAdded.push({
        timeLabel: formatIsoClock(ae.created_at),
        taskTitle: sess.title,
        addedMin: mins,
      });
    }
    const addedCount = addedEvents.length;

    // Pair pause -> resume (or finish) events into pause episodes
    const taskPauses: StudyPauseEpisode[] = [];
    let openPause: StudySessionEventRow | null = null;
    for (const ev of evs) {
      if (ev.event_type === 'pause') {
        openPause = ev;
      } else if ((ev.event_type === 'resume' || ev.event_type === 'finish') && openPause) {
        const diffSec = Math.max(
          0,
          Math.round((new Date(ev.created_at).getTime() - new Date(openPause.created_at).getTime()) / 1000)
        );
        const durMin = Math.max(1, Math.round((ev.duration_seconds ?? diffSec) / 60));
        const src: StudyPauseSource = openPause.pause_source || 'manual';
        const offsetMin = startEv
          ? Math.max(
              0,
              Math.round((new Date(openPause.created_at).getTime() - new Date(startEv.created_at).getTime()) / 60000)
            )
          : 0;
        taskPauses.push({
          timeLabel: formatIsoClock(openPause.created_at),
          taskTitle: sess.title,
          durationMin: durMin,
          source: src,
          sourceLabel: pauseSourceLabel(src),
          reason:
            openPause.pause_reason?.trim() ||
            (src === 'noise_guard'
              ? 'Room noise hit red zone; auto-paused'
              : src === 'webcam_away'
              ? 'Left desk frame; auto-paused'
              : 'Manual pause'),
          offsetMinFromStart: offsetMin,
        });
        openPause = null;
      }
    }

    // If a pause is currently still open at report time, count up to its recorded duration or 1m min
    if (openPause && sess.is_completed) {
      const src: StudyPauseSource = openPause.pause_source || 'manual';
      taskPauses.push({
        timeLabel: formatIsoClock(openPause.created_at),
        taskTitle: sess.title,
        durationMin: Math.max(1, Math.round((openPause.duration_seconds || 60) / 60)),
        source: src,
        sourceLabel: pauseSourceLabel(src),
        reason: openPause.pause_reason?.trim() || 'Pause recorded',
        offsetMinFromStart: 0,
      });
    }

    const pausedMin = taskPauses.reduce((sum, p) => sum + p.durationMin, 0);
    const hasActivity = Boolean(sess.is_completed || startEv || taskPauses.length > 0);

    if (!hasActivity) {
      tasks.push({
        id: sess.id,
        title: sess.title,
        subject,
        status: 'Deferred',
        plannedMin,
        addedMin,
        addedCount,
        startMinOfDay: parseClockToMin(sess.start_time),
        endMinOfDay: null,
        startLabel: '—',
        finishLabel: 'Not started',
        elapsedMin: 0,
        concentratedMin: 0,
        pausedMin: 0,
        pauseCount: 0,
        idleMin: 0,
        focusPct: 0,
        pauses: [],
      });
      continue;
    }

    const actualRunMin =
      sess.actual_duration_minutes && sess.actual_duration_minutes > 0
        ? sess.actual_duration_minutes
        : finishEv && finishEv.duration_seconds && finishEv.duration_seconds > 0
        ? Math.max(1, Math.round(finishEv.duration_seconds / 60))
        : startEv && finishEv
        ? Math.max(
            1,
            Math.round((new Date(finishEv.created_at).getTime() - new Date(startEv.created_at).getTime()) / 60000) -
              pausedMin
          )
        : plannedMin;

    // Conservative estimate of idle/drift ("sat without benefit"):
    // overrun beyond planned time + 1m per 2 pauses for re-entry focus lag
    const overrunMin = Math.max(0, actualRunMin - plannedMin);
    const reEntryLagMin = Math.min(actualRunMin, Math.floor(taskPauses.length / 2));
    const idleMin = overrunMin + reEntryLagMin;
    const concentratedMin = Math.max(0, actualRunMin - idleMin);
    const elapsedMin = concentratedMin + pausedMin + idleMin;
    const focusPct = elapsedMin > 0 ? Math.round((concentratedMin / elapsedMin) * 100) : 0;

    const startMinOfDay = startEv ? isoToMinOfDay(startEv.created_at) : parseClockToMin(sess.start_time);
    const endMinOfDay = finishEv
      ? isoToMinOfDay(finishEv.created_at)
      : startMinOfDay !== null
      ? startMinOfDay + elapsedMin
      : null;

    allPauses.push(...taskPauses);
    tasks.push({
      id: sess.id,
      title: sess.title,
      subject,
      status: sess.is_completed ? 'Finished' : 'In Progress',
      plannedMin,
      addedMin,
      addedCount,
      startMinOfDay,
      endMinOfDay,
      startLabel: startEv ? formatIsoClock(startEv.created_at) : startMinOfDay !== null ? formatMinOfDay(startMinOfDay) : '—',
      finishLabel: finishEv
        ? formatIsoClock(finishEv.created_at)
        : endMinOfDay !== null
        ? formatMinOfDay(endMinOfDay)
        : '—',
      elapsedMin,
      concentratedMin,
      pausedMin,
      pauseCount: taskPauses.length,
      idleMin,
      focusPct,
      pauses: taskPauses,
    });
  }

  // Break adherence (pairs break_start -> break_end events, if any)
  const breaks: StudyReportBreakSummary[] = [];
  const breakStarts = sortedEvents.filter((e) => e.event_type === 'break_start');
  const breakEnds = sortedEvents.filter((e) => e.event_type === 'break_end');
  breakStarts.forEach((bs, idx) => {
    const be = breakEnds.find(
      (e) =>
        e.session_id === bs.session_id &&
        new Date(e.created_at).getTime() >= new Date(bs.created_at).getTime()
    );
    if (!be) return;
    const actualMin = Math.max(
      1,
      Math.round((new Date(be.created_at).getTime() - new Date(bs.created_at).getTime()) / 60000)
    );
    const plannedMin = bs.planned_minutes || plannedBreakSessions[idx]?.duration_minutes || 15;
    breaks.push({
      label: bs.task_title || `Break ${idx + 1}`,
      plannedMin,
      actualMin,
      overrunMin: Math.max(0, actualMin - plannedMin),
    });
  });

  const finishedTasks = tasks.filter((t) => t.status === 'Finished');
  const activeTasks = tasks.filter((t) => t.elapsedMin > 0);
  const totalPlannedAllMin = studySessions.reduce((s, t) => s + (t.duration_minutes || 30), 0);
  const totalPlannedDoneMin = finishedTasks.reduce((s, t) => s + t.plannedMin, 0);
  const totalElapsedMin = activeTasks.reduce((s, t) => s + t.elapsedMin, 0);
  const totalConcentratedMin = activeTasks.reduce((s, t) => s + t.concentratedMin, 0);
  const totalPausedMin = activeTasks.reduce((s, t) => s + t.pausedMin, 0);
  const totalPauseCount = activeTasks.reduce((s, t) => s + t.pauseCount, 0);
  const totalIdleMin = activeTasks.reduce((s, t) => s + t.idleMin, 0);
  const totalAddedMin = allTimeAdded.reduce((s, a) => s + a.addedMin, 0);
  const totalAddedCount = allTimeAdded.length;
  const totalBreakOverrunMin = breaks.reduce((s, b) => s + b.overrunMin, 0);

  const focusScore =
    totalElapsedMin > 0 ? Math.min(100, Math.round((totalConcentratedMin / totalElapsedMin) * 100)) : 0;

  // Pause breakdown by source
  const sourceTotals = new Map<StudyPauseSource, { minutes: number; count: number }>();
  for (const p of allPauses) {
    const cur = sourceTotals.get(p.source) || { minutes: 0, count: 0 };
    cur.minutes += p.durationMin;
    cur.count += 1;
    sourceTotals.set(p.source, cur);
  }
  const pauseByReason = Array.from(sourceTotals.entries())
    .map(([key, v]) => ({
      key,
      label: pauseSourceLabel(key),
      minutes: v.minutes,
      count: v.count,
      pct: totalPausedMin > 0 ? Math.round((v.minutes / totalPausedMin) * 100) : 0,
    }))
    .sort((a, b) => b.minutes - a.minutes);

  // Hourly focus efficiency buckets
  const hourlyMap = new Map<number, { focused: number; elapsed: number }>();
  for (const t of activeTasks) {
    if (t.startMinOfDay === null) continue;
    const h = Math.floor(t.startMinOfDay / 60);
    const cur = hourlyMap.get(h) || { focused: 0, elapsed: 0 };
    cur.focused += t.concentratedMin;
    cur.elapsed += t.elapsedMin;
    hourlyMap.set(h, cur);
  }
  const hourlyFocus = Array.from(hourlyMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([h, v]) => ({
      label: `${String(h).padStart(2, '0')}h`,
      pct: v.elapsed > 0 ? Math.round((v.focused / v.elapsed) * 100) : 0,
    }));

  // Subject rollup
  const subjectMap = new Map<
    string,
    { focusedMin: number; pausedMin: number; elapsedMin: number; finished: number; total: number }
  >();
  for (const t of tasks) {
    const cur = subjectMap.get(t.subject) || {
      focusedMin: 0,
      pausedMin: 0,
      elapsedMin: 0,
      finished: 0,
      total: 0,
    };
    cur.total += 1;
    if (t.status === 'Finished') cur.finished += 1;
    cur.focusedMin += t.concentratedMin;
    cur.pausedMin += t.pausedMin;
    cur.elapsedMin += t.elapsedMin;
    subjectMap.set(t.subject, cur);
  }
  const subjects = Array.from(subjectMap.entries())
    .map(([name, v]) => ({
      name,
      focusedMin: v.focusedMin,
      pausedMin: v.pausedMin,
      finished: v.finished,
      total: v.total,
      focusPct: v.elapsedMin > 0 ? Math.round((v.focusedMin / v.elapsedMin) * 100) : 0,
    }))
    .sort((a, b) => b.focusedMin - a.focusedMin);

  // Study window
  const startMins = activeTasks.map((t) => t.startMinOfDay).filter((v): v is number => v !== null);
  const endMins = activeTasks.map((t) => t.endMinOfDay).filter((v): v is number => v !== null);
  const studyWindow =
    startMins.length > 0 && endMins.length > 0
      ? `${formatMinOfDay(Math.min(...startMins))} - ${formatMinOfDay(Math.max(...endMins))}`
      : 'No completed sessions yet';

  // Data-backed recommendations (never fabricated numbers)
  const recommendations: DailyStudyReportData['recommendations'] = [];
  if (hourlyFocus.length > 0) {
    const bestHour = [...hourlyFocus].sort((a, b) => b.pct - a.pct)[0];
    recommendations.push({
      num: '01',
      title: `Protect your ${bestHour.label} peak window`,
      body: `Your highest measured focus was ${bestHour.pct}% during the ${bestHour.label} hour. Schedule your hardest subject or exam revision in this slot tomorrow.`,
      tone: 'emerald',
    });
  } else {
    recommendations.push({
      num: '01',
      title: 'Start tracking live sessions for insights',
      body: 'Begin your first AI-planned lesson inside Study Mode to capture exact focus, pause counts, and peak concentration hours automatically.',
      tone: 'emerald',
    });
  }

  if (pauseByReason.length > 0) {
    const top = pauseByReason[0];
    recommendations.push({
      num: '02',
      title: `Reduce ${top.label.toLowerCase()} interruptions`,
      body:
        top.key === 'noise_guard'
          ? `Noise Guard triggered ${top.count} auto-pause(s) totaling ${top.minutes}m (${top.pct}% of paused time). Try headphones or a quieter desk window.`
          : top.key === 'webcam_away'
          ? `Leaving the desk caused ${top.count} auto-pause(s) totaling ${top.minutes}m (${top.pct}%). Keep water and notes within reach before starting.`
          : `Manual pauses accounted for ${top.minutes}m across ${top.count} stop(s) (${top.pct}%). Batch small errands into scheduled breaks.`,
      tone: 'rose',
    });
  } else {
    recommendations.push({
      num: '02',
      title: 'Zero interruptions recorded',
      body:
        totalElapsedMin > 0
          ? 'You finished your tracked sessions with no logged timer pauses. Keep using App Blocker + DND to protect that streak.'
          : 'When a timer pauses manually, by Noise Guard, or by Webcam Guard, Evolve records the exact reason and duration here.',
      tone: 'blue',
    });
  }

  const deferredCount = tasks.filter((t) => t.status === 'Deferred').length;
  recommendations.push({
    num: '03',
    title:
      totalBreakOverrunMin > 0
        ? 'Tighten break returns'
        : deferredCount > 0
        ? `Clear ${deferredCount} deferred lesson${deferredCount === 1 ? '' : 's'} first`
        : 'Keep session estimates realistic',
    body:
      totalBreakOverrunMin > 0
        ? `Breaks ran +${totalBreakOverrunMin}m over plan today. Returning promptly on the break alarm recovers significant study time.`
        : deferredCount > 0
        ? `${deferredCount} planned lesson${deferredCount === 1 ? ' was' : 's were'} not finished today. Consider moving ${deferredCount === 1 ? 'it' : 'them'} into tomorrow's morning block.`
        : 'All planned lessons stayed on track. Continue breaking 2+ hour sessions into 60–90 minute deep blocks for steady retention.',
    tone: 'blue',
  });

  return {
    studentName: studentName.trim() || 'Student',
    date,
    dateLabel,
    shortDate,
    examContext,
    studyWindow,
    focusScore,
    scoreLabel: totalElapsedMin > 0 ? getScoreLabel(focusScore) : 'No Sessions Yet',
    totalPlannedAllMin,
    totalPlannedDoneMin,
    totalElapsedMin,
    totalConcentratedMin,
    totalPausedMin,
    totalPauseCount,
    totalIdleMin,
    totalAddedMin,
    totalAddedCount,
    totalBreakOverrunMin,
    finishedCount: finishedTasks.length,
    totalTaskCount: studySessions.length,
    tasks,
    pauseLog: allPauses,
    timeAddedLog: allTimeAdded,
    breaks,
    pauseByReason,
    hourlyFocus,
    subjects,
    recommendations,
    hasEventLogs: events.length > 0,
  };
}

/** Formats a short Markdown caption to accompany the PDF inside the Parent Telegram Bot. */
export function buildStudyReportTelegramCaption(report: DailyStudyReportData): string {
  const safeName = report.studentName.replace(/[*_`[\]]/g, '');
  return [
    `📊 *Evolve Study Mode — Daily Report*`,
    `Student: ${safeName}`,
    `Date: ${report.shortDate}`,
    ``,
    `• Focus Score: *${report.focusScore}/100* (${report.scoreLabel})`,
    `• Concentrated: *${formatMinutesHM(report.totalConcentratedMin)}*`,
    `• Paused: *${report.totalPausedMin}m* (${report.totalPauseCount} pause${report.totalPauseCount === 1 ? '' : 's'})`,
    `• Lessons Finished: *${report.finishedCount}/${report.totalTaskCount}*`,
    report.totalAddedMin > 0
      ? `• Extra Time Added: *+${report.totalAddedMin}m* (${report.totalAddedCount}x)`
      : null,
    report.totalIdleMin > 0 ? `• Idle / Drift: *${report.totalIdleMin}m*` : null,
  ]
    .filter((l): l is string => l !== null)
    .join('\n');
}

/** Non-blocking client logger for Study Mode session & pause events. */
export async function logStudySessionEvent(
  supabase: SupabaseClient,
  payload: {
    userId: string;
    sessionId: string;
    taskTitle: string;
    subjectName?: string | null;
    eventDate: string;
    eventType: StudyEventType;
    pauseSource?: StudyPauseSource | null;
    pauseReason?: string | null;
    plannedMinutes?: number | null;
    durationSeconds?: number | null;
    metadata?: Record<string, unknown>;
  }
): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from('study_session_events')
      .insert({
        user_id: payload.userId,
        session_id: String(payload.sessionId),
        task_title: String(payload.taskTitle || 'Study Session').slice(0, 200),
        subject_name: payload.subjectName ? String(payload.subjectName).slice(0, 120) : null,
        event_date: payload.eventDate,
        event_type: payload.eventType,
        pause_source: payload.pauseSource ?? null,
        pause_reason: payload.pauseReason ? String(payload.pauseReason).slice(0, 240) : null,
        planned_minutes: payload.plannedMinutes ?? null,
        duration_seconds: payload.durationSeconds ?? null,
        metadata: payload.metadata ?? {},
      })
      .select('id')
      .single();
    if (error) {
      console.warn('[StudyReport] Event log warning:', error.message);
      return null;
    }
    return data?.id || null;
  } catch (err) {
    console.warn('[StudyReport] Event log error:', err);
    return null;
  }
}

/** Updates a previously logged manual pause event with the student's 1-tap reason. */
export async function updateStudyPauseReason(
  supabase: SupabaseClient,
  eventId: string,
  userId: string,
  reason: string
): Promise<void> {
  try {
    await supabase
      .from('study_session_events')
      .update({ pause_reason: reason.slice(0, 240) })
      .eq('id', eventId)
      .eq('user_id', userId);
  } catch (err) {
    console.warn('[StudyReport] Pause reason update failed:', err);
  }
}
