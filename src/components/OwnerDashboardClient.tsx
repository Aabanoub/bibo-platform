'use client';

import { useState, useMemo, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  Users,
  UserCheck,
  Activity,
  RefreshCw,
  Search,
  Send,
  CheckSquare,
  Wallet,
  StickyNote,
  Flame,
  MessageSquare,
  Sparkles,
  Megaphone,
  CheckCircle2,
  Clock,
  Lock,
  AlertCircle,
  Sliders,
  Cpu,
  Terminal,
  Bot,
  MoreHorizontal,
} from 'lucide-react';
import type { OwnerMetricsSnapshot, OwnerUserDirectoryEntry } from '@/lib/owner-metrics';
import { DEFAULT_PLATFORM_SETTINGS, type PlatformSettings, type UserTier } from '@/lib/platform-controls';
import {
  OwnerControlsPanel,
  OwnerAiQuotasPanel,
  OwnerOperationsPanel,
  UserModerationModal,
  type AuditLogRow,
  type ErrorLogRow,
  type FeatureDef,
  type FeedbackRow,
} from '@/components/owner/OwnerControlsPanels';

interface OwnerDashboardClientProps {
  initialMetrics: OwnerMetricsSnapshot | null;
  initialError?: string | null;
  ownerEmail: string;
}

type RosterFilter = 'all' | 'google' | 'email' | 'telegram' | 'locked' | 'unverified';
type OwnerTab = 'overview' | 'users' | 'controls' | 'ai_quotas' | 'operations';

function formatShortDate(iso?: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return 'Never';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Unknown';
  const diffMins = Math.floor((Date.now() - ms) / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return formatShortDate(iso);
}

/**
 * Full-featured Owner Control Center combining platform metrics, live system
 * kill switches, user moderation, AI provider routing/quotas, cron operations,
 * feedback triage, error logs, and audit history.
 */
export default function OwnerDashboardClient({
  initialMetrics,
  initialError = null,
  ownerEmail,
}: OwnerDashboardClientProps) {
  const [activeTab, setActiveTab] = useState<OwnerTab>('overview');
  const [metrics, setMetrics] = useState<OwnerMetricsSnapshot | null>(initialMetrics);
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);
  const [featureDefs, setFeatureDefs] = useState<FeatureDef[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [errorLogs, setErrorLogs] = useState<ErrorLogRow[]>([]);
  const [feedback, setFeedback] = useState<FeedbackRow[]>([]);
  const [aiUsageToday, setAiUsageToday] = useState({
    activeAiUsers: 0,
    chatRequests: 0,
    toolRequests: 0,
    mediaRequests: 0,
    totalRequests: 0,
  });

  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [savingControls, setSavingControls] = useState(false);
  const [userBusy, setUserBusy] = useState(false);
  const [cronBusy, setCronBusy] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [rosterFilter, setRosterFilter] = useState<RosterFilter>('all');
  const [brokenAvatars, setBrokenAvatars] = useState<Record<string, boolean>>({});
  const [managingUser, setManagingUser] = useState<OwnerUserDirectoryEntry | null>(null);

  const loadControlsData = useCallback(async () => {
    try {
      const res = await fetch('/api/owner/controls', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data?.settings) {
        setSettings(data.settings);
        setFeatureDefs(data.featureDefinitions || []);
        setAuditLogs(data.auditLogs || []);
        setErrorLogs(data.errorLogs || []);
        setFeedback(data.feedback || []);
        if (data.todayAiUsageSummary) setAiUsageToday(data.todayAiUsageSummary);
      }
    } catch {
      // Non-fatal controls load error surfaced if user refreshes
    }
  }, []);

  useEffect(() => {
    loadControlsData();
  }, [loadControlsData]);

  const handleRefreshAll = async () => {
    setRefreshing(true);
    setError(null);
    setNotice(null);
    try {
      const [metricsRes] = await Promise.all([
        fetch('/api/owner/metrics', { cache: 'no-store' }),
        loadControlsData(),
      ]);
      const data = await metricsRes.json();
      if (!metricsRes.ok || !data?.metrics) {
        throw new Error(data?.error || 'Failed to refresh owner metrics');
      }
      setMetrics(data.metrics as OwnerMetricsSnapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh metrics');
    } finally {
      setRefreshing(false);
    }
  };

  const handleSavePatch = async (patch: Partial<PlatformSettings>) => {
    setSavingControls(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/owner/controls', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not save platform settings.');
      setSettings(data.settings);
      setNotice('Platform controls saved and active immediately.');
      await loadControlsData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSavingControls(false);
    }
  };

  const handleUserAction = async (payload: {
    userId: string;
    action:
      | 'lock'
      | 'unlock'
      | 'force_signout'
      | 'verify_email'
      | 'set_tier'
      | 'reset_tour'
      | 'reset_quota'
      | 'send_telegram_dm';
    reason?: string;
    tier?: UserTier;
    message?: string;
  }) => {
    setUserBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/owner/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'User action failed.');
      setNotice(data.message || 'User updated.');
      await handleRefreshAll();
      setManagingUser(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'User action failed.');
    } finally {
      setUserBusy(false);
    }
  };

  const handleRunCron = async (job: 'daily_summary' | 'notifications' | 'test_alert') => {
    setCronBusy(job);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/owner/cron-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ job }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Cron execution failed.');
      setNotice(data.message || 'Task executed.');
      await loadControlsData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Execution failed.');
    } finally {
      setCronBusy(null);
    }
  };

  const handleTriageFeedback = async (id: string, status: FeedbackRow['status']) => {
    setError(null);
    try {
      const res = await fetch('/api/owner/feedback', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status }),
      });
      if (!res.ok) throw new Error('Could not update feedback status.');
      await loadControlsData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Triage failed.');
    }
  };

  const handleResolveError = async (id: string) => {
    await fetch('/api/owner/errors', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, resolved: true }),
    });
    await loadControlsData();
  };

  const handleClearResolvedErrors = async () => {
    await fetch('/api/owner/errors', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clearResolved: true }),
    });
    await loadControlsData();
  };

  const filteredUsers = useMemo(() => {
    if (!metrics) return [];
    const q = searchQuery.trim().toLowerCase();
    return metrics.usersDirectory.filter((u) => {
      if (rosterFilter === 'google' && u.provider !== 'google') return false;
      if (rosterFilter === 'email' && u.provider === 'google') return false;
      if (rosterFilter === 'telegram' && !u.hasTelegram) return false;
      if (rosterFilter === 'locked' && !u.isLocked) return false;
      if (rosterFilter === 'unverified' && u.isVerified) return false;

      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.tier.toLowerCase().includes(q) ||
        u.theme.toLowerCase().includes(q)
      );
    });
  }, [metrics, searchQuery, rosterFilter]);

  const usersSummary = metrics?.usersSummary;
  const moduleUsage = metrics?.moduleUsage;
  const openFeedbackCount = feedback.filter((f) => f.status === 'new').length;
  const openErrorsCount = errorLogs.filter((e) => !e.resolved).length;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-8 text-zinc-100">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 border-b border-[var(--border-subtle)] pb-4 pt-1 sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <ShieldCheck size={20} strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-2xl">
                Owner Control Center
              </h1>
              {settings.maintenance_mode && (
                <span className="rounded-md border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                  Maintenance Live
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-zinc-400">
              {ownerEmail}
              {metrics?.generatedAt ? ` · Updated ${formatRelativeTime(metrics.generatedAt)}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Link
            href="/ai-trainer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-[var(--bg-elevated)]"
          >
            <Bot size={14} strokeWidth={1.75} />
            <span>AI Trainer</span>
          </Link>
          <Link
            href="/broadcast"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-[var(--bg-elevated)]"
          >
            <Megaphone size={14} strokeWidth={1.75} />
            <span>Popup Studio</span>
          </Link>
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <RefreshCw size={14} strokeWidth={1.75} className={refreshing ? 'animate-spin' : ''} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </header>

      {/* Tab Bar */}
      <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
        {(
          [
            { id: 'overview', label: 'Overview', icon: <Activity size={14} strokeWidth={1.75} /> },
            { id: 'users', label: `Users (${usersSummary?.total ?? 0})`, icon: <Users size={14} strokeWidth={1.75} /> },
            { id: 'controls', label: 'Controls & Flags', icon: <Sliders size={14} strokeWidth={1.75} /> },
            { id: 'ai_quotas', label: 'AI & Quotas', icon: <Cpu size={14} strokeWidth={1.75} /> },
            {
              id: 'operations',
              label:
                openFeedbackCount + openErrorsCount > 0
                  ? `Ops & Inbox (${openFeedbackCount + openErrorsCount})`
                  : 'Ops & Inbox',
              icon: <Terminal size={14} strokeWidth={1.75} />,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-[var(--accent)] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Feedback & Errors */}
      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200"
        >
          <CheckCircle2 size={15} strokeWidth={1.75} className="shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          <AlertCircle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && metrics && usersSummary && moduleUsage && (
        <div className="space-y-6">
          <div className="flex items-start gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-zinc-300 sm:items-center">
            <Lock size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[var(--accent-text)] sm:mt-0" />
            <p className="leading-relaxed">
              <strong className="text-zinc-100">Privacy Boundary:</strong> Owner controls manage
              system access, quotas, account states, and aggregate telemetry without inspecting private notes, tasks, or transactions.
            </p>
          </div>

          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between text-zinc-400">
                <span className="text-[11px] font-medium uppercase tracking-wider">Total Users</span>
                <Users size={15} strokeWidth={1.75} className="text-[var(--accent-text)]" />
              </div>
              <p className="text-2xl font-semibold tabular-nums text-zinc-100">{usersSummary.total}</p>
              <p className="text-[11px] text-zinc-400">
                {usersSummary.googleUsers} Google · {usersSummary.emailUsers} Email
              </p>
            </div>

            <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between text-zinc-400">
                <span className="text-[11px] font-medium uppercase tracking-wider">Verified</span>
                <UserCheck size={15} strokeWidth={1.75} className="text-emerald-400" />
              </div>
              <p className="text-2xl font-semibold tabular-nums text-emerald-300">{usersSummary.verified}</p>
              <p className="text-[11px] text-zinc-400">{usersSummary.unverified} pending</p>
            </div>

            <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between text-zinc-400">
                <span className="text-[11px] font-medium uppercase tracking-wider">AI Calls Today</span>
                <Cpu size={15} strokeWidth={1.75} className="text-[var(--accent-text)]" />
              </div>
              <p className="text-2xl font-semibold tabular-nums text-zinc-100">
                {aiUsageToday.totalRequests}
              </p>
              <p className="text-[11px] text-zinc-400 tabular-nums">
                {aiUsageToday.activeAiUsers} users · Cap {settings.ai_daily_quotas.global_daily_cap}
              </p>
            </div>

            <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between text-zinc-400">
                <span className="text-[11px] font-medium uppercase tracking-wider">Telegram Link</span>
                <Send size={15} strokeWidth={1.75} className="text-[var(--accent-text)]" />
              </div>
              <p className="text-2xl font-semibold tabular-nums text-zinc-100">
                {usersSummary.telegramConnected}
              </p>
              <p className="text-[11px] text-zinc-400">
                {moduleUsage.activeSchedulesCount} active cron schedules
              </p>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-400">
              Platform Activity Totals
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: 'Tasks', value: moduleUsage.tasksTotal, sub: `${moduleUsage.taskCompletionRate}% done`, icon: <CheckSquare size={13} strokeWidth={1.75} /> },
                { label: 'Transactions', value: moduleUsage.transactionsCount, sub: 'Ledger records', icon: <Wallet size={13} strokeWidth={1.75} /> },
                { label: 'Notes', value: moduleUsage.notesCount, sub: 'Saved notes', icon: <StickyNote size={13} strokeWidth={1.75} /> },
                { label: 'Habits', value: moduleUsage.habitsCount, sub: `${moduleUsage.habitLogsCount} check-ins`, icon: <Flame size={13} strokeWidth={1.75} /> },
                { label: 'AI Chats', value: moduleUsage.chatSessionsCount, sub: `${moduleUsage.chatMessagesCount} messages`, icon: <MessageSquare size={13} strokeWidth={1.75} /> },
                { label: '2027 Vault', value: moduleUsage.queuedPlansCount, sub: 'Queued goals', icon: <Sparkles size={13} strokeWidth={1.75} /> },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5"
                >
                  <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                    <span className="text-[var(--accent-text)]">{stat.icon}</span>
                    <span>{stat.label}</span>
                  </div>
                  <p className="text-lg font-semibold tabular-nums text-zinc-100">{stat.value}</p>
                  <p className="text-[11px] text-zinc-500">{stat.sub}</p>
                </div>
              ))}
            </div>
          </section>

          {metrics.broadcastStats.length > 0 && (
            <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <Megaphone size={15} strokeWidth={1.75} className="text-[var(--accent-text)]" />
                  <span>Popup Broadcast Reach</span>
                </h2>
                <span className="text-[11px] text-zinc-400">{metrics.broadcastStats.length} campaigns</span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {metrics.broadcastStats.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-zinc-100">{b.title}</p>
                      <p className="mt-0.5 text-[11px] text-zinc-400">
                        {b.dismissalsCount} acknowledgment{b.dismissalsCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-medium ${
                        b.isActive
                          ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-zinc-400'
                      }`}
                    >
                      {b.isActive ? 'Live' : 'Paused'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: USERS & MODERATION */}
      {activeTab === 'users' && metrics && usersSummary && (
        <section className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="flex flex-col justify-between gap-3 border-b border-[var(--border-subtle)] p-4 lg:flex-row lg:items-center">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Users size={15} strokeWidth={1.75} className="text-[var(--accent-text)]" />
                <span>Registered Accounts</span>
                <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-xs text-zinc-300">
                  {filteredUsers.length}
                </span>
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Manage tiers, session revocations, account locks, AI quotas, and direct Telegram notices.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative">
                <Search
                  size={14}
                  strokeWidth={1.75}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name, email, tier..."
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-[var(--accent)] focus:outline-none sm:w-56"
                />
              </div>

              <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'google', label: 'Google' },
                    { id: 'email', label: 'Email' },
                    { id: 'telegram', label: 'Telegram' },
                    { id: 'locked', label: 'Locked' },
                    { id: 'unverified', label: 'Pending' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setRosterFilter(f.id)}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      rosterFilter === f.id
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredUsers.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              No accounts match the selected filter.
            </div>
          ) : (
            <>
              {/* Mobile Card List */}
              <div className="divide-y divide-[var(--border-subtle)] sm:hidden">
                {filteredUsers.map((u) => {
                  const showAvatar = Boolean(u.avatarUrl && !brokenAvatars[u.id]);
                  return (
                    <div key={u.id} className="space-y-2.5 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          {showAvatar ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={u.avatarUrl!}
                              alt={u.fullName}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onError={() => setBrokenAvatars((p) => ({ ...p, [u.id]: true }))}
                              className="h-9 w-9 shrink-0 rounded-full border border-[var(--border-subtle)] object-cover"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-semibold uppercase text-zinc-300">
                              {u.fullName.slice(0, 2)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-zinc-100">{u.fullName}</p>
                            <p className="truncate text-xs text-zinc-400">{u.email}</p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setManagingUser(u)}
                          className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-[var(--bg-elevated)]"
                        >
                          Manage
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 uppercase text-zinc-300">
                          {u.tier}
                        </span>
                        {u.isLocked && (
                          <span className="rounded border border-rose-500/30 bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                            Locked
                          </span>
                        )}
                        <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 capitalize text-zinc-300">
                          {u.provider}
                        </span>
                        <span className="ml-auto text-zinc-500 tabular-nums">
                          {u.todayAiCount} AI · {formatRelativeTime(u.lastSignInAt || u.createdAt)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Tablet & Desktop Table */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 text-[11px] uppercase tracking-wider text-zinc-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">User</th>
                      <th className="px-4 py-3 font-medium">Tier</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">AI Today</th>
                      <th className="px-4 py-3 font-medium">Telegram</th>
                      <th className="px-4 py-3 font-medium">Last Active</th>
                      <th className="px-4 py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredUsers.map((u) => {
                      const showAvatar = Boolean(u.avatarUrl && !brokenAvatars[u.id]);
                      return (
                        <tr key={u.id} className="transition-colors hover:bg-[var(--bg-elevated)]/40">
                          <td className="px-4 py-3">
                            <div className="flex min-w-0 items-center gap-2.5">
                              {showAvatar ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={u.avatarUrl!}
                                  alt={u.fullName}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setBrokenAvatars((p) => ({ ...p, [u.id]: true }))
                                  }
                                  className="h-8 w-8 shrink-0 rounded-full border border-[var(--border-subtle)] object-cover"
                                />
                              ) : (
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] font-semibold uppercase text-zinc-300">
                                  {u.fullName.slice(0, 2)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="max-w-[180px] truncate font-medium text-zinc-100">
                                  {u.fullName}
                                </p>
                                <p className="max-w-[220px] truncate text-[11px] text-zinc-400">
                                  {u.email}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-medium uppercase text-zinc-200">
                              {u.tier}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            {u.isLocked ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300">
                                <Lock size={11} strokeWidth={1.75} />
                                Locked
                              </span>
                            ) : u.isVerified ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                                <CheckCircle2 size={11} strokeWidth={1.75} />
                                Verified
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                                <Clock size={11} strokeWidth={1.75} />
                                Pending
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-zinc-300">
                            {u.todayAiCount}
                          </td>
                          <td className="px-4 py-3">
                            {u.hasTelegram ? (
                              <span className="font-medium text-[var(--accent-text)]">Linked</span>
                            ) : (
                              <span className="text-zinc-600">&mdash;</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-zinc-300">
                            {formatRelativeTime(u.lastSignInAt || u.createdAt)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setManagingUser(u)}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-[var(--bg-elevated)]"
                            >
                              <MoreHorizontal size={13} strokeWidth={1.75} />
                              <span>Manage</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 3: CONTROLS & FEATURE FLAGS */}
      {activeTab === 'controls' && (
        <OwnerControlsPanel
          key={settings.updated_at || 'controls'}
          settings={settings}
          featureDefinitions={featureDefs}
          saving={savingControls}
          onSavePatch={handleSavePatch}
        />
      )}

      {/* TAB 4: AI ROUTING, QUOTAS & ALERTS */}
      {activeTab === 'ai_quotas' && (
        <OwnerAiQuotasPanel
          key={settings.updated_at || 'quotas'}
          settings={settings}
          saving={savingControls}
          onSavePatch={handleSavePatch}
        />
      )}

      {/* TAB 5: OPERATIONS, CRONS, FEEDBACK INBOX & AUDIT LOG */}
      {activeTab === 'operations' && (
        <OwnerOperationsPanel
          settings={settings}
          feedback={feedback}
          errorLogs={errorLogs}
          auditLogs={auditLogs}
          busyAction={cronBusy}
          onRunCron={handleRunCron}
          onTriageFeedback={handleTriageFeedback}
          onResolveError={handleResolveError}
          onClearResolvedErrors={handleClearResolvedErrors}
        />
      )}

      <UserModerationModal
        key={managingUser?.id || 'none'}
        user={managingUser}
        busy={userBusy}
        onClose={() => setManagingUser(null)}
        onExecute={handleUserAction}
      />
    </div>
  );
}
