import { describe, expect, it } from 'vitest';
import {
  normalizeExamClockTime,
  normalizeExamTableResult,
} from '@/lib/exam-table';

describe('exam-table OCR normalizer', () => {
  it('normalizes 12h, 24h, and Arabic AM/PM clock times accurately', () => {
    expect(normalizeExamClockTime('9:30 AM')).toBe('09:30');
    expect(normalizeExamClockTime('1:15 PM')).toBe('13:15');
    expect(normalizeExamClockTime('12:00 AM')).toBe('00:00');
    expect(normalizeExamClockTime('10:00 ص')).toBe('10:00');
    expect(normalizeExamClockTime('2:30 م')).toBe('14:30');
    expect(normalizeExamClockTime('')).toBe('09:00');
  });

  it('sorts, deduplicates, and computes daysLeft for extracted exam rows', () => {
    const now = new Date(2026, 11, 24, 10, 0, 0); // Dec 24, 2026
    const result = normalizeExamTableResult(
      {
        table_title: 'Finals Term 1',
        exams: [
          {
            subject: 'Physics',
            date: '2026-12-30',
            start_time: '1:00 PM',
            duration_minutes: 180,
            location: 'Hall A',
          },
          {
            subject: 'Organic Chemistry',
            date: '2026-12-27',
            start_time: '9:00 AM',
            location: 'Main Building',
          },
          {
            subject: 'Organic Chemistry',
            date: '2026-12-27',
            start_time: '09:00',
          },
          {
            subject: 'Missing Date Subject',
            date: 'invalid',
          },
        ],
      },
      now
    );

    expect(result.tableTitle).toBe('Finals Term 1');
    expect(result.exams).toHaveLength(2);
    expect(result.exams[0]).toMatchObject({
      subject: 'Organic Chemistry',
      date: '2026-12-27',
      startTime: '09:00',
      daysLeft: 3,
      location: 'Main Building',
    });
    expect(result.exams[1]).toMatchObject({
      subject: 'Physics',
      date: '2026-12-30',
      startTime: '13:00',
      durationMinutes: 180,
      daysLeft: 6,
    });
  });
});
