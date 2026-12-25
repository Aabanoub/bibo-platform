'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import PopupCanvasStage from '@/components/PopupCanvasStage';
import { useNavigation } from '@/context/NavigationContext';
import type { PopupBroadcast } from '@/lib/broadcast-types';

/**
 * Global authenticated popup overlay displaying active owner-designed broadcast
 * messages (text, shapes, images, videos, CTA buttons) across Evolve screens.
 */
export default function GlobalPopupOverlay() {
  const router = useRouter();
  const { authReady, currentUser, isStudyLockdownActive } = useNavigation();
  const [queue, setQueue] = useState<PopupBroadcast[]>([]);

  const lastFetchRef = React.useRef<number>(0);

  const fetchActiveBroadcasts = useCallback(async (force = false) => {
    if (!authReady || !currentUser?.id || isStudyLockdownActive) return;
    const now = Date.now();
    if (!force && now - lastFetchRef.current < 5 * 60 * 1000) return;
    lastFetchRef.current = now;

    try {
      const res = await fetch('/api/broadcasts/active', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.broadcasts)) {
        // Filter out broadcasts already dismissed in this browser session (prevents 'always' spam on focus)
        let sessionDismissed = new Set<string>();
        try {
          const raw = sessionStorage.getItem('evolve_dismissed_popups_session');
          if (raw) sessionDismissed = new Set(JSON.parse(raw));
        } catch {}
        setQueue(
          data.broadcasts.filter((b: PopupBroadcast) => !sessionDismissed.has(b.id))
        );
      }
    } catch {
      // Ignore transient offline errors
    }
  }, [authReady, currentUser?.id, isStudyLockdownActive]);

  useEffect(() => {
    fetchActiveBroadcasts(true);

    const onFocus = () => {
      fetchActiveBroadcasts(false);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [fetchActiveBroadcasts]);

  const current = queue[0];
  if (!current || isStudyLockdownActive) return null;

  /** Marks the current popup as dismissed both locally (for this session) and on Supabase. */
  const handleDismiss = async () => {
    const dismissedId = current.id;
    setQueue((prev) => prev.filter((item) => item.id !== dismissedId));
    try {
      const raw = sessionStorage.getItem('evolve_dismissed_popups_session');
      const arr = raw ? (JSON.parse(raw) as string[]) : [];
      if (!arr.includes(dismissedId)) arr.push(dismissedId);
      sessionStorage.setItem('evolve_dismissed_popups_session', JSON.stringify(arr));
    } catch {}
    try {
      await fetch('/api/broadcasts/active', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ broadcastId: dismissedId }),
      });
    } catch {
      // Non-fatal
    }
  };

  /** Executes a CTA button navigation after closing the popup. */
  const handleActionClick = async (href?: string) => {
    await handleDismiss();
    if (!href) return;
    if (href.startsWith('/')) {
      router.push(href);
    } else if (/^https?:\/\//i.test(href)) {
      window.open(href, '_blank', 'noopener,noreferrer');
    }
  };

  const backdropClass =
    current.backdrop_style === 'neon-glow'
      ? 'bg-slate-950/80 backdrop-blur-md'
      : current.backdrop_style === 'soft-tint'
      ? 'bg-black/60 backdrop-blur-sm'
      : 'bg-black/75 backdrop-blur-md';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={current.title || 'Platform Announcement'}
      className={`fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-6 overflow-y-auto overscroll-contain animate-fade-in ${backdropClass}`}
    >
      <div
        className="relative w-full max-h-[90dvh] overflow-y-auto overscroll-contain my-auto pt-3 pr-2"
        style={{ maxWidth: `${Math.min(820, current.canvas_width || 680)}px` }}
      >
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close announcement"
          className="absolute -right-1 -top-1 z-30 flex h-9 w-9 items-center justify-center rounded-full border border-slate-700 bg-slate-900/95 text-slate-200 shadow-xl transition hover:bg-slate-800 hover:text-white active:scale-95 sm:-right-3 sm:-top-3"
        >
          <X size={18} aria-hidden="true" />
        </button>

        <PopupCanvasStage
          canvasWidth={current.canvas_width}
          canvasHeight={current.canvas_height}
          background={current.background}
          elements={current.elements}
          borderColor={current.border_color}
          borderRadius={current.border_radius}
          interactive={false}
          onActionClick={handleActionClick}
        />

        {queue.length > 1 && (
          <div className="mt-2 text-center text-xs font-semibold text-slate-300">
            1 of {queue.length} announcements
          </div>
        )}
      </div>
    </div>
  );
}
