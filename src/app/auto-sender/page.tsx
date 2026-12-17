'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
  Cloud,
  MessageCircle,
  Webhook,
  Phone,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { isDesktopEnvironment } from '@/lib/device-utils';

const AGENT_BASE_URL = 'http://127.0.0.1:5000';

type SenderMode = 'cloud' | 'pc';
type CloudChannel = 'discord' | 'telegram' | 'whatsapp';

interface AgentStatusResponse {
  is_running: boolean;
  should_stop: boolean;
  status: string;
  progress: number;
  total: number;
  error: string | null;
}

/**
 * Sleeps for `ms` milliseconds while resolving early if `signal` aborts.
 *
 * @param ms - Wait duration in milliseconds.
 * @param signal - AbortSignal used to cancel delays immediately when Stop is clicked.
 */
function interruptibleSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Formats an outgoing message for a batch step, substituting `{{n}}` (1-based index)
 * and `{{total}}` template variables when present.
 */
function formatBatchMessage(template: string, index: number, total: number): string {
  return template
    .replace(/\{\{\s*n\s*\}\}/gi, String(index))
    .replace(/\{\{\s*total\s*\}\}/gi, String(total));
}

/**
 * Universal Auto-Sender page supporting:
 * 1. **Cloud API Sender (Mobile & PC)**: Sends scheduled message batches directly over HTTPS APIs
 *    via `/api/auto-sender` to Discord Webhooks, Telegram Bots, or WhatsApp Business Cloud API
 *    on Android, iPhone, and Desktop browsers.
 * 2. **PC Desktop Agent**: Connects to the local Python PyAutoGUI helper (`tools/auto-sender/app.py`)
 *    on `http://127.0.0.1:5000` for desktop keyboard/clipboard pasting.
 */
export default function AutoSenderPage() {
  const { isGirly } = useTheme();

  // Environment & mode state
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);
  const [senderMode, setSenderMode] = useState<SenderMode>('cloud');

  // Local PC Python agent state
  const [agentOnline, setAgentOnline] = useState<boolean>(false);
  const [checkingAgent, setCheckingAgent] = useState<boolean>(false);
  const [agentPlatform, setAgentPlatform] = useState<string>('');

  // Cloud API capabilities & channel credentials
  const [hasServerTelegramBot, setHasServerTelegramBot] = useState<boolean>(false);
  const [cloudChannel, setCloudChannel] = useState<CloudChannel>('discord');
  const [discordWebhookUrl, setDiscordWebhookUrl] = useState('');
  const [discordUsername, setDiscordUsername] = useState('');
  const [useServerTelegramBot, setUseServerTelegramBot] = useState(false);
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [waPhoneNumberId, setWaPhoneNumberId] = useState('');
  const [waAccessToken, setWaAccessToken] = useState('');
  const [waRecipientPhone, setWaRecipientPhone] = useState('');

  // Shared message & timing controls
  const [message, setMessage] = useState('');
  const [count, setCount] = useState('5');
  const [delayBetween, setDelayBetween] = useState('1');
  const [countdown, setCountdown] = useState('0');

  // Execution & live status telemetry
  const [isRunning, setIsRunning] = useState(false);
  const [statusText, setStatusText] = useState('Ready');
  const [progress, setProgress] = useState(0);
  const [total, setTotal] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cloudStopRef = useRef(false);
  const cloudAbortRef = useRef<AbortController | null>(null);
  const hasInitializedModeRef = useRef(false);

  /** Clears any active local PC status polling interval timer. */
  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  /** Pings the local Python PC agent `/health` endpoint with a 1.8s timeout. */
  const checkAgentHealth = useCallback(async (): Promise<boolean> => {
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
        return false;
      }

      const data = await res.json();
      if (data?.ok) {
        setAgentOnline(true);
        setAgentPlatform(typeof data.platform === 'string' ? data.platform : 'Desktop');
        return true;
      }
      setAgentOnline(false);
      return false;
    } catch {
      setAgentOnline(false);
      return false;
    } finally {
      setCheckingAgent(false);
    }
  }, []);

  /** Fetches live progress, status text, and running state from the local PC agent. */
  const fetchPcStatus = useCallback(async () => {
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

  /** Starts a 300ms interval polling loop while the PC Auto Sender worker is running. */
  const startPolling = useCallback(() => {
    stopPolling();
    pollTimerRef.current = setInterval(() => {
      void fetchPcStatus();
    }, 300);
  }, [fetchPcStatus, stopPolling]);

  /** Queries `/api/auto-sender` for server capabilities (e.g. built-in Telegram bot availability). */
  const loadCloudCapabilities = useCallback(async () => {
    try {
      const res = await fetch('/api/auto-sender');
      if (!res.ok) return;
      const data = await res.json();
      if (data?.capabilities?.serverTelegramBot) {
        setHasServerTelegramBot(true);
      }
    } catch {
      // Non-critical capability probe
    }
  }, []);

  // Evaluate desktop vs mobile viewport & load Cloud API capabilities
  useEffect(() => {
    /** Updates desktop/mobile detection and chooses an initial mode only once on mount. */
    const updateDeviceCheck = () => {
      const desktop = isDesktopEnvironment();
      setIsDesktop(desktop);
      if (!hasInitializedModeRef.current) {
        hasInitializedModeRef.current = true;
        setSenderMode(desktop ? 'pc' : 'cloud');
        setCountdown(desktop ? '5' : '0');
      }
    };
    updateDeviceCheck();
    void loadCloudCapabilities();
    window.addEventListener('resize', updateDeviceCheck);
    return () => window.removeEventListener('resize', updateDeviceCheck);
  }, [loadCloudCapabilities]);

  // Connect to local PC agent only when on desktop
  useEffect(() => {
    if (isDesktop !== true) {
      stopPolling();
      return;
    }
    void checkAgentHealth().then((online) => {
      if (online) {
        void fetchPcStatus();
      } else {
        // Default seamlessly to Cloud API when no local PC helper is open
        setSenderMode((prev) => (prev === 'pc' ? 'cloud' : prev));
        setCountdown((prev) => (prev === '5' ? '0' : prev));
      }
    });
    return () => stopPolling();
  }, [isDesktop, checkAgentHealth, fetchPcStatus, stopPolling]);

  /**
   * Switches between Cloud API mode (`cloud`) and Desktop PC Agent mode (`pc`) when idle,
   * adjusting default countdown sensibly.
   */
  const handleModeSwitch = (mode: SenderMode) => {
    if (isRunning) return;
    setErrorMsg(null);
    setSenderMode(mode);
    if (mode === 'pc' && countdown === '0') {
      setCountdown('5');
    } else if (mode === 'cloud' && countdown === '5') {
      setCountdown('0');
    }
  };

  /** Runs a progressive, interruptible Cloud API sending batch via `POST /api/auto-sender`. */
  async function runCloudSenderBatch(
    template: string,
    safeCount: number,
    safeDelay: number,
    safeCountdown: number
  ) {
    cloudStopRef.current = false;
    const abortController = new AbortController();
    cloudAbortRef.current = abortController;
    setIsRunning(true);
    setProgress(0);
    setTotal(safeCount);

    try {
      // Optional countdown phase before sending first API message
      for (let sec = safeCountdown; sec > 0; sec--) {
        if (cloudStopRef.current || abortController.signal.aborted) {
          setStatusText('Stopped');
          return;
        }
        setStatusText(`Starting in ${sec}s...`);
        await interruptibleSleep(1000, abortController.signal);
      }

      for (let i = 1; i <= safeCount; i++) {
        if (cloudStopRef.current || abortController.signal.aborted) {
          setStatusText(`Stopped at ${i - 1}/${safeCount}`);
          return;
        }

        const renderedMessage = formatBatchMessage(template, i, safeCount);
        setStatusText(`Sending ${i}/${safeCount} via ${cloudChannel.toUpperCase()}...`);

        const payload = {
          channel: cloudChannel,
          message: renderedMessage,
          webhookUrl: discordWebhookUrl,
          username: discordUsername,
          botToken: telegramBotToken,
          useServerTelegramBot,
          chatId: telegramChatId,
          phoneNumberId: waPhoneNumberId,
          accessToken: waAccessToken,
          recipientPhone: waRecipientPhone,
        };

        let res = await fetch('/api/auto-sender', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: abortController.signal,
        });
        let data = await res.json().catch(() => ({}));

        // Automatic single backoff retry when Discord/Telegram returns HTTP 429 rate limit
        if (res.status === 429 && data?.retryAfterMs && !cloudStopRef.current) {
          const waitMs = Number(data.retryAfterMs);
          setStatusText(`Rate limited — waiting ${(waitMs / 1000).toFixed(1)}s before retry...`);
          await interruptibleSleep(waitMs, abortController.signal);
          if (cloudStopRef.current || abortController.signal.aborted) {
            setStatusText(`Stopped at ${i - 1}/${safeCount}`);
            return;
          }
          res = await fetch('/api/auto-sender', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: abortController.signal,
          });
          data = await res.json().catch(() => ({}));
        }

        if (!res.ok || !data?.ok) {
          const errMessage = data?.error || `Failed at message ${i}/${safeCount} (HTTP ${res.status})`;
          setErrorMsg(errMessage);
          setStatusText(`Stopped at ${i - 1}/${safeCount}: ${errMessage}`);
          return;
        }

        setProgress(i);
        setStatusText(`Sent ${i}/${safeCount} messages`);

        if (i < safeCount && !cloudStopRef.current) {
          await interruptibleSleep(Math.round(safeDelay * 1000), abortController.signal);
        }
      }

      setStatusText(`Finished! All ${safeCount} messages sent via ${cloudChannel.toUpperCase()}.`);
    } catch (err: unknown) {
      if ((err as Error)?.name === 'AbortError' || cloudStopRef.current) {
        setStatusText('Stopped');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Cloud API request failed.');
        setStatusText('Error sending messages');
      }
    } finally {
      setIsRunning(false);
      cloudAbortRef.current = null;
    }
  }

  /** Submits the Auto Sender form using either Cloud APIs (mobile & desktop) or the local PC agent. */
  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!message.trim()) {
      setErrorMsg('Please enter a message to send.');
      return;
    }

    const maxCount = senderMode === 'cloud' ? 100 : 1000;
    const minDelay = senderMode === 'cloud' ? 0.25 : 0.001;
    const defaultDelay = senderMode === 'cloud' ? 1 : 0.5;
    const minCountdown = senderMode === 'cloud' ? 0 : 1;
    const defaultCountdown = senderMode === 'cloud' ? 0 : 5;

    const safeCount = Math.max(1, Math.min(maxCount, Math.round(Number(count) || 5)));
    const rawDelay = Number(delayBetween);
    const safeDelay = Math.max(
      minDelay,
      Math.min(60, Number.isFinite(rawDelay) && rawDelay > 0 ? rawDelay : defaultDelay)
    );
    const rawCd = Number(countdown);
    const safeCountdown = Math.max(
      minCountdown,
      Math.min(60, Number.isFinite(rawCd) ? Math.round(rawCd) : defaultCountdown)
    );

    setCount(String(safeCount));
    setDelayBetween(String(safeDelay));
    setCountdown(String(safeCountdown));

    if (senderMode === 'cloud') {
      if (cloudChannel === 'discord' && !discordWebhookUrl.trim()) {
        setErrorMsg('Please paste your Discord Channel Webhook URL.');
        return;
      }
      if (cloudChannel === 'telegram') {
        if (!useServerTelegramBot && !telegramBotToken.trim()) {
          setErrorMsg('Please enter your Telegram Bot Token (or enable Built-in Evolve Bot).');
          return;
        }
        if (!telegramChatId.trim()) {
          setErrorMsg('Please enter the target Telegram Chat ID or @channel.');
          return;
        }
      }
      if (cloudChannel === 'whatsapp') {
        if (!waPhoneNumberId.trim() || !waAccessToken.trim() || !waRecipientPhone.trim()) {
          setErrorMsg('Please enter Phone Number ID, Access Token, and Recipient Phone.');
          return;
        }
      }

      await runCloudSenderBatch(message, safeCount, safeDelay, safeCountdown);
      return;
    }

    // Desktop PC Agent path
    if (!isDesktop) {
      setErrorMsg('Desktop PC Agent mode only works on a PC. Switch to Cloud API Sender above.');
      return;
    }
    if (!agentOnline) {
      setErrorMsg('Local PC Auto-Sender agent is offline. Start tools/auto-sender/app.py or switch to Cloud API mode.');
      return;
    }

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

  /** Stops whichever sender mode is currently running (Cloud batch or Desktop PC agent). */
  async function handleStop() {
    if (senderMode === 'cloud') {
      cloudStopRef.current = true;
      cloudAbortRef.current?.abort();
      setStatusText('Stopping...');
      return;
    }

    try {
      await fetch(`${AGENT_BASE_URL}/stop`, { method: 'POST' });
    } catch {
      setErrorMsg('Failed to send stop signal to local PC agent.');
    }
  }

  const percent = total > 0 ? Math.min(100, Math.round((progress / total) * 100)) : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-3 sm:p-4 lg:p-8 animate-fade-in">
      {/* Header + Environment Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              isGirly
                ? 'border-pink-500/30 bg-pink-500/15 text-pink-400'
                : 'border-sky-500/30 bg-sky-500/15 text-sky-400'
            }`}
          >
            {senderMode === 'cloud' ? <Cloud size={20} /> : <Monitor size={20} />}
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Universal Auto Sender
            </h1>
            <p className="text-xs text-slate-400">
              {senderMode === 'cloud'
                ? 'Works on Android, iPhone & Desktop via Official Messaging APIs'
                : 'Desktop keyboard & clipboard automation via local Python agent'}
            </p>
          </div>
        </div>

        {/* Status Badge */}
        {senderMode === 'cloud' ? (
          <div className="flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300">
            <Smartphone size={14} className="text-emerald-400" />
            <span>Mobile &amp; Web Ready</span>
          </div>
        ) : (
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
        )}
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-1.5">
        <button
          type="button"
          onClick={() => handleModeSwitch('cloud')}
          disabled={isRunning}
          className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold transition ${
            senderMode === 'cloud'
              ? 'bg-sky-600 text-white shadow-md shadow-sky-600/20'
              : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
          } disabled:opacity-60`}
        >
          <Cloud size={16} />
          <span>Cloud API (Mobile &amp; PC)</span>
        </button>

        <button
          type="button"
          onClick={() => handleModeSwitch('pc')}
          disabled={isRunning}
          className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold transition ${
            senderMode === 'pc'
              ? 'bg-sky-600 text-white shadow-md shadow-sky-600/20'
              : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
          } disabled:opacity-60`}
        >
          <Monitor size={16} />
          <span>Desktop PC Agent</span>
        </button>
      </div>

      {/* PC-only Fallback Card if Phone selects PC Mode */}
      {senderMode === 'pc' && isDesktop === false ? (
        <div className="rounded-2xl border border-amber-500/30 bg-slate-900/80 p-6 sm:p-8 text-center shadow-xl">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <Smartphone size={24} />
          </div>
          <h2 className="text-lg font-bold text-white">Desktop PC Agent Requires a Computer</h2>
          <p className="mt-2 text-xs sm:text-sm leading-relaxed text-slate-400 max-w-md mx-auto">
            PyAutoGUI controls a physical PC keyboard &amp; clipboard. On mobile phones, use{' '}
            <strong className="text-sky-300">Cloud API Sender</strong> to send directly via Discord,
            Telegram Bot, or WhatsApp Cloud API.
          </p>
          <button
            type="button"
            onClick={() => handleModeSwitch('cloud')}
            className="btn-primary mt-5"
          >
            <Cloud size={16} />
            <span>Switch to Cloud API (Mobile Ready)</span>
          </button>
        </div>
      ) : (
        <>
          {/* Offline PC Agent Guide */}
          {senderMode === 'pc' && !agentOnline && !checkingAgent && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
              <div className="flex items-start gap-3">
                <Terminal size={18} className="mt-0.5 shrink-0 text-amber-400" />
                <div className="space-y-2">
                  <p className="font-semibold text-amber-100">
                    Start the local Python PC agent to use Desktop PC Mode
                  </p>
                  <p className="text-xs leading-relaxed text-amber-200/80">
                    Run{' '}
                    <code className="rounded bg-slate-950/60 px-1.5 py-0.5 text-amber-100">
                      python tools/auto-sender/app.py
                    </code>{' '}
                    or switch to <strong className="text-white">Cloud API</strong> above to send immediately without a local agent.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Main Control Card */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-6 shadow-xl">
            {errorMsg && (
              <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-sm text-red-300">
                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-400" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleStart} className="space-y-5">
              {/* Cloud API Channel Selector & Target Fields */}
              {senderMode === 'cloud' && (
                <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 sm:p-4">
                  <div>
                    <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Official Messaging Channel
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setCloudChannel('discord')}
                        disabled={isRunning}
                        className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                          cloudChannel === 'discord'
                            ? 'border-indigo-500 bg-indigo-500/20 text-indigo-300'
                            : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Webhook size={14} />
                        <span>Discord</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCloudChannel('telegram')}
                        disabled={isRunning}
                        className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                          cloudChannel === 'telegram'
                            ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                            : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <MessageCircle size={14} />
                        <span>Telegram</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCloudChannel('whatsapp')}
                        disabled={isRunning}
                        className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                          cloudChannel === 'whatsapp'
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                            : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Phone size={14} />
                        <span>WhatsApp</span>
                      </button>
                    </div>
                  </div>

                  {/* Discord Fields */}
                  {cloudChannel === 'discord' && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label htmlFor="discord-webhook" className="mb-1 block text-xs font-medium text-slate-300">
                          Discord Webhook URL
                        </label>
                        <input
                          id="discord-webhook"
                          type="url"
                          value={discordWebhookUrl}
                          onChange={(e) => setDiscordWebhookUrl(e.target.value)}
                          placeholder="https://discord.com/api/webhooks/..."
                          disabled={isRunning}
                          className="input text-xs"
                        />
                      </div>
                      <div>
                        <label htmlFor="discord-username" className="mb-1 block text-xs font-medium text-slate-300">
                          Sender Name (optional)
                        </label>
                        <input
                          id="discord-username"
                          type="text"
                          value={discordUsername}
                          onChange={(e) => setDiscordUsername(e.target.value)}
                          placeholder="Evolve Bot"
                          disabled={isRunning}
                          className="input text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {/* Telegram Fields */}
                  {cloudChannel === 'telegram' && (
                    <div className="space-y-3">
                      {hasServerTelegramBot && (
                        <label className="flex items-center gap-2 text-xs text-sky-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={useServerTelegramBot}
                            onChange={(e) => setUseServerTelegramBot(e.target.checked)}
                            disabled={isRunning}
                            className="h-4 w-4 rounded border-slate-600 bg-slate-800 text-sky-500"
                          />
                          <span>Use Evolve server&apos;s configured Telegram Bot</span>
                        </label>
                      )}
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {!useServerTelegramBot && (
                          <div>
                            <label htmlFor="telegram-token" className="mb-1 block text-xs font-medium text-slate-300">
                              Bot Token (from @BotFather)
                            </label>
                            <input
                              id="telegram-token"
                              type="password"
                              value={telegramBotToken}
                              onChange={(e) => setTelegramBotToken(e.target.value)}
                              placeholder="123456789:ABCdef..."
                              disabled={isRunning}
                              className="input text-xs"
                            />
                          </div>
                        )}
                        <div className={useServerTelegramBot ? 'sm:col-span-2' : ''}>
                          <label htmlFor="telegram-chat-id" className="mb-1 block text-xs font-medium text-slate-300">
                            Target Chat ID or @channel
                          </label>
                          <input
                            id="telegram-chat-id"
                            type="text"
                            value={telegramChatId}
                            onChange={(e) => setTelegramChatId(e.target.value)}
                            placeholder="e.g. 123456789 or @mychannel"
                            disabled={isRunning}
                            className="input text-xs"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* WhatsApp Business Cloud API Fields */}
                  {cloudChannel === 'whatsapp' && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label htmlFor="wa-phone-id" className="mb-1 block text-xs font-medium text-slate-300">
                          Phone Number ID
                        </label>
                        <input
                          id="wa-phone-id"
                          type="text"
                          value={waPhoneNumberId}
                          onChange={(e) => setWaPhoneNumberId(e.target.value)}
                          placeholder="Meta Phone Number ID"
                          disabled={isRunning}
                          className="input text-xs"
                        />
                      </div>
                      <div>
                        <label htmlFor="wa-token" className="mb-1 block text-xs font-medium text-slate-300">
                          Cloud API Token
                        </label>
                        <input
                          id="wa-token"
                          type="password"
                          value={waAccessToken}
                          onChange={(e) => setWaAccessToken(e.target.value)}
                          placeholder="Meta Bearer Token"
                          disabled={isRunning}
                          className="input text-xs"
                        />
                      </div>
                      <div>
                        <label htmlFor="wa-recipient" className="mb-1 block text-xs font-medium text-slate-300">
                          Recipient Phone
                        </label>
                        <input
                          id="wa-recipient"
                          type="tel"
                          value={waRecipientPhone}
                          onChange={(e) => setWaRecipientPhone(e.target.value)}
                          placeholder="e.g. 201012345678"
                          disabled={isRunning}
                          className="input text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Message Body */}
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor="auto-sender-message" className="block text-sm font-medium text-slate-300">
                    Message
                  </label>
                  {senderMode === 'cloud' && (
                    <span className="text-[11px] text-slate-400">
                      Supports <code className="text-sky-300">{'{{n}}'}</code> /{' '}
                      <code className="text-sky-300">{'{{total}}'}</code> placeholders
                    </span>
                  )}
                </div>
                <textarea
                  id="auto-sender-message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={
                    senderMode === 'cloud'
                      ? 'Type your message... e.g. Reminder #{{n}} of {{total}}'
                      : 'Type the message to paste and send...'
                  }
                  rows={3}
                  disabled={isRunning}
                  className="input min-h-[96px] resize-y"
                />
              </div>

              {/* Count, Delay & Countdown */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="auto-sender-count" className="mb-1.5 block text-sm font-medium text-slate-300">
                    Message Count ({senderMode === 'cloud' ? '1–100' : '1–1000'})
                  </label>
                  <input
                    id="auto-sender-count"
                    type="number"
                    min={1}
                    max={senderMode === 'cloud' ? 100 : 1000}
                    step={1}
                    value={count}
                    onChange={(e) => setCount(e.target.value)}
                    onBlur={() => {
                      const maxC = senderMode === 'cloud' ? 100 : 1000;
                      setCount(String(Math.max(1, Math.min(maxC, Math.round(Number(count) || 5)))));
                    }}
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
                    min={senderMode === 'cloud' ? 0.25 : 0.001}
                    max={60}
                    step="any"
                    value={delayBetween}
                    onChange={(e) => setDelayBetween(e.target.value)}
                    onBlur={() => {
                      const minD = senderMode === 'cloud' ? 0.25 : 0.001;
                      const defD = senderMode === 'cloud' ? 1 : 0.5;
                      const n = Number(delayBetween);
                      setDelayBetween(
                        String(Math.max(minD, Math.min(60, Number.isFinite(n) && n > 0 ? n : defD)))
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
                    min={senderMode === 'cloud' ? 0 : 1}
                    max={60}
                    step={1}
                    value={countdown}
                    onChange={(e) => setCountdown(e.target.value)}
                    onBlur={() => {
                      const minCd = senderMode === 'cloud' ? 0 : 1;
                      const defCd = senderMode === 'cloud' ? 0 : 5;
                      const n = Number(countdown);
                      setCountdown(
                        String(Math.max(minCd, Math.min(60, Number.isFinite(n) ? Math.round(n) : defCd)))
                      );
                    }}
                    disabled={isRunning}
                    className="input"
                  />
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex gap-3 pt-1">
                <button
                  type="submit"
                  disabled={isRunning || (senderMode === 'pc' && !agentOnline)}
                  className="btn-primary flex-1 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Send size={17} />
                  <span>{isRunning ? 'Sending...' : 'Start Sending'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleStop()}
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

            {/* Instructions */}
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/40 p-3.5 text-xs leading-relaxed text-slate-400">
              <ShieldAlert size={16} className="mt-0.5 shrink-0 text-sky-400" />
              {senderMode === 'cloud' ? (
                <div>
                  <p>
                    <strong className="text-slate-200">Mobile &amp; Web API Mode:</strong> Credentials
                    stay in memory only for your current tab and are dispatched through Evolve&apos;s
                    authenticated backend directly to official Discord, Telegram, or Meta WhatsApp servers.
                  </p>
                </div>
              ) : (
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
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
