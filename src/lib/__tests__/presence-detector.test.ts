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
  it('scores identical and slight exposure-flicker seated frames as present (>= 72)', () => {
    const baseFrame = makeSolidFrame(80, 100, 130);
    // Subtle exposure flicker (+6 RGB) while sitting still reading
    const flickerFrame = makeSolidFrame(86, 106, 136);

    const baseSig = extractCenterSignature(baseFrame);
    const flickerSig = extractCenterSignature(flickerFrame);

    expect(computeSilhouetteSimilarity(baseSig, baseSig)).toBe(100);
    expect(computeSilhouetteSimilarity(baseSig, flickerSig)).toBeGreaterThanOrEqual(85);
  });

  it('drops sharply below 72 when user leaves a similarly-toned chair/room', () => {
    // Subtle real-world case: user wearing dark neutral shirt in front of grey wall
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

  it('drops well below 72 when user with bright shirt/face leaves frame', () => {
    const seatedFrame = makeSolidFrame(40, 45, 55);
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

    expect(computeSilhouetteSimilarity(seatedSig, emptySig)).toBeLessThan(35);
  });
});
