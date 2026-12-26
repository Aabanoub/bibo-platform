'use client';

import { useEffect, useState } from 'react';
import { Wrench, RefreshCw, LogOut, ShieldAlert } from 'lucide-react';
import { createClient } from '@/lib/supabase';

/**
 * Displays the live maintenance or per-account lock notice fetched from
 * `/api/platform/config`, allowing the user to re-check status or sign out.
 */
export default function MaintenancePage() {
  const supabase = createClient();
  const [checking, setChecking] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [statusMessage, setStatusMessage] = useState(
    'Your workspace is temporarily unavailable while updates are applied. Your data remains safely stored.'
  );
  const [eta, setEta] = useState('');
  const [isAccountLock, setIsAccountLock] = useState(false);

  useEffect(() => {
    let active = true;

    const syncMaintenanceStatus = () => {
      fetch('/api/platform/config', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((cfg) => {
          if (!active || !cfg) return;
          if (!cfg.userLocked && !cfg.maintenanceMode) {
            window.location.href = '/';
            return;
          }
          if (cfg.userLocked) {
            setIsAccountLock(true);
            setStatusMessage(
              cfg.lockedReason ||
                'Your account access is temporarily paused by the administrator.'
            );
          } else {
            setIsAccountLock(false);
            if (cfg.maintenanceMessage) setStatusMessage(cfg.maintenanceMessage);
          }
          setEta(cfg.maintenanceEta || '');
        })
        .catch(() => {});
    };

    syncMaintenanceStatus();

    const channel = supabase
      .channel('platform_controls_live')
      .on('broadcast', { event: 'controls_updated' }, () => {
        syncMaintenanceStatus();
      })
      .subscribe();

    window.addEventListener('focus', syncMaintenanceStatus);
    const poll = setInterval(syncMaintenanceStatus, 5_000);

    return () => {
      active = false;
      clearInterval(poll);
      window.removeEventListener('focus', syncMaintenanceStatus);
      void supabase.removeChannel(channel);
    };
  }, [supabase]);

  const handleRefresh = () => {
    setChecking(true);
    setTimeout(() => {
      window.location.href = '/';
    }, 500);
  };

  const handleSignOut = async () => {
    setLoggingOut(true);
    try {
      await supabase.auth.signOut();
      window.location.href = '/login';
    } catch {
      window.location.href = '/login';
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] p-4 text-center">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 shadow-lg">
        <div className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/15 text-amber-400">
          {isAccountLock ? (
            <ShieldAlert size={26} strokeWidth={1.75} />
          ) : (
            <Wrench size={26} strokeWidth={1.75} />
          )}
        </div>

        <div className="space-y-2">
          <span className="inline-block rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider text-amber-400">
            {isAccountLock ? 'Account Restricted' : 'Scheduled Maintenance'}
          </span>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-100">
            {isAccountLock ? 'Account Access Paused' : 'Maintenance in Progress'}
          </h1>
          <p className="text-sm leading-relaxed text-zinc-400">{statusMessage}</p>
        </div>

        {eta && (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3 text-xs text-zinc-300">
            Estimated return: <strong className="text-zinc-100">{eta}</strong>
          </div>
        )}

        <div className="flex flex-col items-center gap-3 pt-2 sm:flex-row">
          <button
            onClick={handleRefresh}
            disabled={checking}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <RefreshCw size={15} strokeWidth={1.75} className={checking ? 'animate-spin' : ''} />
            <span>{checking ? 'Checking...' : 'Check Status'}</span>
          </button>

          <button
            onClick={handleSignOut}
            disabled={loggingOut}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-[var(--bg-elevated)] hover:text-zinc-100 disabled:opacity-50 sm:w-auto"
          >
            <LogOut size={15} strokeWidth={1.75} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
}
