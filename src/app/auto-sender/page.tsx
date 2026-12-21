'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Send,
  Square,
  Monitor,
  Smartphone,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Terminal,
  ShieldAlert,
  ArrowLeft,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { isDesktopEnvironment } from '@/lib/device-utils';

const AGENT_BASE_URL = 'http://127.0.0.1:5000';

interface AgentStatusResponse {
  is_running: boolean;
  should_stop: boolean;
  status: string;
  progress: number;
  total: number;
  error: string | null;
}

/**
 * PC-only Universal Auto-Sender page that connects to the local Python
 * PyAutoGUI helper (`tools/auto-sender/app.py`) on `http://127.0.0.1:5000`.
 * Mobile browsers and small viewports are blocked with a PC-only notice.
 */
export default function AutoSenderPage() {
  const { isGirly } = useTheme();

  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);
  const [agentOnline, setAgentOnline] = useState<boolean>(false);
  const [checkingAgent, setCheckingAgent] = useState<boolean>(true);
  const [agentPlatform, setAgentPlatform] = useState<string>('');

  const [message, setMessage] = useState('');
  const [count, setCount] = useState('10');
  const [delayBetween, setDelayBetween] = useState('0.5');
  const [countdown, setCountdown] = useState('5');

  const [isRunning, setIsRunning] = useState(false);
  const [statusText, setStatusText] = useState('Ready');
  const [progress, setProgress] = useState(0);
  const [total, setTotal] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  /** Clears any active status polling interval timer. */
  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  /** Pings the local Python PC agent `/health` endpoint with a 1.8s timeout. */
  const checkAgentHealth = useCallback(async () => {
    setCheckingAgent(true);
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1800);
      const res = await fetch(`${AGENT_BASE_URL}/health`, {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        setAgentOnline(false);
        return;
      }

      const data = await res.json();
      if (data?.ok) {
        setAgentOnline(true);
        setAgentPlatform(typeof data.platform === 'string' ? data.platform : 'Desktop');
      } else {
        setAgentOnline(false);
      }
    } catch {
      setAgentOnline(false);
    } finally {
      setCheckingAgent(false);
    }
  }, []);

  /** Fetches live progress, status text, and running state from the local PC agent. */
  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch(`${AGENT_BASE_URL}/status`);
      if (!res.ok) return;
      const data: AgentStatusResponse = await res.json();

      setStatusText(data.status || 'Ready');
      setProgress(data.progress || 0);
      setTotal(data.total || 0);
      setIsRunning(Boolean(data.is_running));

      if (!data.is_running) {
        stopPolling();
      }
    } catch {
      setAgentOnline(false);
      setIsRunning(false);
      stopPolling();
    }
  }, [stopPolling]);

  /** Starts a 300ms interval polling loop while the Auto Sender worker is running. */
  const startPolling = useCallback(() => {
    stopPolling();
    pollTimerRef.current = setInterval(() => {
      void fetchStatus();
    }, 300);
  }, [fetchStatus, stopPolling]);

  // Evaluate desktop vs mobile on mount and window resize
  useEffect(() => {
    const updateDeviceCheck = () => {
      setIsDesktop(isDesktopEnvironment());
    };
    updateDeviceCheck();
    window.addEventListener('resize', updateDeviceCheck);
    return () => window.removeEventListener('resize', updateDeviceCheck);
  }, []);

  // Connect to local PC agent only when verified on desktop
  useEffect(() => {
    if (isDesktop !== true) {
      stopPolling();
      return;
    }
    void checkAgentHealth().then(() => fetchStatus());
    return () => stopPolling();
  }, [isDesktop, checkAgentHealth, fetchStatus, stopPolling]);

  /** Submits message, repeat count, delay, and countdown parameters to `/start` on the PC agent. */
  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!message.trim()) {
      setErrorMsg('Please enter a message to send.');
      return;
    }

    if (!agentOnline) {
      setErrorMsg('Local PC Auto-Sender agent is offline. Start tools/auto-sender/app.py on your PC first.');
      return;
    }

    const safeCount = Math.max(1, Math.min(1000, Math.round(Number(count) || 10)));
    const rawDelay = Number(delayBetween);
    const safeDelay = Math.max(
      0.001,
      Math.min(60, Number.isFinite(rawDelay) && rawDelay > 0 ? rawDelay : 0.5)
    );
    const safeCountdown = Math.max(1, Math.min(60, Math.round(Number(countdown) || 5)));

    setCount(String(safeCount));
    setDelayBetween(String(safeDelay));
    setCountdown(String(safeCountdown));

    try {
      const res = await fetch(`${AGENT_BASE_URL}/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          count: safeCount,
          delay_between: safeDelay,
          countdown: safeCountdown,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || 'Failed to start Auto Sender.');
        return;
      }

      setIsRunning(true);
      setProgress(0);
      setTotal(safeCount);
      setStatusText('Preparing...');
      startPolling();
    } catch {
      setAgentOnline(false);
      setErrorMsg('Could not reach the local PC agent at http://127.0.0.1:5000.');
    }
  }

  /** Signals the running PC agent thread to abort cleanly after finishing the current step. */
  async function handleStop() {
    try {
      await fetch(`${AGENT_BASE_URL}/stop`, { method: 'POST' });
    } catch {
      setErrorMsg('Failed to send stop signal to local PC agent.');
    }
  }

  // Neutral loading state before client device check completes
  if (isDesktop === null) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="text-sm text-slate-400">Checking device compatibility...</div>
      </div>
    );
  }

  // Mobile / Non-PC Block Screen
  if (!isDesktop) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-lg items-center justify-center p-6">
        <div className="w-full rounded-2xl border border-amber-500/30 bg-slate-900/80 p-8 text-center shadow-2xl backdrop-blur-sm">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <Smartphone size={28} />
          </div>
          <h1 className="text-xl font-bold text-white">PC Only Feature</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Auto Sender controls your desktop keyboard and clipboard using a local Python agent.
            It only works when Evolve is opened on a PC (desktop browser), and is disabled on mobile phones.
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            <ArrowLeft size={16} />
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const percent = total > 0 ? Math.min(100, Math.round((progress / total) * 100)) : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 lg:p-8 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl border ${
                isGirly
                  ? 'border-pink-500/30 bg-pink-500/15 text-pink-400'
                  : 'border-sky-500/30 bg-sky-500/15 text-sky-400'
              }`}
            >
              <Monitor size={20} />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-white">
                PC Auto Sender
              </h1>
              <p className="text-xs text-slate-400">
                Desktop-only keyboard &amp; clipboard automation via local Python agent
              </p>
            </div>
          </div>
        </div>

        {/* Agent Connection Badge */}
        <div className="flex items-center gap-2">
          <div
            className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${
              agentOnline
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-red-500/30 bg-red-500/10 text-red-300'
            }`}
          >
            {agentOnline ? (
              <>
                <CheckCircle2 size={14} className="text-emerald-400" />
                <span>PC Agent Connected{agentPlatform ? ` (${agentPlatform})` : ''}</span>
              </>
            ) : (
              <>
                <AlertTriangle size={14} className="text-red-400" />
                <span>PC Agent Offline</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => void checkAgentHealth()}
            disabled={checkingAgent}
            title="Check local Python agent connection"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-slate-300 transition hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw size={14} className={checkingAgent ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Offline Setup Guide */}
      {!agentOnline && !checkingAgent && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <div className="flex items-start gap-3">
            <Terminal size={18} className="mt-0.5 shrink-0 text-amber-400" />
            <div className="space-y-2">
              <p className="font-semibold text-amber-100">
                Start the local Python PC agent to enable Auto Sender
              </p>
              <p className="text-xs leading-relaxed text-amber-200/80">
                Run this command on your PC (or double-click{' '}
                <code className="rounded bg-slate-950/60 px-1.5 py-0.5 text-amber-100">
                  tools/auto-sender/start-auto-sender.bat
                </code>
                ):
              </p>
              <pre className="overflow-x-auto rounded-lg bg-slate-950/80 px-3 py-2 text-xs text-sky-300 border border-slate-800">
                python tools/auto-sender/app.py
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Main Control Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl">
        {errorMsg && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-300">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleStart} className="space-y-5">
          <div>
            <label htmlFor="auto-sender-message" className="mb-1.5 block text-sm font-medium text-slate-300">
              Message
            </label>
            <textarea
              id="auto-sender-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Type the message to paste and send..."
              rows={3}
              disabled={isRunning}
              className="input min-h-[96px] resize-y"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="auto-sender-count" className="mb-1.5 block text-sm font-medium text-slate-300">
                Message Count (1–1000)
              </label>
              <input
                id="auto-sender-count"
                type="number"
                min={1}
                max={1000}
                step={1}
                value={count}
                onChange={(e) => setCount(e.target.value)}
                onBlur={() =>
                  setCount(String(Math.max(1, Math.min(1000, Math.round(Number(count) || 10)))))
                }
                disabled={isRunning}
                className="input"
              />
            </div>

            <div>
              <label htmlFor="auto-sender-delay" className="mb-1.5 block text-sm font-medium text-slate-300">
                Delay Between (sec)
              </label>
              <input
                id="auto-sender-delay"
                type="number"
                min={0.001}
                max={60}
                step="any"
                value={delayBetween}
                onChange={(e) => setDelayBetween(e.target.value)}
                onBlur={() => {
                  const n = Number(delayBetween);
                  setDelayBetween(
                    String(Math.max(0.001, Math.min(60, Number.isFinite(n) && n > 0 ? n : 0.5)))
                  );
                }}
                disabled={isRunning}
                className="input"
              />
            </div>

            <div>
              <label htmlFor="auto-sender-countdown" className="mb-1.5 block text-sm font-medium text-slate-300">
                Countdown Delay (sec)
              </label>
              <input
                id="auto-sender-countdown"
                type="number"
                min={1}
                max={60}
                step={1}
                value={countdown}
                onChange={(e) => setCountdown(e.target.value)}
                onBlur={() =>
                  setCountdown(String(Math.max(1, Math.min(60, Math.round(Number(countdown) || 5)))))
                }
                disabled={isRunning}
                className="input"
              />
            </div>
          </div>

          <div className="flex gap-3 pt-1">
            <button
              type="submit"
              disabled={isRunning || !agentOnline}
              className="btn-primary flex-1 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send size={17} />
              <span>{isRunning ? 'Sending...' : 'Start Sending'}</span>
            </button>
            <button
              type="button"
              onClick={handleStop}
              disabled={!isRunning}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Square size={15} />
              <span>Stop</span>
            </button>
          </div>
        </form>

        {/* Live Status Box */}
        <div className="mt-6 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
            <span>Live Status</span>
            {total > 0 && (
              <span className="text-slate-400">
                {progress}/{total} ({percent}%)
              </span>
            )}
          </div>
          <p className="mt-1.5 text-sm font-semibold text-sky-400 break-words">{statusText}</p>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-300 ${
                isGirly
                  ? 'bg-gradient-to-r from-pink-500 to-purple-500'
                  : 'bg-gradient-to-r from-sky-400 to-indigo-500'
              }`}
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>

        {/* Safety Instructions */}
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/40 p-3.5 text-xs leading-relaxed text-slate-400">
          <ShieldAlert size={16} className="mt-0.5 shrink-0 text-sky-400" />
          <div>
            <p>
              <strong className="text-slate-200">How it works:</strong> Click{' '}
              <em>Start Sending</em>, then click inside your target PC chat box (WhatsApp Desktop,
              Discord, Telegram, etc.) before the countdown ends.
            </p>
            <p className="mt-1">
              <strong className="text-slate-200">Emergency Stop:</strong> Move your mouse cursor
              into any corner of the screen to trigger PyAutoGUI&apos;s fail-safe abort.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
