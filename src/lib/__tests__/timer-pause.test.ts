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

  it('uses server ends_at and server_now to cancel skewed device clocks', () => {
    const localNow = Date.now();
    // Simulate a device whose local clock is 5 minutes BEHIND Postgres server_now
    const serverNowMs = localNow + 5 * 60_000;
    const serverNowIso = new Date(serverNowMs).toISOString();
    // True remaining time on Postgres is exactly 1800s (30m)
    const endsAtIso = new Date(serverNowMs + 1800_000).toISOString();

    const stateBehind = computeAdjustedTimerState(
      {
        session_id: 's-srv-1',
        session_type: 'task',
        title: 'Physics',
        duration_minutes: 60,
        total_seconds: 3600,
        seconds_left: 3600, // deliberately stale column value; ends_at must win!
        is_running: true,
        started_at: new Date(serverNowMs - 1800_000).toISOString(),
        ends_at: endsAtIso,
        updated_at: serverNowIso,
        paused_seconds: 90,
        paused_at: null,
      },
      serverNowIso
    );

    expect(stateBehind.secondsLeft).toBe(1800);
    expect(stateBehind.endsAt).toBe(endsAtIso);
    expect(stateBehind.pausedSeconds).toBe(90);
    expect(stateBehind.isRunning).toBe(true);
    expect(stateBehind.isFinished).toBe(false);
    expect(Math.abs(stateBehind.serverClockOffsetMs - 5 * 60_000)).toBeLessThan(1500);

    // Simulate a Realtime update arriving without server_now using the calibrated offset
    const realtimeWithoutServerNow = computeAdjustedTimerState(
      {
        session_id: 's-srv-1',
        session_type: 'task',
        title: 'Physics',
        duration_minutes: 60,
        total_seconds: 3600,
        seconds_left: 3600,
        is_running: true,
        started_at: new Date(serverNowMs - 1800_000).toISOString(),
        ends_at: endsAtIso,
        updated_at: serverNowIso,
        paused_seconds: 90,
        paused_at: null,
      },
      null,
      stateBehind.serverClockOffsetMs
    );
    expect(realtimeWithoutServerNow.secondsLeft).toBeGreaterThanOrEqual(1799);
    expect(realtimeWithoutServerNow.secondsLeft).toBeLessThanOrEqual(1800);

    // Simulate a device whose local clock is 3 minutes AHEAD of Postgres server_now
    const serverNowBehindMs = localNow - 3 * 60_000;
    const serverNowBehindIso = new Date(serverNowBehindMs).toISOString();
    const endsAtBehindIso = new Date(serverNowBehindMs + 420_000).toISOString(); // 7m left on server

    const stateAhead = computeAdjustedTimerState(
      {
        session_id: 's-srv-2',
        session_type: 'task',
        title: 'Chemistry',
        duration_minutes: 30,
        total_seconds: 1800,
        seconds_left: 1800,
        is_running: true,
        started_at: serverNowBehindIso,
        ends_at: endsAtBehindIso,
        updated_at: serverNowBehindIso,
        paused_seconds: 0,
        paused_at: null,
      },
      serverNowBehindIso
    );
    expect(stateAhead.secondsLeft).toBe(420);
    expect(Math.abs(stateAhead.serverClockOffsetMs + 3 * 60_000)).toBeLessThan(1500);
  });
});
