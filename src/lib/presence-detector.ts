// ============================================================================
// On-Device Laptop Webcam Presence Detector
// Privacy-first: runs 100% locally in browser RAM on a tiny 96x72 canvas.
// Zero frames are ever uploaded, recorded, or stored.
// Uses native FaceDetector when available, with a universal baseline-silhouette
// similarity fallback so sitting still to read still counts as PRESENT while
// leaving the desk/frame reliably triggers auto-pause and auto-resume.
// ============================================================================

export type PresenceZone = 'present' | 'calibrating' | 'away';

export interface PresenceReading {
  zone: PresenceZone;
  /** 0..100 similarity/confidence that the user is seated in frame */
  confidence: number;
  method: 'face_api' | 'silhouette';
  isPresent: boolean;
}

export interface PresenceMonitorOptions {
  sampleIntervalMs?: number;
  awaySustainTicks?: number;
  returnSustainTicks?: number;
  /** Center-frame similarity threshold (0..100). Below this counts as away. */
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

/**
 * Extracts average RGB triplets across the center region of an RGBA pixel buffer
 * (`x: 18%..82%, y: 10%..92%`) where a seated student's head & shoulders appear.
 */
export function extractCenterSignature(
  rgba: Uint8ClampedArray,
  width: number = FRAME_W,
  height: number = FRAME_H
): Uint8Array {
  // Tightly frame head & upper torso so side walls don't dilute leaving-the-desk drops
  const x0 = Math.floor(width * 0.24);
  const x1 = Math.floor(width * 0.76);
  const y0 = Math.floor(height * 0.12);
  const y1 = Math.floor(height * 0.88);

  // Downsample into an 8x8 cell grid (64 cells * 3 channels = 192 bytes)
  const cols = 8;
  const rows = 8;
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
 * Computes a brightness-compensated similarity score (0..100) between a baseline
 * seated silhouette and the current center-frame signature.
 * Small shifts in room lighting or posture still score high; walking away drops sharply.
 */
export function computeSilhouetteSimilarity(
  baseline: Uint8Array,
  current: Uint8Array
): number {
  const len = Math.min(baseline.length, current.length);
  if (len === 0) return 0;

  // Mildly compensate tiny exposure flicker (±10 max) WITHOUT erasing a real person leaving!
  let meanBase = 0;
  let meanCurr = 0;
  for (let i = 0; i < len; i++) {
    meanBase += baseline[i];
    meanCurr += current[i];
  }
  meanBase /= len;
  meanCurr /= len;
  const rawShift = meanCurr - meanBase;
  const lumShift = Math.max(-10, Math.min(10, rawShift * 0.35));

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
 * Starts on-device webcam presence monitoring for laptop/desktop Focus & Task timers.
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
  const awaySustainTicks = options.awaySustainTicks ?? 4; // ~2.0s away -> auto-pause
  const returnSustainTicks = options.returnSustainTicks ?? 3; // ~1.5s back -> auto-resume
  const presenceThreshold = Math.max(35, Math.min(92, options.presenceThreshold ?? 72));
  const resumeThreshold = Math.min(96, presenceThreshold + 6);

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

    // Optional Chrome/Edge hardware FaceDetector API if available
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

    let baseline: Uint8Array | null = null;
    let warmupTicks = 0;
    let calibrationSamples = 0;
    const calibrationAccumulator = new Float32Array(8 * 8 * 3);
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

      // 1) Try native FaceDetector first if supported and working
      let reading: PresenceReading | null = null;
      if (faceDetector && !faceApiBroken) {
        try {
          const faces = await faceDetector.detect(canvas);
          const hasFace = Array.isArray(faces) && faces.length > 0;
          reading = {
            zone: hasFace ? 'present' : 'away',
            confidence: hasFace ? 95 : 10,
            method: 'face_api',
            isPresent: hasFace,
          };
        } catch {
          faceApiBroken = true;
        }
      }

      // 2) Universal seated-silhouette similarity fallback
      if (!reading) {
        const frame = ctx.getImageData(0, 0, FRAME_W, FRAME_H).data;
        const sig = extractCenterSignature(frame, FRAME_W, FRAME_H);

        if (!baseline) {
          // Skip first 2 frames so webcam auto-exposure settles before locking seated baseline
          if (warmupTicks < 2) {
            warmupTicks += 1;
            options.onReading?.({
              zone: 'calibrating',
              confidence: warmupTicks * 20,
              method: 'silhouette',
              isPresent: true,
            });
            return;
          }
          for (let i = 0; i < sig.length; i++) {
            calibrationAccumulator[i] += sig[i];
          }
          calibrationSamples += 1;
          if (calibrationSamples >= 3) {
            baseline = new Uint8Array(sig.length);
            for (let i = 0; i < sig.length; i++) {
              baseline[i] = Math.round(calibrationAccumulator[i] / calibrationSamples);
            }
          }
          options.onReading?.({
            zone: 'calibrating',
            confidence: 40 + Math.round((calibrationSamples / 3) * 60),
            method: 'silhouette',
            isPresent: true,
          });
          return;
        }

        const sim = computeSilhouetteSimilarity(baseline, sig);
        const present = isAway ? sim >= resumeThreshold : sim >= presenceThreshold;
        reading = {
          zone: present ? 'present' : 'away',
          confidence: sim,
          method: 'silhouette',
          isPresent: present,
        };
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
        baseline = null;
        warmupTicks = 0;
        calibrationSamples = 0;
        calibrationAccumulator.fill(0);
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
