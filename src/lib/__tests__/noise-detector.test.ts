import { describe, expect, it } from 'vitest';
import { evaluateNoiseLevel } from '../noise-detector';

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
});
