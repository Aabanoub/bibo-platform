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
 * Parses a YYYY-MM-DD, midnight-UTC ISO date, or ISO timestamp into local midnight.
 * Pure YYYY-MM-DD and T00:00:00Z strings stay anchored to that calendar date, while
 * non-midnight timestamps (e.g. `2026-12-27T22:00:00+00:00` for Cairo midnight Dec 28)
 * resolve in the user's local timezone so dates never shift backward by a day.
 */
export function parseLocalDate(input: Date | string): Date {
  if (input instanceof Date) {
    return new Date(input.getFullYear(), input.getMonth(), input.getDate());
  }
  const str = String(input).trim();
  const dateOnlyMatch = str.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.000)?(?:Z|[+-]00:00)?)?$/i
  );
  if (dateOnlyMatch) {
    return new Date(
      Number(dateOnlyMatch[1]),
      Number(dateOnlyMatch[2]) - 1,
      Number(dateOnlyMatch[3])
    );
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) {
    const fallbackMatch = str.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (fallbackMatch) {
      return new Date(
        Number(fallbackMatch[1]),
        Number(fallbackMatch[2]) - 1,
        Number(fallbackMatch[3])
      );
    }
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}
