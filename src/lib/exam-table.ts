import { getExamDaysLeft } from '@/lib/exam-survival';

export interface ParsedExamRow {
  subject: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM (24h)
  durationMinutes: number;
  location: string | null;
  notes: string | null;
  targetIso: string;
  daysLeft: number;
}

export interface ParsedExamTableResult {
  tableTitle: string;
  exams: ParsedExamRow[];
}

/**
 * Normalizes a 12-hour/24-hour or Arabic AM/PM (`ص`/`م`) clock string into
 * strict `HH:MM` 24-hour format, defaulting to `'09:00'` when missing or invalid.
 *
 * @param rawTime - Raw time string extracted by OCR/Vision (e.g. `'9:00 AM'`, `'13:30'`, `'1:00 م'`).
 * @returns Normalized `HH:MM` 24-hour string.
 */
export function normalizeExamClockTime(rawTime: unknown): string {
  if (typeof rawTime !== 'string' || !rawTime.trim()) return '09:00';
  const cleaned = rawTime.trim().toLowerCase();
  const match = cleaned.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|ص|م)?/i);
  if (!match) return '09:00';

  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  const meridiem = (match[3] || '').toLowerCase();

  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute < 0 || minute > 59) {
    return '09:00';
  }

  if ((meridiem === 'pm' || meridiem === 'م') && hour < 12) {
    hour += 12;
  } else if ((meridiem === 'am' || meridiem === 'ص') && hour === 12) {
    hour = 0;
  }

  if (hour < 0 || hour > 23) return '09:00';
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Converts a local calendar `YYYY-MM-DD` and `HH:MM` time in `timeZone`
 * into an accurate UTC ISO-8601 timestamp string.
 *
 * @param dateStr - Strict `YYYY-MM-DD` exam date.
 * @param timeStr - Strict `HH:MM` 24-hour start time.
 * @param timeZone - IANA timezone identifier (defaults to `'Africa/Cairo'`).
 * @returns ISO-8601 timestamp string.
 */
export function buildZonedIsoTimestamp(
  dateStr: string,
  timeStr: string,
  timeZone: string = 'Africa/Cairo'
): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);

  // Compute UTC offset of target timezone using UTC noon reference on the exam date
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(utcNoon);
  const tzH = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  const tzM = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const offsetMin = (tzH - 12) * 60 + tzM;

  const targetMs = Date.UTC(y, m - 1, d, hh, mm, 0) - offsetMin * 60_000;
  return new Date(targetMs).toISOString();
}

/**
 * Validates, deduplicates, and chronologically sorts exam rows returned from
 * Gemini Vision timetable OCR, computing days remaining until each exam.
 *
 * @param rawData - Raw JSON object parsed from Gemini Vision (`{ table_title, exams }`).
 * @param now - Optional reference date (defaults to `new Date()`).
 * @returns Normalized {@link ParsedExamTableResult}.
 */
export function normalizeExamTableResult(
  rawData: any,
  now: Date = new Date()
): ParsedExamTableResult {
  const tableTitle = String(rawData?.table_title || 'Exam Timetable').trim().slice(0, 100);
  const rawList = Array.isArray(rawData?.exams) ? rawData.exams : [];

  const seen = new Set<string>();
  const exams: ParsedExamRow[] = [];

  for (const row of rawList.slice(0, 40)) {
    const subject = String(row?.subject || row?.course || row?.title || '').trim();
    const dateRaw = String(row?.date || '').trim().slice(0, 10);
    if (!subject || !/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) continue;

    const startTime = normalizeExamClockTime(row?.start_time || row?.time);
    const dedupeKey = `${subject.toLowerCase()}::${dateRaw}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const rawDur = Number(row?.duration_minutes || row?.duration || 120);
    const durationMinutes =
      Number.isFinite(rawDur) && rawDur >= 15 && rawDur <= 480 ? Math.round(rawDur) : 120;

    const location = row?.location ? String(row.location).trim().slice(0, 120) : null;
    const notes = row?.notes ? String(row.notes).trim().slice(0, 180) : null;

    exams.push({
      subject: subject.slice(0, 120),
      date: dateRaw,
      startTime,
      durationMinutes,
      location: location || null,
      notes: notes || null,
      targetIso: buildZonedIsoTimestamp(dateRaw, startTime),
      daysLeft: getExamDaysLeft(dateRaw, now),
    });
  }

  exams.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.startTime.localeCompare(b.startTime);
  });

  return { tableTitle, exams };
}
