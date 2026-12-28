import type { CountdownEvent } from '@/types';

export interface CountdownPartition {
  expired: CountdownEvent[];
  upcoming: CountdownEvent[];
}

/**
 * Splits countdown events into expired (`target_date <= nowMs`) and remaining
 * upcoming (`target_date > nowMs`) events, sorting upcoming chronologically.
 */
export function splitExpiredAndUpcomingCountdowns(
  events: CountdownEvent[],
  nowMs: number = Date.now()
): CountdownPartition {
  const expired: CountdownEvent[] = [];
  const upcoming: CountdownEvent[] = [];

  for (const ev of events) {
    const targetMs = new Date(ev.target_date).getTime();
    if (Number.isFinite(targetMs) && targetMs <= nowMs) {
      expired.push(ev);
    } else {
      upcoming.push(ev);
    }
  }

  upcoming.sort((a, b) => {
    const aMs = new Date(a.target_date).getTime();
    const bMs = new Date(b.target_date).getTime();
    if (!Number.isFinite(aMs) && !Number.isFinite(bMs)) return 0;
    if (!Number.isFinite(aMs)) return 1;
    if (!Number.isFinite(bMs)) return -1;
    return aMs - bMs;
  });

  return { expired, upcoming };
}

/**
 * Picks which upcoming countdown event should be displayed next:
 * preserves `preferredId` if still upcoming; otherwise selects a pinned upcoming
 * event or falls back to the soonest chronological countdown (`upcoming[0]`).
 */
export function pickNextActiveCountdownId(
  upcoming: CountdownEvent[],
  preferredId?: string | null
): string | null {
  if (upcoming.length === 0) return null;
  if (preferredId && upcoming.some((ev) => ev.id === preferredId)) {
    return preferredId;
  }
  const pinned = upcoming.find((ev) => ev.is_pinned);
  return pinned ? pinned.id : upcoming[0].id;
}
