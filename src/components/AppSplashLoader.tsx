'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';

/**
 * Minimal startup splash loader for EVOLVE.
 * Displays a brief, restrained logo fade once per browser session, honoring
 * reduced-motion preferences cleanly without decorative glow layers.
 */
export default function AppSplashLoader() {
  const [visible, setVisible] = useState(true);
  const [mounted, setMounted] = useState(true);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const alreadyShown = sessionStorage.getItem('evolve_intro_shown');
      const isAndroidShell = Boolean((window as any).EvolveAndroid);
      if (alreadyShown === 'true' || isAndroidShell) {
        setMounted(false);
        return;
      }
    }

    let isSubscribed = true;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      setVisible(false);
      try {
        sessionStorage.setItem('evolve_intro_shown', 'true');
      } catch {}
      setMounted(false);
      return () => {
        isSubscribed = false;
      };
    }

    const finishSplash = () => {
      if (!isSubscribed) return;
      setVisible(false);
      try {
        sessionStorage.setItem('evolve_intro_shown', 'true');
      } catch {}
      setTimeout(() => {
        if (isSubscribed) setMounted(false);
      }, 150);
    };

    const maxSafety = setTimeout(finishSplash, 180);

    return () => {
      isSubscribed = false;
      clearTimeout(maxSafety);
    };
  }, []);

  if (!mounted) return null;

  return (
    <div
      role="status"
      aria-label="Loading Evolve"
      data-passive-overlay="true"
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-[var(--bg-canvas)] select-none transition-opacity duration-200 ease-out ${
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
    >
      <div className="flex flex-col items-center gap-3">
        <div className="h-16 w-16 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <Image
            src="/logo-lg.webp"
            alt="Evolve"
            width={64}
            height={64}
            priority
            className="h-full w-full object-cover select-none"
            draggable={false}
          />
        </div>
        <span className="text-base font-semibold tracking-[-0.02em] text-zinc-100">
          Evolve
        </span>
      </div>
    </div>
  );
}
