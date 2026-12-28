import { describe, it, expect } from 'vitest';
import {
  splitExpiredAndUpcomingCountdowns,
  pickNextActiveCountdownId,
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
});
