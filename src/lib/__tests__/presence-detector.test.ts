import { describe, expect, it } from 'vitest';
import {
  computeSilhouetteSimilarity,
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
  it('scores identical and brightness-shifted seated frames as high similarity', () => {
    const baseFrame = makeSolidFrame(80, 100, 130);
    // Simulate room slightly brightening by +20 while user sits still
    const brighterFrame = makeSolidFrame(100, 120, 150);

    const baseSig = extractCenterSignature(baseFrame);
    const brightSig = extractCenterSignature(brighterFrame);

    expect(computeSilhouetteSimilarity(baseSig, baseSig)).toBe(100);
    expect(computeSilhouetteSimilarity(baseSig, brightSig)).toBeGreaterThanOrEqual(90);
  });

  it('drops similarity sharply when user leaves center frame (empty chair/background)', () => {
    const seatedFrame = makeSolidFrame(40, 45, 55);
    // Paint bright skin/shirt silhouette in upper/lower center
    for (let y = 10; y < 44; y++) {
      for (let x = 20; x < 44; x++) {
        const idx = (y * 64 + x) * 4;
        seatedFrame[idx] = 210;
        seatedFrame[idx + 1] = 170;
        seatedFrame[idx + 2] = 145;
      }
    }
    const emptyChairFrame = makeSolidFrame(42, 46, 54);

    const seatedSig = extractCenterSignature(seatedFrame);
    const emptySig = extractCenterSignature(emptyChairFrame);

    expect(computeSilhouetteSimilarity(seatedSig, emptySig)).toBeLessThan(40);
  });
});
