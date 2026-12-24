'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { resolveSeasonalOverride } from '@/lib/platform-design';
import { usePlatformDesign } from '@/context/PlatformDesignContext';

interface EvolveLogoMarkProps {
  size?: 28 | 32 | 64;
  className?: string;
}

/**
 * Renders the platform brand logo badge with owner-configurable custom logo/branding
 * and seasonal Santa hat override (`auto`, `on`, or `off`).
 */
export default function EvolveLogoMark({ size = 32, className = '' }: EvolveLogoMarkProps) {
  const { design } = usePlatformDesign();
  const [showHat, setShowHat] = useState(false);

  useEffect(() => {
    setShowHat(resolveSeasonalOverride(design.santa_hat_mode, new Date()));
  }, [design.santa_hat_mode]);

  const boxSizeClass =
    size === 64
      ? 'h-16 w-16 rounded-2xl shadow-xl shadow-purple-500/25'
      : size === 28
      ? 'h-7 w-7 rounded-lg shadow-sm shadow-purple-500/20'
      : 'h-8 w-8 rounded-xl shadow-md shadow-purple-500/20';

  const innerRadius =
    size === 64 ? 'rounded-2xl' : size === 28 ? 'rounded-lg' : 'rounded-xl';

  const hatPositionClass =
    size === 64
      ? '-top-4 -left-3.5 w-11 h-9'
      : size === 28
      ? '-top-2.5 -left-2 w-6 h-5'
      : '-top-2.5 -left-2 w-6 h-5';

  return (
    <div
      className={`relative flex items-center justify-center border border-purple-500/30 bg-[#0f172a] shrink-0 ${boxSizeClass} ${className}`}
    >
      <div className={`w-full h-full overflow-hidden ${innerRadius}`}>
        {!design.logo_url || design.logo_url === '/logo-sm.webp' ? (
          <Image
            src="/logo-sm.webp"
            alt={design.brand_name || 'Evolve'}
            width={size}
            height={size}
            priority
            className="w-full h-full object-cover"
          />
        ) : (
          <img
            src={design.logo_url}
            alt={design.brand_name || 'Evolve'}
            className="w-full h-full object-cover"
          />
        )}
      </div>

      {showHat && (
        <svg
          aria-hidden="true"
          viewBox="0 0 48 40"
          className={`pointer-events-none absolute -rotate-[18deg] drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)] z-20 ${hatPositionClass}`}
        >
          {/* Red Santa Hat Crown */}
          <path
            d="M8 29 C11 14, 24 4, 38 11 C40 12, 39 15, 36 16 C31 18, 28 21, 32 29 Z"
            fill="#dc2626"
            stroke="#991b1b"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Subtle darker shading fold */}
          <path
            d="M26 11 C31 12, 34 15, 32 27 L27 27 C28 19, 25 14, 22 12 Z"
            fill="#b91c1c"
            opacity="0.7"
          />
          {/* Fluffy white fur brim */}
          <rect
            x="4"
            y="26"
            width="30"
            height="8.5"
            rx="4.25"
            fill="#f8fafc"
            stroke="#e2e8f0"
            strokeWidth="1"
          />
          {/* Fluffy white pom-pom */}
          <circle
            cx="39"
            cy="14.5"
            r="5"
            fill="#ffffff"
            stroke="#e2e8f0"
            strokeWidth="1"
          />
        </svg>
      )}
    </div>
  );
}
