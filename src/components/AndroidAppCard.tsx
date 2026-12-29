'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Smartphone,
  Download,
  RefreshCw,
  Link2,
  Bell,
  LayoutGrid,
  Copy,
  Check,
  Trash2,
  ChevronDown,
  ExternalLink,
  AlertCircle,
  Shield,
} from 'lucide-react';
import {
  isAndroidFocusBlockerAvailable,
  openAndroidFocusBlocker,
} from '@/lib/android-focus-blocker';
import {
  APK_DOWNLOAD_URL,
  APK_RELEASES_PAGE_URL,
  LATEST_APK_VERSION_NAME,
} from '@/lib/mobile-sync';
import { useNavigation } from '@/context/NavigationContext';

interface PairedAndroidDevice {
  id: string;
  device_label: string;
  last_sync_at: string | null;
  created_at: string;
}

/**
 * Settings card for downloading the Evolve Android APK, checking live web & APK
 * updates inside the app, and pairing Android Home Screen Widgets + Native Notifications
 * with the same Supabase database.
 */
export default function AndroidAppCard() {
  const { isOwner } = useNavigation();
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<PairedAndroidDevice[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [issuingToken, setIssuingToken] = useState(false);
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [issuedDeepLink, setIssuedDeepLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [hasAndroidBlocker, setHasAndroidBlocker] = useState(false);
  const [hasResetMode, setHasResetMode] = useState(false);
  useEffect(() => {
    setHasAndroidBlocker(isAndroidFocusBlockerAvailable());
    setHasResetMode(
      typeof window !== 'undefined' &&
        typeof (window as unknown as { EvolveAndroid?: { openResetMode?: () => void } }).EvolveAndroid?.openResetMode === 'function'
    );
  }, []);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    setLoadingDevices(true);
    try {
      const res = await fetch('/api/mobile/token');
      const json = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(json.devices)) {
        setDevices(json.devices as PairedAndroidDevice[]);
      }
    } catch {
      // ignore initial check errors
    } finally {
      setLoadingDevices(false);
    }
  }, []);

  useEffect(() => {
    if (isOwner && open) {
      void loadDevices();
    }
  }, [isOwner, open, loadDevices]);

  if (!isOwner) {
    return null;
  }

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateStatus(null);
    setError(null);
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update().catch(() => {});
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        }
      }
      const res = await fetch('/api/mobile/version', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error('Could not check server version');
      setUpdateStatus(
        `Synced with live build (${json.webBuildId || 'latest'}) • Latest Android APK v${
          json.latestApkVersionName || LATEST_APK_VERSION_NAME
        }`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Update check failed');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handlePairAndroidDevice = async () => {
    if (issuingToken) return;
    setIssuingToken(true);
    setError(null);
    setCopied(false);
    try {
      const res = await fetch('/api/mobile/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceLabel: 'Android Phone' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not generate pairing token');

      setIssuedToken(json.token || null);
      setIssuedDeepLink(json.deepLink || null);
      await loadDevices();

      if (json.deepLink && typeof window !== 'undefined' && /Android/i.test(navigator.userAgent)) {
        window.location.href = json.deepLink;
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to connect Android device');
    } finally {
      setIssuingToken(false);
    }
  };

  const handleCopyToken = async () => {
    if (!issuedToken || typeof navigator === 'undefined' || !navigator.clipboard) return;
    await navigator.clipboard.writeText(issuedToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleRevokeDevice = async (id: string) => {
    try {
      const res = await fetch(`/api/mobile/token?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setDevices((prev) => prev.filter((d) => d.id !== id));
      }
    } catch {
      // ignore
    }
  };

  return (
    <div
      id="android-companion"
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden transition-all duration-200"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between p-5 sm:p-6 text-left transition hover:bg-[var(--bg-elevated)]/40 select-none"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <Smartphone size={20} strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-white">Android APK, Widgets &amp; Alerts</h2>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                v{LATEST_APK_VERSION_NAME}
              </span>
            </div>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              Install Android app, enable Home Screen widgets, native alerts &amp; live updates
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0 ml-3">
          <div
            className={`flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-400 transition-transform duration-200 ${
              open ? 'rotate-180 text-white' : ''
            }`}
          >
            <ChevronDown size={16} />
          </div>
        </div>
      </button>

      {open && (
        <div className="px-5 sm:px-6 pb-6 pt-3 space-y-4 border-t border-[var(--border-subtle)] animate-fade-in">
          <p className="text-xs text-zinc-300 leading-relaxed">
            The Android APK uses the <strong>exact same database and Google/Email account</strong> as
            the website. Web UI &amp; AI features update automatically over the air; native updates
            below let you pair Home Screen widgets, background app notifications, or download a new
            APK release anytime.
          </p>

          {error && (
            <div className="p-3 rounded-xl bg-red-950/50 border border-red-800 text-red-300 text-xs flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {updateStatus && (
            <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-500/30 text-emerald-200 text-xs flex flex-wrap items-center justify-between gap-2">
              <span>{updateStatus}</span>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
              >
                Refresh App Now
              </button>
            </div>
          )}

          {/* Action Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <a
              href={APK_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] px-3.5 py-2.5 text-xs font-semibold text-white transition-colors"
            >
              <Download size={15} />
              <span>Download APK</span>
            </a>

            <button
              type="button"
              disabled={checkingUpdate}
              onClick={() => void handleCheckUpdate()}
              className="flex items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 px-3.5 py-2.5 text-xs font-semibold text-zinc-200 transition-colors"
            >
              <RefreshCw size={15} className={checkingUpdate ? 'animate-spin' : ''} />
              <span>{checkingUpdate ? 'Checking...' : 'Check for Updates'}</span>
            </button>

            <button
              type="button"
              disabled={issuingToken}
              onClick={() => void handlePairAndroidDevice()}
              className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-300 transition-colors"
            >
              <Link2 size={15} />
              <span>{issuingToken ? 'Connecting...' : 'Connect Widgets & Alerts'}</span>
            </button>
          </div>

          {hasAndroidBlocker && (
            <button
              type="button"
              onClick={() => openAndroidFocusBlocker()}
              className="w-full flex items-center justify-center gap-2 rounded-xl border border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/20 px-3.5 py-2.5 text-xs font-semibold text-blue-300 transition-colors"
            >
              <Shield size={15} />
              <span>Focus App Shield — Choose Allowed Apps (Lock All Others)</span>
            </button>
          )}

          {hasResetMode && (
            <button
              type="button"
              onClick={() =>
                (window as unknown as { EvolveAndroid?: { openResetMode?: () => void } }).EvolveAndroid?.openResetMode?.()
              }
              className="w-full flex items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2.5 text-xs font-semibold text-emerald-300 transition-colors"
            >
              <Shield size={15} />
              <span>Reset Mode — Biometric Lock (Owner Beta)</span>
            </button>
          )}

          <div className="flex flex-wrap items-center gap-4 text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <LayoutGrid size={13} className="text-blue-400" />
              <span>5 Widgets: Exam Countdown, Tasks, Habits, Finance &amp; Quick Bar</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Bell size={13} className="text-amber-400" />
              <span>Native Android task &amp; exam background alerts</span>
            </span>
            <a
              href={APK_RELEASES_PAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-blue-400 hover:underline ml-auto"
            >
              <span>Release notes</span>
              <ExternalLink size={12} />
            </a>
          </div>

          {/* Pairing Token Reveal (One-time Display) */}
          {issuedToken && (
            <div className="p-3.5 rounded-xl border border-emerald-500/35 bg-zinc-950 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-emerald-300">
                  Android Device Token Ready (tap Link on phone or paste in Evolve Android Setup)
                </p>
                {issuedDeepLink && (
                  <a
                    href={issuedDeepLink}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold shrink-0"
                  >
                    Open in Android App
                  </a>
                )}
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg bg-zinc-900 border border-zinc-800 px-3 py-1.5 text-[11px] text-zinc-200 font-mono">
                  {issuedToken}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyToken()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 font-medium shrink-0"
                >
                  {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Paired Devices */}
          <div className="space-y-2 pt-2 border-t border-zinc-800/80">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Linked Android Devices ({devices.length})
            </p>
            {loadingDevices ? (
              <p className="text-xs text-zinc-500">Checking linked devices...</p>
            ) : devices.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No Android widget tokens linked yet. Tap &ldquo;Connect Widgets &amp; Alerts&rdquo;
                to sync your widgets and notifications.
              </p>
            ) : (
              <div className="space-y-1.5">
                {devices.map((dev) => (
                  <div
                    key={dev.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-zinc-200 truncate">{dev.device_label}</p>
                      <p className="text-[11px] text-zinc-500">
                        {dev.last_sync_at
                          ? `Last widget sync: ${new Date(dev.last_sync_at).toLocaleString()}`
                          : `Linked ${new Date(dev.created_at).toLocaleDateString()}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRevokeDevice(dev.id)}
                      aria-label={`Disconnect ${dev.device_label}`}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10"
                      title="Disconnect device"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
