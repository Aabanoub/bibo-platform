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
  ShieldCheck,
  Waves,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import {
  runHybridSpeedTest,
  runMlabNdt7Test,
  type SpeedEngineMode,
  type HybridRoutePreference,
  type SpeedPhase,
  type BufferbloatGrade,
  type ServerDescriptor,
  type SpeedLiveSnapshot,
} from '@/lib/speed-engines';

interface SpeedHistoryEntry {
  id: string;
  timestamp: string;
  engine: SpeedEngineMode;
  pingMs: number;
  minPingMs: number;
  jitterMs: number;
  downloadMbps: number;
  uploadMbps: number;
  downloadLoadedPingMs?: number;
  uploadLoadedPingMs?: number;
  bufferbloatGrade?: BufferbloatGrade;
  packetLossPct?: number | null;
  serverLabel?: string;
}

interface NetworkSnapshot {
  online: boolean;
  effectiveType?: string;
  type?: string;
  downlink?: number;
}

const HISTORY_STORAGE_KEY = 'evolve_wifi_speed_history_v2';

function formatMbps(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '0.0';
  if (val >= 100) return val.toFixed(1);
  if (val >= 10) return val.toFixed(2);
  return val.toFixed(2);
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
      : ping > 0 && ping <= 110 && jitter <= 35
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
  if (download >= 25 && upload >= 3 && ping <= 120) {
    return { title: 'Fast & Stable', badge: 'Great Connection', color: 'text-blue-400 border-blue-500/30 bg-blue-500/10' };
  }
  if (download >= 10 && upload >= 0.8) {
    return { title: 'Solid Everyday WiFi', badge: 'Good Connection', color: 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10' };
  }
  return { title: 'Needs Attention', badge: 'Weak or Congested', color: 'text-amber-400 border-amber-500/30 bg-amber-500/10' };
}

function getBufferbloatBadgeStyle(grade: BufferbloatGrade): string {
  switch (grade) {
    case 'A+':
    case 'A':
      return 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300';
    case 'B':
      return 'border-blue-500/35 bg-blue-500/15 text-blue-300';
    case 'C':
      return 'border-amber-500/35 bg-amber-500/15 text-amber-300';
    case 'D':
      return 'border-rose-500/35 bg-rose-500/15 text-rose-300';
    default:
      return 'border-slate-700 bg-slate-800/70 text-slate-400';
  }
}

export default function WifiSpeedTestPage() {
  const { isGirly, theme } = useTheme();

  const [engineMode, setEngineMode] = useState<SpeedEngineMode>('hybrid');
  const [routePref, setRoutePref] = useState<HybridRoutePreference>('auto');

  const [phase, setPhase] = useState<SpeedPhase>('idle');
  const [liveMbps, setLiveMbps] = useState<number>(0);
  const [phaseProgress, setPhaseProgress] = useState<number>(0);

  const [pingMs, setPingMs] = useState<number>(0);
  const [minPingMs, setMinPingMs] = useState<number>(0);
  const [jitterMs, setJitterMs] = useState<number>(0);
  const [downloadMbps, setDownloadMbps] = useState<number>(0);
  const [uploadMbps, setUploadMbps] = useState<number>(0);
  const [dlLoadedPingMs, setDlLoadedPingMs] = useState<number>(0);
  const [ulLoadedPingMs, setUlLoadedPingMs] = useState<number>(0);
  const [bufferbloatGrade, setBufferbloatGrade] = useState<BufferbloatGrade>('--');
  const [packetLossPct, setPacketLossPct] = useState<number | null>(null);

  const [serverDesc, setServerDesc] = useState<ServerDescriptor>({
    engine: 'hybrid',
    provider: 'Hybrid Multi-CDN',
    protocol: 'Multi-Origin HTTPS',
  });

  const [downloadCurve, setDownloadCurve] = useState<number[]>([]);
  const [uploadCurve, setUploadCurve] = useState<number[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [history, setHistory] = useState<SpeedHistoryEntry[]>([]);
  const [networkInfo, setNetworkInfo] = useState<NetworkSnapshot>({ online: true });

  const abortRef = useRef<AbortController | null>(null);
  const isRunningRef = useRef<boolean>(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setHistory(parsed);
      }
    } catch {}

    const updateNetwork = () => {
      const nav = navigator as any;
      const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
      setNetworkInfo({
        online: typeof navigator !== 'undefined' ? navigator.onLine : true,
        effectiveType: conn?.effectiveType,
        type: conn?.type,
        downlink: typeof conn?.downlink === 'number' ? conn.downlink : undefined,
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

  useEffect(() => {
    return () => {
      isRunningRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const stopTest = useCallback(() => {
    isRunningRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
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

  const handleProgress = useCallback((snap: SpeedLiveSnapshot) => {
    setPhase(snap.phase);
    setLiveMbps(snap.liveMbps);
    setPhaseProgress(snap.progress);
    if (typeof snap.pingMs === 'number') setPingMs(snap.pingMs);
    if (typeof snap.minPingMs === 'number') setMinPingMs(snap.minPingMs);
    if (typeof snap.jitterMs === 'number') setJitterMs(snap.jitterMs);
    if (typeof snap.downloadMbps === 'number') setDownloadMbps(snap.downloadMbps);
    if (typeof snap.uploadMbps === 'number') setUploadMbps(snap.uploadMbps);
    if (typeof snap.downloadLoadedPingMs === 'number') setDlLoadedPingMs(snap.downloadLoadedPingMs);
    if (typeof snap.uploadLoadedPingMs === 'number') setUlLoadedPingMs(snap.uploadLoadedPingMs);
    if (typeof snap.packetLossPct === 'number') setPacketLossPct(snap.packetLossPct);
    if (snap.server) setServerDesc(snap.server);
    if (typeof snap.downloadSample === 'number') {
      setDownloadCurve((prev) => [...prev, snap.downloadSample!]);
    }
    if (typeof snap.uploadSample === 'number') {
      setUploadCurve((prev) => [...prev, snap.uploadSample!]);
    }
  }, []);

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
    setDlLoadedPingMs(0);
    setUlLoadedPingMs(0);
    setBufferbloatGrade('--');
    setPacketLossPct(null);
    setDownloadCurve([]);
    setUploadCurve([]);

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error('You appear to be offline. Please check your WiFi connection and try again.');
      }

      const result =
        engineMode === 'mlab-ndt7'
          ? await runMlabNdt7Test(controller.signal, handleProgress)
          : await runHybridSpeedTest(routePref, controller.signal, handleProgress);

      setPingMs(result.pingMs);
      setMinPingMs(result.minPingMs);
      setJitterMs(result.jitterMs);
      setDownloadMbps(result.downloadMbps);
      setUploadMbps(result.uploadMbps);
      setDlLoadedPingMs(result.downloadLoadedPingMs);
      setUlLoadedPingMs(result.uploadLoadedPingMs);
      setBufferbloatGrade(result.bufferbloatGrade);
      setPacketLossPct(result.packetLossPct);
      setServerDesc(result.server);
      setLiveMbps(result.downloadMbps);
      setPhase('complete');
      setPhaseProgress(100);

      saveHistoryEntry({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        engine: result.engine,
        pingMs: result.pingMs,
        minPingMs: result.minPingMs,
        jitterMs: result.jitterMs,
        downloadMbps: result.downloadMbps,
        uploadMbps: result.uploadMbps,
        downloadLoadedPingMs: result.downloadLoadedPingMs,
        uploadLoadedPingMs: result.uploadLoadedPingMs,
        bufferbloatGrade: result.bufferbloatGrade,
        packetLossPct: result.packetLossPct,
        serverLabel: result.server.location || result.server.provider,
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
    const lines = [
      `Evolve WiFi Speed Test (${new Date().toLocaleString()})`,
      `Engine: ${serverDesc.provider} [${serverDesc.protocol}]`,
      serverDesc.location ? `Node: ${serverDesc.location}` : null,
      `Download: ${formatMbps(downloadMbps)} Mbps`,
      `Upload: ${formatMbps(uploadMbps)} Mbps`,
      `Idle Ping: ${pingMs} ms (Min: ${minPingMs} ms) | Jitter: ${jitterMs} ms`,
      `Loaded Ping: Down ${dlLoadedPingMs} ms / Up ${ulLoadedPingMs} ms (Bufferbloat: ${bufferbloatGrade})`,
      packetLossPct !== null ? `TCP Retransmission Loss: ${packetLossPct}%` : null,
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const isRunning = phase === 'ping' || phase === 'download' || phase === 'upload';

  const peakSeen = Math.max(liveMbps, downloadMbps, uploadMbps);
  const gaugeMax = useMemo(() => getGaugeMax(peakSeen), [peakSeen]);
  const gaugeValue = phase === 'complete' ? downloadMbps : phase === 'ping' ? 0 : liveMbps;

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
      <header className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 border-b border-slate-800 pb-4">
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
              Hybrid Pro diagnostics: Dual-CDN Progressive HTTPS + M-Lab TCP BBR WebSocket
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Primary Engine Toggle */}
          <div className="inline-flex items-center rounded-xl border border-slate-800 bg-slate-900/90 p-1 text-[11px] font-semibold">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setEngineMode('hybrid')}
              className={`rounded-lg px-3 py-1.5 transition disabled:opacity-50 ${
                engineMode === 'hybrid'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Hybrid Multi-CDN
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => setEngineMode('mlab-ndt7')}
              className={`rounded-lg px-3 py-1.5 transition disabled:opacity-50 ${
                engineMode === 'mlab-ndt7'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              M-Lab BBR (ndt7)
            </button>
          </div>

          {/* Sub-route filter for Hybrid Mode */}
          {engineMode === 'hybrid' && (
            <div className="inline-flex items-center rounded-xl border border-slate-800 bg-slate-900/90 p-1 text-[11px] font-semibold">
              {(
                [
                  { id: 'auto', label: 'Auto Dual' },
                  { id: 'cloudflare', label: 'Cloudflare' },
                  { id: 'evolve', label: 'Evolve Edge' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setRoutePref(opt.id)}
                  className={`rounded-lg px-2.5 py-1.5 transition disabled:opacity-50 ${
                    routePref === opt.id
                      ? 'bg-slate-700 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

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

      {/* M-Lab Open Data Disclosure Pill */}
      {engineMode === 'mlab-ndt7' && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200 flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            <strong>M-Lab Scientific BBR Engine:</strong> Runs a single WebSocket (`wss://`) stream using TCP BBR to measure true congestion, kernel MinRTT, and packet retransmission loss. Per Measurement Lab policy, anonymized metrics &amp; your public IP are published to M-Lab&apos;s open research dataset.
          </span>
        </div>
      )}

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
                {phase === 'idle' &&
                  (engineMode === 'mlab-ndt7'
                    ? 'Ready · M-Lab BBR Engine'
                    : 'Ready · Hybrid Multi-CDN Engine')}
                {phase === 'ping' && 'Step 1/3: Probing Latency & Routes...'}
                {phase === 'download' &&
                  (engineMode === 'mlab-ndt7'
                    ? 'Step 2/3: M-Lab WebSocket BBR Download...'
                    : 'Step 2/3: Progressive Multi-Origin Download...')}
                {phase === 'upload' &&
                  (engineMode === 'mlab-ndt7'
                    ? 'Step 3/3: M-Lab WebSocket Upload...'
                    : 'Step 3/3: Adaptive Multi-Stream Upload...')}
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
                {serverDesc.location
                  ? `${serverDesc.provider} (${serverDesc.location})`
                  : serverDesc.provider}
              </span>
            )}
          </div>

          {/* Semicircular SVG Speedometer */}
          <div className="relative z-10 my-5 flex flex-col items-center justify-center">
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
                  ? `Sustained Download (${serverDesc.protocol})`
                  : phase === 'ping'
                  ? 'Measuring Latency & Jitter...'
                  : 'Choose engine mode above & click Start Speed Test'}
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

          {/* 4 Core Metric Cards Row */}
          <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Idle Ping</span>
                <Zap size={14} className="text-amber-400" />
              </div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-white">
                {pingMs > 0 ? pingMs.toFixed(0) : '--'}
                <span className="ml-1 text-xs font-normal text-slate-400">ms</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {minPingMs > 0 ? `Min ${minPingMs.toFixed(0)} ms` : 'Baseline RTT'}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>{packetLossPct !== null ? 'Jitter / Loss' : 'Jitter'}</span>
                <Activity size={14} className="text-indigo-400" />
              </div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-white">
                {jitterMs > 0 ? jitterMs.toFixed(1) : '--'}
                <span className="ml-1 text-xs font-normal text-slate-400">ms</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {packetLossPct !== null ? `Loss ${packetLossPct.toFixed(2)}%` : 'Ping stability'}
              </p>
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
              <p className="text-[11px] text-slate-500 mt-0.5">
                {dlLoadedPingMs > 0 ? `Loaded ${dlLoadedPingMs.toFixed(0)} ms` : 'Peak throughput'}
              </p>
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
              <p className="text-[11px] text-slate-500 mt-0.5">
                {ulLoadedPingMs > 0 ? `Loaded ${ulLoadedPingMs.toFixed(0)} ms` : 'Upstream rate'}
              </p>
            </div>
          </div>

          {/* Loaded Latency / Bufferbloat Strip */}
          <div className="relative z-10 mt-3 rounded-2xl border border-slate-800/90 bg-slate-950/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Waves size={15} className="text-cyan-400" />
              <span className="font-semibold">Loaded Latency &amp; Bufferbloat</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
              <span className="text-slate-400">
                Idle: <strong className="text-white">{pingMs > 0 ? `${Math.round(pingMs)} ms` : '--'}</strong>
              </span>
              <span className="text-cyan-300">
                Down Load: <strong>{dlLoadedPingMs > 0 ? `${Math.round(dlLoadedPingMs)} ms` : '--'}</strong>
              </span>
              <span className="text-purple-300">
                Up Load: <strong>{ulLoadedPingMs > 0 ? `${Math.round(ulLoadedPingMs)} ms` : '--'}</strong>
              </span>
              <span className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${getBufferbloatBadgeStyle(bufferbloatGrade)}`}>
                Grade {bufferbloatGrade}
              </span>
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
                  Real-time download &amp; upload waveforms appear during a test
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
              Engine &amp; Network Diagnostics
            </h2>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-2.5">
                <span className="text-[11px] text-slate-500 block">Active Node / Engine</span>
                <span className="font-semibold text-slate-200 truncate block">
                  {serverDesc.location || serverDesc.provider}
                </span>
              </div>
              <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-2.5">
                <span className="text-[11px] text-slate-500 block">Browser Interface</span>
                <span className="font-semibold text-slate-200 uppercase">
                  {networkInfo.type || networkInfo.effectiveType || 'Broadband'}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              <strong>Hybrid Multi-CDN</strong> splits downloads across distinct edge origins to bypass HTTP/2 single-socket limits and measure Loaded Bufferbloat. <strong>M-Lab BBR (ndt7)</strong> uses Google/Measurement Lab&apos;s WebSocket protocol with Linux TCP BBR &amp; kernel packet loss tracking.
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
              No saved tests yet. Run Hybrid Multi-CDN or M-Lab BBR above to compare results over time.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[10px]">
                  <th className="py-2.5 pr-4">Date &amp; Time</th>
                  <th className="py-2.5 px-3">Engine</th>
                  <th className="py-2.5 px-3">Download</th>
                  <th className="py-2.5 px-3">Upload</th>
                  <th className="py-2.5 px-3">Ping (Idle/Load)</th>
                  <th className="py-2.5 px-3">Bloat / Loss</th>
                  <th className="py-2.5 pl-3 text-right">Node</th>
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
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          item.engine === 'mlab-ndt7'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-blue-500/15 text-blue-300'
                        }`}
                      >
                        {item.engine === 'mlab-ndt7' ? 'M-Lab BBR' : 'Hybrid'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-cyan-300 whitespace-nowrap">
                      {formatMbps(item.downloadMbps)} Mbps
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-purple-300 whitespace-nowrap">
                      {formatMbps(item.uploadMbps)} Mbps
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-200 whitespace-nowrap">
                      {item.pingMs.toFixed(0)} ms
                      {item.downloadLoadedPingMs ? ` / ${item.downloadLoadedPingMs.toFixed(0)} ms` : ''}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300 whitespace-nowrap">
                      {item.bufferbloatGrade || '--'}
                      {item.packetLossPct !== null && item.packetLossPct !== undefined
                        ? ` · ${item.packetLossPct.toFixed(2)}%`
                        : ''}
                    </td>
                    <td className="py-2.5 pl-3 text-right text-slate-400 whitespace-nowrap">
                      {item.serverLabel || 'Edge'}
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
