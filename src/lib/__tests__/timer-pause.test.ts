import { describe, expect, it } from 'vitest';
import {
  computeTotalPausedSeconds,
  formatPausedDuration,
} from '@/lib/timer-pause';
import { computeAdjustedTimerState } from '@/lib/active-timer-sync';

describe('timer-pause', () => {
  it('computes accurate wall-clock total paused seconds across active and banked pauses', () => {
    expect(
      computeTotalPausedSeconds({ bankedSeconds: 180, pausedSinceMs: null }, 1_000_000)
    ).toBe(180);

    // Banked 2 min + currently paused for 10 min (600s) => 720s (12 min)
    expect(
      computeTotalPausedSeconds(
        { bankedSeconds: 120, pausedSinceMs: 1_000_000 },
        1_600_000
      )
    ).toBe(720);

    // Never returns negative when system clock drifts backward
    expect(
      computeTotalPausedSeconds(
        { bankedSeconds: 30, pausedSinceMs: 2_000_000 },
        1_900_000
      )
    ).toBe(30);
  });

  it('formats paused duration clearly for seconds, minutes, and hours', () => {
    expect(formatPausedDuration(0)).toBe('0s');
    expect(formatPausedDuration(42)).toBe('42s');
    expect(formatPausedDuration(600)).toBe('10m 00s');
    expect(formatPausedDuration(615)).toBe('10m 15s');
    expect(formatPausedDuration(3725)).toBe('1h 02m 05s');
  });

  it('preserves paused_seconds and paused_at for cross-device sync', () => {
    const paused = computeAdjustedTimerState({
      session_id: 's-1',
      session_type: 'task',
      title: 'English AL',
      duration_minutes: 120,
      total_seconds: 7200,
      seconds_left: 5400,
      is_running: false,
      started_at: '2026-12-29T17:00:00Z',
      updated_at: '2026-12-29T17:30:00Z',
      paused_seconds: 120,
      paused_at: '2026-12-29T17:28:00Z',
    });
    expect(paused.pausedSeconds).toBe(120);
    expect(paused.pausedAt).toBe('2026-12-29T17:28:00Z');

    const running = computeAdjustedTimerState({
      session_id: 's-1',
      session_type: 'task',
      title: 'English AL',
      duration_minutes: 120,
      total_seconds: 7200,
      seconds_left: 5400,
      is_running: true,
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      paused_seconds: 264,
      paused_at: '2026-12-29T17:28:00Z',
    });
    expect(running.pausedSeconds).toBe(264);
    expect(running.pausedAt).toBeNull();
    expect(running.updatedAt).toBeTruthy();

    // Corrupt future paused_at or out-of-range seconds_left are clamped safely
    const futurePaused = computeAdjustedTimerState({
      session_id: 's-2',
      session_type: 'task',
      title: 'Clamp Test',
      duration_minutes: 60,
      total_seconds: 3600,
      seconds_left: 99999,
      is_running: false,
      started_at: '2026-12-29T17:00:00Z',
      updated_at: '2026-12-29T17:30:00Z',
      paused_seconds: 47,
      paused_at: new Date(Date.now() + 3600_000).toISOString(),
    });
    expect(futurePaused.secondsLeft).toBe(3600);
    expect(futurePaused.pausedAt).toBe('2026-12-29T17:30:00Z');
  });
});
