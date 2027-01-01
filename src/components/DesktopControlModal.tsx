'use client';

import React, { useEffect, useState } from 'react';
import {
  Shield,
  X,
  Plus,
  Trash2,
  Monitor,
  Globe,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Power,
  PictureInPicture2,
  Bell,
  Download,
} from 'lucide-react';
import {
  getDesktopStatus,
  saveDesktopConfig,
  listDesktopRunningApps,
  setDesktopAutostart,
  setDesktopMiniTimerVisible,
  type DesktopConfig,
  type DesktopStatusResponse,
} from '@/lib/desktop-bridge';

interface DesktopControlModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const DEFAULT_CONFIG: DesktopConfig = {
  blockedApps: [],
  allowedApps: [],
  blockWebsitesDuringFocus: true,
  blockedWebsites: [],
  resetShieldEnabled: false,
  closeToTray: true,
  showMiniOnFocus: true,
  notificationsEnabled: true,
};

export default function DesktopControlModal({ isOpen, onClose }: DesktopControlModalProps) {
  const [status, setStatus] = useState<DesktopStatusResponse | null>(null);
  const [config, setConfig] = useState<DesktopConfig>(DEFAULT_CONFIG);
  const [runningApps, setRunningApps] = useState<string[]>([]);
  const [newBlockedApp, setNewBlockedApp] = useState('');
  const [newAllowedApp, setNewAllowedApp] = useState('');
  const [newWebsite, setNewWebsite] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [autostart, setAutostart] = useState(false);
  const [miniVisible, setMiniVisible] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<{ version: string; url: string } | null>(null);

  const loadAll = async () => {
    const [st, apps] = await Promise.all([getDesktopStatus(), listDesktopRunningApps()]);
    if (st) {
      setStatus(st);
      setConfig(st.config);
      setAutostart(st.autostartEnabled);
      setMiniVisible(st.miniVisible);
    }
    setRunningApps(apps);
  };

  useEffect(() => {
    if (!isOpen) return;
    void loadAll();
    // Check GitHub latest-windows release for updates silently
    void fetch(
      'https://github.com/Aabanoub/bibo-platform/releases/download/latest-windows/version.json'
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { version?: string; exeUrl?: string } | null) => {
        if (data?.version && data?.exeUrl) {
          setUpdateInfo({ version: data.version, url: data.exeUrl });
        }
      })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const normalizeExe = (raw: string) => {
    const s = raw.trim().toLowerCase();
    if (!s) return '';
    return s.endsWith('.exe') ? s : `${s}.exe`;
  };

  const handleSave = async (nextConfig = config) => {
    setSaving(true);
    try {
      const updated = await saveDesktopConfig(nextConfig);
      if (updated) {
        setStatus((prev) => (prev ? { ...prev, focus: updated.focus, config: updated.config } : updated));
        setConfig(updated.config);
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  const toggleAutostart = async () => {
    const next = !autostart;
    try {
      const res = await setDesktopAutostart(next);
      setAutostart(res);
    } catch {
      // ignore
    }
  };

  const toggleMini = async () => {
    const next = await setDesktopMiniTimerVisible(!miniVisible);
    setMiniVisible(next);
  };

  const hasNewUpdate = Boolean(updateInfo && status && updateInfo.version !== status.version);

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#0b1120] border border-slate-700/70 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Monitor className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Windows PC Controls</h2>
              <p className="text-xs text-slate-400">
                App Blocker · Website Shield · Mini Timer · v{status?.version || '1.0.0'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Update banner if newer version exists */}
          {hasNewUpdate && updateInfo && (
            <div className="p-3 rounded-xl bg-blue-500/15 border border-blue-500/40 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-blue-200">
                <Download className="w-4 h-4 text-blue-400 shrink-0" />
                <span>
                  Evolve Windows <strong>v{updateInfo.version}</strong> is available.
                </span>
              </div>
              <a
                href={updateInfo.url}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shrink-0"
              >
                Download
              </a>
            </div>
          )}

          {/* Status strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Study Lockdown</p>
              <p className="text-sm font-bold mt-1 text-white">
                {status?.focus.active ? 'Active' : 'Unlocked'}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Apps Blocked</p>
              <p className="text-sm font-bold mt-1 text-emerald-400">
                {status?.focus.blockedCount ?? 0}
                {status?.focus.lastBlockedApp ? ` (${status.focus.lastBlockedApp})` : ''}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Website Shield</p>
              <p className="text-sm font-bold mt-1 text-white flex items-center gap-1.5">
                {status?.focus.hostsStatus === 'needs_admin' ? (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-amber-300 text-xs">Run as Admin</span>
                  </>
                ) : status?.focus.hostsStatus === 'active' ? (
                  <span className="text-emerald-400">Active</span>
                ) : (
                  <span className="text-slate-300">Ready</span>
                )}
              </p>
            </div>
          </div>

          {/* Quick toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={toggleMini}
              className={`p-3 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                miniVisible
                  ? 'bg-blue-500/15 border-blue-500/40 text-blue-200'
                  : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <PictureInPicture2 className="w-4 h-4 shrink-0" />
              <div>
                <div className="text-xs font-bold">Floating Mini Timer</div>
                <div className="text-[11px] opacity-75">
                  {miniVisible ? 'Visible on top' : 'Click to show corner widget'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={toggleAutostart}
              className={`p-3 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                autostart
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                  : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <Power className="w-4 h-4 shrink-0" />
              <div>
                <div className="text-xs font-bold">Launch on Windows Startup</div>
                <div className="text-[11px] opacity-75">{autostart ? 'Enabled' : 'Disabled'}</div>
              </div>
            </button>
          </div>

          {/* Behavior checkboxes */}
          <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-2.5 text-xs">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-slate-200 flex items-center gap-2">
                <Bell className="w-3.5 h-3.5 text-blue-400" />
                Native Windows Notifications
              </span>
              <input
                type="checkbox"
                checked={config.notificationsEnabled}
                onChange={(e) => setConfig({ ...config, notificationsEnabled: e.target.checked })}
                className="accent-blue-500 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-slate-200">Keep running in System Tray when closed</span>
              <input
                type="checkbox"
                checked={config.closeToTray}
                onChange={(e) => setConfig({ ...config, closeToTray: e.target.checked })}
                className="accent-blue-500 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-slate-200">Auto-show Mini Timer during Study Lockdown</span>
              <input
                type="checkbox"
                checked={config.showMiniOnFocus}
                onChange={(e) => setConfig({ ...config, showMiniOnFocus: e.target.checked })}
                className="accent-blue-500 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-slate-200 flex items-center gap-2">
                <Globe className="w-3.5 h-3.5 text-amber-400" />
                Block distracting websites during Study Lockdown
              </span>
              <input
                type="checkbox"
                checked={config.blockWebsitesDuringFocus}
                onChange={(e) =>
                  setConfig({ ...config, blockWebsitesDuringFocus: e.target.checked })
                }
                className="accent-blue-500 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-rose-200 flex items-center gap-2">
                <Shield className="w-3.5 h-3.5 text-rose-400" />
                Reset Mode Adult-Site Shield (always on)
              </span>
              <input
                type="checkbox"
                checked={config.resetShieldEnabled}
                onChange={(e) => setConfig({ ...config, resetShieldEnabled: e.target.checked })}
                className="accent-rose-500 w-4 h-4"
              />
            </label>
          </div>

          {/* Blocked Apps */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Blocked Apps During Study ({config.blockedApps.length})
              </h3>
              <button
                type="button"
                onClick={loadAll}
                className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                Refresh open apps
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newBlockedApp}
                onChange={(e) => setNewBlockedApp(e.target.value)}
                placeholder="e.g. discord.exe or steam"
                className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => {
                  const exe = normalizeExe(newBlockedApp);
                  if (!exe || config.blockedApps.includes(exe)) return;
                  setConfig({ ...config, blockedApps: [...config.blockedApps, exe] });
                  setNewBlockedApp('');
                }}
                className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Block
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {config.blockedApps.map((app) => (
                <span
                  key={app}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-200 text-[11px]"
                >
                  {app}
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        blockedApps: config.blockedApps.filter((a) => a !== app),
                      })
                    }
                    aria-label={`Remove ${app}`}
                  >
                    <Trash2 className="w-3 h-3 hover:text-white" />
                  </button>
                </span>
              ))}
            </div>
            {runningApps.length > 0 && (
              <div className="pt-1">
                <p className="text-[11px] text-slate-400 mb-1.5">Quick-block currently open apps:</p>
                <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                  {runningApps
                    .filter((a) => !config.blockedApps.includes(a) && !config.allowedApps.includes(a))
                    .slice(0, 24)
                    .map((app) => (
                      <button
                        key={app}
                        type="button"
                        onClick={() =>
                          setConfig({ ...config, blockedApps: [...config.blockedApps, app] })
                        }
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-600/30 border border-slate-700 text-[10px] text-slate-300"
                      >
                        + {app}
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Allowed Apps */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Always Allowed Apps ({config.allowedApps.length})
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={newAllowedApp}
                onChange={(e) => setNewAllowedApp(e.target.value)}
                placeholder="e.g. code.exe or winword"
                className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => {
                  const exe = normalizeExe(newAllowedApp);
                  if (!exe || config.allowedApps.includes(exe)) return;
                  setConfig({ ...config, allowedApps: [...config.allowedApps, exe] });
                  setNewAllowedApp('');
                }}
                className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Allow
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {config.allowedApps.map((app) => (
                <span
                  key={app}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-[11px]"
                >
                  {app}
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        allowedApps: config.allowedApps.filter((a) => a !== app),
                      })
                    }
                    aria-label={`Remove ${app}`}
                  >
                    <Trash2 className="w-3 h-3 hover:text-white" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* Blocked Websites */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Blocked Websites ({config.blockedWebsites.length})
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={newWebsite}
                onChange={(e) => setNewWebsite(e.target.value)}
                placeholder="e.g. youtube.com or tiktok.com"
                className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-500"
              />
              <button
                type="button"
                onClick={() => {
                  const d = newWebsite
                    .trim()
                    .toLowerCase()
                    .replace(/^https?:\/\//, '')
                    .replace(/^www\./, '')
                    .split('/')[0];
                  if (!d || !d.includes('.') || config.blockedWebsites.includes(d)) return;
                  setConfig({ ...config, blockedWebsites: [...config.blockedWebsites, d] });
                  setNewWebsite('');
                }}
                className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {config.blockedWebsites.map((site) => (
                <span
                  key={site}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-200 text-[11px]"
                >
                  {site}
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        blockedWebsites: config.blockedWebsites.filter((w) => w !== site),
                      })
                    }
                    aria-label={`Remove ${site}`}
                  >
                    <Trash2 className="w-3 h-3 hover:text-white" />
                  </button>
                </span>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">
              Note: Website blocking updates your Windows hosts file cleanly inside a reversible Evolve section. App blocking works without Admin; website blocking requires running Evolve as Administrator.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-800 flex items-center justify-between gap-3 bg-slate-950/60">
          <div className="text-xs text-emerald-400 flex items-center gap-1.5">
            {savedNotice && (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Saved to PC</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
            >
              Close
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-bold"
            >
              {saving ? 'Saving...' : 'Save PC Rules'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
