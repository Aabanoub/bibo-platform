'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Sparkles, ArrowRight } from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import MobileBottomNav from '@/components/MobileBottomNav';
import GlobalActiveStudyGuard from '@/components/GlobalActiveStudyGuard';
import GlobalPopupOverlay from '@/components/GlobalPopupOverlay';
import { usePlatformDesign } from '@/context/PlatformDesignContext';
import type { BannerStyle } from '@/lib/platform-design';

const BANNER_STYLE_MAP: Record<BannerStyle, string> = {
  cyan: 'border-cyan-500/35 bg-cyan-500/12 text-cyan-200',
  purple: 'border-purple-500/35 bg-purple-500/12 text-purple-200',
  emerald: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200',
  amber: 'border-amber-500/35 bg-amber-500/12 text-amber-200',
  rose: 'border-rose-500/35 bg-rose-500/12 text-rose-200',
};

interface MainLayoutShellProps {
  children: React.ReactNode;
}

/**
 * Responsive application shell that renders full-bleed auth/maintenance
 * routes cleanly on mobile and desktop without dashboard margins, and wraps
 * authenticated pages in a `min-w-0` flex container to prevent horizontal cutoff.
 */
export default function MainLayoutShell({ children }: MainLayoutShellProps) {
  const pathname = usePathname();
  const { design } = usePlatformDesign();
  const isStandalonePage =
    pathname === '/login' || pathname === '/maintenance' || pathname === '/privacy';

  if (isStandalonePage) {
    return (
      <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden">
        {children}
      </div>
    );
  }

  return (
    <>
      <GlobalActiveStudyGuard />
      <GlobalPopupOverlay />
      <div className="flex h-[100dvh] w-full max-w-full overflow-hidden flex-col lg:flex-row">
        <Sidebar />
        <main className="relative z-0 min-h-0 min-w-0 w-full flex-1 overflow-y-auto overflow-x-hidden pb-24 lg:pb-6">
          {design.banner_enabled && design.banner_text && (
            <div className="mx-auto w-full min-w-0 max-w-7xl px-3 pt-3 sm:px-6 lg:px-8">
              <div
                className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs font-semibold shadow-sm ${
                  BANNER_STYLE_MAP[design.banner_style] || BANNER_STYLE_MAP.cyan
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Sparkles size={14} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{design.banner_text}</span>
                </span>
                {design.banner_link && (
                  <Link
                    href={design.banner_link}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-bold hover:bg-white/20"
                  >
                    <span>Open</span>
                    <ArrowRight size={12} aria-hidden="true" />
                  </Link>
                )}
              </div>
            </div>
          )}
          <div className="mx-auto w-full min-w-0 max-w-7xl px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
            {children}
          </div>
        </main>
      </div>
      <MobileBottomNav />
    </>
  );
}
