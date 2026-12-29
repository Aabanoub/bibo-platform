import { describe, expect, it } from 'vitest';
import {
  computeSilhouetteSimilarity,
  evaluateDeskPresence,
  extractCenterSignature,
} from '@/lib/presence-detector';

function makeSolidFrame(r: number, g: number, b: number, width = 64, height = 48): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = 255;
  }
  return buf;
}

describe('presence-detector', () => {
  it('scores identical and slight exposure-flicker seated frames as present (>= 72)', () => {
    const baseFrame = makeSolidFrame(80, 100, 130);
    const flickerFrame = makeSolidFrame(86, 106, 136);

    const baseSig = extractCenterSignature(baseFrame);
    const flickerSig = extractCenterSignature(flickerFrame);

    expect(computeSilhouetteSimilarity(baseSig, baseSig)).toBe(100);
    expect(computeSilhouetteSimilarity(baseSig, flickerSig)).toBeGreaterThanOrEqual(85);
  });

  it('drops sharply below 72 when user leaves a similarly-toned chair/room', () => {
    const seatedFrame = makeSolidFrame(90, 92, 96);
    for (let y = 10; y < 44; y++) {
      for (let x = 22; x < 42; x++) {
        const idx = (y * 64 + x) * 4;
        seatedFrame[idx] = 62;
        seatedFrame[idx + 1] = 65;
        seatedFrame[idx + 2] = 72;
      }
    }
    const emptyChairFrame = makeSolidFrame(90, 92, 96);

    const seatedSig = extractCenterSignature(seatedFrame);
    const emptySig = extractCenterSignature(emptyChairFrame);

    expect(computeSilhouetteSimilarity(seatedSig, emptySig)).toBeLessThan(65);
  });

  it('keeps timer running as Writing/Head Down when student bows head but torso stays seated', () => {
    const reading = evaluateDeskPresence({
      headMatch: 35,
      torsoMatch: 86,
      faceVisible: false,
      threshold: 72,
      wasAway: false,
    });
    expect(reading.isPresent).toBe(true);
    expect(reading.zone).toBe('writing');
  });

  it('pauses ONLY when both head and torso leave the desk', () => {
    const reading = evaluateDeskPresence({
      headMatch: 32,
      torsoMatch: 38,
      faceVisible: false,
      threshold: 72,
      wasAway: false,
    });
    expect(reading.isPresent).toBe(false);
    expect(reading.zone).toBe('away');
  });
});
