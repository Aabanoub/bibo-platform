import { describe, expect, it, vi } from 'vitest';
import { evaluateNoiseLevel, playNoiseAlertSound } from '../noise-detector';

describe('evaluateNoiseLevel', () => {
  it('transitions gradually from emerald green to yellow, orange, and red at threshold', () => {
    const quiet = evaluateNoiseLevel(4, 32);
    expect(quiet.zone).toBe('green');
    expect(quiet.isRed).toBe(false);
    expect(quiet.hue).toBeGreaterThan(110);

    const moderate = evaluateNoiseLevel(16, 32);
    expect(moderate.zone).toBe('yellow');
    expect(moderate.isRed).toBe(false);
    expect(moderate.hue).toBeLessThan(quiet.hue);

    const rising = evaluateNoiseLevel(26, 32);
    expect(rising.zone).toBe('orange');
    expect(rising.isRed).toBe(false);
    expect(rising.hue).toBeLessThan(moderate.hue);

    const loud = evaluateNoiseLevel(32, 32);
    expect(loud.zone).toBe('red');
    expect(loud.isRed).toBe(true);
    expect(loud.hue).toBe(0);
    expect(loud.meterPercent).toBe(100);
  });

  it('respects custom sensitivity thresholds cleanly', () => {
    expect(evaluateNoiseLevel(22, 22).isRed).toBe(true);
    expect(evaluateNoiseLevel(22, 46).zone).toBe('yellow');
  });

  it('plays multi-tone alarm burst cleanly using shared AudioContext', () => {
    const starts: number[] = [];
    const mockCtx = {
      state: 'running',
      currentTime: 0,
      destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      createOscillator: () => ({
        type: 'sine',
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: (t: number) => starts.push(t),
        stop: vi.fn(),
      }),
      createGain: () => ({
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      }),
    } as unknown as AudioContext;

    vi.stubGlobal('window', {});
    playNoiseAlertSound(mockCtx);
    vi.unstubAllGlobals();

    expect(starts.length).toBe(6);
    expect(mockCtx.close).not.toHaveBeenCalled();
  });
});
