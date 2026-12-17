/**
 * Local & timezone-safe YYYY-MM-DD date utilities.
 * Avoids UTC midnight slippage (`.toISOString().split('T')[0]`) for UTC+ and UTC- users.
 */

/** Returns a date formatted as local `YYYY-MM-DD` without UTC timezone shifting. */
export function toLocalDateStr(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Computes a local `YYYY-MM-DD` date string shifted forward/backward by `offsetDays` from `base`. */
export function getLocalDayOffsetStr(offsetDays: number, base: Date = new Date()): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays);
  return toLocalDateStr(d);
}

/**
 * Formats a Date as YYYY-MM-DD in a specific IANA timezone (server-safe).
 * Uses 'Africa/Cairo' by default when running on UTC serverless runtimes.
 */
export function getDateStrInTimeZone(
  timeZone: string = 'Africa/Cairo',
  d: Date = new Date()
): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return toLocalDateStr(d);
  }
}

/**
 * Parses a YYYY-MM-DD or Date into local midnight without UTC date shift.
 */
export function parseLocalDate(input: Date | string): Date {
  if (input instanceof Date) {
    return new Date(input.getFullYear(), input.getMonth(), input.getDate());
  }
  const isoPart = String(input).trim().slice(0, 10);
  const match = isoPart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}
