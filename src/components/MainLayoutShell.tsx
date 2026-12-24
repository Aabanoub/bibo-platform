'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import MobileBottomNav from '@/components/MobileBottomNav';
import GlobalActiveStudyGuard from '@/components/GlobalActiveStudyGuard';
import GlobalPopupOverlay from '@/components/GlobalPopupOverlay';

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
          <div className="mx-auto w-full min-w-0 max-w-7xl px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
            {children}
          </div>
        </main>
      </div>
      <MobileBottomNav />
    </>
  );
}
