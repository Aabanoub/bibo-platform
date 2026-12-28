'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  CheckSquare,
  Wallet,
  Activity,
  StickyNote,
  Plus,
  MessageSquare,
  TrendingUp,
  Zap,
  Flame,
  Award,
  QrCode,
  Sparkles,
  Settings as SettingsIcon,
  Wand2,
  Upload,
  Compass,
  Wifi,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import { useNavigation } from '@/context/NavigationContext';
import { getSwrCache, setSwrCache } from '@/lib/swr-cache';
import CountdownWidget from '@/components/CountdownWidget';
import ExamSurvivalBanner from '@/components/ExamSurvivalBanner';
import CollapsibleSection from '@/components/ui/CollapsibleSection';
import WelcomeOnboardingModal from '@/components/WelcomeOnboardingModal';
import { getNewYearCountdown, type NewYearCountdownState } from '@/lib/new-year';
import {
  type DashboardData,
  defaultDashboardData,
  fetchDashboardSummary,
} from '@/lib/dashboard-stats';
import { toLocalDateStr } from '@/lib/date-utils';

/** Props supplied by the Server Component entry page for instant first paint. */
export interface DashboardClientProps {
  initialData?: DashboardData | null;
  initialUserName?: string;
}

// ---------------------------------------------------------------------------
// Main Dashboard Client View
// ---------------------------------------------------------------------------

/**
 * Primary overview page displaying live summaries for tasks, finance, habits,
 * and notes, along with quick actions and platform tool shortcuts filtered
 * against the user's mobile bottom navigation slots.
 *
 * @param props - Server-hydrated dashboard metrics and greeting name.
 * @returns Rendered dashboard overview grid.
 */
export default function DashboardClient({
  initialData = null,
  initialUserName = '',
}: DashboardClientProps) {
  const supabase = createClient();
  const { slots, currentUser, platformConfig, isFeatureEnabled, isNavOptionEnabled } = useNavigation();
  const [data, setData] = useState<DashboardData>(initialData ?? defaultDashboardData);
  const [userName, setUserName] = useState(initialUserName);
  const [loading, setLoading] = useState(!initialData);
  const [nyCountdown, setNyCountdown] = useState<NewYearCountdownState | null>(null);
  const [welcomeTourOpen, setWelcomeTourOpen] = useState(false);

  // Automatically open the 5-slide walkthrough once for genuinely fresh accounts
  // OR whenever the owner manually retriggers onboarding for this user (`tourResetAt`).
  useEffect(() => {
    if (loading || !currentUser?.id) return;
    const isFreshWorkspace =
      data.openTasks === 0 &&
      data.completedToday === 0 &&
      data.totalHabits === 0 &&
      data.totalNotes === 0 &&
      data.totalIncome === 0 &&
      data.totalExpenses === 0;

    const resetMarker = platformConfig.tourResetAt || '';
    if (!isFreshWorkspace && !resetMarker) return;

    try {
      const storageKey = `evolve_onboarding_seen_${currentUser.id}`;
      const seenVal = localStorage.getItem(storageKey);
      if (resetMarker) {
        if (seenVal !== resetMarker) setWelcomeTourOpen(true);
      } else if (!seenVal) {
        setWelcomeTourOpen(true);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, [
    loading,
    currentUser?.id,
    platformConfig.tourResetAt,
    data.openTasks,
    data.completedToday,
    data.totalHabits,
    data.totalNotes,
    data.totalIncome,
    data.totalExpenses,
  ]);

  const handleCloseWelcomeTour = () => {
    setWelcomeTourOpen(false);
    if (!currentUser?.id) return;
    try {
      localStorage.setItem(
        `evolve_onboarding_seen_${currentUser.id}`,
        platformConfig.tourResetAt || '1'
      );
    } catch {
      // Ignore storage write errors
    }
  };

  useEffect(() => {
    setNyCountdown(getNewYearCountdown(new Date(), 2027));
    const timer = setInterval(() => {
      setNyCountdown(getNewYearCountdown(new Date(), 2027));
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  // -------------------------------------------------------------------------
  // SWR Cache Hydration & Data Synchronization
  // -------------------------------------------------------------------------

  // Hydrate immediately from local SWR cache when no SSR payload was supplied
  useEffect(() => {
    if (initialData || !currentUser?.id) return;
    const cached = getSwrCache<{ data: DashboardData; userName: string }>(
      `dashboard_${currentUser.id}`
    );
    if (cached) {
      setData(cached.data);
      setUserName(cached.userName);
      setLoading(false);
    }
  }, [currentUser?.id, initialData]);

  /**
   * Fetches counts and transactions in parallel for the authenticated user,
   * computes income/expense/habit metrics, updates component state, and
   * refreshes the SWR cache.
   */
  const fetchDashboard = useCallback(async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const resolvedName =
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        user.email?.split('@')[0] ||
        'User';
      setUserName(resolvedName);

      const nextDashboardData = await fetchDashboardSummary(supabase, user.id);
      setData(nextDashboardData);
      setSwrCache(`dashboard_${user.id}`, { data: nextDashboardData, userName: resolvedName });
    } catch (err) {
      console.error('Dashboard fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    fetchDashboard();
    const handleTasksUpdated = () => {
      void fetchDashboard();
    };
    window.addEventListener('evolve:tasks-updated', handleTasksUpdated);
    return () => {
      window.removeEventListener('evolve:tasks-updated', handleTasksUpdated);
    };
  }, [fetchDashboard]);

  // ---------------------------------------------------------------------------
  // Realtime Live Synchronization for Dashboard Data
  // Automatically syncs tasks, habits, spending, notes across tabs/devices
  // ---------------------------------------------------------------------------
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;

    /**
     * Subscribes to `postgres_changes` across tasks, habits, habit_logs,
     * transactions, and notes filtered by the signed-in user's ID.
     */
    async function setupLiveDashboard() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      channel = supabase
        .channel(`dashboard-live-${user.id}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'tasks', filter: `user_id=eq.${user.id}` },
          () => fetchDashboard()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'habits', filter: `user_id=eq.${user.id}` },
          () => fetchDashboard()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'habit_logs', filter: `user_id=eq.${user.id}` },
          () => fetchDashboard()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'transactions', filter: `user_id=eq.${user.id}` },
          () => fetchDashboard()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'notes', filter: `user_id=eq.${user.id}` },
          () => fetchDashboard()
        )
        .subscribe();
    }

    setupLiveDashboard();

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [supabase, fetchDashboard]);

  // ---------------------------------------------------------------------------
  // Daily Date Rollover & Tab Visibility Check
  // ---------------------------------------------------------------------------
  const todayRef = useRef<string>(toLocalDateStr());

  useEffect(() => {
    /**
     * Compares the current local date against `todayRef` and triggers a
     * dashboard refresh whenever the calendar day rolls over past midnight.
     */
    function checkDateRollover() {
      const current = toLocalDateStr();
      if (current !== todayRef.current) {
        todayRef.current = current;
        fetchDashboard();
      }
    }

    /**
     * Refreshes dashboard data when the browser tab becomes visible again so
     * stale background tabs stay synchronized.
     */
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        checkDateRollover();
        fetchDashboard();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    const interval = setInterval(checkDateRollover, 60000);

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      clearInterval(interval);
    };
  }, [fetchDashboard]);

  // -------------------------------------------------------------------------
  // Formatting & Derived View Configuration
  // -------------------------------------------------------------------------

  /**
   * Returns a time-of-day greeting (`Good morning`, `Good afternoon`, or
   * `Good evening`) based on the local clock hour.
   */
  function getGreeting(): string {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  }

  /**
   * Formats today's date in long US English format (e.g., `Monday, January 1, 2026`).
   */
  function formatDate(): string {
    return new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }

  const summaryCards = [
    {
      title: 'Tasks',
      icon: <CheckSquare size={18} strokeWidth={1.75} />,
      value: data.openTasks,
      label: 'open tasks',
      sub: `${data.completedToday} completed today`,
      valueTone: 'text-zinc-100',
      href: '/tasks',
    },
    {
      title: 'Finance',
      icon: <Wallet size={18} strokeWidth={1.75} />,
      value: `${data.netBalance >= 0 ? '+' : '-'}$${Math.abs(data.netBalance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      label: 'net balance',
      sub: `$${data.monthlySpending.toFixed(2)} spent this month`,
      valueTone: data.netBalance >= 0 ? 'text-emerald-400' : 'text-rose-400',
      href: '/finance',
    },
    {
      title: 'Habits',
      icon: <Activity size={18} strokeWidth={1.75} />,
      value: data.habitsLeftToday,
      label: 'habits left today',
      sub:
        data.totalHabits > 0 && data.habitsLeftToday === 0
          ? `All ${data.totalHabits} completed today`
          : `${data.habitsCompletedToday} of ${data.totalHabits} completed today`,
      valueTone:
        data.totalHabits > 0 && data.habitsLeftToday === 0 ? 'text-emerald-400' : 'text-zinc-100',
      href: '/habits',
    },
    {
      title: 'Notes',
      icon: <StickyNote size={18} strokeWidth={1.75} />,
      value: data.totalNotes,
      label: 'total notes',
      sub: `${data.recentlyUpdatedNotes} updated recently`,
      valueTone: 'text-zinc-100',
      href: '/notes',
    },
  ];

  // Quick Actions definitions with navId to dynamically filter out items present in Mobile Bottom Nav
  const allQuickActions = [
    { navId: 'notes', label: 'New note', icon: <StickyNote size={16} strokeWidth={1.75} />, href: '/notes?new=true' },
    { navId: 'tasks', label: 'Add task', icon: <Plus size={16} strokeWidth={1.75} />, href: '/tasks?new=true' },
    { navId: 'finance', label: 'Log expense', icon: <Wallet size={16} strokeWidth={1.75} />, href: '/finance?new=true' },
    { navId: 'focus', label: 'Focus mode', icon: <Flame size={16} strokeWidth={1.75} />, href: '/focus' },
    { navId: 'habits', label: 'Check habits', icon: <Activity size={16} strokeWidth={1.75} />, href: '/habits' },
    { navId: 'qr', label: 'QR studio', icon: <QrCode size={16} strokeWidth={1.75} />, href: '/qr' },
    { navId: 'enhance', label: 'Enhance photo', icon: <Wand2 size={16} strokeWidth={1.75} />, href: '/enhance' },
    { navId: 'speed', label: 'WiFi speed', icon: <Wifi size={16} strokeWidth={1.75} />, href: '/speed' },
    { navId: 'review', label: 'Life review', icon: <Award size={16} strokeWidth={1.75} />, href: '/review' },
    { navId: 'new-year', label: '2027 plan', icon: <Sparkles size={16} strokeWidth={1.75} />, href: '/new-year' },
    { navId: 'chat', label: 'AI assistant', icon: <MessageSquare size={16} strokeWidth={1.75} />, href: '/chat' },
    { navId: 'settings', label: 'Settings', icon: <SettingsIcon size={16} strokeWidth={1.75} />, href: '/settings' },
  ];

  // Dynamic filter: remove items in Mobile Bottom Nav OR disabled via platform feature flags
  const quickActions = allQuickActions.filter(
    (action) => !slots.includes(action.navId) && isNavOptionEnabled(action.navId)
  );

  // Platform Apps & Tools definitions with navId to dynamically filter out items present in Mobile Bottom Nav
  const allPlatformTools = [
    {
      navId: 'chat',
      href: '/chat',
      title: 'AI Assistant',
      desc: 'Plan tasks, summarize notes, and query your workspace data.',
      icon: <MessageSquare size={17} strokeWidth={1.75} />,
    },
    {
      navId: 'focus',
      href: '/focus',
      title: 'Focus Mode',
      desc: 'Timed deep-work sprints with custom durations and ambient rain.',
      icon: <Flame size={17} strokeWidth={1.75} />,
    },
    {
      navId: 'qr',
      href: '/qr',
      title: 'QR Code Studio',
      desc: 'Create QR codes for URLs, Wi-Fi networks, and contact cards.',
      icon: <QrCode size={17} strokeWidth={1.75} />,
    },
    {
      navId: 'enhance',
      href: '/enhance',
      title: 'Photo Enhancer',
      desc: 'Restore sharpness and upscale photos locally in your browser.',
      icon: <Wand2 size={17} strokeWidth={1.75} />,
    },
    {
      navId: 'speed',
      href: '/speed',
      title: 'Wi-Fi Speed Test',
      desc: 'Measure live download, upload, and ping diagnostics.',
      icon: <Wifi size={17} strokeWidth={1.75} />,
    },
    {
      navId: 'review',
      href: '/review',
      title: 'Weekly Life Review',
      desc: 'Weekly savings rate, focus output, and downloadable PDF summary.',
      icon: <Award size={17} strokeWidth={1.75} />,
    },
    {
      navId: 'new-year',
      href: '/new-year',
      title: '2027 New Year Studio',
      desc: 'Draft 2027 goals or import a Year Plan PDF into queued tasks.',
      icon: <Sparkles size={17} strokeWidth={1.75} />,
    },
  ];

  // Dynamic filter: remove apps active in Mobile Bottom Nav OR disabled via platform feature flags
  const platformTools = allPlatformTools.filter(
    (tool) => !slots.includes(tool.navId) && isNavOptionEnabled(tool.navId)
  );

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading dashboard">
        <header className="space-y-2 pt-2">
          <div className="h-8 w-64 max-w-full rounded-lg bg-[var(--bg-elevated)]" />
          <div className="h-4 w-40 rounded-md bg-[var(--bg-surface)]" />
        </header>

        <div className="flex h-20 items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="space-y-2">
            <div className="h-4 w-40 rounded bg-[var(--bg-elevated)]" />
            <div className="h-3 w-28 rounded bg-[var(--bg-elevated)]/60" />
          </div>
          <div className="h-8 w-24 rounded-lg bg-[var(--bg-elevated)]" />
        </div>

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <div className="h-3.5 w-24 rounded bg-[var(--bg-elevated)]" />
              <div className="h-7 w-16 rounded bg-[var(--bg-elevated)]" />
              <div className="h-2.5 w-28 rounded bg-[var(--bg-elevated)]/60" />
            </div>
          ))}
        </section>

        <section className="grid gap-3 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-32 space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <div className="h-4 w-32 rounded bg-[var(--bg-elevated)]" />
              <div className="h-3 w-full rounded bg-[var(--bg-elevated)]/60" />
              <div className="h-3 w-3/4 rounded bg-[var(--bg-elevated)]/40" />
            </div>
          ))}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header / Greeting */}
      <header className="flex flex-col justify-between gap-3 pt-2 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-3xl">
            {getGreeting()}, {userName}
          </h1>
          <p className="mt-1 text-sm text-zinc-400">{formatDate()}</p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setWelcomeTourOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
          >
            <Compass size={13} strokeWidth={1.75} className="text-[var(--accent-text)]" />
            <span>App tour</span>
          </button>
          <Link
            href="/guide"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-zinc-100"
          >
            <span>Features</span>
          </Link>
        </div>
      </header>

      {/* Anchored Countdown Timer & Push Reminders */}
      <CountdownWidget />

      {/* Exam Survival Mode (Auto-activates when an exam is <= 5 days away) */}
      <ExamSurvivalBanner />

      {/* Summary Cards (Primary Daily Overview) */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {summaryCards.map((card) => (
          <Link
            key={card.title}
            href={card.href}
            className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/60"
          >
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium uppercase tracking-wider">{card.title}</span>
              <span className="text-zinc-400 group-hover:text-zinc-200 transition-colors">
                {card.icon}
              </span>
            </div>
            <p className={`mt-2.5 text-2xl font-semibold tracking-tight tabular-nums ${card.valueTone}`}>
              {card.value}
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">{card.label}</p>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-zinc-500 tabular-nums">
              <TrendingUp size={12} strokeWidth={1.75} />
              <span>{card.sub}</span>
            </p>
          </Link>
        ))}
      </section>

      {/* Secondary: Apps, Quick Actions & Seasonal Studio (Collapsed by Default) */}
      {(platformTools.length > 0 || quickActions.length > 0) && (
        <CollapsibleSection
          storageKey="dash_tools_drawer"
          title="Workspace Apps & Quick Actions"
          badge={`${platformTools.length + quickActions.length} shortcuts`}
          summary="Focus Timer, AI Chat, Weekly Review, Quick Add & utilities"
          icon={<Zap size={16} strokeWidth={1.75} />}
          accent="slate"
        >
          <div className="space-y-6">
            {platformTools.length > 0 && (
              <div>
                <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-zinc-400">
                  Apps &amp; tools
                </h2>
                <div
                  className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${
                    platformTools.length >= 3 ? 'lg:grid-cols-3 xl:grid-cols-4' : 'lg:grid-cols-2'
                  }`}
                >
                  {platformTools.map((tool) => (
                    <Link
                      key={tool.title}
                      href={tool.href}
                      className="group rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                    >
                      <div className="mb-2 flex items-center gap-2.5">
                        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--bg-elevated)] text-[var(--accent-text)]">
                          {tool.icon}
                        </div>
                        <h3 className="text-sm font-medium text-zinc-100">{tool.title}</h3>
                      </div>
                      <p className="text-xs leading-relaxed text-zinc-400">{tool.desc}</p>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {quickActions.length > 0 && (
              <div>
                <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-zinc-400">
                  Quick actions
                </h2>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                  {quickActions.map((action) => (
                    <Link
                      key={action.label}
                      href={action.href}
                      className="flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-zinc-100"
                    >
                      <span className="text-[var(--accent-text)]">{action.icon}</span>
                      <span className="truncate">{action.label}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </CollapsibleSection>
      )}

      {/* Secondary: New Year 2027 Studio Banner (Collapsed by Default) */}
      {isFeatureEnabled('new_year_vault') && (
      <CollapsibleSection
        storageKey="dash_ny_2027"
        title="New Year 2027 Transformation Studio"
        badge={
          nyCountdown
            ? nyCountdown.isPostNewYear
              ? 'Happy 2027'
              : `${nyCountdown.days}d ${nyCountdown.hours}h left`
            : '2027 Plan'
        }
        summary="Draft your 2027 goals with AI or import a Year Plan PDF"
        icon={<Sparkles size={16} strokeWidth={1.75} />}
        accent="slate"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-[65ch] text-sm text-zinc-300">
            Draft 2027 goals or import an external Year Plan PDF into queued Tasks &amp; Habits.
          </p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/new-year"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
            >
              <Sparkles size={14} strokeWidth={1.75} />
              <span>Design 2027 plan</span>
            </Link>
            <Link
              href="/new-year"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
            >
              <Upload size={14} strokeWidth={1.75} />
              <span>Upload plan PDF</span>
            </Link>
          </div>
        </div>
      </CollapsibleSection>
      )}

      <WelcomeOnboardingModal
        isOpen={welcomeTourOpen}
        userName={userName || 'Friend'}
        onComplete={handleCloseWelcomeTour}
      />
    </div>
  );
}
