import { describe, expect, it } from 'vitest';
import type { DailyScheduleItem } from '@/types';
import {
  buildDailyStudyReportData,
  buildStudyReportTelegramCaption,
  formatMinutesHM,
  type StudySessionEventRow,
} from '../study-report';
import { isValidTelegramChatId } from '../telegram-client';

function makeSession(overrides: Partial<DailyScheduleItem>): DailyScheduleItem {
  return {
    id: 'sess-1',
    user_id: 'u1',
    task_id: null,
    date: '2026-12-30',
    start_time: '09:00',
    end_time: '10:30',
    duration_minutes: 90,
    session_type: 'study',
    title: 'English AL Essay Drills',
    difficulty: 'hard',
    is_completed: true,
    is_locked: false,
    actual_duration_minutes: 94,
    sort_order: 1,
    notes: null,
    created_at: '2026-12-30T07:00:00Z',
    updated_at: '2026-12-30T09:00:00Z',
    ...overrides,
  } as DailyScheduleItem;
}

function makeEvent(overrides: Partial<StudySessionEventRow>): StudySessionEventRow {
  return {
    id: crypto.randomUUID(),
    user_id: 'u1',
    session_id: 'sess-1',
    task_title: 'English AL Essay Drills',
    subject_name: 'English AL',
    event_date: '2026-12-30',
    event_type: 'start',
    pause_source: null,
    pause_reason: null,
    planned_minutes: 90,
    duration_seconds: null,
    created_at: '2026-12-30T07:00:00Z',
    ...overrides,
  };
}

describe('study-report', () => {
  it('validates Telegram chat IDs strictly', () => {
    expect(isValidTelegramChatId('1137530616')).toBe(true);
    expect(isValidTelegramChatId('-1001234567890')).toBe(true);
    expect(isValidTelegramChatId('123')).toBe(false);
    expect(isValidTelegramChatId('@studymode123bot')).toBe(false);
    expect(isValidTelegramChatId('')).toBe(false);
  });

  it('formats minutes compactly', () => {
    expect(formatMinutesHM(0)).toBe('0m');
    expect(formatMinutesHM(45)).toBe('45m');
    expect(formatMinutesHM(120)).toBe('2h');
    expect(formatMinutesHM(135)).toBe('2h 15m');
  });

  it('pairs pause/resume events and aggregates reasons accurately', () => {
    const sessions = [
      makeSession({ id: 's1', title: 'Essay Drills', duration_minutes: 90, actual_duration_minutes: 92 }),
      makeSession({ id: 's2', title: 'French Grammar', duration_minutes: 45, is_completed: false, actual_duration_minutes: undefined }),
    ];
    const events: StudySessionEventRow[] = [
      makeEvent({ session_id: 's1', event_type: 'start', created_at: '2026-12-30T07:00:00Z' }),
      makeEvent({
        session_id: 's1',
        event_type: 'pause',
        pause_source: 'noise_guard',
        pause_reason: 'Street traffic 74 dB',
        created_at: '2026-12-30T07:30:00Z',
      }),
      makeEvent({ session_id: 's1', event_type: 'resume', created_at: '2026-12-30T07:36:00Z' }),
      makeEvent({
        session_id: 's1',
        event_type: 'pause',
        pause_source: 'manual',
        pause_reason: 'Water / Drink',
        created_at: '2026-12-30T08:00:00Z',
      }),
      makeEvent({ session_id: 's1', event_type: 'resume', created_at: '2026-12-30T08:04:00Z' }),
      makeEvent({ session_id: 's1', event_type: 'finish', duration_seconds: 92 * 60, created_at: '2026-12-30T08:42:00Z' }),
    ];

    const report = buildDailyStudyReportData({
      date: '2026-12-30',
      studentName: 'Abanoub',
      sessions,
      events,
    });

    expect(report.finishedCount).toBe(1);
    expect(report.totalTaskCount).toBe(2);
    expect(report.totalPauseCount).toBe(2);
    expect(report.totalPausedMin).toBe(10); // 6m noise + 4m manual
    expect(report.pauseByReason[0].key).toBe('noise_guard');
    expect(report.pauseByReason[0].minutes).toBe(6);
    expect(report.pauseByReason[1].key).toBe('manual');
    expect(report.pauseByReason[1].minutes).toBe(4);
    expect(report.totalConcentratedMin + report.totalPausedMin + report.totalIdleMin).toBe(report.totalElapsedMin);

    const caption = buildStudyReportTelegramCaption(report);
    expect(caption).toContain('Focus Score');
    expect(caption).toContain('Paused: *10m* (2 pauses)');
  });

  it('aggregates +5m / +10m time_added extension events per task and in report totals', () => {
    const sessions = [makeSession({ id: 's1', title: 'Physics Review', duration_minutes: 60, actual_duration_minutes: 75 })];
    const events: StudySessionEventRow[] = [
      makeEvent({ session_id: 's1', event_type: 'start', created_at: '2026-12-30T09:00:00Z' }),
      makeEvent({
        session_id: 's1',
        event_type: 'time_added',
        duration_seconds: 300,
        metadata: { addedMinutes: 5 },
        created_at: '2026-12-30T10:00:00Z',
      }),
      makeEvent({
        session_id: 's1',
        event_type: 'time_added',
        duration_seconds: 600,
        metadata: { addedMinutes: 10 },
        created_at: '2026-12-30T10:05:00Z',
      }),
      makeEvent({ session_id: 's1', event_type: 'finish', duration_seconds: 75 * 60, created_at: '2026-12-30T10:15:00Z' }),
    ];

    const report = buildDailyStudyReportData({
      date: '2026-12-30',
      studentName: 'Abanoub',
      sessions,
      events,
    });

    expect(report.totalAddedMin).toBe(15);
    expect(report.totalAddedCount).toBe(2);
    expect(report.tasks[0].addedMin).toBe(15);
    expect(report.tasks[0].addedCount).toBe(2);
    expect(report.timeAddedLog).toHaveLength(2);
    expect(buildStudyReportTelegramCaption(report)).toContain('Extra Time Added: *+15m* (2x)');
  });

  it('handles empty days gracefully with zero score and no NaN values', () => {
    const report = buildDailyStudyReportData({
      date: '2026-12-30',
      studentName: 'Student',
      sessions: [],
      events: [],
    });

    expect(report.focusScore).toBe(0);
    expect(report.totalElapsedMin).toBe(0);
    expect(report.totalPauseCount).toBe(0);
    expect(report.recommendations.length).toBeGreaterThanOrEqual(2);
  });
});
