'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Wifi,
  Gauge,
  ArrowDown,
  ArrowUp,
  Activity,
  Play,
  Square,
  RotateCcw,
  Trash2,
  Copy,
  Check,
  Tv,
  Gamepad2,
  Video,
  CloudUpload,
  Radio,
  Info,
  Clock,
  Zap,
  AlertCircle,
  Server,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';

type TestPhase = 'idle' | 'ping' | 'download' | 'upload' | 'complete' | 'error';

interface SpeedHistoryEntry {
  id: string;
  timestamp: string;
  pingMs: number;
  minPingMs: number;
  jitterMs: number;
  downloadMbps: number;
  uploadMbps: number;
  serverLabel?: string;
  connectionType?: string;
}

interface NetworkSnapshot {
  online: boolean;
  effectiveType?: string;
  type?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

type ServerRoute = 'auto' | 'cloudflare' | 'evolve';

interface ServerMeta {
  provider: 'Cloudflare Global Edge' | 'Evolve Edge Server';
  colo?: string;
  city?: string;
  country?: string;
}

const HISTORY_STORAGE_KEY = 'evolve_wifi_speed_history_v1';
const CF_DOWN_URL = 'https://speed.cloudflare.com/__down';
const CF_UP_URL = 'https://speed.cloudflare.com/__up';

const DOWNLOAD_DURATION_MS = 9000;
const UPLOAD_DURATION_MS = 8000;
const RAMP_UP_TRIM_MS = 1800;

function formatMbps(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '0.0';
  if (val >= 100) return val.toFixed(1);
  if (val >= 10) return val.toFixed(2);
  return val.toFixed(2);
}

function createIncompressibleBuffer(sizeBytes: number): Uint8Array {
  const buf = new Uint8Array(sizeBytes);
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

function getGaugeMax(mbps: number): number {
  if (mbps > 500) return 1000;
  if (mbps > 250) return 500;
  if (mbps > 100) return 250;
  return 100;
}

function evaluateReadiness(download: number, upload: number, ping: number, jitter: number) {
  const streaming =
    download >= 25
      ? { label: 'Ultra 4K Ready', tone: 'emerald' as const, detail: 'Smooth 4K HDR streaming on multiple devices' }
      : download >= 8
      ? { label: 'HD Ready', tone: 'blue' as const, detail: 'Reliable 1080p video playback' }
      : { label: 'SD / Limited', tone: 'amber' as const, detail: 'May buffer on high-resolution streams' };

  const gaming =
    ping > 0 && ping <= 45 && jitter <= 15
      ? { label: 'Excellent', tone: 'emerald' as const, detail: `${Math.round(ping)} ms ping · Minimal lag` }
      : ping > 0 && ping <= 100 && jitter <= 35
      ? { label: 'Playable', tone: 'blue' as const, detail: `${Math.round(ping)} ms ping · Good for casual play` }
      : { label: 'High Latency', tone: 'amber' as const, detail: `${Math.round(ping)} ms ping · Noticeable delay` };

  const videoCalls =
    download >= 10 && upload >= 3 && ping <= 110
      ? { label: 'Crystal Clear', tone: 'emerald' as const, detail: 'Stable HD Meet, Zoom & screen sharing' }
      : download >= 3 && upload >= 0.8
      ? { label: 'Standard', tone: 'blue' as const, detail: 'Good for 1-on-1 calls' }
      : { label: 'Constrained', tone: 'amber' as const, detail: 'Turn off HD video if choppy' };

  const cloudSync =
    upload >= 25
      ? { label: 'Very Fast', tone: 'emerald' as const, detail: 'Large backups & media upload quickly' }
      : upload >= 5
      ? { label: 'Steady', tone: 'blue' as const, detail: 'Good for docs, photos & git pushes' }
      : { label: 'Moderate Upload', tone: 'amber' as const, detail: 'Asymmetric upload typical on broadband' };

  return { streaming, gaming, videoCalls, cloudSync };
}

function getSpeedGrade(download: number, upload: number, ping: number) {
  if (download >= 100 && upload >= 15 && ping <= 60) {
    return { title: 'Blazing Fast', badge: 'Excellent WiFi', color: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' };
  }
  if (download >= 25 && upload >= 3 && ping <= 110) {
    return { title: 'Fast & Stable', badge: 'Great Connection', color: 'text-blue-400 border-blue-500/30 bg-blue-500/10' };
  }
  if (download >= 10 && upload >= 0.8) {
    return { title: 'Solid Everyday WiFi', badge: 'Good Connection', color: 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10' };
  }
  return { title: 'Needs Attention', badge: 'Weak or Congested', color: 'text-amber-400 border-amber-500/30 bg-amber-500/10' };
}

export default function WifiSpeedTestPage() {
  const { isGirly, theme } = useTheme();

  const [phase, setPhase] = useState<TestPhase>('idle');
  const [liveMbps, setLiveMbps] = useState<number>(0);
  const [phaseProgress, setPhaseProgress] = useState<number>(0);

  const [pingMs, setPingMs] = useState<number>(0);
  const [minPingMs, setMinPingMs] = useState<number>(0);
  const [jitterMs, setJitterMs] = useState<number>(0);
  const [downloadMbps, setDownloadMbps] = useState<number>(0);
  const [uploadMbps, setUploadMbps] = useState<number>(0);
  const [serverRoute, setServerRoute] = useState<ServerRoute>('auto');
  const [serverMeta, setServerMeta] = useState<ServerMeta>({ provider: 'Cloudflare Global Edge' });

  const [downloadCurve, setDownloadCurve] = useState<number[]>([]);
  const [uploadCurve, setUploadCurve] = useState<number[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [history, setHistory] = useState<SpeedHistoryEntry[]>([]);
  const [networkInfo, setNetworkInfo] = useState<NetworkSnapshot>({ online: true });

  const abortRef = useRef<AbortController | null>(null);
  const activeXhrsRef = useRef<Set<XMLHttpRequest>>(new Set());
  const isRunningRef = useRef<boolean>(false);

  // Load saved history & browser network info
  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setHistory(parsed);
        }
      }
    } catch {
      // Ignore malformed storage
    }

    const updateNetwork = () => {
      const nav = navigator as any;
      const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
      setNetworkInfo({
        online: typeof navigator !== 'undefined' ? navigator.onLine : true,
        effectiveType: conn?.effectiveType,
        type: conn?.type,
        downlink: typeof conn?.downlink === 'number' ? conn.downlink : undefined,
        rtt: typeof conn?.rtt === 'number' ? conn.rtt : undefined,
        saveData: Boolean(conn?.saveData),
      });
    };

    updateNetwork();
    window.addEventListener('online', updateNetwork);
    window.addEventListener('offline', updateNetwork);

    const nav = navigator as any;
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
    conn?.addEventListener?.('change', updateNetwork);

    return () => {
      window.removeEventListener('online', updateNetwork);
      window.removeEventListener('offline', updateNetwork);
      conn?.removeEventListener?.('change', updateNetwork);
    };
  }, []);

  // Abort active requests if user navigates away
  useEffect(() => {
    return () => {
      isRunningRef.current = false;
      abortRef.current?.abort();
      activeXhrsRef.current.forEach((xhr) => {
        try {
          xhr.abort();
        } catch {}
      });
      activeXhrsRef.current.clear();
    };
  }, []);

  const stopTest = useCallback(() => {
    isRunningRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    activeXhrsRef.current.forEach((xhr) => {
      try {
        xhr.abort();
      } catch {}
    });
    activeXhrsRef.current.clear();
    setPhase('idle');
    setLiveMbps(0);
    setPhaseProgress(0);
  }, []);

  const saveHistoryEntry = useCallback((entry: SpeedHistoryEntry) => {
    setHistory((prev) => {
      const next = [entry, ...prev].slice(0, 15);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const clearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {}
  };

  // Race or select optimal edge endpoint (Cloudflare Anycast vs Evolve Edge)
  const detectEndpoint = async (signal: AbortSignal): Promise<{ useCloudflare: boolean; meta: ServerMeta }> => {
    const probeCloudflare = async (): Promise<{ useCloudflare: boolean; meta: ServerMeta; elapsed: number }> => {
      const t0 = performance.now();
      const res = await fetch(`${CF_DOWN_URL}?bytes=262144&t=${Date.now()}`, {
        cache: 'no-store',
        signal,
      });
      if (!res.ok) throw new Error('Cloudflare probe failed');
      const colo = res.headers.get('cf-meta-colo') || undefined;
      const city = res.headers.get('cf-meta-city') || undefined;
      const country = res.headers.get('cf-meta-country') || undefined;
      await res.arrayBuffer();
      return {
        useCloudflare: true,
        elapsed: performance.now() - t0,
        meta: {
          provider: 'Cloudflare Global Edge',
          colo,
          city,
          country,
        },
      };
    };

    const probeEvolve = async (): Promise<{ useCloudflare: boolean; meta: ServerMeta; elapsed: number }> => {
      const t0 = performance.now();
      const res = await fetch(`/api/speed?mode=download&size=262144&t=${Date.now()}`, {
        cache: 'no-store',
        signal,
      });
      if (!res.ok) throw new Error('Evolve probe failed');
      await res.arrayBuffer();
      return {
        useCloudflare: false,
        elapsed: performance.now() - t0,
        meta: {
          provider: 'Evolve Edge Server',
        },
      };
    };

    if (serverRoute === 'evolve') {
      try {
        const ev = await probeEvolve();
        return { useCloudflare: ev.useCloudflare, meta: ev.meta };
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
        return { useCloudflare: true, meta: { provider: 'Cloudflare Global Edge' } };
      }
    }

    if (serverRoute === 'cloudflare') {
      try {
        const cf = await probeCloudflare();
        return { useCloudflare: cf.useCloudflare, meta: cf.meta };
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
        return { useCloudflare: false, meta: { provider: 'Evolve Edge Server' } };
      }
    }

    // Auto mode: race both probes so whichever route is least throttled by the ISP wins immediately
    try {
      const raceController = new AbortController();
      const onParentAbort = () => raceController.abort();
      signal.addEventListener('abort', onParentAbort, { once: true });

      const winner = await Promise.any([
        fetch(`${CF_DOWN_URL}?bytes=262144&t=${Date.now()}`, { cache: 'no-store', signal: raceController.signal }).then(async (res) => {
          if (!res.ok) throw new Error('CF HTTP error');
          const colo = res.headers.get('cf-meta-colo') || undefined;
          const city = res.headers.get('cf-meta-city') || undefined;
          const country = res.headers.get('cf-meta-country') || undefined;
          await res.arrayBuffer();
          return {
            useCloudflare: true,
            meta: { provider: 'Cloudflare Global Edge' as const, colo, city, country },
          };
        }),
        fetch(`/api/speed?mode=download&size=262144&t=${Date.now()}`, { cache: 'no-store', signal: raceController.signal }).then(async (res) => {
          if (!res.ok) throw new Error('Evolve HTTP error');
          await res.arrayBuffer();
          return {
            useCloudflare: false,
            meta: { provider: 'Evolve Edge Server' as const },
          };
        }),
      ]);

      raceController.abort();
      signal.removeEventListener('abort', onParentAbort);
      return winner;
    } catch (err: any) {
      if (signal.aborted || err?.name === 'AbortError') throw new DOMException('Aborted', 'AbortError');
    }

    return {
      useCloudflare: false,
      meta: { provider: 'Evolve Edge Server' },
    };
  };

  // Phase 1: Ping & Jitter
  const measurePing = async (
    signal: AbortSignal,
    useCloudflare: boolean
  ): Promise<{ avg: number; min: number; jitter: number }> => {
    const pingUrl = (idx: number) =>
      useCloudflare
        ? `${CF_DOWN_URL}?bytes=0&i=${idx}&t=${Date.now()}`
        : `/api/speed?mode=ping&i=${idx}&t=${Date.now()}`;

    // Two warmup round trips to reuse active HTTP/2 / HTTP/3 keep-alive socket
    await fetch(pingUrl(-1), { cache: 'no-store', signal });
    await fetch(pingUrl(-2), { cache: 'no-store', signal });

    const rtts: number[] = [];
    const rounds = 10;

    for (let i = 0; i < rounds; i++) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const start = performance.now();
      const res = await fetch(pingUrl(i), { cache: 'no-store', signal });
      await res.arrayBuffer();

      // Use Resource Timing when available to subtract browser queueing delay
      let measuredRtt = performance.now() - start;
      try {
        const entries = performance.getEntriesByName(res.url) as PerformanceResourceTiming[];
        const latest = entries[entries.length - 1];
        if (latest && latest.responseEnd > latest.requestStart && latest.requestStart > 0) {
          const networkOnly = latest.responseEnd - latest.requestStart;
          if (networkOnly > 0 && networkOnly < measuredRtt) {
            measuredRtt = networkOnly;
          }
        }
      } catch {}

      rtts.push(measuredRtt);
      setPhaseProgress(Math.round(((i + 1) / rounds) * 100));
    }

    const sorted = [...rtts].sort((a, b) => a - b);
    const min = sorted[0];
    // Average lower 70% to eliminate transient background OS scheduling spikes (Speedtest style)
    const trimmedCount = Math.max(1, Math.ceil(sorted.length * 0.7));
    const trimmedAvg =
      sorted.slice(0, trimmedCount).reduce((a, b) => a + b, 0) / trimmedCount;

    // Filter extreme transient spikes out of jitter so one TCP stall doesn't skew jitter to thousands of ms
    const diffs: number[] = [];
    for (let i = 1; i < rtts.length; i++) {
      diffs.push(Math.abs(rtts[i] - rtts[i - 1]));
    }
    diffs.sort((a, b) => a - b);
    const trimmedDiffCount = Math.max(1, Math.floor(diffs.length * 0.75));
    const jitter =
      diffs.length > 0
        ? diffs.slice(0, trimmedDiffCount).reduce((a, b) => a + b, 0) / trimmedDiffCount
        : 0;

    return {
      avg: Math.round(trimmedAvg * 10) / 10,
      min: Math.round(min * 10) / 10,
      jitter: Math.round(jitter * 10) / 10,
    };
  };

  // Phase 2: High-Concurrency Multi-Stream Download (eliminates BDP stalls on high RTT links)
  const measureDownload = async (signal: AbortSignal, useCloudflare: boolean): Promise<number> => {
    // Large continuous payloads so connections never stall waiting for new GET round-trips
    const chunkBytes = useCloudflare ? 25 * 1024 * 1024 : 8 * 1024 * 1024;
    const concurrency = 6;

    const testAbort = new AbortController();
    const onParentAbort = () => testAbort.abort();
    signal.addEventListener('abort', onParentAbort, { once: true });

    const startTime = performance.now();
    const samples: { t: number; bytes: number }[] = [];
    const steadyRates: number[] = [];
    let totalBytes = 0;
    let steadyStartTime: number | null = null;
    let steadyBaseBytes = 0;

    const curvePoints: number[] = [];

    const sampler = setInterval(() => {
      const now = performance.now();
      const elapsed = now - startTime;
      setPhaseProgress(Math.min(100, Math.round((elapsed / DOWNLOAD_DURATION_MS) * 100)));

      if (elapsed >= RAMP_UP_TRIM_MS && steadyStartTime === null) {
        steadyStartTime = now;
        steadyBaseBytes = totalBytes;
      }

      // Compute rolling 1200ms sliding window Mbps for smooth live needle
      const windowCutoff = now - 1200;
      let recentStartBytes = 0;
      let recentStartTime = startTime;
      for (let i = samples.length - 1; i >= 0; i--) {
        if (samples[i].t <= windowCutoff) {
          recentStartBytes = samples[i].bytes;
          recentStartTime = samples[i].t;
          break;
        }
      }

      const dtSec = Math.max(0.2, (now - recentStartTime) / 1000);
      const instantMbps = ((totalBytes - recentStartBytes) * 8) / (dtSec * 1_000_000);
      const safeMbps = Number.isFinite(instantMbps) && instantMbps >= 0 ? instantMbps : 0;

      if (elapsed >= RAMP_UP_TRIM_MS && safeMbps > 0) {
        steadyRates.push(safeMbps);
      }

      setLiveMbps(safeMbps);
      setDownloadMbps(safeMbps);
      curvePoints.push(safeMbps);
      setDownloadCurve([...curvePoints]);
    }, 100);

    const stopTimer = setTimeout(() => {
      testAbort.abort();
    }, DOWNLOAD_DURATION_MS);

    const worker = async (workerId: number) => {
      let iter = 0;
      // Slight stagger on first launch prevents a huge simultaneous TLS spike while opening 6 sockets cleanly
      if (workerId > 0) {
        await new Promise((r) => setTimeout(r, workerId * 45));
      }
      while (!testAbort.signal.aborted && performance.now() - startTime < DOWNLOAD_DURATION_MS) {
        try {
          const url = useCloudflare
            ? `${CF_DOWN_URL}?bytes=${chunkBytes}&w=${workerId}&i=${iter++}&t=${Date.now()}`
            : `/api/speed?mode=download&size=${chunkBytes}&w=${workerId}&i=${iter++}&t=${Date.now()}`;
          const res = await fetch(url, { cache: 'no-store', signal: testAbort.signal });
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
          if (err?.name === 'AbortError') break;
          // Retry briefly if one socket hits a hiccup unless parent cancelled
          if (testAbort.signal.aborted) break;
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: concurrency }, (_, idx) => worker(idx)));
    } finally {
      clearTimeout(stopTimer);
      clearInterval(sampler);
      signal.removeEventListener('abort', onParentAbort);
    }

    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const endTime = performance.now();
    // Calculate steady-state average after TCP slow-start ramp-up
    const useSteady =
      steadyStartTime !== null && endTime - steadyStartTime > 1500 && totalBytes > steadyBaseBytes;
    const effectiveMs = useSteady ? endTime - steadyStartTime! : Math.max(200, endTime - startTime);
    const effectiveBytes = useSteady ? totalBytes - steadyBaseBytes : totalBytes;
    const steadyAvgMbps = (effectiveBytes * 8) / ((effectiveMs / 1000) * 1_000_000);

    // Speedtest trims the slowest samples and blends steady-state throughput with top sustained speed
    let finalMbps = steadyAvgMbps;
    if (steadyRates.length >= 10) {
      const sortedRates = [...steadyRates].sort((a, b) => a - b);
      const topHalf = sortedRates.slice(Math.floor(sortedRates.length * 0.45));
      const topMean = topHalf.reduce((a, b) => a + b, 0) / topHalf.length;
      finalMbps = Math.max(steadyAvgMbps, topMean);
    }

    return Math.round(finalMbps * 100) / 100;
  };

  // Phase 3: Multi-Stream Concurrent Upload (adaptive chunk size prevents bufferbloat on slow uplinks)
  const measureUpload = async (
    signal: AbortSignal,
    useCloudflare: boolean,
    refDownloadMbps: number
  ): Promise<number> => {
    let activeUseCloudflare = useCloudflare;

    // Warmup 64KB upload so socket/TLS is ready and verify upload route succeeds
    const warmupPayload = new Blob([createIncompressibleBuffer(65536).buffer as ArrayBuffer], {
      type: 'text/plain',
    });
    const warmupUrl = activeUseCloudflare
      ? `${CF_UP_URL}?w=warmup&t=${Date.now()}`
      : `/api/speed?mode=upload&w=warmup&t=${Date.now()}`;

    try {
      const wRes = await fetch(warmupUrl, {
        method: 'POST',
        body: warmupPayload,
        cache: 'no-store',
        signal,
      });
      if (!wRes.ok && activeUseCloudflare) {
        activeUseCloudflare = false;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (activeUseCloudflare) {
        activeUseCloudflare = false;
      }
    }

    // Adaptive chunk sizes: keep upload requests completing well within 8s even on 0.5-1 Mbps lines
    const chunkBytes =
      refDownloadMbps >= 50
        ? activeUseCloudflare
          ? 3 * 1024 * 1024
          : 1536 * 1024
        : refDownloadMbps >= 15
        ? 512 * 1024
        : 192 * 1024;
    const concurrency = refDownloadMbps >= 50 ? 4 : refDownloadMbps >= 15 ? 3 : 2;

    const payloadBytes = createIncompressibleBuffer(chunkBytes);
    // text/plain avoids CORS preflight latency while sending raw uncompressible payload
    const payloadBlob = new Blob([payloadBytes.buffer as ArrayBuffer], { type: 'text/plain' });

    let stopped = false;
    const onParentAbort = () => {
      stopped = true;
      activeXhrsRef.current.forEach((xhr) => {
        try {
          xhr.abort();
        } catch {}
      });
    };
    signal.addEventListener('abort', onParentAbort, { once: true });

    const startTime = performance.now();
    const samples: { t: number; bytes: number }[] = [];
    const steadyRates: number[] = [];
    let totalUploadedBytes = 0;
    let steadyStartTime: number | null = null;
    let steadyBaseBytes = 0;

    const curvePoints: number[] = [];

    const sampler = setInterval(() => {
      const now = performance.now();
      const elapsed = now - startTime;
      setPhaseProgress(Math.min(100, Math.round((elapsed / UPLOAD_DURATION_MS) * 100)));

      if (elapsed >= RAMP_UP_TRIM_MS && steadyStartTime === null) {
        steadyStartTime = now;
        steadyBaseBytes = totalUploadedBytes;
      }

      const windowCutoff = now - 1200;
      let recentStartBytes = 0;
      let recentStartTime = startTime;
      for (let i = samples.length - 1; i >= 0; i--) {
        if (samples[i].t <= windowCutoff) {
          recentStartBytes = samples[i].bytes;
          recentStartTime = samples[i].t;
          break;
        }
      }

      const dtSec = Math.max(0.2, (now - recentStartTime) / 1000);
      const instantMbps = ((totalUploadedBytes - recentStartBytes) * 8) / (dtSec * 1_000_000);
      const safeMbps = Number.isFinite(instantMbps) && instantMbps >= 0 ? instantMbps : 0;

      if (elapsed >= RAMP_UP_TRIM_MS && safeMbps > 0) {
        steadyRates.push(safeMbps);
      }

      setLiveMbps(safeMbps);
      setUploadMbps(safeMbps);
      curvePoints.push(safeMbps);
      setUploadCurve([...curvePoints]);
    }, 100);

    const stopTimer = setTimeout(() => {
      stopped = true;
      activeXhrsRef.current.forEach((xhr) => {
        try {
          xhr.abort();
        } catch {}
      });
    }, UPLOAD_DURATION_MS);

    const sendSingleUpload = (workerId: number, iter: number) =>
      new Promise<void>((resolve) => {
        if (stopped || signal.aborted) {
          resolve();
          return;
        }
        const xhr = new XMLHttpRequest();
        activeXhrsRef.current.add(xhr);
        let lastLoaded = 0;

        xhr.upload.onprogress = (ev) => {
          if (stopped) return;
          const delta = Math.max(0, ev.loaded - lastLoaded);
          lastLoaded = ev.loaded;
          if (delta > 0) {
            totalUploadedBytes += delta;
            samples.push({ t: performance.now(), bytes: totalUploadedBytes });
          }
        };

        xhr.onload = () => {
          activeXhrsRef.current.delete(xhr);
          if (lastLoaded < chunkBytes && xhr.status >= 200 && xhr.status < 300) {
            totalUploadedBytes += chunkBytes - lastLoaded;
            samples.push({ t: performance.now(), bytes: totalUploadedBytes });
          }
          resolve();
        };

        xhr.onerror = () => {
          activeXhrsRef.current.delete(xhr);
          resolve();
        };

        xhr.onabort = () => {
          activeXhrsRef.current.delete(xhr);
          resolve();
        };

        const targetUrl = activeUseCloudflare
          ? `${CF_UP_URL}?w=${workerId}&i=${iter}&t=${Date.now()}`
          : `/api/speed?mode=upload&w=${workerId}&i=${iter}&t=${Date.now()}`;

        xhr.open('POST', targetUrl, true);
        xhr.send(payloadBlob);
      });

    const worker = async (workerId: number) => {
      let iter = 0;
      if (workerId > 0) {
        await new Promise((r) => setTimeout(r, workerId * 50));
      }
      while (!stopped && !signal.aborted && performance.now() - startTime < UPLOAD_DURATION_MS) {
        await sendSingleUpload(workerId, iter++);
      }
    };

    try {
      await Promise.all(Array.from({ length: concurrency }, (_, idx) => worker(idx)));
    } finally {
      clearTimeout(stopTimer);
      clearInterval(sampler);
      signal.removeEventListener('abort', onParentAbort);
    }

    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const endTime = performance.now();
    const useSteady =
      steadyStartTime !== null && endTime - steadyStartTime > 1200 && totalUploadedBytes > steadyBaseBytes;
    const effectiveMs = useSteady ? endTime - steadyStartTime! : Math.max(200, endTime - startTime);
    const effectiveBytes = useSteady ? totalUploadedBytes - steadyBaseBytes : totalUploadedBytes;
    const steadyAvgMbps = (effectiveBytes * 8) / ((effectiveMs / 1000) * 1_000_000);

    let finalMbps = steadyAvgMbps;
    if (steadyRates.length >= 10) {
      const sortedRates = [...steadyRates].sort((a, b) => a - b);
      const topHalf = sortedRates.slice(Math.floor(sortedRates.length * 0.45));
      const topMean = topHalf.reduce((a, b) => a + b, 0) / topHalf.length;
      // Guard against initial socket buffer burst inflating slow lines
      finalMbps = steadyAvgMbps > 0 ? Math.min(topMean, steadyAvgMbps * 1.35) : topMean;
    }

    return Math.round(finalMbps * 100) / 100;
  };

  const startSpeedTest = async () => {
    if (isRunningRef.current) return;
    isRunningRef.current = true;

    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg(null);
    setLiveMbps(0);
    setPhaseProgress(0);
    setPingMs(0);
    setMinPingMs(0);
    setJitterMs(0);
    setDownloadMbps(0);
    setUploadMbps(0);
    setDownloadCurve([]);
    setUploadCurve([]);

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error('You appear to be offline. Please check your WiFi connection and try again.');
      }

      // 0. Select optimal edge CDN node
      setPhase('ping');
      const { useCloudflare, meta } = await detectEndpoint(controller.signal);
      setServerMeta(meta);

      // 1. Ping & Jitter
      const pingResult = await measurePing(controller.signal, useCloudflare);
      setPingMs(pingResult.avg);
      setMinPingMs(pingResult.min);
      setJitterMs(pingResult.jitter);

      // 2. Download
      setPhase('download');
      setPhaseProgress(0);
      const dlSpeed = await measureDownload(controller.signal, useCloudflare);
      setDownloadMbps(dlSpeed);
      setLiveMbps(dlSpeed);

      // Brief cooldown so receive buffers drain cleanly
      await new Promise((r) => setTimeout(r, 400));
      if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');

      // 3. Upload
      setPhase('upload');
      setPhaseProgress(0);
      const ulSpeed = await measureUpload(controller.signal, useCloudflare, dlSpeed);
      setUploadMbps(ulSpeed);
      setLiveMbps(dlSpeed);

      setPhase('complete');
      setPhaseProgress(100);

      const serverLabel = meta.colo ? `Edge (${meta.colo})` : 'Edge Server';

      saveHistoryEntry({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        pingMs: pingResult.avg,
        minPingMs: pingResult.min,
        jitterMs: pingResult.jitter,
        downloadMbps: dlSpeed,
        uploadMbps: ulSpeed,
        serverLabel,
        connectionType: networkInfo.effectiveType?.toUpperCase() || networkInfo.type || 'WiFi / Broadband',
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setPhase('idle');
      } else {
        console.error('Speed test failed:', err);
        setPhase('error');
        setErrorMsg(err?.message || 'Unable to reach speed test server. Please verify your connection.');
      }
    } finally {
      isRunningRef.current = false;
      abortRef.current = null;
    }
  };

  const handleCopyReport = async () => {
    const summary = [
      `Evolve WiFi Speed Test (${new Date().toLocaleString()})`,
      `Server: ${serverMeta.provider}${serverMeta.colo ? ` [${serverMeta.colo}]` : ''}`,
      `Download: ${formatMbps(downloadMbps)} Mbps`,
      `Upload: ${formatMbps(uploadMbps)} Mbps`,
      `Ping: ${pingMs} ms (Min: ${minPingMs} ms)`,
      `Jitter: ${jitterMs} ms`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const isRunning = phase === 'ping' || phase === 'download' || phase === 'upload';

  // Gauge Geometry
  const peakSeen = Math.max(liveMbps, downloadMbps, uploadMbps);
  const gaugeMax = useMemo(() => getGaugeMax(peakSeen), [peakSeen]);
  const gaugeValue =
    phase === 'complete'
      ? downloadMbps
      : phase === 'ping'
      ? 0
      : liveMbps;

  const radius = 115;
  const arcLength = Math.PI * radius;
  const ratio = Math.max(0, Math.min(1, gaugeValue / gaugeMax));
  const strokeDashoffset = arcLength * (1 - ratio);
  const needleAngleDeg = -90 + ratio * 180;

  const readiness = useMemo(
    () => evaluateReadiness(downloadMbps, uploadMbps, pingMs, jitterMs),
    [downloadMbps, uploadMbps, pingMs, jitterMs]
  );

  const speedGrade = useMemo(
    () => getSpeedGrade(downloadMbps, uploadMbps, pingMs),
    [downloadMbps, uploadMbps, pingMs]
  );

  const accentGradient =
    theme === 'forest-gravity'
      ? 'from-emerald-500 via-teal-400 to-lime-400'
      : theme === 'violet-dream'
      ? 'from-purple-500 via-fuchsia-400 to-pink-400'
      : theme === 'rose-aura'
      ? 'from-rose-500 via-pink-400 to-amber-300'
      : 'from-blue-500 via-cyan-400 to-indigo-400';

  const buildSparklinePath = (points: number[], width: number, height: number, maxVal: number) => {
    if (points.length < 2) return '';
    const safeMax = Math.max(10, maxVal);
    return points
      .map((pt, idx) => {
        const x = (idx / Math.max(1, points.length - 1)) * width;
        const y = height - Math.max(0.04, Math.min(0.96, pt / safeMax)) * height;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const chartMax = Math.max(20, ...downloadCurve, ...uploadCurve, downloadMbps, uploadMbps);

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br ${accentGradient} text-white shadow-lg shadow-blue-500/20`}
          >
            <Wifi size={22} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white flex items-center gap-2">
              WiFi Speed Tester
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                  networkInfo.online
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-400'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    networkInfo.online ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                  }`}
                />
                {networkInfo.online ? 'Online' : 'Offline'}
              </span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-400">
              Multi-stream high-accuracy bandwidth test via global edge servers
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Route Selector Pills */}
          <div className="inline-flex items-center rounded-xl border border-slate-800 bg-slate-900/90 p-1 text-[11px] font-semibold">
            {(
              [
                { id: 'auto', label: 'Auto Best' },
                { id: 'cloudflare', label: 'Cloudflare' },
                { id: 'evolve', label: 'Evolve Edge' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isRunning}
                onClick={() => setServerRoute(opt.id)}
                className={`rounded-lg px-2.5 py-1 transition disabled:opacity-50 ${
                  serverRoute === opt.id
                    ? 'bg-slate-700 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {phase === 'complete' && (
            <button
              type="button"
              onClick={handleCopyReport}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition active:scale-95"
            >
              {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
              <span>{copied ? 'Copied!' : 'Copy Result'}</span>
            </button>
          )}
          {isRunning ? (
            <button
              type="button"
              onClick={stopTest}
              className="flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-lg shadow-rose-500/20 transition active:scale-95"
            >
              <Square size={15} fill="currentColor" />
              <span>Stop Test</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={startSpeedTest}
              className={`flex items-center gap-2 rounded-xl bg-gradient-to-r ${accentGradient} px-5 py-2.5 text-xs sm:text-sm font-bold text-slate-950 shadow-lg shadow-blue-500/20 hover:brightness-110 transition active:scale-95`}
            >
              {phase === 'complete' ? <RotateCcw size={16} /> : <Play size={16} fill="currentColor" />}
              <span>{phase === 'complete' ? 'Test Again' : 'Start Speed Test'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Error Banner */}
      {errorMsg && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-rose-300">Speed Test Interrupted</p>
            <p className="text-xs text-rose-200/80 mt-0.5">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Speedometer Gauge & Primary Controls */}
        <div className="lg:col-span-7 rounded-3xl border border-slate-800 bg-slate-900/75 p-5 sm:p-7 flex flex-col justify-between relative overflow-hidden shadow-xl">
          <div
            className={`pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-56 w-80 rounded-full blur-3xl opacity-20 bg-gradient-to-r ${accentGradient}`}
          />

          {/* Phase Pills & Server Node */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-950/80 px-3 py-1.5 text-xs font-medium text-slate-300">
              <Radio
                size={14}
                className={
                  isRunning
                    ? 'text-cyan-400 animate-pulse'
                    : phase === 'complete'
                    ? 'text-emerald-400'
                    : 'text-slate-500'
                }
              />
              <span>
                {phase === 'idle' && 'Ready to Measure'}
                {phase === 'ping' && 'Step 1/3: Measuring Ping & Jitter...'}
                {phase === 'download' && 'Step 2/3: Testing Download (6 Streams)...'}
                {phase === 'upload' && 'Step 3/3: Testing Upload (4 Streams)...'}
                {phase === 'complete' && 'Test Complete'}
                {phase === 'error' && 'Test Failed'}
              </span>
            </div>

            {phase === 'complete' ? (
              <span className={`rounded-full border px-3 py-1 text-xs font-bold ${speedGrade.color}`}>
                {speedGrade.badge}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-950/60 px-3 py-1 text-[11px] text-slate-400">
                <Server size={12} className="text-cyan-400" />
                {serverMeta.colo
                  ? `${serverMeta.provider} (${serverMeta.colo})`
                  : serverMeta.provider}
              </span>
            )}
          </div>

          {/* Semicircular SVG Speedometer */}
          <div className="relative z-10 my-6 flex flex-col items-center justify-center">
            <svg
              viewBox="0 0 280 165"
              className="w-full max-w-[340px] overflow-visible select-none"
              aria-label="Speedometer gauge"
            >
              <defs>
                <linearGradient id="speedGaugeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={phase === 'upload' ? '#a855f7' : '#3b82f6'} />
                  <stop offset="55%" stopColor={phase === 'upload' ? '#ec4899' : '#06b6d4'} />
                  <stop offset="100%" stopColor={phase === 'upload' ? '#f43f5e' : '#10b981'} />
                </linearGradient>
              </defs>

              <path
                d="M 25 140 A 115 115 0 0 1 255 140"
                fill="none"
                stroke="rgba(51, 65, 85, 0.45)"
                strokeWidth="18"
                strokeLinecap="round"
              />

              <path
                d="M 25 140 A 115 115 0 0 1 255 140"
                fill="none"
                stroke="url(#speedGaugeGrad)"
                strokeWidth="18"
                strokeLinecap="round"
                strokeDasharray={arcLength}
                strokeDashoffset={strokeDashoffset}
                style={{ transition: 'stroke-dashoffset 140ms ease-out' }}
              />

              {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
                const ang = Math.PI - pct * Math.PI;
                const tx = 140 + Math.cos(ang) * 140;
                const ty = 140 - Math.sin(ang) * 140;
                return (
                  <text
                    key={pct}
                    x={tx}
                    y={ty}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    className="fill-slate-500 text-[10px] font-mono"
                  >
                    {Math.round(pct * gaugeMax)}
                  </text>
                );
              })}

              <g
                transform={`translate(140, 140) rotate(${needleAngleDeg})`}
                style={{ transition: 'transform 140ms ease-out' }}
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="-92"
                  stroke={phase === 'upload' ? '#f472b6' : '#38bdf8'}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <circle cx="0" cy="0" r="8" fill="#0f172a" stroke="#e2e8f0" strokeWidth="3" />
              </g>
            </svg>

            <div className="-mt-2 text-center">
              <div className="flex items-baseline justify-center gap-1.5">
                <span className="text-5xl sm:text-6xl font-black tracking-tight text-white font-mono tabular-nums">
                  {formatMbps(gaugeValue)}
                </span>
                <span className="text-sm sm:text-base font-bold text-slate-400">Mbps</span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {phase === 'upload'
                  ? 'Live Upload Throughput'
                  : phase === 'download'
                  ? 'Live Download Throughput'
                  : phase === 'complete'
                  ? 'Sustained Download Speed'
                  : phase === 'ping'
                  ? 'Checking Latency...'
                  : 'Click Start Speed Test to begin'}
              </p>
            </div>

            <div className="w-full max-w-sm mt-4">
              <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-150 ${
                    phase === 'upload'
                      ? 'bg-gradient-to-r from-purple-500 to-pink-500'
                      : 'bg-gradient-to-r from-blue-500 via-cyan-400 to-emerald-400'
                  }`}
                  style={{ width: `${isRunning ? phaseProgress : phase === 'complete' ? 100 : 0}%` }}
                />
              </div>
            </div>
          </div>

          {/* 4 Metric Cards Row */}
          <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Ping</span>
                <Zap size={14} className="text-amber-400" />
              </div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-white">
                {pingMs > 0 ? pingMs.toFixed(0) : '--'}
                <span className="ml-1 text-xs font-normal text-slate-400">ms</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {minPingMs > 0 ? `Min ${minPingMs.toFixed(0)} ms` : 'Unloaded RTT'}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Jitter</span>
                <Activity size={14} className="text-indigo-400" />
              </div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-white">
                {phase === 'idle' || (phase === 'ping' && jitterMs === 0) ? '--' : jitterMs.toFixed(1)}
                <span className="ml-1 text-xs font-normal text-slate-400">ms</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">Ping stability</p>
            </div>

            <div
              className={`rounded-2xl border p-3.5 transition ${
                phase === 'download'
                  ? 'border-cyan-500/60 bg-cyan-500/10'
                  : 'border-slate-800 bg-slate-950/70'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Download</span>
                <ArrowDown size={14} className="text-cyan-400" />
              </div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-cyan-300">
                {downloadMbps > 0 ? formatMbps(downloadMbps) : '--'}
                <span className="ml-1 text-xs font-normal text-slate-400">Mbps</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">Sustained speed</p>
            </div>

            <div
              className={`rounded-2xl border p-3.5 transition ${
                phase === 'upload'
                  ? 'border-purple-500/60 bg-purple-500/10'
                  : 'border-slate-800 bg-slate-950/70'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Upload</span>
                <ArrowUp size={14} className="text-purple-400" />
              </div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-purple-300">
                {uploadMbps > 0 ? formatMbps(uploadMbps) : '--'}
                <span className="ml-1 text-xs font-normal text-slate-400">Mbps</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">Upstream rate</p>
            </div>
          </div>
        </div>

        {/* Right: Real-time Sparkline + Connection Readiness + Browser Network Info */}
        <div className="lg:col-span-5 space-y-6">
          {/* Live Speed Curve Card */}
          <div className="rounded-3xl border border-slate-800 bg-slate-900/75 p-5 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Gauge size={16} className="text-cyan-400" />
                <h2 className="text-sm font-bold text-white">Live Throughput Stability</h2>
              </div>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="flex items-center gap-1 text-cyan-300">
                  <span className="h-2 w-2 rounded-full bg-cyan-400" />
                  Download
                </span>
                <span className="flex items-center gap-1 text-purple-300">
                  <span className="h-2 w-2 rounded-full bg-purple-400" />
                  Upload
                </span>
              </div>
            </div>

            <div className="h-28 w-full rounded-2xl border border-slate-800/80 bg-slate-950/70 p-2 flex items-center justify-center">
              {downloadCurve.length < 2 && uploadCurve.length < 2 ? (
                <p className="text-xs text-slate-500">
                  Real-time download & upload waveforms appear during a test
                </p>
              ) : (
                <svg viewBox="0 0 300 90" className="w-full h-full overflow-visible">
                  {[22, 45, 68].map((y) => (
                    <line
                      key={y}
                      x1="0"
                      y1={y}
                      x2="300"
                      y2={y}
                      stroke="rgba(51, 65, 85, 0.4)"
                      strokeDasharray="3 3"
                    />
                  ))}
                  {downloadCurve.length >= 2 && (
                    <path
                      d={buildSparklinePath(downloadCurve, 300, 88, chartMax)}
                      fill="none"
                      stroke="#22d3ee"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {uploadCurve.length >= 2 && (
                    <path
                      d={buildSparklinePath(uploadCurve, 300, 88, chartMax)}
                      fill="none"
                      stroke="#c084fc"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </svg>
              )}
            </div>
          </div>

          {/* Connection Readiness Matrix */}
          <div className="rounded-3xl border border-slate-800 bg-slate-900/75 p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Connection Readiness</h2>
              {phase === 'complete' && (
                <span className="text-xs font-semibold text-slate-400">{speedGrade.title}</span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                { title: 'Streaming', icon: Tv, state: readiness.streaming },
                { title: 'Gaming', icon: Gamepad2, state: readiness.gaming },
                { title: 'Video Calls', icon: Video, state: readiness.videoCalls },
                { title: 'Cloud Uploads', icon: CloudUpload, state: readiness.cloudSync },
              ].map((item) => {
                const Icon = item.icon;
                const badgeCls =
                  phase === 'idle' && downloadMbps === 0
                    ? 'text-slate-400 bg-slate-800/70 border-slate-700'
                    : item.state.tone === 'emerald'
                    ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30'
                    : item.state.tone === 'blue'
                    ? 'text-blue-300 bg-blue-500/15 border-blue-500/30'
                    : 'text-amber-300 bg-amber-500/15 border-amber-500/30';

                return (
                  <div
                    key={item.title}
                    className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                        <Icon size={14} className="text-slate-400" />
                        {item.title}
                      </span>
                      <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${badgeCls}`}>
                        {phase === 'idle' && downloadMbps === 0 ? 'Pending' : item.state.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      {phase === 'idle' && downloadMbps === 0
                        ? 'Run a test to evaluate'
                        : item.state.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Browser Network Snapshot */}
          <div className="rounded-3xl border border-slate-800 bg-slate-900/75 p-5 space-y-3 shadow-xl">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Info size={15} className="text-blue-400" />
              Edge Server & Network Diagnostics
            </h2>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-2.5">
                <span className="text-[11px] text-slate-500 block">Edge Server</span>
                <span className="font-semibold text-slate-200 truncate block">
                  {serverMeta.colo ? `${serverMeta.colo} · ${serverMeta.city || serverMeta.country || 'CDN'}` : serverMeta.provider}
                </span>
              </div>
              <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-2.5">
                <span className="text-[11px] text-slate-500 block">Connection Mode</span>
                <span className="font-semibold text-slate-200 uppercase">
                  {networkInfo.type || networkInfo.effectiveType || 'Broadband'}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Uses 6 concurrent download streams and 4 concurrent upload streams over Cloudflare&apos;s nearest high-capacity Anycast edge server (with automatic local edge fallback) so TCP latency doesn&apos;t bottleneck your true WiFi speed.
            </p>
          </div>
        </div>
      </div>

      {/* Recent Speed Test History */}
      <div className="rounded-3xl border border-slate-800 bg-slate-900/75 p-5 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Clock size={16} className={isGirly ? 'text-pink-400' : 'text-blue-400'} />
            <h2 className="text-sm sm:text-base font-bold text-white">Recent Speed Tests</h2>
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-400">
              {history.length}
            </span>
          </div>
          {history.length > 0 && (
            <button
              type="button"
              onClick={clearHistory}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:bg-rose-500/10 hover:text-rose-400 transition"
            >
              <Trash2 size={13} />
              <span>Clear History</span>
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-950/40 py-8 text-center">
            <p className="text-xs text-slate-500">
              No saved tests yet. Run your first WiFi speed test above to track performance over time.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[10px]">
                  <th className="py-2.5 pr-4">Date & Time</th>
                  <th className="py-2.5 px-3">Download</th>
                  <th className="py-2.5 px-3">Upload</th>
                  <th className="py-2.5 px-3">Ping</th>
                  <th className="py-2.5 px-3">Jitter</th>
                  <th className="py-2.5 pl-3 text-right">Server</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {history.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-2.5 pr-4 text-slate-300 whitespace-nowrap">
                      {new Date(item.timestamp).toLocaleString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-cyan-300 whitespace-nowrap">
                      {formatMbps(item.downloadMbps)} Mbps
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-purple-300 whitespace-nowrap">
                      {formatMbps(item.uploadMbps)} Mbps
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-200 whitespace-nowrap">
                      {item.pingMs.toFixed(0)} ms
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-400 whitespace-nowrap">
                      {item.jitterMs.toFixed(1)} ms
                    </td>
                    <td className="py-2.5 pl-3 text-right text-slate-400 whitespace-nowrap uppercase">
                      {item.serverLabel || item.connectionType || 'Edge'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
