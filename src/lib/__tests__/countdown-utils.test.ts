import { describe, it, expect } from 'vitest';
import {
  splitExpiredAndUpcomingCountdowns,
  pickNextActiveCountdownId,
  computeWakingHoursRemaining,
  formatCountdownClockTime,
  formatShortDurationSummary,
  getCountdownUrgencyGuidance,
  getReflectionEncouragement,
  getSameDayCountdowns,
  matchCountdownFolderWorkload,
} from '../countdown-utils';
import type { CountdownEvent } from '@/types';

const makeEvent = (
  id: string,
  targetIso: string,
  overrides: Partial<CountdownEvent> = {}
): CountdownEvent => ({
  id,
  title: id,
  target_date: targetIso,
  category: 'exam',
  emoji: 'target',
  color: 'blue',
  is_pinned: false,
  reminder_intervals: ['1h'],
  triggered_reminders: [],
  created_at: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

describe('countdown-utils', () => {
  it('separates reached/expired countdowns and sorts upcoming chronologically', () => {
    const now = new Date('2026-12-28T10:16:00.000Z').getTime();
    const expired = makeEvent('french-al', '2026-12-28T06:30:00.000Z', { is_pinned: true });
    const exactNow = makeEvent('exact-now', '2026-12-28T10:16:00.000Z');
    const laterExam = makeEvent('physics', '2027-01-05T08:30:00.000Z');
    const soonerExam = makeEvent('math', '2026-12-30T08:30:00.000Z');

    const result = splitExpiredAndUpcomingCountdowns(
      [laterExam, expired, exactNow, soonerExam],
      now
    );

    expect(result.expired.map((e) => e.id)).toEqual(['french-al', 'exact-now']);
    expect(result.upcoming.map((e) => e.id)).toEqual(['math', 'physics']);
  });

  it('automatically advances to the next upcoming countdown when active one expires', () => {
    const now = new Date('2026-12-28T10:16:00.000Z').getTime();
    const expiredActive = makeEvent('french-al', '2026-12-28T06:30:00.000Z', { is_pinned: true });
    const nextExam = makeEvent('math', '2026-12-30T08:30:00.000Z');
    const futureExam = makeEvent('physics', '2027-01-05T08:30:00.000Z');

    const { upcoming } = splitExpiredAndUpcomingCountdowns(
      [expiredActive, futureExam, nextExam],
      now
    );

    expect(pickNextActiveCountdownId(upcoming, 'french-al')).toBe('math');
    expect(pickNextActiveCountdownId(upcoming, 'physics')).toBe('physics');
    expect(pickNextActiveCountdownId([], 'french-al')).toBeNull();
  });

  it('computes waking hours, urgency guidance, and formatted durations accurately', () => {
    expect(computeWakingHoursRemaining(0)).toBe(0);
    expect(computeWakingHoursRemaining(10 * 3_600_000)).toBe(10);
    expect(computeWakingHoursRemaining(72 * 3_600_000)).toBe(48);

    const now = new Date('2026-12-28T10:00:00.000Z').getTime();
    expect(formatShortDurationSummary('2026-12-30T16:00:00.000Z', now)).toBe('2d 6h left');
    expect(formatShortDurationSummary('2026-12-28T15:30:00.000Z', now)).toBe('5h 30m left');

    expect(getCountdownUrgencyGuidance(12 * 3_600_000, 'exam').label).toBe('Final Sprint');
    expect(getCountdownUrgencyGuidance(48 * 3_600_000, 'exam').label).toBe('High-Yield Window');
    expect(getCountdownUrgencyGuidance(120 * 3_600_000, 'exam').label).toBe('Steady Pace');

    const toughMsg = getReflectionEncouragement('tough', 'French AL Exam', 'Physics Exam', '2d 6h left');
    expect(toughMsg).toContain('French AL Exam');
    expect(toughMsg).toContain('Physics Exam');
  });

  it('matches countdown titles to pending subject folder tasks cleanly', () => {
    const folders = [
      { id: 'f-fr', name: 'French AL', is_archived: false },
      { id: 'f-ph', name: 'Physics Revision', is_archived: false },
      { id: 'f-arch', name: 'French Old', is_archived: true },
    ];
    const tasks = [
      { folder_id: 'f-fr', status: 'todo' as const, estimated_duration: 45 },
      { folder_id: 'f-fr', status: 'in_progress' as const, estimated_duration: 30 },
      { folder_id: 'f-fr', status: 'done' as const, estimated_duration: 60 },
      { folder_id: 'f-ph', status: 'done' as const, estimated_duration: 40 },
    ];

    const match = matchCountdownFolderWorkload('French AL Exam', folders, tasks);
    expect(match).toEqual({
      folderId: 'f-fr',
      folderName: 'French AL',
      pendingCount: 2,
      totalMinutes: 75,
    });

    expect(matchCountdownFolderWorkload('Physics Midterm', folders, tasks)).toBeNull();
  });

  it('detects and chronologically sorts multiple exams on the same local calendar day', () => {
    const events = [
      { id: 'e2', target_date: new Date(2027, 0, 2, 11, 0).toISOString() },
      { id: 'e1', target_date: new Date(2027, 0, 2, 8, 30).toISOString() },
      { id: 'e3', target_date: new Date(2027, 0, 3, 8, 30).toISOString() },
    ];
    const sameDay = getSameDayCountdowns(events, events[0]);
    expect(sameDay.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(formatCountdownClockTime(events[1].target_date)).toMatch(/8:30/);
    expect(getSameDayCountdowns(events, events[2]).map((e) => e.id)).toEqual(['e3']);
  });
});
