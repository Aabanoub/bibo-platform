// ============================================================================
// Hybrid Pro Speed Test Engines
//   1. Hybrid Progressive Multi-Origin HTTPS (Cloudflare + Evolve Edge + Loaded Latency)
//   2. M-Lab ndt7 Scientific WebSocket Engine (TCP BBR + Kernel Packet Loss & MinRTT)
// ============================================================================

export type SpeedEngineMode = 'hybrid' | 'mlab-ndt7';
export type HybridRoutePreference = 'auto' | 'dual' | 'cloudflare' | 'evolve';
export type SpeedPhase = 'idle' | 'ping' | 'download' | 'upload' | 'complete' | 'error';

export type BufferbloatGrade = 'A+' | 'A' | 'B' | 'C' | 'D' | '--';

export interface ServerDescriptor {
  engine: SpeedEngineMode;
  provider: string;
  location?: string;
  protocol: string;
}

export interface SpeedLiveSnapshot {
  phase: SpeedPhase;
  liveMbps: number;
  progress: number;
  pingMs?: number;
  minPingMs?: number;
  jitterMs?: number;
  downloadMbps?: number;
  uploadMbps?: number;
  downloadLoadedPingMs?: number;
  uploadLoadedPingMs?: number;
  packetLossPct?: number;
  server?: ServerDescriptor;
  downloadSample?: number;
  uploadSample?: number;
}

export interface SpeedTestFinalResult {
  engine: SpeedEngineMode;
  pingMs: number;
  minPingMs: number;
  jitterMs: number;
  downloadMbps: number;
  uploadMbps: number;
  downloadLoadedPingMs: number;
  uploadLoadedPingMs: number;
  bufferbloatGrade: BufferbloatGrade;
  packetLossPct: number | null;
  server: ServerDescriptor;
  downloadCurve: number[];
  uploadCurve: number[];
}

const CF_DOWN_URL = 'https://speed.cloudflare.com/__down';
const CF_UP_URL = 'https://speed.cloudflare.com/__up';
const MLAB_LOCATE_URL = 'https://locate.measurementlab.net/v2/nearest/ndt/ndt7';

const HYBRID_DOWNLOAD_MS = 9500;
const HYBRID_UPLOAD_MS = 8500;
const RAMP_UP_TRIM_MS = 1800;

/**
 * Allocates a `Uint8Array` of `sizeBytes` filled with pseudo-random bytes so HTTP/TLS
 * or gzip-enabled proxies cannot artificially compress the speed-test payload.
 * Uses `crypto.getRandomValues` in 64 KiB chunks (the Web Crypto API limit).
 *
 * @param sizeBytes - Total buffer size in bytes.
 * @returns Random-filled `Uint8Array` buffer.
 */
export function createIncompressibleBuffer(sizeBytes: number): Uint8Array {
  const buf = new Uint8Array(sizeBytes);
  // Web Crypto getRandomValues enforces a 65,536-byte per-call cap
  const step = 65536;
  for (let offset = 0; offset < sizeBytes; offset += step) {
    const len = Math.min(step, sizeBytes - offset);
    const view = buf.subarray(offset, offset + len);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(view);
    } else {
      for (let i = 0; i < len; i++) {
        view[i] = Math.floor(Math.random() * 256);
      }
    }
  }
  return buf;
}

/**
 * Grades network bufferbloat by comparing the worst-case loaded latency (during download or upload)
 * against the unloaded idle ping baseline.
 *
 * @param idlePingMs - Baseline unloaded ping latency in milliseconds.
 * @param downLoadedMs - Loaded ping latency measured during download saturation.
 * @param upLoadedMs - Loaded ping latency measured during upload saturation.
 * @returns Letter grade (`'A+' | 'A' | 'B' | 'C' | 'D'`) or `'--'` when inputs are insufficient.
 */
export function computeBufferbloatGrade(
  idlePingMs: number,
  downLoadedMs: number,
  upLoadedMs: number
): BufferbloatGrade {
  if (idlePingMs <= 0) return '--';
  const maxLoaded = Math.max(downLoadedMs || 0, upLoadedMs || 0);
  if (maxLoaded <= 0) return '--';
  const delta = Math.max(0, maxLoaded - idlePingMs);
  if (delta < 15) return 'A+';
  if (delta < 45) return 'A';
  if (delta < 110) return 'B';
  if (delta < 250) return 'C';
  return 'D';
}

/**
 * Attempts to read precise network-only round-trip time (`responseEnd - requestStart`) from the
 * browser's Performance Resource Timing API to exclude JS event-loop overhead, falling back to `fallbackMs`.
 *
 * @param resUrl - Exact fetched URL to look up in `performance.getEntriesByName`.
 * @param fallbackMs - Wall-clock `performance.now()` delta used when Timing-Allow-Origin headers are absent.
 * @returns Refined RTT in milliseconds.
 */
function measureResourceRtt(resUrl: string, fallbackMs: number): number {
  try {
    const entries = performance.getEntriesByName(resUrl) as PerformanceResourceTiming[];
    const latest = entries[entries.length - 1];
    if (latest && latest.responseEnd > latest.requestStart && latest.requestStart > 0) {
      const networkOnly = latest.responseEnd - latest.requestStart;
      if (networkOnly > 0 && networkOnly < fallbackMs) {
        return networkOnly;
      }
    }
  } catch {}
  return fallbackMs;
}

/**
 * Computes a trimmed mean over the lowest `keepRatio` fraction of latency samples
 * so sporadic OS/GC spikes do not skew ping or jitter metrics.
 *
 * @param values - Array of latency or delta samples in milliseconds.
 * @param keepRatio - Fraction of lowest-valued samples to average (defaults to `0.7`).
 * @returns Filtered mean value, or `0` if `values` is empty.
 */
function filterOutlierAverage(values: number[], keepRatio = 0.7): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort(
    /**
     * Sorts numeric samples in ascending order so upper-tail spikes can be trimmed.
     * @param a - First sample value.
     * @param b - Second sample value.
     * @returns Numeric difference `a - b`.
     */
    (a, b) => a - b
  );
  const count = Math.max(1, Math.ceil(sorted.length * keepRatio));
  return (
    sorted.slice(0, count).reduce(
      /**
       * Accumulates the kept lowest latency samples.
       * @param a - Running total.
       * @param b - Next kept sample.
       * @returns Updated sum.
       */
      (a, b) => a + b,
      0
    ) / count
  );
}

/**
 * Estimates network jitter (mean absolute difference between consecutive RTT probes)
 * while trimming the top 25% outlier jumps.
 *
 * @param rtts - Sequential round-trip latency samples in milliseconds.
 * @returns Filtered jitter in milliseconds, or `0` when fewer than 2 samples exist.
 */
function computeFilteredJitter(rtts: number[]): number {
  if (rtts.length < 2) return 0;
  const diffs: number[] = [];
  for (let i = 1; i < rtts.length; i++) {
    diffs.push(Math.abs(rtts[i] - rtts[i - 1]));
  }
  return filterOutlierAverage(diffs, 0.75);
}

// ============================================================================
// ENGINE 1: Hybrid Progressive Multi-Origin HTTPS + Loaded Latency
// ============================================================================

/**
 * Runs the Hybrid Progressive Multi-Origin HTTPS speed test across Cloudflare Global Edge
 * and/or Evolve's `/api/speed` edge endpoint. Executes:
 * 0) parallel endpoint latency probing, 1) 10-round unloaded ping/jitter,
 * 2) 6-stream progressive download with concurrent loaded-ping sampling, and
 * 3) adaptive multi-XHR upload with concurrent loaded-ping sampling.
 *
 * @param routePreference - Route mode (`'auto' | 'dual' | 'cloudflare' | 'evolve'`).
 * @param signal - `AbortSignal` to cancel in-flight requests cleanly.
 * @param onProgress - Callback receiving live telemetry snapshots (`SpeedLiveSnapshot`).
 * @returns Promise resolving to the completed `SpeedTestFinalResult`.
 */
export async function runHybridSpeedTest(
  routePreference: HybridRoutePreference,
  signal: AbortSignal,
  onProgress: (snap: SpeedLiveSnapshot) => void
): Promise<SpeedTestFinalResult> {
  onProgress({ phase: 'ping', liveMbps: 0, progress: 5 });

  // Step 0: Probe endpoints to detect best route + edge server metadata
  let cfAvailable = false;
  let cfLatencyMs = Infinity;
  let evLatencyMs = Infinity;
  let cfMeta: { colo?: string; city?: string; country?: string } = {};

  /**
   * Probes Cloudflare's edge download endpoint with a 256 KiB payload to verify reachability,
   * measure baseline RTT, and read POP metadata headers (`cf-meta-colo`, `cf-meta-city`).
   *
   * @returns Promise that resolves once the probe payload finishes downloading.
   */
  const probeCf = async () => {
    const t0 = performance.now();
    const res = await fetch(`${CF_DOWN_URL}?bytes=262144&t=${Date.now()}`, {
      cache: 'no-store',
      signal,
    });
    if (!res.ok) throw new Error('CF probe failed');
    cfMeta = {
      colo: res.headers.get('cf-meta-colo') || undefined,
      city: res.headers.get('cf-meta-city') || undefined,
      country: res.headers.get('cf-meta-country') || undefined,
    };
    await res.arrayBuffer();
    cfLatencyMs = performance.now() - t0;
    cfAvailable = true;
  };

  /**
   * Probes Evolve's `/api/speed` edge endpoint with a 256 KiB payload to measure reachability and RTT.
   *
   * @returns Promise that resolves once the probe payload finishes downloading.
   */
  const probeEv = async () => {
    const t0 = performance.now();
    const res = await fetch(`/api/speed?mode=download&size=262144&t=${Date.now()}`, {
      cache: 'no-store',
      signal,
    });
    if (!res.ok) throw new Error('Evolve probe failed');
    await res.arrayBuffer();
    evLatencyMs = performance.now() - t0;
  };

  if (routePreference === 'cloudflare') {
    await probeCf().catch(
      /**
       * Falls back to probing Evolve Edge if Cloudflare is unreachable (unless aborted by user).
       * @param err - Probe rejection error.
       */
      async (err) => {
        if (err?.name === 'AbortError') throw err;
        await probeEv();
      }
    );
  } else if (routePreference === 'evolve') {
    await probeEv().catch(
      /**
       * Falls back to probing Cloudflare if Evolve Edge is unreachable (unless aborted by user).
       * @param err - Probe rejection error.
       */
      async (err) => {
        if (err?.name === 'AbortError') throw err;
        await probeCf();
      }
    );
  } else {
    // Auto or Dual: probe both in parallel so we know exact reachability and relative latency
    await Promise.allSettled([probeCf(), probeEv()]);
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!cfAvailable && !Number.isFinite(evLatencyMs)) {
      throw new Error('Unable to reach speed test servers. Please check your connection.');
    }
  }

  const useDualDownload =
    routePreference === 'dual' || (routePreference === 'auto' && cfAvailable && Number.isFinite(evLatencyMs));
  // Prefer Cloudflare if explicitly requested or if its probe RTT is within 1.25x of Evolve Edge
  const primaryCloudflare =
    routePreference === 'cloudflare' ||
    (routePreference !== 'evolve' && cfAvailable && cfLatencyMs <= evLatencyMs * 1.25);

  const server: ServerDescriptor = useDualDownload
    ? {
        engine: 'hybrid',
        provider: 'Dual-CDN (Cloudflare + Evolve)',
        location: cfMeta.colo ? `${cfMeta.colo}${cfMeta.city ? ` · ${cfMeta.city}` : ''} + Edge` : 'Multi-Origin Edge',
        protocol: 'Multi-Origin HTTPS',
      }
    : primaryCloudflare
    ? {
        engine: 'hybrid',
        provider: 'Cloudflare Global Edge',
        location: cfMeta.colo ? `${cfMeta.colo}${cfMeta.city ? ` · ${cfMeta.city}` : ''}` : undefined,
        protocol: 'HTTPS Progressive',
      }
    : {
        engine: 'hybrid',
        provider: 'Evolve Edge Server',
        location: 'Vercel Edge Network',
        protocol: 'HTTPS Edge Stream',
      };

  onProgress({ phase: 'ping', liveMbps: 0, progress: 15, server });

  // Step 1: Unloaded Ping & Jitter

  /**
   * Builds a cache-busted zero-byte ping URL targeting the selected primary edge origin.
   *
   * @param idx - Sequence index for cache busting and trace correlation.
   * @returns Ping URL string.
   */
  const pingTargetUrl = (idx: number) =>
    primaryCloudflare
      ? `${CF_DOWN_URL}?bytes=0&i=${idx}&t=${Date.now()}`
      : `/api/speed?mode=ping&i=${idx}&t=${Date.now()}`;

  await fetch(pingTargetUrl(-1), { cache: 'no-store', signal });
  const rtts: number[] = [];
  const pingRounds = 10;

  for (let i = 0; i < pingRounds; i++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const t0 = performance.now();
    const res = await fetch(pingTargetUrl(i), { cache: 'no-store', signal });
    await res.arrayBuffer();
    const rawRtt = performance.now() - t0;
    rtts.push(measureResourceRtt(res.url, rawRtt));
    onProgress({
      phase: 'ping',
      liveMbps: 0,
      progress: 15 + Math.round(((i + 1) / pingRounds) * 85),
      server,
    });
  }

  const pingMs = Math.round(filterOutlierAverage(rtts, 0.7) * 10) / 10;
  const minPingMs = Math.round(Math.min(...rtts) * 10) / 10;
  const jitterMs = Math.round(computeFilteredJitter(rtts) * 10) / 10;

  onProgress({
    phase: 'download',
    liveMbps: 0,
    progress: 0,
    pingMs,
    minPingMs,
    jitterMs,
    server,
  });

  // Step 2: Progressive Multi-Origin Download + Concurrent Loaded Ping
  const downloadCurve: number[] = [];
  const loadedDownPings: number[] = [];
  let downloadMbps = 0;

  {
    const dlAbort = new AbortController();

    /**
     * Propagates caller cancellation into the local download phase `AbortController`.
     */
    const onParentAbort = () => dlAbort.abort();
    signal.addEventListener('abort', onParentAbort, { once: true });

    const startTime = performance.now();
    const samples: { t: number; bytes: number }[] = [];
    const steadyRates: number[] = [];
    let totalBytes = 0;
    let steadyStart: number | null = null;
    let steadyBaseBytes = 0;

    // Progressive chunk ladder matching Cloudflare methodology
    const cfChunks = [1024 * 1024, 4 * 1024 * 1024, 10 * 1024 * 1024, 25 * 1024 * 1024];
    const evChunks = [1024 * 1024, 2 * 1024 * 1024, 4 * 1024 * 1024, 8 * 1024 * 1024];

    // Sample instantaneous throughput over a 1.2s sliding window every 120ms for smooth UI curve updates
    const sampler = setInterval(
      /**
       * Periodically computes sliding-window download Mbps, records steady-state rates after
       * TCP slow-start ramp-up (`RAMP_UP_TRIM_MS`), and emits a live progress snapshot.
       */
      () => {
        const now = performance.now();
        const elapsed = now - startTime;
        if (elapsed >= RAMP_UP_TRIM_MS && steadyStart === null) {
          steadyStart = now;
          steadyBaseBytes = totalBytes;
        }

        const cutoff = now - 1200;
        let startBytes = 0;
        let startT = startTime;
        for (let i = samples.length - 1; i >= 0; i--) {
          if (samples[i].t <= cutoff) {
            startBytes = samples[i].bytes;
            startT = samples[i].t;
            break;
          }
        }

        const dtSec = Math.max(0.2, (now - startT) / 1000);
        const instant = ((totalBytes - startBytes) * 8) / (dtSec * 1_000_000);
        const safeMbps = Number.isFinite(instant) && instant >= 0 ? instant : 0;

        if (elapsed >= RAMP_UP_TRIM_MS && safeMbps > 0) {
          steadyRates.push(safeMbps);
        }

        downloadCurve.push(safeMbps);
        onProgress({
          phase: 'download',
          liveMbps: safeMbps,
          progress: Math.min(100, Math.round((elapsed / HYBRID_DOWNLOAD_MS) * 100)),
          pingMs,
          minPingMs,
          jitterMs,
          downloadMbps: safeMbps,
          downloadLoadedPingMs:
            loadedDownPings.length > 0
              ? Math.round(filterOutlierAverage(loadedDownPings, 0.75) * 10) / 10
              : undefined,
          server,
          downloadSample: safeMbps,
        });
      },
      120
    );

    // Concurrent loaded latency sampler (Bufferbloat detector)

    /**
     * Periodically measures round-trip ping latency while the download link is saturated
     * to detect downstream bufferbloat.
     *
     * @returns Promise that resolves when the download phase ends or is aborted.
     */
    const loadedPingLoop = async () => {
      await new Promise(
        /**
         * Waits 1.5s before starting loaded-ping probes so download TCP flows reach steady saturation first.
         * @param r - Promise resolve callback.
         */
        (r) => setTimeout(r, 1500)
      );
      let idx = 0;
      while (!dlAbort.signal.aborted && performance.now() - startTime < HYBRID_DOWNLOAD_MS - 600) {
        try {
          const t0 = performance.now();
          const res = await fetch(pingTargetUrl(100 + idx++), {
            cache: 'no-store',
            signal: dlAbort.signal,
          });
          await res.arrayBuffer();
          loadedDownPings.push(performance.now() - t0);
        } catch {
          if (dlAbort.signal.aborted) break;
        }
        await new Promise(
          /**
           * Pauses 1.4s between consecutive loaded download ping probes.
           * @param r - Promise resolve callback.
           */
          (r) => setTimeout(r, 1400)
        );
      }
    };

    /**
     * Runs one concurrent HTTP streaming download worker that steps up payload chunk sizes
     * and increments shared byte counters as chunks arrive from `ReadableStream`.
     *
     * @param workerId - Zero-based worker index (`0..5`), used to stagger startup slightly.
     * @param targetCf - True to fetch from Cloudflare, false to fetch from Evolve Edge.
     * @returns Promise that resolves when the download window expires or is aborted.
     */
    const dlWorker = async (workerId: number, targetCf: boolean) => {
      let stepIdx = 0;
      if (workerId > 0) {
        await new Promise(
          /**
           * Staggers worker startup by `workerId * 45ms` to avoid simultaneous TLS handshake bursts.
           * @param r - Promise resolve callback.
           */
          (r) => setTimeout(r, workerId * 45)
        );
      }
      while (!dlAbort.signal.aborted && performance.now() - startTime < HYBRID_DOWNLOAD_MS) {
        const sizeList = targetCf ? cfChunks : evChunks;
        const size = sizeList[Math.min(stepIdx, sizeList.length - 1)];
        const url = targetCf
          ? `${CF_DOWN_URL}?bytes=${size}&w=${workerId}&s=${stepIdx}&t=${Date.now()}`
          : `/api/speed?mode=download&size=${size}&w=${workerId}&s=${stepIdx}&t=${Date.now()}`;
        stepIdx += 1;

        try {
          const res = await fetch(url, { cache: 'no-store', signal: dlAbort.signal });
          if (!res.ok || !res.body) break;
          const reader = res.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              totalBytes += value.byteLength;
              samples.push({ t: performance.now(), bytes: totalBytes });
            }
          }
        } catch (err: any) {
          if (err?.name === 'AbortError' || dlAbort.signal.aborted) break;
        }
      }
    };

    const stopTimer = setTimeout(
      /**
       * Stops all download streams and loaded-ping loops once `HYBRID_DOWNLOAD_MS` elapses.
       */
      () => dlAbort.abort(),
      HYBRID_DOWNLOAD_MS
    );

    // Split 6 streams across both Cloudflare and Evolve Edge in dual mode to force separate TCP sockets
    const workerSpecs: boolean[] = useDualDownload
      ? [true, false, true, false, true, false]
      : Array.from(
          { length: 6 },
          /**
           * Assigns every download worker to the selected single-origin route.
           * @returns Boolean indicating whether to target Cloudflare (`true`) or Evolve (`false`).
           */
          () => primaryCloudflare
        );

    try {
      await Promise.all([
        loadedPingLoop(),
        ...workerSpecs.map(
          /**
           * Spawns an individual download worker task for a given origin flag and worker index.
           * @param useCf - Whether this worker hits Cloudflare (`true`) or Evolve (`false`).
           * @param idx - Worker index.
           * @returns Promise for the worker lifecycle.
           */
          (useCf, idx) => dlWorker(idx, useCf)
        ),
      ]);
    } finally {
      clearTimeout(stopTimer);
      clearInterval(sampler);
      signal.removeEventListener('abort', onParentAbort);
    }

    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

    const endTime = performance.now();
    // Exclude the initial TCP ramp-up window when enough steady-state bytes were transferred
    const useSteady = steadyStart !== null && endTime - steadyStart > 1500 && totalBytes > steadyBaseBytes;
    const effectiveMs = useSteady ? endTime - steadyStart! : Math.max(200, endTime - startTime);
    const effectiveBytes = useSteady ? totalBytes - steadyBaseBytes : totalBytes;
    const steadyAvg = (effectiveBytes * 8) / ((effectiveMs / 1000) * 1_000_000);

    let finalDl = steadyAvg;
    if (steadyRates.length >= 10) {
      const sorted = [...steadyRates].sort(
        /**
         * Sorts steady-state throughput samples ascending to take the upper-55% sustained mean.
         * @param a - First Mbps sample.
         * @param b - Second Mbps sample.
         * @returns Difference `a - b`.
         */
        (a, b) => a - b
      );
      const topHalf = sorted.slice(Math.floor(sorted.length * 0.45));
      const topMean =
        topHalf.reduce(
          /**
           * Sums the upper-half steady download rates.
           * @param a - Running sum.
           * @param b - Next Mbps sample.
           * @returns Updated sum.
           */
          (a, b) => a + b,
          0
        ) / topHalf.length;
      finalDl = Math.max(steadyAvg, topMean);
    }
    downloadMbps = Math.round(finalDl * 100) / 100;
  }

  const downloadLoadedPingMs =
    loadedDownPings.length > 0
      ? Math.round(filterOutlierAverage(loadedDownPings, 0.75) * 10) / 10
      : pingMs;

  await new Promise(
    /**
     * Inserts a 400ms cooldown gap so download TCP buffers drain before the upload phase starts.
     * @param r - Promise resolve callback.
     */
    (r) => setTimeout(r, 400)
  );
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

  // Step 3: Adaptive Multi-Stream Upload + Concurrent Loaded Ping
  onProgress({
    phase: 'upload',
    liveMbps: 0,
    progress: 0,
    pingMs,
    minPingMs,
    jitterMs,
    downloadMbps,
    downloadLoadedPingMs,
    server,
  });

  const uploadCurve: number[] = [];
  const loadedUpPings: number[] = [];
  let uploadMbps = 0;

  {
    // Warmup both upload endpoints in parallel to auto-select fastest / dual upload routes
    const warmupBlob = new Blob([createIncompressibleBuffer(65536).buffer as ArrayBuffer], {
      type: 'text/plain',
    });

    let cfUpOk = false;
    let cfUpMs = Infinity;
    let evUpOk = false;
    let evUpMs = Infinity;

    /**
     * Sends a 64 KiB warmup POST to Cloudflare's upload endpoint to check availability and latency.
     * @returns Promise that resolves once the warmup request finishes.
     */
    const tryCfUp = async () => {
      const t0 = performance.now();
      const res = await fetch(`${CF_UP_URL}?w=warmup&t=${Date.now()}`, {
        method: 'POST',
        body: warmupBlob,
        cache: 'no-store',
        signal,
      });
      if (res.ok) {
        cfUpOk = true;
        cfUpMs = performance.now() - t0;
      }
    };

    /**
     * Sends a 64 KiB warmup POST to Evolve's upload endpoint to check availability and latency.
     * @returns Promise that resolves once the warmup request finishes.
     */
    const tryEvUp = async () => {
      const t0 = performance.now();
      const res = await fetch(`/api/speed?mode=upload&w=warmup&t=${Date.now()}`, {
        method: 'POST',
        body: warmupBlob,
        cache: 'no-store',
        signal,
      });
      if (res.ok) {
        evUpOk = true;
        evUpMs = performance.now() - t0;
      }
    };

    await Promise.allSettled([tryCfUp(), tryEvUp()]);
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

    const fastUpCf = cfUpOk && (!evUpOk || cfUpMs <= evUpMs);
    const dualUpAvailable = cfUpOk && evUpOk && downloadMbps >= 15;
    // Scale upload payload size and stream concurrency to match measured downstream speed tier
    const chunkBytes =
      downloadMbps >= 50
        ? fastUpCf
          ? 3 * 1024 * 1024
          : 1536 * 1024
        : downloadMbps >= 15
        ? 512 * 1024
        : 192 * 1024;
    const concurrency = downloadMbps >= 50 ? 4 : downloadMbps >= 15 ? 3 : 2;
    const payloadBlob = new Blob([createIncompressibleBuffer(chunkBytes).buffer as ArrayBuffer], {
      type: 'text/plain',
    });

    const activeXhrs = new Set<XMLHttpRequest>();
    const ulPingAbort = new AbortController();
    let stopped = false;

    /**
     * Immediately aborts all active XHR uploads and loaded-ping requests when the parent signal cancels.
     */
    const onParentAbort = () => {
      stopped = true;
      ulPingAbort.abort();
      activeXhrs.forEach(
        /**
         * Aborts an individual in-flight `XMLHttpRequest` upload socket.
         * @param x - Active `XMLHttpRequest` instance.
         */
        (x) => {
          try {
            x.abort();
          } catch {}
        }
      );
    };
    signal.addEventListener('abort', onParentAbort, { once: true });

    const startTime = performance.now();
    const samples: { t: number; bytes: number }[] = [];
    const steadyRates: number[] = [];
    let totalUploaded = 0;
    let steadyStart: number | null = null;
    let steadyBaseBytes = 0;

    const sampler = setInterval(
      /**
       * Periodically calculates sliding-window upload Mbps over the last 1.2s, records steady-state rates,
       * and emits live upload progress snapshots.
       */
      () => {
        const now = performance.now();
        const elapsed = now - startTime;
        if (elapsed >= RAMP_UP_TRIM_MS && steadyStart === null) {
          steadyStart = now;
          steadyBaseBytes = totalUploaded;
        }

        const cutoff = now - 1200;
        let startBytes = 0;
        let startT = startTime;
        for (let i = samples.length - 1; i >= 0; i--) {
          if (samples[i].t <= cutoff) {
            startBytes = samples[i].bytes;
            startT = samples[i].t;
            break;
          }
        }

        const dtSec = Math.max(0.2, (now - startT) / 1000);
        const instant = ((totalUploaded - startBytes) * 8) / (dtSec * 1_000_000);
        const safeMbps = Number.isFinite(instant) && instant >= 0 ? instant : 0;

        if (elapsed >= RAMP_UP_TRIM_MS && safeMbps > 0) {
          steadyRates.push(safeMbps);
        }

        uploadCurve.push(safeMbps);
        onProgress({
          phase: 'upload',
          liveMbps: safeMbps,
          progress: Math.min(100, Math.round((elapsed / HYBRID_UPLOAD_MS) * 100)),
          pingMs,
          minPingMs,
          jitterMs,
          downloadMbps,
          uploadMbps: safeMbps,
          downloadLoadedPingMs,
          uploadLoadedPingMs:
            loadedUpPings.length > 0
              ? Math.round(filterOutlierAverage(loadedUpPings, 0.75) * 10) / 10
              : undefined,
          server,
          uploadSample: safeMbps,
        });
      },
      120
    );

    const stopTimer = setTimeout(
      /**
       * Terminates all active upload XHRs and loaded-ping probes once `HYBRID_UPLOAD_MS` elapses.
       */
      () => {
        stopped = true;
        ulPingAbort.abort();
        activeXhrs.forEach(
          /**
           * Aborts a single active upload `XMLHttpRequest` when the upload timer expires.
           * @param x - Active `XMLHttpRequest` instance.
           */
          (x) => {
            try {
              x.abort();
            } catch {}
          }
        );
      },
      HYBRID_UPLOAD_MS
    );

    /**
     * Periodically probes round-trip latency while upstream bandwidth is saturated
     * to measure upstream bufferbloat.
     *
     * @returns Promise that resolves when the upload phase ends or is aborted.
     */
    const loadedUpPingLoop = async () => {
      await new Promise(
        /**
         * Waits 1.5s so upload TCP streams reach steady congestion before probing loaded latency.
         * @param r - Promise resolve callback.
         */
        (r) => setTimeout(r, 1500)
      );
      let idx = 0;
      while (!stopped && !signal.aborted && performance.now() - startTime < HYBRID_UPLOAD_MS - 600) {
        try {
          const t0 = performance.now();
          const res = await fetch(pingTargetUrl(300 + idx++), {
            cache: 'no-store',
            signal: ulPingAbort.signal,
          });
          await res.arrayBuffer();
          loadedUpPings.push(performance.now() - t0);
        } catch {
          if (stopped || signal.aborted || ulPingAbort.signal.aborted) break;
        }
        await new Promise(
          /**
           * Pauses 1.4s between upstream loaded-ping probes.
           * @param r - Promise resolve callback.
           */
          (r) => setTimeout(r, 1400)
        );
      }
    };

    /**
     * Executes a single HTTP POST upload via `XMLHttpRequest` (chosen over `fetch` because
     * `xhr.upload.onprogress` provides real-time byte-level upstream progress events).
     *
     * @param workerId - Concurrent worker ID.
     * @param iter - Sequential upload iteration number for this worker.
     * @param useCf - True to upload to Cloudflare, false for Evolve Edge.
     * @returns Promise resolving when the upload completes, errors, or aborts.
     */
    const sendXhr = (workerId: number, iter: number, useCf: boolean) =>
      new Promise<void>(
        /**
         * Configures and dispatches the XHR POST request, tracking uploaded bytes incrementally.
         * @param resolve - Promise resolution callback.
         */
        (resolve) => {
          if (stopped || signal.aborted) {
            resolve();
            return;
          }
          const xhr = new XMLHttpRequest();
          activeXhrs.add(xhr);
          let lastLoaded = 0;

          /**
           * Records incremental bytes pushed into the OS socket buffer during upload.
           * @param ev - XHR upload progress event.
           */
          xhr.upload.onprogress = (ev) => {
            if (stopped) return;
            const delta = Math.max(0, ev.loaded - lastLoaded);
            lastLoaded = ev.loaded;
            if (delta > 0) {
              totalUploaded += delta;
              samples.push({ t: performance.now(), bytes: totalUploaded });
            }
          };

          /**
           * Credits any remaining payload bytes if the server responded 2xx before a final progress event fired.
           */
          xhr.onload = () => {
            activeXhrs.delete(xhr);
            if (lastLoaded < chunkBytes && xhr.status >= 200 && xhr.status < 300) {
              totalUploaded += chunkBytes - lastLoaded;
              samples.push({ t: performance.now(), bytes: totalUploaded });
            }
            resolve();
          };

          /**
           * Cleans up the XHR tracking set and resolves on network error so workers keep running.
           */
          xhr.onerror = () => {
            activeXhrs.delete(xhr);
            resolve();
          };

          /**
           * Cleans up the XHR tracking set and resolves when aborted at phase end.
           */
          xhr.onabort = () => {
            activeXhrs.delete(xhr);
            resolve();
          };

          const url = useCf
            ? `${CF_UP_URL}?w=${workerId}&i=${iter}&t=${Date.now()}`
            : `/api/speed?mode=upload&w=${workerId}&i=${iter}&t=${Date.now()}`;
          xhr.open('POST', url, true);
          xhr.send(payloadBlob);
        }
      );

    /**
     * Loops sequential XHR uploads on one worker stream until `HYBRID_UPLOAD_MS` expires.
     *
     * @param workerId - Zero-based worker index.
     * @param useCf - True if this worker targets Cloudflare, false for Evolve Edge.
     * @returns Promise that resolves when the upload window ends.
     */
    const ulWorker = async (workerId: number, useCf: boolean) => {
      let iter = 0;
      if (workerId > 0) {
        await new Promise(
          /**
           * Staggers upload worker startup by `workerId * 50ms`.
           * @param r - Promise resolve callback.
           */
          (r) => setTimeout(r, workerId * 50)
        );
      }
      while (!stopped && !signal.aborted && performance.now() - startTime < HYBRID_UPLOAD_MS) {
        await sendXhr(workerId, iter++, useCf);
      }
    };

    try {
      await Promise.all([
        loadedUpPingLoop(),
        ...Array.from(
          { length: concurrency },
          /**
           * Spawns an upload worker, alternating between Cloudflare and Evolve when dual-route upload is active.
           * @param _ - Unused array element.
           * @param idx - Zero-based worker index.
           * @returns Promise for the worker lifecycle.
           */
          (_, idx) => ulWorker(idx, dualUpAvailable ? idx % 2 === 0 : fastUpCf)
        ),
      ]);
    } finally {
      clearTimeout(stopTimer);
      clearInterval(sampler);
      signal.removeEventListener('abort', onParentAbort);
    }

    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

    const endTime = performance.now();
    const useSteady = steadyStart !== null && endTime - steadyStart > 1200 && totalUploaded > steadyBaseBytes;
    const effectiveMs = useSteady ? endTime - steadyStart! : Math.max(200, endTime - startTime);
    const effectiveBytes = useSteady ? totalUploaded - steadyBaseBytes : totalUploaded;
    const steadyAvg = (effectiveBytes * 8) / ((effectiveMs / 1000) * 1_000_000);

    let finalUl = steadyAvg;
    if (steadyRates.length >= 10) {
      const sorted = [...steadyRates].sort(
        /**
         * Sorts steady-state upload rate samples ascending to isolate sustained peak throughput.
         * @param a - First Mbps sample.
         * @param b - Second Mbps sample.
         * @returns Difference `a - b`.
         */
        (a, b) => a - b
      );
      const topHalf = sorted.slice(Math.floor(sorted.length * 0.45));
      const topMean =
        topHalf.reduce(
          /**
           * Sums upper-half steady upload rates.
           * @param a - Running sum.
           * @param b - Next Mbps sample.
           * @returns Updated sum.
           */
          (a, b) => a + b,
          0
        ) / topHalf.length;
      // Cap bursty XHR buffer-fill peaks at 1.35x the steady-state wire average
      finalUl = steadyAvg > 0 ? Math.min(topMean, steadyAvg * 1.35) : topMean;
    }
    uploadMbps = Math.round(finalUl * 100) / 100;
  }

  const uploadLoadedPingMs =
    loadedUpPings.length > 0
      ? Math.round(filterOutlierAverage(loadedUpPings, 0.75) * 10) / 10
      : pingMs;

  return {
    engine: 'hybrid',
    pingMs,
    minPingMs,
    jitterMs,
    downloadMbps,
    uploadMbps,
    downloadLoadedPingMs,
    uploadLoadedPingMs,
    bufferbloatGrade: computeBufferbloatGrade(pingMs, downloadLoadedPingMs, uploadLoadedPingMs),
    packetLossPct: null,
    server,
    downloadCurve,
    uploadCurve,
  };
}

// ============================================================================
// ENGINE 2: M-Lab ndt7 WebSocket Protocol (TCP BBR + Packet Loss & MinRTT)
// ============================================================================

interface MLabLocateResult {
  machine: string;
  location?: { city?: string; country?: string };
  urls?: {
    'wss:///ndt/v7/download'?: string;
    'wss:///ndt/v7/upload'?: string;
  };
}

interface Ndt7MeasurementMsg {
  AppInfo?: {
    ElapsedTime?: number; // microseconds
    NumBytes?: number;
  };
  BBRInfo?: {
    MinRTT?: number; // microseconds
    BW?: number;
  };
  TCPInfo?: {
    RTT?: number; // microseconds
    MinRTT?: number; // microseconds
    BytesSent?: number;
    BytesAcked?: number;
    BytesRetrans?: number;
    BytesReceived?: number;
  };
}

/**
 * Runs the scientific M-Lab ndt7 WebSocket speed test protocol, locating the nearest server
 * via Locate v2 and executing ~10s download and ~10s upload WebSocket phases while extracting
 * kernel TCP BBR telemetry (`MinRTT`, `RTT`, `BytesSent`, `BytesRetrans`) and `AppInfo` throughput.
 *
 * @param signal - `AbortSignal` to cancel active locate/WebSocket connections cleanly.
 * @param onProgress - Callback receiving live telemetry snapshots (`SpeedLiveSnapshot`).
 * @returns Promise resolving to the completed `SpeedTestFinalResult`.
 */
export async function runMlabNdt7Test(
  signal: AbortSignal,
  onProgress: (snap: SpeedLiveSnapshot) => void
): Promise<SpeedTestFinalResult> {
  onProgress({ phase: 'ping', liveMbps: 0, progress: 10 });

  const locateRes = await fetch(MLAB_LOCATE_URL, { cache: 'no-store', signal });
  if (!locateRes.ok) {
    throw new Error('Failed to locate nearest M-Lab ndt7 server.');
  }
  const locateData = await locateRes.json();
  const candidates: MLabLocateResult[] = Array.isArray(locateData?.results) ? locateData.results : [];
  const chosen = candidates.find(
    /**
     * Finds the first M-Lab server candidate advertising both download and upload `wss://` endpoints.
     * @param c - Locate API candidate entry.
     * @returns True if both `wss:///ndt/v7/download` and `wss:///ndt/v7/upload` URLs are present.
     */
    (c) => c.urls?.['wss:///ndt/v7/download'] && c.urls?.['wss:///ndt/v7/upload']
  );

  if (!chosen || !chosen.urls?.['wss:///ndt/v7/download'] || !chosen.urls?.['wss:///ndt/v7/upload']) {
    throw new Error('No nearby M-Lab ndt7 measurement servers available right now.');
  }

  const server: ServerDescriptor = {
    engine: 'mlab-ndt7',
    provider: 'M-Lab ndt7 (TCP BBR)',
    location: chosen.location?.city
      ? `${chosen.location.city}, ${chosen.location.country || ''}`.replace(/,\s*$/, '')
      : chosen.machine,
    protocol: 'WebSocket (ndt7)',
  };

  const dlUrl = chosen.urls['wss:///ndt/v7/download'];
  const ulUrl = chosen.urls['wss:///ndt/v7/upload'];

  onProgress({ phase: 'download', liveMbps: 0, progress: 0, server });

  const downloadCurve: number[] = [];
  const uploadCurve: number[] = [];
  const dlRttSamplesMs: number[] = [];
  const ulRttSamplesMs: number[] = [];
  let minRttMs = 0;
  let lastBytesSent = 0;
  let lastBytesRetrans = 0;
  let downloadMbps = 0;

  // Phase 1 & 2: ndt7 Download WebSocket (~10s)
  await new Promise<void>(
    /**
     * Opens the ndt7 download WebSocket, streams binary download frames for up to 10.5s,
     * and collects kernel TCP/BBR telemetry messages from the server.
     *
     * @param resolve - Resolves when the WebSocket closes cleanly after measurement.
     * @param reject - Rejects on WebSocket error or user abort.
     */
    (resolve, reject) => {
      const ws = new WebSocket(dlUrl, 'net.measurementlab.ndt.v7');
      ws.binaryType = 'arraybuffer';

      const startTime = performance.now();
      let totalClientBytes = 0;
      let lastSampleTime = startTime;
      let lastSampleBytes = 0;
      let serverDownloadMbps = 0;

      /**
       * Clears active intervals/timers and detaches the abort listener.
       */
      const cleanup = () => {
        clearInterval(sampler);
        clearTimeout(maxTimer);
        signal.removeEventListener('abort', onAbort);
      };

      /**
       * Closes the download WebSocket and rejects with `AbortError` when the test is cancelled.
       */
      const onAbort = () => {
        try {
          ws.close();
        } catch {}
        cleanup();
        reject(new DOMException('Aborted', 'AbortError'));
      };
      signal.addEventListener('abort', onAbort, { once: true });

      const maxTimer = setTimeout(
        /**
         * Caps the ndt7 download WebSocket session at 10.5 seconds.
         */
        () => {
          try {
            ws.close();
          } catch {}
        },
        10500
      );

      const sampler = setInterval(
        /**
         * Samples instantaneous client-side download Mbps, RTT, jitter, and TCP retransmission loss every 250ms.
         */
        () => {
          const now = performance.now();
          const dtSec = Math.max(0.1, (now - lastSampleTime) / 1000);
          const instantMbps = ((totalClientBytes - lastSampleBytes) * 8) / (dtSec * 1_000_000);
          lastSampleTime = now;
          lastSampleBytes = totalClientBytes;

          const avgPing = dlRttSamplesMs.length > 0 ? filterOutlierAverage(dlRttSamplesMs, 0.75) : minRttMs;
          const jitter = computeFilteredJitter(dlRttSamplesMs);
          const loss =
            lastBytesSent > 0 ? Math.min(100, Math.round((lastBytesRetrans / lastBytesSent) * 10000) / 100) : undefined;

          downloadCurve.push(instantMbps);
          onProgress({
            phase: 'download',
            liveMbps: instantMbps,
            progress: Math.min(100, Math.round(((now - startTime) / 10000) * 100)),
            pingMs: minRttMs > 0 ? Math.round(minRttMs * 10) / 10 : avgPing > 0 ? Math.round(avgPing * 10) / 10 : undefined,
            minPingMs: minRttMs > 0 ? Math.round(minRttMs * 10) / 10 : undefined,
            jitterMs: Math.round(jitter * 10) / 10,
            downloadMbps: instantMbps,
            downloadLoadedPingMs: avgPing > 0 ? Math.round(avgPing * 10) / 10 : undefined,
            packetLossPct: loss,
            server,
            downloadSample: instantMbps,
          });
        },
        250
      );

      /**
       * Processes incoming ndt7 download frames: JSON strings carry server TCP/BBR telemetry,
       * while binary frames (`ArrayBuffer` / `Blob`) carry bulk download bytes.
       *
       * @param ev - WebSocket message event.
       */
      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          try {
            const msg: Ndt7MeasurementMsg = JSON.parse(ev.data);
            const rttUs = msg.TCPInfo?.RTT;
            if (rttUs && rttUs > 0) {
              dlRttSamplesMs.push(rttUs / 1000);
            }
            const mRttUs = msg.BBRInfo?.MinRTT || msg.TCPInfo?.MinRTT;
            if (mRttUs && mRttUs > 0) {
              const ms = mRttUs / 1000;
              minRttMs = minRttMs === 0 ? ms : Math.min(minRttMs, ms);
            }
            if (typeof msg.TCPInfo?.BytesSent === 'number') {
              lastBytesSent = msg.TCPInfo.BytesSent;
            }
            if (typeof msg.TCPInfo?.BytesRetrans === 'number') {
              lastBytesRetrans = msg.TCPInfo.BytesRetrans;
            }
            if (msg.AppInfo?.NumBytes && msg.AppInfo?.ElapsedTime && msg.AppInfo.ElapsedTime > 0) {
              // NumBytes * 8 bits / ElapsedTime(us) === Mbps directly (1e6 bits/s / 1e6 us/s)
              serverDownloadMbps = (msg.AppInfo.NumBytes * 8) / msg.AppInfo.ElapsedTime;
            }
          } catch {}
        } else if (ev.data instanceof ArrayBuffer) {
          totalClientBytes += ev.data.byteLength;
        } else if (ev.data instanceof Blob) {
          totalClientBytes += ev.data.size;
        }
      };

      /**
       * Handles download WebSocket transport errors by cleaning up timers and rejecting.
       */
      ws.onerror = () => {
        cleanup();
        reject(new Error('M-Lab WebSocket download connection failed.'));
      };

      /**
       * Finalizes download throughput upon socket close using the higher of client-measured
       * or server-reported `AppInfo` Mbps.
       */
      ws.onclose = () => {
        cleanup();
        const totalSec = Math.max(0.2, (performance.now() - startTime) / 1000);
        const clientMeanMbps = (totalClientBytes * 8) / (totalSec * 1_000_000);
        downloadMbps = Math.round(Math.max(clientMeanMbps, serverDownloadMbps) * 100) / 100;
        resolve();
      };
    }
  );

  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');

  const downloadLoadedPingMs =
    dlRttSamplesMs.length > 0
      ? Math.round(filterOutlierAverage(dlRttSamplesMs, 0.75) * 10) / 10
      : Math.round(minRttMs * 10) / 10;
  const minPingMs = minRttMs > 0 ? Math.round(minRttMs * 10) / 10 : downloadLoadedPingMs;
  const pingMs = minPingMs;
  const jitterMs = Math.round(computeFilteredJitter(dlRttSamplesMs) * 10) / 10;

  onProgress({
    phase: 'upload',
    liveMbps: 0,
    progress: 0,
    pingMs,
    minPingMs,
    jitterMs,
    downloadMbps,
    downloadLoadedPingMs,
    server,
  });

  // Phase 3: ndt7 Upload WebSocket (~10s) using server-measured AppInfo telemetry
  let uploadMbps = 0;

  await new Promise<void>(
    /**
     * Opens the ndt7 upload WebSocket, feeds incompressible binary frames using a dynamically
     * scaling chunk ladder (16 KiB -> 256 KiB), and records server-measured upload telemetry.
     *
     * @param resolve - Resolves when the upload WebSocket closes.
     * @param reject - Rejects on WebSocket error or user abort.
     */
    (resolve, reject) => {
      const ws = new WebSocket(ulUrl, 'net.measurementlab.ndt.v7');
      ws.binaryType = 'arraybuffer';

      const startTime = performance.now();
      let chunkSize = 16384; // Start at 16KB, dynamically scale per ndt7 spec up to 256KB
      let payload = createIncompressibleBuffer(chunkSize);
      let bytesQueued = 0;
      let serverUploadMbps = 0;
      let uploaderInterval: ReturnType<typeof setInterval> | null = null;

      /**
       * Stops the upload pump, progress sampler, timeout timer, and abort listener.
       */
      const cleanup = () => {
        if (uploaderInterval) clearInterval(uploaderInterval);
        clearInterval(sampler);
        clearTimeout(maxTimer);
        signal.removeEventListener('abort', onAbort);
      };

      /**
       * Closes the upload WebSocket and rejects with `AbortError` when the test is aborted.
       */
      const onAbort = () => {
        try {
          ws.close();
        } catch {}
        cleanup();
        reject(new DOMException('Aborted', 'AbortError'));
      };
      signal.addEventListener('abort', onAbort, { once: true });

      const maxTimer = setTimeout(
        /**
         * Caps the ndt7 upload WebSocket session at 10.5 seconds.
         */
        () => {
          try {
            ws.close();
          } catch {}
        },
        10500
      );

      /**
       * Tops up the WebSocket send buffer up to `8 * chunkSize` while dynamically doubling
       * `chunkSize` (up to 256 KiB) as queued volume grows per the ndt7 specification.
       */
      const pump = () => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const maxBuffer = chunkSize * 8;
        while (ws.bufferedAmount < maxBuffer) {
          if (bytesQueued >= chunkSize * 16 && chunkSize < 262144) {
            chunkSize *= 2;
            payload = createIncompressibleBuffer(chunkSize);
          }
          ws.send(payload);
          bytesQueued += payload.byteLength;
        }
      };

      const sampler = setInterval(
        /**
         * Emits live upload Mbps and progress percentage every 250ms, preferring server-reported
         * `AppInfo` throughput when available.
         */
        () => {
          const elapsedMs = performance.now() - startTime;
          const currentUl = serverUploadMbps > 0 ? serverUploadMbps : ((bytesQueued - ws.bufferedAmount) * 8) / (Math.max(0.2, elapsedMs / 1000) * 1_000_000);
          uploadCurve.push(currentUl);
          onProgress({
            phase: 'upload',
            liveMbps: currentUl,
            progress: Math.min(100, Math.round((elapsedMs / 10000) * 100)),
            pingMs,
            minPingMs,
            jitterMs,
            downloadMbps,
            uploadMbps: currentUl,
            server,
            uploadSample: currentUl,
          });
        },
        250
      );

      /**
       * Starts pumping binary frames immediately once the WebSocket handshake opens.
       */
      ws.onopen = () => {
        pump();
        uploaderInterval = setInterval(pump, 30);
      };

      /**
       * Parses server `AppInfo` upload throughput and `TCPInfo.RTT` telemetry frames.
       * @param ev - WebSocket message event.
       */
      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          try {
            const msg: Ndt7MeasurementMsg = JSON.parse(ev.data);
            if (msg.AppInfo?.NumBytes && msg.AppInfo?.ElapsedTime && msg.AppInfo.ElapsedTime > 0) {
              serverUploadMbps = (msg.AppInfo.NumBytes * 8) / msg.AppInfo.ElapsedTime;
            }
            const rttUs = msg.TCPInfo?.RTT;
            if (rttUs && rttUs > 0) {
              ulRttSamplesMs.push(rttUs / 1000);
            }
          } catch {}
        }
      };

      /**
       * Handles upload WebSocket errors by cleaning up timers and rejecting.
       */
      ws.onerror = () => {
        cleanup();
        reject(new Error('M-Lab WebSocket upload connection failed.'));
      };

      /**
       * Finalizes the upload Mbps result on close using server `AppInfo` telemetry (or client bytes sent).
       */
      ws.onclose = () => {
        cleanup();
        const totalSec = Math.max(0.2, (performance.now() - startTime) / 1000);
        const fallbackMbps = ((bytesQueued - ws.bufferedAmount) * 8) / (totalSec * 1_000_000);
        uploadMbps = Math.round((serverUploadMbps > 0 ? serverUploadMbps : fallbackMbps) * 100) / 100;
        resolve();
      };
    }
  );

  const uploadLoadedPingMs =
    ulRttSamplesMs.length > 0
      ? Math.round(filterOutlierAverage(ulRttSamplesMs, 0.75) * 10) / 10
      : downloadLoadedPingMs;

  const packetLossPct =
    lastBytesSent > 0
      ? Math.min(100, Math.round((lastBytesRetrans / lastBytesSent) * 10000) / 100)
      : 0;

  return {
    engine: 'mlab-ndt7',
    pingMs,
    minPingMs,
    jitterMs,
    downloadMbps,
    uploadMbps,
    downloadLoadedPingMs,
    uploadLoadedPingMs,
    bufferbloatGrade: computeBufferbloatGrade(minPingMs, downloadLoadedPingMs, uploadLoadedPingMs),
    packetLossPct,
    server,
    downloadCurve,
    uploadCurve,
  };
}
