'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ShieldAlert, X } from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import MobileBottomNav from '@/components/MobileBottomNav';
import GlobalActiveStudyGuard from '@/components/GlobalActiveStudyGuard';
import GlobalPopupOverlay from '@/components/GlobalPopupOverlay';
import { useNavigation, ROUTE_FEATURE_MAP } from '@/context/NavigationContext';

interface MainLayoutShellProps {
  children: React.ReactNode;
}

/**
 * Responsive application shell that renders full-bleed auth/maintenance
 * routes cleanly on mobile and desktop without dashboard margins, wraps
 * authenticated pages in a `min-w-0` flex container, and immediately ejects
 * active users if a feature or account access is revoked live.
 */
export default function MainLayoutShell({ children }: MainLayoutShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { authReady, isOwner, platformConfig, isFeatureEnabled } = useNavigation();
  const [ejectedBanner, setEjectedBanner] = useState<string | null>(null);

  const isStandalonePage =
    pathname === '/login' || pathname === '/maintenance' || pathname === '/privacy';

  const activeFeatureKey = ROUTE_FEATURE_MAP[pathname];
  const isMaintenanceBlocked =
    authReady &&
    !isOwner &&
    !isStandalonePage &&
    (platformConfig.userLocked || platformConfig.maintenanceMode);
  const isFeatureBlocked =
    authReady &&
    !isOwner &&
    !isStandalonePage &&
    Boolean(activeFeatureKey) &&
    !isFeatureEnabled(activeFeatureKey);

  useEffect(() => {
    if (isMaintenanceBlocked) {
      router.replace('/maintenance');
    } else if (isFeatureBlocked) {
      setEjectedBanner('That feature was just disabled or restricted by the administrator.');
      router.replace('/');
    }
  }, [isMaintenanceBlocked, isFeatureBlocked, router]);

  useEffect(() => {
    if (!ejectedBanner) return;
    const timer = setTimeout(() => setEjectedBanner(null), 9000);
    return () => clearTimeout(timer);
  }, [ejectedBanner]);

  // Detect any open popup/dialog across the app so navigation chrome is hidden
  // and the dashboard behind the popup is cleanly obscured on mobile and desktop.
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const syncModalClass = () => {
      const candidates = document.querySelectorAll(
        '.fixed.inset-0:not([data-passive-overlay]), [role="dialog"][aria-modal="true"]'
      );
      const hasOpenModal = Array.from(candidates).some((el) => {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
      });
      document.documentElement.classList.toggle('evolve-modal-open', hasOpenModal);
    };

    syncModalClass();
    const observer = new MutationObserver(syncModalClass);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'data-passive-overlay', 'aria-modal'],
    });

    return () => {
      observer.disconnect();
      document.documentElement.classList.remove('evolve-modal-open');
    };
  }, [pathname]);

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
        <main className="relative min-h-0 min-w-0 w-full flex-1 overflow-y-auto overflow-x-hidden pb-24 lg:pb-6">
          <div className="mx-auto w-full min-w-0 max-w-7xl px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
            {ejectedBanner && (
              <div
                role="status"
                className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200"
              >
                <div className="flex items-center gap-2.5">
                  <ShieldAlert size={16} strokeWidth={1.75} className="shrink-0 text-amber-400" />
                  <span>{ejectedBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEjectedBanner(null)}
                  aria-label="Dismiss notice"
                  className="rounded p-1 text-amber-300/80 transition-colors hover:bg-amber-500/20 hover:text-amber-100"
                >
                  <X size={14} strokeWidth={1.75} />
                </button>
              </div>
            )}

            {isMaintenanceBlocked || isFeatureBlocked ? (
              <div className="flex min-h-[40vh] items-center justify-center">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4 text-sm text-zinc-400">
                  Closing restricted view...
                </div>
              </div>
            ) : (
              children
            )}
          </div>
        </main>
      </div>
      <MobileBottomNav />
    </>
  );
}
