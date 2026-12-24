'use client';

import React, { useEffect, useState } from 'react';
import { resolveSeasonalOverride } from '@/lib/platform-design';
import { usePlatformDesign } from '@/context/PlatformDesignContext';

interface SnowflakeSpec {
  id: number;
  leftPct: number;
  sizePx: number;
  durationSec: number;
  delaySec: number;
  opacity: number;
}

const SNOWFLAKES: SnowflakeSpec[] = Array.from({ length: 28 }, (_, i) => ({
  id: i,
  leftPct: (i * 37 + 11) % 100,
  sizePx: 3 + (i % 4) * 1.5,
  durationSec: 9 + (i % 7) * 2.2,
  delaySec: -((i * 1.7) % 12),
  opacity: 0.28 + (i % 5) * 0.1,
}));

/**
 * Renders a gentle snowfall overlay governed by the owner's seasonal override
 * (`auto` = Dec 20 to Jan 15, `on` = always visible, `off` = hidden).
 */
export default function SeasonalSnowOverlay() {
  const { design } = usePlatformDesign();
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced && resolveSeasonalOverride(design.snow_mode, new Date())) {
      setActive(true);
    } else {
      setActive(false);
    }
  }, [design.snow_mode]);

  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden select-none"
    >
      {/* Subtle festive warm gold & winter sky ambient top glow */}
      <div className="absolute -top-20 left-1/4 h-40 w-96 rounded-full bg-amber-300/10 blur-3xl" />
      <div className="absolute -top-20 right-1/4 h-40 w-96 rounded-full bg-sky-300/10 blur-3xl" />

      {SNOWFLAKES.map((flake) => (
        <span
          key={flake.id}
          className="evolve-snowflake absolute -top-4 rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.65)]"
          style={{
            left: `${flake.leftPct}%`,
            width: `${flake.sizePx}px`,
            height: `${flake.sizePx}px`,
            opacity: flake.opacity,
            animationDuration: `${flake.durationSec}s`,
            animationDelay: `${flake.delaySec}s`,
          }}
        />
      ))}
    </div>
  );
}
