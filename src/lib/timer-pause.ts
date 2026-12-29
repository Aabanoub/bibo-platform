export interface PersistedTimerPause {
  /** Total banked seconds already spent paused in earlier pauses for this session. */
  bankedSeconds: number;
  /** Epoch ms when the current pause began, or null when currently running. */
  pausedSinceMs: number | null;
}

const STORAGE_PREFIX = 'evolve_timer_pause_v1_';

export function getPauseStorageKey(sessionId: string): string {
  return `${STORAGE_PREFIX}${sessionId}`;
}

export function computeTotalPausedSeconds(
  state: PersistedTimerPause,
  nowMs: number = Date.now()
): number {
  const banked = Math.max(0, Math.floor(state.bankedSeconds || 0));
  if (!state.pausedSinceMs || !Number.isFinite(state.pausedSinceMs)) {
    return banked;
  }
  const activeDelta = Math.max(0, Math.floor((nowMs - state.pausedSinceMs) / 1000));
  return banked + activeDelta;
}

export function formatPausedDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

export function loadPersistedPause(sessionId: string): PersistedTimerPause {
  if (typeof window === 'undefined' || !sessionId) {
    return { bankedSeconds: 0, pausedSinceMs: null };
  }
  try {
    const raw = window.localStorage.getItem(getPauseStorageKey(sessionId));
    if (!raw) return { bankedSeconds: 0, pausedSinceMs: null };
    const parsed = JSON.parse(raw) as Partial<PersistedTimerPause>;
    return {
      bankedSeconds:
        typeof parsed.bankedSeconds === 'number' && Number.isFinite(parsed.bankedSeconds)
          ? Math.max(0, Math.floor(parsed.bankedSeconds))
          : 0,
      pausedSinceMs:
        typeof parsed.pausedSinceMs === 'number' && Number.isFinite(parsed.pausedSinceMs)
          ? parsed.pausedSinceMs
          : null,
    };
  } catch {
    return { bankedSeconds: 0, pausedSinceMs: null };
  }
}

export function savePersistedPause(sessionId: string, state: PersistedTimerPause): void {
  if (typeof window === 'undefined' || !sessionId) return;
  try {
    window.localStorage.setItem(getPauseStorageKey(sessionId), JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function clearPersistedPause(sessionId: string): void {
  if (typeof window === 'undefined' || !sessionId) return;
  try {
    window.localStorage.removeItem(getPauseStorageKey(sessionId));
  } catch {
    // ignore storage errors
  }
}
