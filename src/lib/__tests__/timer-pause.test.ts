import { describe, expect, it } from 'vitest';
import {
  computeTotalPausedSeconds,
  formatPausedDuration,
} from '@/lib/timer-pause';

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
});
