// ============================================================================
// On-Device Smart Desk Presence Detector (2-Zone Head + Torso Engine)
// Privacy-first: runs 100% locally in browser RAM on a tiny 64x48 canvas.
// Zero frames are ever uploaded, recorded, or stored.
//
// Human-logic design:
//   - Looking DOWN to write in a notebook hides the face, BUT shoulders/torso
//     remain in the chair -> treated as PRESENT ("Writing / Head Down").
//   - Standing up and leaving the desk vacates BOTH head AND torso zones ->
//     triggers auto-pause cleanly after a ~3s grace period.
// ============================================================================

export type PresenceZone = 'present' | 'writing' | 'calibrating' | 'away';

export interface PresenceReading {
  zone: PresenceZone;
  /** 0..100 torso-weighted confidence that the student is still at their desk */
  confidence: number;
  headMatch: number;
  torsoMatch: number;
  method: 'hybrid' | 'silhouette';
  isPresent: boolean;
}

export interface PresenceMonitorOptions {
  sampleIntervalMs?: number;
  awaySustainTicks?: number;
  returnSustainTicks?: number;
  /** Torso/combined similarity threshold (0..100). Below this counts as away. */
  presenceThreshold?: number;
  previewVideoEl?: HTMLVideoElement | null;
  onReading?: (reading: PresenceReading) => void;
  onLeaveFrame?: (reading: PresenceReading) => void;
  onReturnFrame?: (reading: PresenceReading) => void;
  initialAway?: boolean;
}

export interface PresenceMonitorHandle {
  stop: () => void;
  recalibrate: () => void;
  getStream: () => MediaStream | null;
}

export interface TwoZoneSignature {
  head: Uint8Array;
  torso: Uint8Array;
}

const FRAME_W = 64;
const FRAME_H = 48;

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
 * Backwards-compatible center signature helper (returns torso+head merged grid).
 */
export function extractCenterSignature(
  rgba: Uint8ClampedArray,
  width: number = FRAME_W,
  height: number = FRAME_H
): Uint8Array {
  return extractRegionGrid(rgba, width, height, 0.24, 0.76, 0.12, 0.88, 8, 8);
}

/**
 * Computes a mildly brightness-compensated similarity score (0..100) between a
 * baseline region signature and the current region signature.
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
 * Evaluates smart desk presence from head + torso match scores and optional face API.
 * Looking down to write keeps torso match high -> PRESENT (`'writing'`).
 * Standing up and leaving empties both head & torso -> AWAY (`'away'`).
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
  // Heavily weight shoulders/torso so leaning down to write stays PRESENT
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

  const torsoStillSeated = torsoMatch >= Math.max(45, cutoff - 6);
  if (torsoStillSeated && headMatch < cutoff - 8) {
    // Student's face/head tilted down (writing/reading notebook) while body is still at desk
    return {
      zone: 'writing',
      confidence: Math.max(torsoMatch, combined),
      headMatch,
      torsoMatch,
      method: 'silhouette',
      isPresent: true,
    };
  }

  if (torsoStillSeated || combined >= cutoff) {
    return {
      zone: 'present',
      confidence: Math.max(torsoMatch, combined),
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

  const sampleIntervalMs = options.sampleIntervalMs ?? 500;
  const awaySustainTicks = options.awaySustainTicks ?? 6; // ~3.0s truly gone -> auto-pause
  const returnSustainTicks = options.returnSustainTicks ?? 3; // ~1.5s back -> auto-resume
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

    let baseline: TwoZoneSignature | null = null;
    let warmupTicks = 0;
    let calibrationSamples = 0;
    const headAcc = new Float32Array(8 * 4 * 3);
    const torsoAcc = new Float32Array(8 * 4 * 3);
    let awayStreak = 0;
    let presentStreak = 0;
    let isAway = Boolean(options.initialAway);
    let stopped = false;
    let faceApiBroken = false;

    const timer = setInterval(async () => {
      if (stopped || !videoEl || videoEl.readyState < 2) return;

      try {
        ctx.drawImage(videoEl, 0, 0, FRAME_W, FRAME_H);
      } catch {
        return;
      }

      const frame = ctx.getImageData(0, 0, FRAME_W, FRAME_H).data;
      const sig = extractTwoZoneSignature(frame, FRAME_W, FRAME_H);

      if (!baseline) {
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
          baseline = { head, torso };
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

      const headMatch = computeSilhouetteSimilarity(baseline.head, sig.head);
      const torsoMatch = computeSilhouetteSimilarity(baseline.torso, sig.torso);
      const reading = evaluateDeskPresence({
        headMatch,
        torsoMatch,
        faceVisible,
        threshold: presenceThreshold,
        wasAway: isAway,
      });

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
        baseline = null;
        warmupTicks = 0;
        calibrationSamples = 0;
        headAcc.fill(0);
        torsoAcc.fill(0);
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
