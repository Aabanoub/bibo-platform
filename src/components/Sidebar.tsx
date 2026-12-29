'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import EvolveLogoMark from '@/components/EvolveLogoMark';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  StickyNote,
  CheckSquare,
  BookOpen,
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
  Bot,
  Megaphone,
  ShieldCheck,
  Compass,
  MessageSquarePlus,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import GlobalAiCommandModal from '@/components/GlobalAiCommandModal';
import FeedbackModal from '@/components/FeedbackModal';
import { useTheme } from '@/context/ThemeContext';
import { useNavigation } from '@/context/NavigationContext';

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  ownerOnly?: boolean;
  featureKey?: string;
}

const navItems: NavItem[] = [
  { label: 'Dashboard', href: '/', icon: <LayoutDashboard size={18} strokeWidth={1.75} /> },
  { label: 'Notes', href: '/notes', icon: <StickyNote size={18} strokeWidth={1.75} /> },
  { label: 'Study Mode', href: '/tasks', icon: <BookOpen size={18} strokeWidth={1.75} /> },
  { label: 'Tasks', href: '/my-tasks', icon: <CheckSquare size={18} strokeWidth={1.75} /> },
  { label: 'Focus Mode', href: '/focus', icon: <Flame size={18} strokeWidth={1.75} />, featureKey: 'focus_mode' },
  { label: 'Finance', href: '/finance', icon: <Wallet size={18} strokeWidth={1.75} /> },
  { label: 'Habits', href: '/habits', icon: <Activity size={18} strokeWidth={1.75} /> },
  { label: 'QR Studio', href: '/qr', icon: <QrCode size={18} strokeWidth={1.75} />, featureKey: 'qr_studio' },
  { label: 'Photo Enhancer', href: '/enhance', icon: <Wand2 size={18} strokeWidth={1.75} />, featureKey: 'enhance_studio' },
  { label: 'WiFi Speed', href: '/speed', icon: <Wifi size={18} strokeWidth={1.75} />, featureKey: 'speed_test' },
  { label: 'Weekly Review', href: '/review', icon: <Award size={18} strokeWidth={1.75} />, featureKey: 'weekly_review' },
  { label: 'New Year 2027', href: '/new-year', icon: <Sparkles size={18} strokeWidth={1.75} />, featureKey: 'new_year_vault' },
  { label: 'AI Chat', href: '/chat', icon: <MessageSquare size={18} strokeWidth={1.75} />, featureKey: 'ai_chat' },
  { label: 'Owner Controls', href: '/owner', icon: <ShieldCheck size={18} strokeWidth={1.75} />, ownerOnly: true },
  { label: 'AI Trainer', href: '/ai-trainer', icon: <Bot size={18} strokeWidth={1.75} />, ownerOnly: true },
  { label: 'Popup Studio', href: '/broadcast', icon: <Megaphone size={18} strokeWidth={1.75} />, ownerOnly: true },
  { label: 'App Guide', href: '/guide', icon: <Compass size={18} strokeWidth={1.75} /> },
  { label: 'Settings', href: '/settings', icon: <Settings size={18} strokeWidth={1.75} /> },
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
  const { isStudyLockdownActive, currentUser: user, authReady, isOwner, isFeatureEnabled } = useNavigation();
  const aiChatEnabled = isFeatureEnabled('ai_chat');

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [aiCommandOpen, setAiCommandOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [hasResetMode, setHasResetMode] = useState(false);

  useEffect(() => {
    setHasResetMode(
      typeof window !== 'undefined' &&
        typeof (window as unknown as { EvolveAndroid?: { openResetMode?: () => void } }).EvolveAndroid?.openResetMode === 'function'
    );
  }, []);

  useEffect(() => {
    setAvatarError(false);
  }, [user?.avatar]);

  useEffect(() => {
    if (!aiChatEnabled && aiCommandOpen) {
      setAiCommandOpen(false);
    }
  }, [aiChatEnabled, aiCommandOpen]);

  // Global Cmd/Ctrl + K shortcut & custom trigger for Quick AI Omni-Bar
  useEffect(() => {
    /**
     * Toggles the global AI command palette on Cmd/Ctrl+K unless study lockdown or AI restriction is active.
     */
    const handleKey = (e: KeyboardEvent) => {
      if (isStudyLockdownActive || !aiChatEnabled) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setAiCommandOpen((prev) => !prev);
      }
    };
    /**
     * Opens the global AI command palette when triggered via custom window event.
     */
    const handleOpenEvent = () => {
      if (!isStudyLockdownActive && aiChatEnabled) setAiCommandOpen(true);
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('open-global-ai-command', handleOpenEvent);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('open-global-ai-command', handleOpenEvent);
    };
  }, [isStudyLockdownActive, aiChatEnabled]);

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
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-surface)] border-r border-[var(--border-subtle)]">
      {/* Header */}
      <div className="shrink-0 flex h-14 items-center justify-between pl-4 pr-12 lg:px-4 border-b border-[var(--border-subtle)]">
        {!collapsed && (
          <Link
            href="/"
            className={`flex items-center gap-2.5 ${
              isStudyLockdownActive ? 'pointer-events-none opacity-40 cursor-not-allowed' : ''
            }`}
          >
            <EvolveLogoMark size={28} />
            <span className="text-base font-semibold tracking-tight text-zinc-100">
              Evolve
            </span>
          </Link>
        )}
        {collapsed && (
          <EvolveLogoMark size={28} className="mx-auto" />
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="hidden lg:flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
          aria-label="Toggle sidebar"
        >
          <ChevronLeft
            size={16}
            strokeWidth={1.75}
            className={`transition-transform duration-150 ${collapsed ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {/* Lockdown Status Indicator */}
      {isStudyLockdownActive && !collapsed && (
        <div className="mx-3 mt-3 mb-1 px-3 py-2 rounded-lg bg-[var(--accent-soft)] border border-[var(--border-strong)] text-xs flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0 text-[var(--accent-text)]" strokeWidth={1.75} />
          <div className="flex flex-col">
            <span className="font-medium text-xs text-zinc-100">Study lockdown</span>
            <span className="text-[11px] text-zinc-400 leading-tight">Pause timer to unlock navigation</span>
          </div>
        </div>
      )}
      {isStudyLockdownActive && collapsed && (
        <div
          className="mx-auto my-2 flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-soft)] border border-[var(--border-strong)] text-[var(--accent-text)]"
          title="Study Lockdown: Pause timer to unlock navigation"
        >
          <Lock size={15} strokeWidth={1.75} />
        </div>
      )}

      {/* Quick AI Omni-Command Trigger */}
      {aiChatEnabled && (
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
            collapsed ? 'justify-center px-0 py-2' : 'justify-between px-3 py-2'
          } rounded-lg bg-[var(--bg-subtle)] hover:bg-white/[0.08] border border-[var(--border-subtle)] text-xs font-medium text-zinc-200 transition-colors`}
        >
          <span className="flex items-center gap-2">
            <Sparkles size={15} strokeWidth={1.75} className="text-[var(--accent-text)] shrink-0" />
            {!collapsed && <span>Quick AI</span>}
          </span>
          {!collapsed && (
            <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-zinc-400 font-mono">
              Ctrl K
            </kbd>
          )}
        </button>
      </div>
      )}

      {/* Navigation */}
      <nav
        className={`flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-0.5 px-3 py-3 transition-opacity duration-150 ${
          isStudyLockdownActive ? 'pointer-events-none opacity-25 select-none grayscale cursor-not-allowed' : ''
        }`}
      >
        {navItems
          .filter((item) => (!item.ownerOnly || isOwner) && (!item.featureKey || isFeatureEnabled(item.featureKey)))
          .map((item) => {
          const isActive = pathname === item.href;
          return (
            <div key={item.href}>
              <Link
                href={item.href}
                className={`group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 ${
                  isActive
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                }`}
                title={collapsed ? item.label : undefined}
              >
                <span
                  className={`flex-shrink-0 ${
                    isActive
                      ? 'text-[var(--accent-text)]'
                      : 'text-zinc-400 group-hover:text-zinc-200'
                  }`}
                >
                  {item.icon}
                </span>
                {!collapsed && <span>{item.label}</span>}
              </Link>

              {item.href === '/habits' && isOwner && hasResetMode && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    (window as unknown as { EvolveAndroid?: { openResetMode?: () => void } }).EvolveAndroid?.openResetMode?.();
                  }}
                  className="mt-0.5 w-full group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-emerald-300/90 hover:bg-emerald-500/10 hover:text-emerald-200 transition-colors duration-150"
                  title={collapsed ? 'Reset Mode' : undefined}
                >
                  <span className="flex-shrink-0 text-emerald-400">
                    <Lock size={18} strokeWidth={1.75} />
                  </span>
                  {!collapsed && (
                    <span className="flex flex-1 items-center justify-between gap-2">
                      <span>Reset Mode</span>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-400/80">
                        Lock
                      </span>
                    </span>
                  )}
                </button>
              )}
            </div>
          );
        })}
      </nav>

      {/* User Section */}
      <div
        className={`shrink-0 border-t border-[var(--border-subtle)] p-3 transition-opacity duration-150 ${
          isStudyLockdownActive ? 'pointer-events-none opacity-30 cursor-not-allowed select-none' : ''
        }`}
      >
        {user ? (
          <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2.5'}`}>
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--bg-subtle)] border border-[var(--border-strong)] text-xs font-semibold text-zinc-100 uppercase">
              {user.avatar && !avatarError ? (
                <img
                  src={user.avatar}
                  alt={user.name || 'Avatar'}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarError(true)}
                  className="h-8 w-8 rounded-full object-cover"
                />
              ) : (
                user.name?.charAt(0) || 'U'
              )}
            </div>
            {!collapsed && (
              <Link href="/settings" className="flex-1 min-w-0 hover:opacity-85 transition-opacity">
                <p className="truncate text-sm font-medium text-zinc-100">{user.name}</p>
                <p className="truncate text-xs text-zinc-400">{user.email}</p>
              </Link>
            )}
            {!collapsed && (
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setFeedbackOpen(true)}
                  aria-label="Send feedback"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
                  title="Send Feedback / Report Bug"
                >
                  <MessageSquarePlus size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <Link
                  href="/settings"
                  aria-label="Settings & Reset Data"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
                  title="Settings & Reset Data"
                >
                  <Settings size={15} strokeWidth={1.75} aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={handleSignOut}
                  aria-label="Sign out"
                  className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-red-500/10 hover:text-red-400"
                  title="Sign Out"
                >
                  <LogOut size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        ) : !authReady ? (
          <div className="h-9 w-full rounded-lg bg-[var(--bg-elevated)] animate-pulse" aria-hidden="true" />
        ) : (
          <Link
            href="/login"
            className="btn-primary w-full text-center text-sm"
          >
            {collapsed ? <LogOut size={16} strokeWidth={1.75} /> : 'Sign In'}
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile top header bar */}
      <header
        data-mobile-header="true"
        className={`lg:hidden h-14 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-3 sm:px-4 flex items-center justify-between shrink-0 z-40 sticky top-0 w-full transition-opacity duration-150 ${
          isStudyLockdownActive ? 'pointer-events-none opacity-30 select-none grayscale cursor-not-allowed' : ''
        }`}
      >
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setMobileOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-zinc-200 hover:bg-white/[0.08] hover:text-white transition-colors"
            aria-label="Open menu"
          >
            <Menu size={18} strokeWidth={1.75} />
          </button>
          <Link href="/" className="flex items-center gap-2">
            <EvolveLogoMark size={28} />
            <span className="font-semibold text-sm tracking-tight text-zinc-100">
              Evolve
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-1.5">
          {aiChatEnabled && (
            <button
              type="button"
              onClick={() => setAiCommandOpen(true)}
              aria-label="Quick AI Command"
              title="Quick AI Command"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--accent-text)] hover:bg-white/[0.08] transition-colors"
            >
              <Sparkles size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          <Link
            href="/settings"
            className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-[var(--bg-subtle)] text-zinc-300 hover:bg-white/[0.08] hover:text-white transition-colors border border-[var(--border-subtle)]"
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
                className="h-9 w-9 rounded-full object-cover"
              />
            ) : (
              <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
            )}
          </Link>
        </div>
      </header>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          data-passive-overlay="true"
          className="fixed inset-0 z-[55] bg-black/65 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Mobile sidebar drawer */}
      <aside
        className={`fixed inset-y-0 left-0 z-[60] w-72 max-w-[82vw] h-[100dvh] transform transition-transform duration-200 ease-out lg:hidden ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <button
          onClick={() => setMobileOpen(false)}
          className="absolute right-3 top-3 z-20 flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-zinc-300 hover:bg-white/[0.1] hover:text-white"
          aria-label="Close menu"
        >
          <X size={16} strokeWidth={1.75} />
        </button>
        {sidebarContent}
      </aside>

      {/* Desktop sidebar */}
      <aside
        data-desktop-sidebar="true"
        className={`hidden lg:block h-full flex-shrink-0 relative z-50 transition-all duration-300 ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {sidebarContent}
      </aside>

      <GlobalAiCommandModal isOpen={aiCommandOpen} onClose={() => setAiCommandOpen(false)} />
      <FeedbackModal isOpen={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </>
  );
}
