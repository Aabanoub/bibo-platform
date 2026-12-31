// ============================================================================
// On-Device Smart Desk Presence Detector (2-Zone Multi-Pose Engine)
// Privacy-first: runs 100% locally in browser RAM on a tiny 64x48 canvas.
// Zero photos or frames are ever uploaded, recorded, or stored.
//
// Supports 5-pose enrollment (Center, Down/Writing, Up, Left, Right) saved
// locally as tiny numeric 8x4 color grids (<1 KB total) so natural study
// movements stay PRESENT, while standing up & leaving reliably auto-pauses.
// ============================================================================

export type PresenceZone = 'present' | 'writing' | 'calibrating' | 'away';

export interface PresenceReading {
  zone: PresenceZone;
  /** 0..100 confidence that a real person is present in the webcam frame */
  confidence: number;
  headMatch: number;
  torsoMatch: number;
  method: 'mediapipe' | 'hybrid' | 'silhouette';
  isPresent: boolean;
}

export interface SimpleLandmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

/**
 * Evaluates real MediaPipe PoseLandmarker upper-body landmarks to determine if
 * a human is present anywhere in the camera frame (left, center, right, or head-down writing).
 * Returns `away` ONLY when no human head or shoulders are clearly visible.
 */
export function evaluatePoseLandmarks(
  allPoses: SimpleLandmark[][] | null | undefined,
  minVisibility = 0.5
): PresenceReading {
  if (!Array.isArray(allPoses) || allPoses.length === 0) {
    return {
      zone: 'away',
      confidence: 0,
      headMatch: 0,
      torsoMatch: 0,
      method: 'mediapipe',
      isPresent: false,
    };
  }

  let bestHeadVis = 0;
  let bestShoulderVis = 0;

  const isInFrame = (lm: SimpleLandmark | undefined) =>
    Boolean(lm && lm.x >= -0.05 && lm.x <= 1.05 && lm.y >= -0.05 && lm.y <= 1.08);

  for (const pose of allPoses) {
    if (!Array.isArray(pose) || pose.length < 13) continue;
    // Head: nose (0), left eye (2), right eye (5), left ear (7), right ear (8)
    for (const idx of [0, 2, 5, 7, 8]) {
      const lm = pose[idx];
      if (isInFrame(lm)) {
        const v = lm.visibility ?? 0.8;
        if (v > bestHeadVis) bestHeadVis = v;
      }
    }
    // Shoulders: left (11), right (12)
    for (const idx of [11, 12]) {
      const lm = pose[idx];
      if (isInFrame(lm)) {
        const v = lm.visibility ?? 0.8;
        if (v > bestShoulderVis) bestShoulderVis = v;
      }
    }
  }

  const headMatch = Math.round(Math.min(1, bestHeadVis) * 100);
  const torsoMatch = Math.round(Math.min(1, bestShoulderVis) * 100);
  const confidence = Math.max(headMatch, torsoMatch);

  const headVisible = bestHeadVis >= minVisibility;
  const shoulderVisible = bestShoulderVis >= minVisibility;

  if (shoulderVisible && !headVisible) {
    return {
      zone: 'writing',
      confidence,
      headMatch,
      torsoMatch,
      method: 'mediapipe',
      isPresent: true,
    };
  }

  if (headVisible || shoulderVisible) {
    return {
      zone: 'present',
      confidence,
      headMatch,
      torsoMatch,
      method: 'mediapipe',
      isPresent: true,
    };
  }

  return {
    zone: 'away',
    confidence,
    headMatch,
    torsoMatch,
    method: 'mediapipe',
    isPresent: false,
  };
}

let cachedPoseLandmarkerPromise: Promise<{
  detectForVideo: (video: HTMLVideoElement, timestampMs: number) => { landmarks?: SimpleLandmark[][] };
} | null> | null = null;

async function getPoseLandmarker() {
  if (typeof window === 'undefined') return null;
  if (cachedPoseLandmarkerPromise) return cachedPoseLandmarkerPromise;

  cachedPoseLandmarkerPromise = (async () => {
    try {
      const visionMod = await import('@mediapipe/tasks-vision');
      const { FilesetResolver, PoseLandmarker } = visionMod;
      const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      try {
        return await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/mediapipe/models/pose_landmarker_lite.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } catch {
        // Fallback to CPU delegate on older GPUs / drivers without WebGL support
        return await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/mediapipe/models/pose_landmarker_lite.task',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      }
    } catch (err) {
      console.warn('[PresenceDetector] MediaPipe PoseLandmarker failed to load:', err);
      cachedPoseLandmarkerPromise = null;
      return null;
    }
  })();

  return cachedPoseLandmarkerPromise;
}

export interface PresenceMonitorOptions {
  sampleIntervalMs?: number;
  awaySustainTicks?: number;
  returnSustainTicks?: number;
  /** Torso/combined similarity threshold (0..100). Below this counts as away. */
  presenceThreshold?: number;
  previewVideoEl?: HTMLVideoElement | null;
  enrolledPoses?: TwoZoneSignature[];
  onReading?: (reading: PresenceReading) => void;
  onLeaveFrame?: (reading: PresenceReading) => void;
  onReturnFrame?: (reading: PresenceReading) => void;
  initialAway?: boolean;
}

export interface PresenceMonitorHandle {
  stop: () => void;
  recalibrate: () => void;
  captureCurrentPose: () => TwoZoneSignature | null;
  setEnrolledPoses: (poses: TwoZoneSignature[]) => void;
  getStream: () => MediaStream | null;
}

export interface TwoZoneSignature {
  head: Uint8Array;
  torso: Uint8Array;
}

interface SerializedPose {
  head: number[];
  torso: number[];
}

export const CAMERA_POSES_STORAGE_KEY = 'evolve_camera_poses_v1';

const FRAME_W = 64;
const FRAME_H = 48;

export function saveEnrolledPoses(poses: TwoZoneSignature[]): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized: SerializedPose[] = poses.slice(0, 6).map((p) => ({
      head: Array.from(p.head),
      torso: Array.from(p.torso),
    }));
    window.localStorage.setItem(CAMERA_POSES_STORAGE_KEY, JSON.stringify(serialized));
  } catch {
    // ignore storage errors
  }
}

export function loadEnrolledPoses(): TwoZoneSignature[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CAMERA_POSES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SerializedPose[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (p) =>
          p &&
          Array.isArray(p.head) &&
          Array.isArray(p.torso) &&
          p.head.length === 8 * 4 * 3 &&
          p.torso.length === 8 * 4 * 3
      )
      .map((p) => ({
        head: new Uint8Array(p.head),
        torso: new Uint8Array(p.torso),
      }));
  } catch {
    return [];
  }
}

export function clearEnrolledPoses(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CAMERA_POSES_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Returns true only on desktop/laptop browsers (never inside mobile phones or Android WebView).
 */
export function isLikelyDesktopOrLaptop(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if ((window as unknown as { EvolveAndroid?: unknown }).EvolveAndroid) return false;
  const ua = navigator.userAgent || '';
  const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  if (isMobileUa) return false;
  if (typeof window.matchMedia === 'function') {
    const finePointer = window.matchMedia('(pointer: fine)').matches;
    const wideScreen = window.innerWidth >= 768;
    return finePointer && wideScreen;
  }
  return window.innerWidth >= 768;
}

function extractRegionGrid(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x0Frac: number,
  x1Frac: number,
  y0Frac: number,
  y1Frac: number,
  cols = 8,
  rows = 4
): Uint8Array {
  const x0 = Math.floor(width * x0Frac);
  const x1 = Math.floor(width * x1Frac);
  const y0 = Math.floor(height * y0Frac);
  const y1 = Math.floor(height * y1Frac);
  const sig = new Uint8Array(cols * rows * 3);
  const cellW = (x1 - x0) / cols;
  const cellH = (y1 - y0) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sx0 = Math.floor(x0 + c * cellW);
      const sx1 = Math.max(sx0 + 1, Math.floor(x0 + (c + 1) * cellW));
      const sy0 = Math.floor(y0 + r * cellH);
      const sy1 = Math.max(sy0 + 1, Math.floor(y0 + (r + 1) * cellH));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;

      for (let y = sy0; y < sy1; y++) {
        for (let x = sx0; x < sx1; x++) {
          const idx = (y * width + x) * 4;
          sumR += rgba[idx];
          sumG += rgba[idx + 1];
          sumB += rgba[idx + 2];
          count += 1;
        }
      }

      const outIdx = (r * cols + c) * 3;
      sig[outIdx] = count > 0 ? Math.round(sumR / count) : 0;
      sig[outIdx + 1] = count > 0 ? Math.round(sumG / count) : 0;
      sig[outIdx + 2] = count > 0 ? Math.round(sumB / count) : 0;
    }
  }
  return sig;
}

/**
 * Extracts separate Head (upper center) and Torso/Shoulders (wider lower center)
 * signatures so bowing the head to write never looks like leaving the desk.
 */
export function extractTwoZoneSignature(
  rgba: Uint8ClampedArray,
  width: number = FRAME_W,
  height: number = FRAME_H
): TwoZoneSignature {
  return {
    head: extractRegionGrid(rgba, width, height, 0.28, 0.72, 0.1, 0.48, 8, 4),
    torso: extractRegionGrid(rgba, width, height, 0.16, 0.84, 0.48, 0.92, 8, 4),
  };
}

/**
 * Backwards-compatible center signature helper.
 */
export function extractCenterSignature(
  rgba: Uint8ClampedArray,
  width: number = FRAME_W,
  height: number = FRAME_H
): Uint8Array {
  return extractRegionGrid(rgba, width, height, 0.24, 0.76, 0.12, 0.88, 8, 8);
}

/**
 * Computes a mildly brightness-compensated similarity score (0..100).
 */
export function computeSilhouetteSimilarity(
  baseline: Uint8Array,
  current: Uint8Array
): number {
  const len = Math.min(baseline.length, current.length);
  if (len === 0) return 0;

  let meanBase = 0;
  let meanCurr = 0;
  for (let i = 0; i < len; i++) {
    meanBase += baseline[i];
    meanCurr += current[i];
  }
  meanBase /= len;
  meanCurr /= len;
  const lumShift = Math.max(-10, Math.min(10, (meanCurr - meanBase) * 0.35));

  let matchingCells = 0;
  const totalCells = Math.floor(len / 3);
  let totalDist = 0;

  for (let i = 0; i < totalCells * 3; i += 3) {
    const dr = Math.abs(current[i] - lumShift - baseline[i]);
    const dg = Math.abs(current[i + 1] - lumShift - baseline[i + 1]);
    const db = Math.abs(current[i + 2] - lumShift - baseline[i + 2]);
    const cellDiff = (dr + dg + db) / 3;
    totalDist += cellDiff;
    if (cellDiff < 14) {
      matchingCells += 1;
    }
  }

  const avgDiff = totalDist / Math.max(1, totalCells);
  const diffScore = Math.max(0, 100 - avgDiff * 3.0);
  const cellRatioScore = (matchingCells / Math.max(1, totalCells)) * 100;

  return Math.max(0, Math.min(100, Math.round(diffScore * 0.55 + cellRatioScore * 0.45)));
}

/**
 * Compares the live frame against ALL enrolled poses using a fixed center crop.
 */
export function computeBestPoseMatch(
  poses: TwoZoneSignature[],
  current: TwoZoneSignature
): { headMatch: number; torsoMatch: number } {
  let bestCombined = -1;
  let bestHead = 0;
  let bestTorso = 0;

  for (const pose of poses) {
    const headMatch = computeSilhouetteSimilarity(pose.head, current.head);
    const torsoMatch = computeSilhouetteSimilarity(pose.torso, current.torso);
    const combined = headMatch * 0.32 + torsoMatch * 0.68;
    if (combined > bestCombined) {
      bestCombined = combined;
      bestHead = headMatch;
      bestTorso = torsoMatch;
    }
  }
  return { headMatch: bestHead, torsoMatch: bestTorso };
}

const HEAD_SHIFTS_X = [-0.24, -0.18, -0.12, -0.06, 0, 0.06, 0.12, 0.18, 0.24];
const TORSO_SHIFTS_X = [-0.16, -0.12, -0.08, -0.04, 0, 0.04, 0.08, 0.12, 0.16];
const SHIFTS_Y = [-0.04, 0, 0.04];

/**
 * Full-frame sliding-window matcher: searches left, center, and right across the
 * entire webcam frame for any enrolled Head/Torso signature so leaning left or
 * right stays PRESENT, while actually leaving the frame drops sharply below cutoff.
 */
export function computeShiftedBestPoseMatch(
  poses: TwoZoneSignature[],
  rgba: Uint8ClampedArray,
  width: number = FRAME_W,
  height: number = FRAME_H
): { headMatch: number; torsoMatch: number } {
  let bestHead = 0;
  let bestTorso = 0;

  for (const dy of SHIFTS_Y) {
    // Check head across full horizontal frame width (0.28..0.72 shifted by ±0.24 -> 0.04..0.96)
    const hy0 = Math.max(0, Math.min(0.62, 0.1 + dy));
    const hy1 = Math.min(1, hy0 + 0.38);
    for (const dx of HEAD_SHIFTS_X) {
      const hx0 = Math.max(0, Math.min(0.56, 0.28 + dx));
      const hx1 = hx0 + 0.44;
      const headGrid = extractRegionGrid(rgba, width, height, hx0, hx1, hy0, hy1, 8, 4);
      for (const pose of poses) {
        const score = computeSilhouetteSimilarity(pose.head, headGrid);
        if (score > bestHead) bestHead = score;
      }
    }

    // Check torso/shoulders across full frame width (0.16..0.84 shifted by ±0.16 -> 0.00..1.00)
    const ty0 = Math.max(0, Math.min(0.56, 0.48 + dy));
    const ty1 = Math.min(1, ty0 + 0.44);
    for (const dx of TORSO_SHIFTS_X) {
      const tx0 = Math.max(0, Math.min(0.32, 0.16 + dx));
      const tx1 = tx0 + 0.68;
      const torsoGrid = extractRegionGrid(rgba, width, height, tx0, tx1, ty0, ty1, 8, 4);
      for (const pose of poses) {
        const score = computeSilhouetteSimilarity(pose.torso, torsoGrid);
        if (score > bestTorso) bestTorso = score;
      }
    }
  }

  return { headMatch: bestHead, torsoMatch: bestTorso };
}

/**
 * Evaluates smart desk presence from full-frame head + torso match scores and optional face API.
 * Only marks the user `away` when NO matching person signature exists anywhere in the frame.
 */
export function evaluateDeskPresence(input: {
  headMatch: number;
  torsoMatch: number;
  faceVisible: boolean;
  threshold: number;
  wasAway: boolean;
}): PresenceReading {
  const { headMatch, torsoMatch, faceVisible, threshold, wasAway } = input;
  const cutoff = wasAway ? Math.min(95, threshold + 6) : threshold;
  const combined = Math.round(headMatch * 0.32 + torsoMatch * 0.68);
  const method: PresenceReading['method'] = faceVisible ? 'hybrid' : 'silhouette';

  if (faceVisible) {
    return {
      zone: 'present',
      confidence: Math.max(90, combined),
      headMatch,
      torsoMatch,
      method,
      isPresent: true,
    };
  }

  // If the student's head or torso matches anywhere across the full frame
  // (leaning left/right, stretching, looking down to write), keep the timer running.
  const headStillInFrame = headMatch >= cutoff;
  const torsoStillSeated = torsoMatch >= Math.max(45, cutoff - 6);

  if (torsoStillSeated && headMatch < cutoff - 8) {
    return {
      zone: 'writing',
      confidence: Math.max(torsoMatch, combined),
      headMatch,
      torsoMatch,
      method: 'silhouette',
      isPresent: true,
    };
  }

  if (torsoStillSeated || headStillInFrame || combined >= cutoff) {
    return {
      zone: 'present',
      confidence: Math.max(torsoMatch, headMatch, combined),
      headMatch,
      torsoMatch,
      method: 'silhouette',
      isPresent: true,
    };
  }

  return {
    zone: 'away',
    confidence: combined,
    headMatch,
    torsoMatch,
    method: 'silhouette',
    isPresent: false,
  };
}

/**
 * Captures a single 2-zone signature directly from a live HTMLVideoElement.
 */
export function captureSignatureFromVideo(videoEl: HTMLVideoElement): TwoZoneSignature | null {
  if (!videoEl || videoEl.readyState < 2) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = FRAME_W;
    canvas.height = FRAME_H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(videoEl, 0, 0, FRAME_W, FRAME_H);
    const frame = ctx.getImageData(0, 0, FRAME_W, FRAME_H).data;
    return extractTwoZoneSignature(frame, FRAME_W, FRAME_H);
  } catch {
    return null;
  }
}

/**
 * Starts on-device smart webcam presence monitoring for laptop/desktop Focus & Task timers.
 */
export async function startPresenceMonitor(
  options: PresenceMonitorOptions = {}
): Promise<PresenceMonitorHandle | { error: 'permission_denied' | 'not_supported' | 'device_error' }> {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    return { error: 'not_supported' };
  }

  const sampleIntervalMs = options.sampleIntervalMs ?? 350;
  const awaySustainTicks = options.awaySustainTicks ?? 5; // ~1.75s truly empty -> auto-pause
  const returnSustainTicks = options.returnSustainTicks ?? 2; // ~0.7s back -> auto-resume
  const presenceThreshold = Math.max(40, Math.min(92, options.presenceThreshold ?? 72));

  let stream: MediaStream | null = null;
  let videoEl: HTMLVideoElement | null = null;
  let ownVideoEl = false;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 320 },
        height: { ideal: 240 },
        facingMode: 'user',
      },
      audio: false,
    });

    if (options.previewVideoEl) {
      videoEl = options.previewVideoEl;
    } else {
      videoEl = document.createElement('video');
      ownVideoEl = true;
    }
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.srcObject = stream;
    await videoEl.play().catch(() => {});

    const canvas = document.createElement('canvas');
    canvas.width = FRAME_W;
    canvas.height = FRAME_H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      stream.getTracks().forEach((t) => t.stop());
      return { error: 'device_error' };
    }

    let faceDetector: { detect: (img: HTMLVideoElement | HTMLCanvasElement) => Promise<unknown[]> } | null = null;
    const FaceDetectorCtor = (window as unknown as {
      FaceDetector?: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => {
        detect: (img: HTMLVideoElement | HTMLCanvasElement) => Promise<unknown[]>;
      };
    }).FaceDetector;
    if (typeof FaceDetectorCtor === 'function') {
      try {
        faceDetector = new FaceDetectorCtor({ fastMode: true, maxDetectedFaces: 1 });
      } catch {
        faceDetector = null;
      }
    }

    let enrolledPoses: TwoZoneSignature[] =
      options.enrolledPoses && options.enrolledPoses.length > 0
        ? [...options.enrolledPoses]
        : loadEnrolledPoses();
    let warmupTicks = 0;
    let calibrationSamples = 0;
    const headAcc = new Float32Array(8 * 4 * 3);
    const torsoAcc = new Float32Array(8 * 4 * 3);
    let awayStreak = 0;
    let presentStreak = 0;
    let isAway = Boolean(options.initialAway);
    let stopped = false;
    let faceApiBroken = false;
    let lastVideoTime = -1;
    let poseLandmarker: {
      detectForVideo: (video: HTMLVideoElement, timestampMs: number) => { landmarks?: SimpleLandmark[][] };
    } | null = null;
    let poseLoading = true;

    // Load real Google MediaPipe PoseLandmarker Lite (100% self-hosted in /mediapipe/)
    void getPoseLandmarker().then((loaded) => {
      poseLandmarker = loaded;
      poseLoading = false;
    });

    const timer = setInterval(async () => {
      if (stopped || !videoEl || videoEl.readyState < 2) return;

      let reading: PresenceReading | null = null;

      // ── 1. PRIMARY ENGINE: Real MediaPipe PoseLandmarker Lite ──────────────
      if (poseLoading) {
        options.onReading?.({
          zone: 'calibrating',
          confidence: 50,
          headMatch: 0,
          torsoMatch: 0,
          method: 'mediapipe',
          isPresent: true,
        });
        return;
      }

      if (poseLandmarker) {
        if (videoEl.currentTime === lastVideoTime) return;
        lastVideoTime = videoEl.currentTime;
        try {
          const result = poseLandmarker.detectForVideo(videoEl, performance.now());
          reading = evaluatePoseLandmarks(result?.landmarks, 0.5);
        } catch (err) {
          console.warn('[PresenceDetector] Pose frame error:', err);
          reading = null;
        }
      }

      // ── 2. FALLBACK (only if WASM/model failed to load on device) ──────────
      if (!reading) {
        try {
          ctx.drawImage(videoEl, 0, 0, FRAME_W, FRAME_H);
        } catch {
          return;
        }

        const frame = ctx.getImageData(0, 0, FRAME_W, FRAME_H).data;
        const sig = extractTwoZoneSignature(frame, FRAME_W, FRAME_H);

        if (enrolledPoses.length === 0) {
          if (warmupTicks < 2) {
            warmupTicks += 1;
            options.onReading?.({
              zone: 'calibrating',
              confidence: warmupTicks * 20,
              headMatch: 0,
              torsoMatch: 0,
              method: 'silhouette',
              isPresent: true,
            });
            return;
          }
          for (let i = 0; i < sig.head.length; i++) {
            headAcc[i] += sig.head[i];
            torsoAcc[i] += sig.torso[i];
          }
          calibrationSamples += 1;
          if (calibrationSamples >= 3) {
            const head = new Uint8Array(sig.head.length);
            const torso = new Uint8Array(sig.torso.length);
            for (let i = 0; i < head.length; i++) {
              head[i] = Math.round(headAcc[i] / calibrationSamples);
              torso[i] = Math.round(torsoAcc[i] / calibrationSamples);
            }
            enrolledPoses = [{ head, torso }];
          }
          options.onReading?.({
            zone: 'calibrating',
            confidence: 40 + Math.round((calibrationSamples / 3) * 60),
            headMatch: 0,
            torsoMatch: 0,
            method: 'silhouette',
            isPresent: true,
          });
          return;
        }

        let faceVisible = false;
        if (faceDetector && !faceApiBroken) {
          try {
            const faces = await faceDetector.detect(canvas);
            faceVisible = Array.isArray(faces) && faces.length > 0;
          } catch {
            faceApiBroken = true;
          }
        }

        const { headMatch, torsoMatch } = computeShiftedBestPoseMatch(
          enrolledPoses,
          frame,
          FRAME_W,
          FRAME_H
        );
        reading = evaluateDeskPresence({
          headMatch,
          torsoMatch,
          faceVisible,
          threshold: presenceThreshold,
          wasAway: isAway,
        });
      }

      options.onReading?.(reading);

      if (!reading.isPresent) {
        awayStreak += 1;
        presentStreak = 0;
        if (!isAway && awayStreak >= awaySustainTicks) {
          isAway = true;
          options.onLeaveFrame?.(reading);
        }
      } else {
        awayStreak = 0;
        if (isAway) {
          presentStreak += 1;
          if (presentStreak >= returnSustainTicks) {
            isAway = false;
            presentStreak = 0;
            options.onReturnFrame?.(reading);
          }
        }
      }
    }, sampleIntervalMs);

    return {
      stop: () => {
        if (stopped) return;
        stopped = true;
        clearInterval(timer);
        try {
          stream?.getTracks().forEach((t) => t.stop());
        } catch {
          // ignore
        }
        if (videoEl) {
          videoEl.srcObject = null;
          if (ownVideoEl) {
            videoEl.remove();
          }
        }
      },
      recalibrate: () => {
        enrolledPoses = [];
        warmupTicks = 0;
        calibrationSamples = 0;
        headAcc.fill(0);
        torsoAcc.fill(0);
        awayStreak = 0;
        presentStreak = 0;
      },
      captureCurrentPose: () => {
        if (!videoEl || videoEl.readyState < 2) return null;
        return captureSignatureFromVideo(videoEl);
      },
      setEnrolledPoses: (poses: TwoZoneSignature[]) => {
        enrolledPoses = [...poses];
        awayStreak = 0;
        presentStreak = 0;
      },
      getStream: () => stream,
    };
  } catch (err: unknown) {
    try {
      stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    const errName = (err as { name?: string })?.name;
    const isPermission =
      errName === 'NotAllowedError' || errName === 'PermissionDeniedError';
    return { error: isPermission ? 'permission_denied' : 'device_error' };
  }
}
