import { describe, expect, it } from 'vitest';
import {
  computeBestPoseMatch,
  computeShiftedBestPoseMatch,
  computeSilhouetteSimilarity,
  evaluateDeskPresence,
  evaluatePoseLandmarks,
  extractCenterSignature,
  extractTwoZoneSignature,
  type SimpleLandmark,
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

  it('matches any enrolled pose (center, down, up, left, right) while rejecting empty chair', () => {
    const paintPerson = (shiftX: number, shiftY: number) => {
      const f = makeSolidFrame(45, 50, 58);
      for (let y = Math.max(0, 10 + shiftY); y < Math.min(48, 46 + shiftY); y++) {
        for (let x = Math.max(0, 20 + shiftX); x < Math.min(64, 44 + shiftX); x++) {
          const idx = (y * 64 + x) * 4;
          f[idx] = 195;
          f[idx + 1] = 158;
          f[idx + 2] = 132;
        }
      }
      return extractTwoZoneSignature(f);
    };

    const enrolledPoses = [
      paintPerson(0, 0), // center
      paintPerson(0, 6), // looking down writing
      paintPerson(-10, 0), // turned left
      paintPerson(10, 0), // turned right
    ];

    const lookingLeft = paintPerson(-9, 1);
    const leftMatch = computeBestPoseMatch(enrolledPoses, lookingLeft);
    expect(leftMatch.torsoMatch).toBeGreaterThanOrEqual(72);

    const emptyChair = extractTwoZoneSignature(makeSolidFrame(45, 50, 58));
    const emptyMatch = computeBestPoseMatch(enrolledPoses, emptyChair);
    expect(emptyMatch.torsoMatch).toBeLessThan(35);
    expect(emptyMatch.headMatch).toBeLessThan(35);
  });

  it('keeps student PRESENT when leaning left or right anywhere in the frame, even with only a center pose', () => {
    const paintFrame = (shiftX: number, shiftY = 0) => {
      const f = makeSolidFrame(45, 50, 58);
      for (let y = Math.max(0, 8 + shiftY); y < Math.min(48, 46 + shiftY); y++) {
        for (let x = Math.max(0, 21 + shiftX); x < Math.min(64, 43 + shiftX); x++) {
          const idx = (y * 64 + x) * 4;
          f[idx] = 195;
          f[idx + 1] = 158;
          f[idx + 2] = 132;
        }
      }
      return f;
    };

    const centerOnlyPose = [extractTwoZoneSignature(paintFrame(0, 0))];

    // Lean left (-10 px) & lean right (+10 px) across frame
    const leanedLeft = paintFrame(-10, 0);
    const leftScore = computeShiftedBestPoseMatch(centerOnlyPose, leanedLeft);
    expect(
      evaluateDeskPresence({ ...leftScore, faceVisible: false, threshold: 72, wasAway: false })
        .isPresent
    ).toBe(true);

    const leanedRight = paintFrame(10, 0);
    const rightScore = computeShiftedBestPoseMatch(centerOnlyPose, leanedRight);
    expect(
      evaluateDeskPresence({ ...rightScore, faceVisible: false, threshold: 72, wasAway: false })
        .isPresent
    ).toBe(true);

    // Truly empty room (nobody anywhere in frame) MUST pause
    const emptyRoom = makeSolidFrame(45, 50, 58);
    const emptyScore = computeShiftedBestPoseMatch(centerOnlyPose, emptyRoom);
    expect(
      evaluateDeskPresence({ ...emptyScore, faceVisible: false, threshold: 72, wasAway: false })
        .isPresent
    ).toBe(false);
  });

  it('evaluates MediaPipe PoseLandmarker upper-body landmarks accurately across frame edges & empty room', () => {
    const makePose = (x: number, headVis: number, shoulderVis: number): SimpleLandmark[] => {
      const lms: SimpleLandmark[] = Array.from({ length: 13 }, () => ({ x, y: 0.5, visibility: 0 }));
      lms[0] = { x, y: 0.3, visibility: headVis }; // nose
      lms[11] = { x: x - 0.08, y: 0.6, visibility: shoulderVis }; // left shoulder
      lms[12] = { x: x + 0.08, y: 0.6, visibility: shoulderVis }; // right shoulder
      return lms;
    };

    // Empty frame -> away (PAUSES timer!)
    expect(evaluatePoseLandmarks([]).isPresent).toBe(false);
    expect(evaluatePoseLandmarks([]).zone).toBe('away');

    // Leaning far left (x=0.12) -> STILL PRESENT
    const farLeft = evaluatePoseLandmarks([makePose(0.12, 0.92, 0.88)]);
    expect(farLeft.isPresent).toBe(true);
    expect(farLeft.zone).toBe('present');
    expect(farLeft.method).toBe('mediapipe');

    // Leaning far right (x=0.88) -> STILL PRESENT
    const farRight = evaluatePoseLandmarks([makePose(0.88, 0.89, 0.85)]);
    expect(farRight.isPresent).toBe(true);

    // Head bowed down writing (head hidden, shoulders visible) -> WRITING / PRESENT
    const writing = evaluatePoseLandmarks([makePose(0.5, 0.15, 0.9)]);
    expect(writing.isPresent).toBe(true);
    expect(writing.zone).toBe('writing');

    // Ghost / low confidence landmarks -> AWAY (PAUSES timer!)
    const ghost = evaluatePoseLandmarks([makePose(0.5, 0.2, 0.25)]);
    expect(ghost.isPresent).toBe(false);
    expect(ghost.zone).toBe('away');

    // Close-up cropped laptop re-entry: high visibility (0.85) even if presence (0.25) is low -> RESUMES!
    const reentryPose = makePose(0.5, 0.85, 0.82);
    reentryPose[0].presence = 0.25;
    reentryPose[11].presence = 0.25;
    const resumed = evaluatePoseLandmarks([reentryPose], 0.55, true);
    expect(resumed.isPresent).toBe(true);
  });
});
