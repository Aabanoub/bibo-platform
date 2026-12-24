'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import EvolveLogoMark from '@/components/EvolveLogoMark';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  StickyNote,
  CheckSquare,
  Wallet,
  Activity,
  MessageSquare,
  Menu,
  X,
  LogOut,
  ChevronLeft,
  Sparkles,
  Flame,
  Award,
  QrCode,
  Settings,
  Wand2,
  Lock,
  Wifi,
  Send,
  Bot,
  Megaphone,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import NotificationBell from '@/components/NotificationBell';
import GlobalAiCommandModal from '@/components/GlobalAiCommandModal';
import { useTheme } from '@/context/ThemeContext';
import { useNavigation } from '@/context/NavigationContext';
import { isMobileUserAgent } from '@/lib/device-utils';

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  desktopOnly?: boolean;
  ownerOnly?: boolean;
}

const navItems: NavItem[] = [
  { label: 'Dashboard', href: '/', icon: <LayoutDashboard size={20} /> },
  { label: 'Notes', href: '/notes', icon: <StickyNote size={20} /> },
  { label: 'Tasks', href: '/tasks', icon: <CheckSquare size={20} /> },
  { label: 'Focus Mode', href: '/focus', icon: <Flame size={20} /> },
  { label: 'Finance', href: '/finance', icon: <Wallet size={20} /> },
  { label: 'Habits', href: '/habits', icon: <Activity size={20} /> },
  { label: 'QR Studio', href: '/qr', icon: <QrCode size={20} /> },
  { label: 'Photo Enhancer', href: '/enhance', icon: <Wand2 size={20} /> },
  { label: 'WiFi Speed', href: '/speed', icon: <Wifi size={20} /> },
  { label: 'Auto Sender', href: '/auto-sender', icon: <Send size={20} />, desktopOnly: true },
  { label: 'Weekly Review', href: '/review', icon: <Award size={20} /> },
  { label: 'New Year 2027', href: '/new-year', icon: <Sparkles size={20} /> },
  { label: 'AI Chat', href: '/chat', icon: <MessageSquare size={20} /> },
  { label: 'AI Trainer', href: '/ai-trainer', icon: <Bot size={20} />, ownerOnly: true },
  { label: 'Popup Studio', href: '/broadcast', icon: <Megaphone size={20} />, ownerOnly: true },
  { label: 'Settings', href: '/settings', icon: <Settings size={20} /> },
];

/**
 * Primary application navigation shell providing a collapsible desktop sidebar,
 * mobile top header and slide-over drawer, notification bell, Ctrl/Cmd+K quick
 * AI command trigger, and study-lockdown navigation disabling.
 */
export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();
  const { isGirly, theme } = useTheme();
  const { isStudyLockdownActive, currentUser: user, isOwner } = useNavigation();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [aiCommandOpen, setAiCommandOpen] = useState(false);
  const [isDesktopDevice, setIsDesktopDevice] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    setAvatarError(false);
  }, [user?.avatar]);

  // Detect desktop PC browsers so PC-only links stay hidden on mobile devices
  useEffect(() => {
    setIsDesktopDevice(!isMobileUserAgent());
  }, []);

  // Global Cmd/Ctrl + K shortcut & custom trigger for Quick AI Omni-Bar
  useEffect(() => {
    /**
     * Toggles the global AI command palette on Cmd/Ctrl+K unless study lockdown is active.
     */
    const handleKey = (e: KeyboardEvent) => {
      if (isStudyLockdownActive) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAiCommandOpen((prev) => !prev);
      }
    };
    /**
     * Opens the global AI command palette when triggered via custom window event.
     */
    const handleOpenEvent = () => {
      if (!isStudyLockdownActive) setAiCommandOpen(true);
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('open-global-ai-command', handleOpenEvent);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('open-global-ai-command', handleOpenEvent);
    };
  }, [isStudyLockdownActive]);

  // Close mobile drawer when study lockdown becomes active
  useEffect(() => {
    if (isStudyLockdownActive) {
      setMobileOpen(false);
    }
  }, [isStudyLockdownActive]);

  /**
   * Signs the current user out of Supabase and redirects to the login page.
   */
  async function handleSignOut() {
    await supabase.auth.signOut();
    window.location.href = '/login';
  }

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Guard: hide sidebar and mobile chrome on authentication or maintenance routes
  const isAuthOrMaintenance = pathname === '/login' || pathname === '/maintenance';
  if (isAuthOrMaintenance) return null;

  const sidebarContent = (
    <div className="flex h-full flex-col overflow-hidden bg-slate-900 border-r border-slate-800">
      {/* Header */}
      <div className="shrink-0 flex h-16 items-center justify-between pl-4 pr-12 lg:px-4 border-b border-slate-800">
        {!collapsed && (
          <Link
            href="/"
            className={`flex items-center gap-2.5 ${
              isStudyLockdownActive ? 'pointer-events-none opacity-40 cursor-not-allowed' : ''
            }`}
          >
            <EvolveLogoMark size={32} />
            <span
              className={`text-lg font-extrabold tracking-wider bg-clip-text text-transparent bg-gradient-to-r transition-all ${
                theme === 'forest-gravity'
                  ? 'from-emerald-400 via-teal-300 to-lime-400'
                  : theme === 'violet-dream'
                  ? 'from-purple-400 via-fuchsia-300 to-pink-400'
                  : theme === 'rose-aura'
                  ? 'from-rose-400 via-pink-300 to-amber-200'
                  : theme === 'ios-glass'
                  ? 'from-sky-400 via-blue-400 to-indigo-300'
                  : 'from-blue-400 via-cyan-300 to-indigo-400'
              }`}
            >
              Evolve
            </span>
          </Link>
        )}
        {collapsed && (
          <EvolveLogoMark size={32} className="mx-auto" />
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          aria-label="Toggle sidebar"
        >
          <ChevronLeft
            size={16}
            className={`transition-transform duration-200 ${collapsed ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {/* Lockdown Status Indicator */}
      {isStudyLockdownActive && !collapsed && (
        <div className="mx-3 mt-3 mb-1 p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs flex items-center gap-2 shadow-lg">
          <Lock className="w-4 h-4 shrink-0 text-blue-400 animate-pulse" />
          <div className="flex flex-col">
            <span className="font-bold text-[11px] uppercase tracking-wider text-blue-200">Study Lockdown</span>
            <span className="text-[10px] text-slate-400 leading-tight">Pause timer to unlock navigation</span>
          </div>
        </div>
      )}
      {isStudyLockdownActive && collapsed && (
        <div
          className="mx-auto my-2 flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-400"
          title="Study Lockdown: Pause timer to unlock navigation"
        >
          <Lock size={15} className="animate-pulse" />
        </div>
      )}

      {/* Quick AI Omni-Command Trigger */}
      <div
        className={`shrink-0 px-3 pt-3 ${
          isStudyLockdownActive ? 'pointer-events-none opacity-30 cursor-not-allowed select-none' : ''
        }`}
      >
        <button
          type="button"
          onClick={() => setAiCommandOpen(true)}
          title="Quick AI Command Bar (Ctrl+K)"
          aria-label="Open Quick AI Command Bar"
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-0 py-2.5' : 'justify-between px-3 py-2'
          } rounded-xl bg-gradient-to-r from-blue-600/20 to-purple-600/20 hover:from-blue-600/30 hover:to-purple-600/30 border border-purple-500/30 text-xs font-semibold text-purple-200 transition active:scale-95`}
        >
          <span className="flex items-center gap-2">
            <Sparkles size={15} className="text-purple-400 shrink-0" />
            {!collapsed && <span>Quick AI</span>}
          </span>
          {!collapsed && (
            <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-slate-950/80 border border-slate-700 text-slate-400 font-mono">
              Ctrl K
            </kbd>
          )}
        </button>
      </div>

      {/* Navigation (Scrollable inside fixed-height sidebar so no items are ever cut off) */}
      <nav
        className={`flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-1 px-3 py-3 transition-all duration-200 ${
          isStudyLockdownActive ? 'pointer-events-none opacity-25 select-none grayscale cursor-not-allowed' : ''
        }`}
      >
        {navItems
          .filter(
            (item) =>
              (!item.desktopOnly || isDesktopDevice) &&
              (!item.ownerOnly || isOwner)
          )
          .map((item) => {
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`group ${
                item.desktopOnly ? 'hidden lg:flex' : 'flex'
              } items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-150 ${
                isActive
                  ? isGirly
                    ? 'bg-pink-500/15 text-pink-400 shadow-sm shadow-pink-500/5 font-semibold'
                    : 'bg-blue-600/15 text-blue-400 shadow-sm shadow-blue-500/5'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
              title={collapsed ? item.label : undefined}
            >
              <span
                className={`flex-shrink-0 ${
                  isActive
                    ? isGirly
                      ? 'text-pink-400'
                      : 'text-blue-400'
                    : 'text-slate-500 group-hover:text-slate-300'
                }`}
              >
                {item.icon}
              </span>
              {!collapsed && <span>{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      {/* Notification bell (above user section) */}
      <div
        className={`shrink-0 px-3 pb-2 pt-2 border-t border-slate-800/60 ${collapsed ? 'flex justify-center' : ''} ${
          isStudyLockdownActive ? 'pointer-events-none opacity-30 cursor-not-allowed select-none' : ''
        }`}
      >
        <NotificationBell collapsed={collapsed} placement="sidebar" />
      </div>

      {/* User Section */}
      <div
        className={`shrink-0 border-t border-slate-800 p-3 transition-all duration-200 ${
          isStudyLockdownActive ? 'pointer-events-none opacity-30 cursor-not-allowed select-none' : ''
        }`}
      >
        {user ? (
          <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`}>
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-blue-500 to-purple-600 text-sm font-semibold text-white uppercase">
              {user.avatar && !avatarError ? (
                <img
                  src={user.avatar}
                  alt={user.name || 'Avatar'}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                  className="h-9 w-9 rounded-full object-cover"
                />
              ) : (
                user.name?.charAt(0) || 'U'
              )}
            </div>
            {!collapsed && (
              <Link href="/settings" className="flex-1 min-w-0 hover:opacity-85 transition">
                <p className="truncate text-sm font-medium text-slate-200">{user.name}</p>
                <p className="truncate text-xs text-slate-500">{user.email}</p>
              </Link>
            )}
            {!collapsed && (
              <div className="flex items-center gap-1">
                <Link
                  href="/settings"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-800 hover:text-slate-300"
                  title="Settings & Reset Data"
                >
                  <Settings size={15} />
                </Link>
                <button
                  onClick={handleSignOut}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-red-500/10 hover:text-red-400"
                  title="Sign Out"
                >
                  <LogOut size={15} />
                </button>
              </div>
            )}
          </div>
        ) : (
          <Link
            href="/login"
            className="btn-primary w-full text-center text-sm"
          >
            {collapsed ? <LogOut size={16} /> : 'Sign In'}
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile top header bar */}
      <header
        className={`lg:hidden h-14 bg-slate-900/[0.97] border-b border-slate-800 px-3 sm:px-4 flex items-center justify-between shrink-0 z-40 sticky top-0 w-full transition-all duration-200 ${
          isStudyLockdownActive ? 'pointer-events-none opacity-30 select-none grayscale cursor-not-allowed' : ''
        }`}
      >
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setMobileOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white transition shadow-sm active:scale-95"
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
          <Link href="/" className="flex items-center gap-2">
            <EvolveLogoMark size={28} />
            <span
              className={`font-extrabold text-sm tracking-wide bg-clip-text text-transparent bg-gradient-to-r transition-all ${
                isGirly
                  ? 'from-pink-400 via-rose-300 to-purple-400'
                  : 'from-violet-400 via-pink-300 to-cyan-400'
              }`}
            >
              Evolve
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAiCommandOpen(true)}
            aria-label="Quick AI Command"
            title="Quick AI Command"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-600/20 border border-purple-500/30 text-purple-300 hover:bg-purple-600/30 transition active:scale-95"
          >
            <Sparkles size={15} aria-hidden="true" />
          </button>
          <NotificationBell collapsed={true} placement="top" />
          <Link
            href="/settings"
            className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-slate-800/80 text-slate-400 hover:bg-slate-800 hover:text-white transition active:scale-95 border border-slate-700/70"
            aria-label="Profile & Settings"
          >
            {user?.avatar && !avatarError ? (
              <img
                src={user.avatar}
                alt={user.name || 'Profile'}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
                className="h-8 w-8 rounded-full object-cover"
              />
            ) : (
              <Settings size={16} />
            )}
          </Link>
        </div>
      </header>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-[55] bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Mobile sidebar drawer */}
      <aside
        className={`fixed inset-y-0 left-0 z-[60] w-72 max-w-[82vw] h-[100dvh] transform transition-transform duration-300 ease-in-out lg:hidden shadow-2xl ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <button
          onClick={() => setMobileOpen(false)}
          className="absolute right-3 top-4 z-20 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800/90 text-slate-300 hover:bg-slate-700 hover:text-white shadow-sm"
          aria-label="Close menu"
        >
          <X size={18} />
        </button>
        {sidebarContent}
      </aside>

      {/* Desktop sidebar */}
      <aside
        className={`hidden lg:block h-full flex-shrink-0 relative z-50 transition-all duration-300 ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {sidebarContent}
      </aside>

      <GlobalAiCommandModal isOpen={aiCommandOpen} onClose={() => setAiCommandOpen(false)} />
    </>
  );
}
