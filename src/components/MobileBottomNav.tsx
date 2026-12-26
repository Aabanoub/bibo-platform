'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Lock } from 'lucide-react';
import { useNavigation, NAV_OPTIONS_MAP } from '@/context/NavigationContext';

/**
 * Mobile-only bottom navigation bar with four customizable shortcut slots and
 * a centered Home link. Respects study lockdown by disabling links
 * and displaying a lock indicator banner.
 */
export default function MobileBottomNav() {
  const pathname = usePathname();
  const { slots, isStudyLockdownActive, isNavOptionEnabled } = useNavigation();

  // Guard: hide navigation bar on authentication and maintenance routes
  if (pathname === '/login' || pathname === '/maintenance') return null;

  const pickAllowedOption = (slotId: string, fallback: typeof NAV_OPTIONS_MAP.notes) => {
    const candidate = NAV_OPTIONS_MAP[slotId] || fallback;
    return isNavOptionEnabled(candidate.id) ? candidate : null;
  };

  const opt1 = pickAllowedOption(slots[0], NAV_OPTIONS_MAP.notes);
  const opt2 = pickAllowedOption(slots[1], NAV_OPTIONS_MAP.tasks);
  const opt3 = pickAllowedOption(slots[2], NAV_OPTIONS_MAP.finance);
  const opt4 = pickAllowedOption(slots[3], NAV_OPTIONS_MAP.chat);

  const items = [
    ...(opt1 ? [{ label: opt1.label, href: opt1.href, icon: opt1.icon, isHome: false }] : []),
    ...(opt2 ? [{ label: opt2.label, href: opt2.href, icon: opt2.icon, isHome: false }] : []),
    { label: 'Home', href: '/', icon: Home, isHome: true },
    ...(opt3 ? [{ label: opt3.label, href: opt3.href, icon: opt3.icon, isHome: false }] : []),
    ...(opt4 ? [{ label: opt4.label, href: opt4.href, icon: opt4.icon, isHome: false }] : []),
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className={`fixed bottom-0 inset-x-0 z-40 flex h-16 items-center justify-around border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-2 backdrop-blur-md lg:hidden transition-opacity duration-150 ${
        isStudyLockdownActive ? 'pointer-events-none opacity-30 select-none grayscale cursor-not-allowed' : ''
      }`}
    >
      {isStudyLockdownActive && (
        <div className="absolute inset-x-0 -top-7 flex justify-center pointer-events-none">
          <div className="flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-[11px] font-medium text-[var(--accent-text)] shadow-sm">
            <Lock size={12} strokeWidth={1.75} className="text-[var(--accent-text)]" />
            <span>Navigation locked (pause timer to unlock)</span>
          </div>
        </div>
      )}
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = pathname === item.href;

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex min-w-[56px] flex-col items-center justify-center gap-1 rounded-lg px-2 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              isActive
                ? 'text-[var(--accent-text)]'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <div
              className={`flex h-7 w-10 items-center justify-center rounded-md transition-colors ${
                isActive
                  ? item.isHome
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'bg-transparent'
              }`}
            >
              <Icon size={18} strokeWidth={1.75} />
            </div>
            <span className="max-w-[64px] truncate text-[10px] font-medium leading-none tracking-tight">
              {item.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
