// ============================================================================
// Noise Detector Utility (Web Audio API)
// Continuous ambient room noise monitor + one-shot sampler.
// Gradually shifts green -> yellow -> orange -> red and triggers auto-pause
// when sustained red noise is detected, then auto-resumes when quiet returns.
// ============================================================================

export type NoiseZone = 'green' | 'yellow' | 'orange' | 'red';

export interface NoiseLevelEvaluation {
  score: number;
  threshold: number;
  ratio: number;
  meterPercent: number;
  zone: NoiseZone;
  hue: number;
  label: string;
  isRed: boolean;
}

export interface NoiseSampleResult {
  isNoisy: boolean;
  score: number; // 0 to 100%
  averageRms: number;
  peakRms: number;
  samplesTaken: number;
  error?: 'permission_denied' | 'not_supported' | 'device_error' | string;
}

export interface NoiseDetectorOptions {
  sampleDurationMs?: number;
  thresholdScore?: number;
  noisySamplesRatio?: number;
  onProgress?: (currentLevel: number) => void;
}

export interface ContinuousNoiseMonitorOptions {
  thresholdScore?: number;
  sampleIntervalMs?: number;
  redSustainTicks?: number;
  quietSustainTicks?: number;
  initialPausedByNoise?: boolean;
  onReading?: (evaluation: NoiseLevelEvaluation) => void;
  onEnterRed?: (evaluation: NoiseLevelEvaluation) => void;
  onExitRed?: (evaluation: NoiseLevelEvaluation) => void;
}

export interface ContinuousNoiseHandle {
  stop: () => void;
  updateThreshold: (nextThreshold: number) => void;
}

/**
 * Computes the current Noise Guard zone, gradual HSL hue (`142` green -> `0` red),
 * and normalized bar percentage (`100%` = Red trigger threshold).
 */
export function evaluateNoiseLevel(
  score: number,
  threshold = 32
): NoiseLevelEvaluation {
  const safeScore = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const safeThreshold = Math.max(5, Math.min(100, Math.round(Number(threshold) || 32)));
  const ratio = safeScore / safeThreshold;
  const clampedRatio = Math.max(0, Math.min(1, ratio));

  // Smoothly interpolates hue from 142deg (emerald green) down to 0deg (red)
  const hue = Math.round(142 * (1 - clampedRatio));
  const meterPercent = Math.max(0, Math.min(100, Math.round(clampedRatio * 100)));

  let zone: NoiseZone = 'green';
  let label = 'Quiet';
  if (safeScore >= safeThreshold) {
    zone = 'red';
    label = 'Too Noisy';
  } else if (ratio >= 0.72) {
    zone = 'orange';
    label = 'Rising';
  } else if (ratio >= 0.42) {
    zone = 'yellow';
    label = 'Moderate';
  }

  return {
    score: safeScore,
    threshold: safeThreshold,
    ratio: Number(ratio.toFixed(2)),
    meterPercent,
    zone,
    hue,
    label,
    isRed: zone === 'red',
  };
}

/**
 * Play a gentle warning chime using Web Audio API (no external asset needed).
 */
export function playNoiseAlertSound() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(440, now);
    osc1.frequency.exponentialRampToValueAtTime(330, now + 0.25);
    gain1.gain.setValueAtTime(0.18, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.25);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(330, now + 0.28);
    osc2.frequency.exponentialRampToValueAtTime(220, now + 0.55);
    gain2.gain.setValueAtTime(0.15, now + 0.28);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.28);
    osc2.stop(now + 0.55);

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 700);
  } catch {
    // Ignore audio autoplay restrictions
  }
}

/**
 * Starts continuous real-time ambient room noise monitoring with gradual
 * green-to-red color readings and hysteresis auto-pause / auto-resume events.
 */
export async function startContinuousNoiseMonitor(
  options: ContinuousNoiseMonitorOptions = {}
): Promise<ContinuousNoiseHandle | { error: 'permission_denied' | 'not_supported' | 'device_error' }> {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    return { error: 'not_supported' };
  }

  let threshold = Math.max(5, Math.min(100, options.thresholdScore ?? 32));
  const sampleIntervalMs = options.sampleIntervalMs ?? 180;
  const redSustainTicks = options.redSustainTicks ?? 5; // ~0.9s sustained loud noise
  const quietSustainTicks = options.quietSustainTicks ?? 6; // ~1.1s sustained non-red quiet

  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audioCtx = new AudioContextClass();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.25;
    source.connect(analyser);

    const dataArray = new Float32Array(analyser.fftSize);
    let smoothedScore = 0;
    let redStreak = 0;
    let quietStreak = 0;
    let inRedState = Boolean(options.initialPausedByNoise);
    let stopped = false;

    const timer = setInterval(() => {
      if (stopped) return;

      analyser.getFloatTimeDomainData(dataArray);
      let sumSquares = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const val = dataArray[i];
        sumSquares += val * val;
      }
      const rms = Math.sqrt(sumSquares / dataArray.length);
      const instantScore = Math.min(100, Math.round((rms / 0.16) * 100));

      // Gentle exponential smoothing for gradual meter movement
      smoothedScore = smoothedScore * 0.6 + instantScore * 0.4;
      const roundedScore = Math.min(100, Math.round(smoothedScore));
      const evaluation = evaluateNoiseLevel(roundedScore, threshold);

      options.onReading?.(evaluation);

      if (evaluation.isRed) {
        redStreak += 1;
        quietStreak = 0;
        if (!inRedState && redStreak >= redSustainTicks) {
          inRedState = true;
          options.onEnterRed?.(evaluation);
        }
      } else {
        redStreak = 0;
        // Require margin below threshold (hysteresis) before leaving red cleanly
        const resumeCeiling = Math.max(1, Math.round(threshold * 0.85));
        if (inRedState && roundedScore <= resumeCeiling) {
          quietStreak += 1;
          if (quietStreak >= quietSustainTicks) {
            inRedState = false;
            quietStreak = 0;
            options.onExitRed?.(evaluation);
          }
        } else if (!inRedState) {
          quietStreak = 0;
        }
      }
    }, sampleIntervalMs);

    return {
      stop: () => {
        if (stopped) return;
        stopped = true;
        clearInterval(timer);
        try {
          stream?.getTracks().forEach((track) => track.stop());
          audioCtx?.close().catch(() => {});
        } catch {
          // ignore cleanup failure
        }
      },
      updateThreshold: (nextThreshold: number) => {
        threshold = Math.max(5, Math.min(100, Math.round(nextThreshold || 32)));
      },
    };
  } catch (err: unknown) {
    try {
      stream?.getTracks().forEach((track) => track.stop());
      audioCtx?.close().catch(() => {});
    } catch {
      // ignore
    }

    const errName = (err as { name?: string })?.name;
    const isPermission =
      errName === 'NotAllowedError' || errName === 'PermissionDeniedError';

    return { error: isPermission ? 'permission_denied' : 'device_error' };
  }
}

/**
 * One-shot microphone noise sampler retained for explicit quick room checks.
 */
export async function sampleAmbientNoise(
  options: NoiseDetectorOptions = {}
): Promise<NoiseSampleResult> {
  const {
    sampleDurationMs = 3500,
    thresholdScore = 32,
    noisySamplesRatio = 0.25,
    onProgress,
  } = options;

  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    return {
      isNoisy: false,
      score: 0,
      averageRms: 0,
      peakRms: 0,
      samplesTaken: 0,
      error: 'not_supported',
    };
  }

  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audioCtx = new AudioContextClass();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.2;
    source.connect(analyser);

    const dataArray = new Float32Array(analyser.fftSize);
    const samples: number[] = [];
    const intervalMs = 100;
    const totalSamples = Math.max(1, Math.floor(sampleDurationMs / intervalMs));

    return await new Promise<NoiseSampleResult>((resolve) => {
      let count = 0;

      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(dataArray);

        let sumSquares = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const val = dataArray[i];
          sumSquares += val * val;
        }
        const rms = Math.sqrt(sumSquares / dataArray.length);
        const score = Math.min(100, Math.round((rms / 0.16) * 100));

        samples.push(score);
        onProgress?.(score);

        count++;
        if (count >= totalSamples) {
          clearInterval(timer);

          try {
            stream?.getTracks().forEach((track) => track.stop());
            audioCtx?.close().catch(() => {});
          } catch {
            // ignore
          }

          const avgScore =
            samples.length > 0
              ? Math.round(samples.reduce((a, b) => a + b, 0) / samples.length)
              : 0;
          const peakScore = samples.length > 0 ? Math.max(...samples) : 0;

          const noisyCount = samples.filter((s) => s >= thresholdScore).length;
          const noisyFraction = samples.length > 0 ? noisyCount / samples.length : 0;
          const isNoisy = noisyFraction >= noisySamplesRatio || avgScore >= thresholdScore;

          resolve({
            isNoisy,
            score: avgScore,
            averageRms: avgScore,
            peakRms: peakScore,
            samplesTaken: samples.length,
          });
        }
      }, intervalMs);
    });
  } catch (err: unknown) {
    try {
      stream?.getTracks().forEach((track) => track.stop());
      audioCtx?.close().catch(() => {});
    } catch {
      // ignore
    }

    const errName = (err as { name?: string })?.name;
    const isPermission =
      errName === 'NotAllowedError' || errName === 'PermissionDeniedError';

    return {
      isNoisy: false,
      score: 0,
      averageRms: 0,
      peakRms: 0,
      samplesTaken: 0,
      error: isPermission ? 'permission_denied' : 'device_error',
    };
  }
}
