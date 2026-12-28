import { describe, expect, it } from 'vitest';
import {
  getDateStrInTimeZone,
  getLocalDayOffsetStr,
  parseLocalDate,
  toLocalDateStr,
} from '@/lib/date-utils';

describe('date-utils', () => {
  it('formats local dates without shifting to UTC day', () => {
    const d = new Date(2026, 4, 9, 23, 45, 0); // May 9, 2026 23:45 local
    expect(toLocalDateStr(d)).toBe('2026-05-09');
  });

  it('computes forward and backward day offsets across month boundaries', () => {
    const base = new Date(2026, 2, 1); // March 1, 2026 (non-leap year)
    expect(getLocalDayOffsetStr(-1, base)).toBe('2026-02-28');
    expect(getLocalDayOffsetStr(31, base)).toBe('2026-04-01');
  });

  it('formats a Date in an explicit IANA timezone and falls back safely on invalid TZ', () => {
    // 2026-06-15T22:30:00Z is already 2026-06-16 in Africa/Cairo (UTC+3 DST or UTC+2) -> 2026-06-16 00:30/01:30
    const instant = new Date('2026-06-15T22:30:00.000Z');
    expect(getDateStrInTimeZone('Africa/Cairo', instant)).toBe('2026-06-16');

    const fallback = getDateStrInTimeZone('Invalid/Timezone', instant);
    expect(fallback).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('parses YYYY-MM-DD and midnight-UTC strings at local midnight without UTC drift', () => {
    const parsed = parseLocalDate('2026-11-05');
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(10);
    expect(parsed.getDate()).toBe(5);
    expect(parsed.getHours()).toBe(0);
    expect(parsed.getMinutes()).toBe(0);

    const parsedMidnightIso = parseLocalDate('2026-11-05T00:00:00+00:00');
    expect(parsedMidnightIso.getFullYear()).toBe(2026);
    expect(parsedMidnightIso.getMonth()).toBe(10);
    expect(parsedMidnightIso.getDate()).toBe(5);
  });

  it('converts non-midnight UTC timestamps into the local timezone day instead of slicing YYYY-MM-DD', () => {
    const ts = '2026-12-27T22:00:00+00:00';
    const expected = new Date(ts);
    const parsed = parseLocalDate(ts);
    expect(parsed.getFullYear()).toBe(expected.getFullYear());
    expect(parsed.getMonth()).toBe(expected.getMonth());
    expect(parsed.getDate()).toBe(expected.getDate());
  });
});
