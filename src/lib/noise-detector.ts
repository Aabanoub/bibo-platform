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
  onEnterRed?: (evaluation: NoiseLevelEvaluation, audioCtx?: AudioContext | null) => void;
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
 * Plays a clear multi-pulse Red Zone warning alarm using the Web Audio API
 * (reusing an already-unlocked `AudioContext` when supplied so browser autoplay
 * guards never silence an asynchronous noise trigger).
 */
export function playNoiseAlertSound(sharedCtx?: AudioContext | null) {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    const canReuseShared = Boolean(sharedCtx && sharedCtx.state !== 'closed');
    if (!canReuseShared && !AudioCtx) return;

    const ctx = canReuseShared ? sharedCtx! : new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    // 3 urgent alternating high/mid alarm bursts (~2.0s total)
    const alarmNotes: Array<{
      freq: number;
      time: number;
      dur: number;
      type: OscillatorType;
      gain: number;
    }> = [
      { freq: 880, time: 0.0, dur: 0.22, type: 'triangle', gain: 0.4 },
      { freq: 660, time: 0.24, dur: 0.22, type: 'sine', gain: 0.38 },
      { freq: 880, time: 0.56, dur: 0.22, type: 'triangle', gain: 0.42 },
      { freq: 660, time: 0.8, dur: 0.22, type: 'sine', gain: 0.38 },
      { freq: 987.77, time: 1.12, dur: 0.28, type: 'triangle', gain: 0.44 },
      { freq: 783.99, time: 1.44, dur: 0.42, type: 'sine', gain: 0.4 },
    ];

    alarmNotes.forEach(({ freq, time, dur, type, gain: vol }) => {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + time);

      gainNode.gain.setValueAtTime(0.001, now + time);
      gainNode.gain.linearRampToValueAtTime(vol, now + time + 0.02);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + time + dur);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);
      osc.start(now + time);
      osc.stop(now + time + dur);
    });

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([180, 90, 180, 90, 320]);
      } catch {
        // ignore vibration errors
      }
    }

    if (!canReuseShared) {
      setTimeout(() => {
        ctx.close().catch(() => {});
      }, 2400);
    }
  } catch {
    // Ignore audio context restrictions
  }
}

interface EvolveNoiseBridge {
  startNoiseMonitor?: () => string;
  stopNoiseMonitor?: () => void;
  getNoiseScore?: () => number;
  getNoiseError?: () => string;
}

let sharedUnlockedAudioCtx: AudioContext | null = null;

/**
 * Unlocks a shared Web Audio `AudioContext` synchronously inside a user tap gesture
 * so Android WebView / iOS Safari never leave the noise analyser suspended at 0%.
 */
export function unlockNoiseAudioContext(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedUnlockedAudioCtx || sharedUnlockedAudioCtx.state === 'closed') {
      sharedUnlockedAudioCtx = new AudioCtx();
    }
    if (sharedUnlockedAudioCtx.state === 'suspended') {
      sharedUnlockedAudioCtx.resume().catch(() => {});
    }
  } catch {
    // ignore
  }
}

/**
 * Starts continuous real-time ambient room noise monitoring with gradual
 * green-to-red color readings and hysteresis auto-pause / auto-resume events.
 * Uses native Android `AudioRecord` inside Evolve APK v3.7.0+ for maximum reliability,
 * and falls back cleanly to Web Audio API on browsers and older APKs.
 */
export async function startContinuousNoiseMonitor(
  options: ContinuousNoiseMonitorOptions = {}
): Promise<ContinuousNoiseHandle | { error: 'permission_denied' | 'not_supported' | 'device_error' }> {
  if (typeof window === 'undefined') {
    return { error: 'not_supported' };
  }

  let threshold = Math.max(5, Math.min(100, options.thresholdScore ?? 32));
  const sampleIntervalMs = options.sampleIntervalMs ?? 180;
  const redSustainTicks = options.redSustainTicks ?? 5; // ~0.9s sustained loud noise
  const quietSustainTicks = options.quietSustainTicks ?? 6; // ~1.1s sustained non-red quiet

  // 1) Prefer hardware-level Android AudioRecord when running inside Evolve APK v3.7.0+
  const androidBridge = (window as unknown as { EvolveAndroid?: EvolveNoiseBridge }).EvolveAndroid;
  if (
    androidBridge &&
    typeof androidBridge.startNoiseMonitor === 'function' &&
    typeof androidBridge.getNoiseScore === 'function'
  ) {
    const startStatus = androidBridge.startNoiseMonitor();
    if (startStatus === 'ok' || startStatus === 'permission_requested') {
      let redStreak = 0;
      let quietStreak = 0;
      let inRedState = Boolean(options.initialPausedByNoise);
      let alarmEchoMuteUntilMs = 0;
      let stopped = false;

      const timer = setInterval(() => {
        if (stopped) return;
        if (Date.now() < alarmEchoMuteUntilMs) return;

        const nativeErr = androidBridge.getNoiseError?.() || '';
        if (nativeErr === 'permission_denied' || nativeErr === 'device_error') {
          return;
        }

        const rawScore = Number(androidBridge.getNoiseScore?.() ?? 0);
        const roundedScore = Math.max(0, Math.min(100, Math.round(rawScore)));
        const evaluation = evaluateNoiseLevel(roundedScore, threshold);
        options.onReading?.(evaluation);

        if (evaluation.isRed) {
          redStreak += 1;
          quietStreak = 0;
          if (!inRedState && redStreak >= redSustainTicks) {
            inRedState = true;
            alarmEchoMuteUntilMs = Date.now() + 2300;
            options.onEnterRed?.(evaluation, sharedUnlockedAudioCtx);
          }
        } else {
          redStreak = 0;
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
            androidBridge.stopNoiseMonitor?.();
          } catch {
            // ignore
          }
        },
        updateThreshold: (nextThreshold: number) => {
          threshold = Math.max(5, Math.min(100, Math.round(nextThreshold || 32)));
        },
      };
    }
    if (startStatus === 'permission_denied') {
      return { error: 'permission_denied' };
    }
    // Otherwise fall through to Web Audio fallback below
  }

  // 2) Web Audio API fallback (desktop/mobile browsers & older APKs)
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { error: 'not_supported' };
  }

  let stream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;

  try {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch (constraintErr: unknown) {
      const name = (constraintErr as { name?: string })?.name;
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        throw constraintErr;
      }
      // Samsung / Android WebView HALs often reject disabled DSP flags — retry with plain `{ audio: true }`
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }

    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (sharedUnlockedAudioCtx && sharedUnlockedAudioCtx.state !== 'closed') {
      audioCtx = sharedUnlockedAudioCtx;
    } else {
      audioCtx = new AudioContextClass();
      sharedUnlockedAudioCtx = audioCtx;
    }
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume().catch(() => {});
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
    let alarmEchoMuteUntilMs = 0;
    let stopped = false;

    const timer = setInterval(() => {
      if (stopped) return;

      if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }

      // Avoid feeding the laptop speaker's own 2.2s Red alarm burst back into quiet hysteresis
      if (Date.now() < alarmEchoMuteUntilMs) {
        return;
      }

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
          alarmEchoMuteUntilMs = Date.now() + 2300;
          options.onEnterRed?.(evaluation, audioCtx);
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
          source.disconnect();
        } catch {
          // ignore
        }
        try {
          stream?.getTracks().forEach((track) => track.stop());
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
