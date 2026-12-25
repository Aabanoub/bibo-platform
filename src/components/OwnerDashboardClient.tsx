'use client';

import { useState, useMemo } from 'react';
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
} from 'lucide-react';
import type { OwnerMetricsSnapshot } from '@/lib/owner-metrics';

interface OwnerDashboardClientProps {
  initialMetrics: OwnerMetricsSnapshot | null;
  initialError?: string | null;
  ownerEmail: string;
}

type RosterFilter = 'all' | 'google' | 'email' | 'telegram' | 'unverified';

function formatShortDate(iso?: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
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
 * Owner-only Bento analytics view displaying registered account metadata,
 * growth & engagement counts, module totals, and broadcast reach while
 * keeping private user content isolated.
 */
export default function OwnerDashboardClient({
  initialMetrics,
  initialError = null,
  ownerEmail,
}: OwnerDashboardClientProps) {
  const [metrics, setMetrics] = useState<OwnerMetricsSnapshot | null>(initialMetrics);
  const [error, setError] = useState<string | null>(initialError);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [rosterFilter, setRosterFilter] = useState<RosterFilter>('all');
  const [brokenAvatars, setBrokenAvatars] = useState<Record<string, boolean>>({});

  const handleRefresh = async () => {
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch('/api/owner/metrics', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data?.metrics) {
        throw new Error(data?.error || 'Failed to refresh owner metrics');
      }
      setMetrics(data.metrics as OwnerMetricsSnapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh metrics');
    } finally {
      setRefreshing(false);
    }
  };

  const filteredUsers = useMemo(() => {
    if (!metrics) return [];
    const q = searchQuery.trim().toLowerCase();
    return metrics.usersDirectory.filter((u) => {
      if (rosterFilter === 'google' && u.provider !== 'google') return false;
      if (rosterFilter === 'email' && u.provider === 'google') return false;
      if (rosterFilter === 'telegram' && !u.hasTelegram) return false;
      if (rosterFilter === 'unverified' && u.isVerified) return false;

      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.theme.toLowerCase().includes(q)
      );
    });
  }, [metrics, searchQuery, rosterFilter]);

  const usersSummary = metrics?.usersSummary;
  const moduleUsage = metrics?.moduleUsage;

  return (
    <div className="w-full max-w-6xl mx-auto pb-4 text-slate-100 space-y-6">
      {/* Hero Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500/20 via-blue-600/25 to-indigo-600/25 border border-emerald-500/35 text-emerald-300 shadow-lg shadow-emerald-950/30">
            <ShieldCheck size={22} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Owner Insights
              </h1>
              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                Owner-Only
              </span>
            </div>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              Signed in as {ownerEmail}
              {metrics?.generatedAt ? ` · Updated ${formatRelativeTime(metrics.generatedAt)}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="self-start sm:self-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs sm:text-sm font-semibold text-slate-200 hover:text-white transition active:scale-95 disabled:opacity-50"
        >
          <RefreshCw size={15} className={refreshing ? 'animate-spin text-blue-400' : 'text-blue-400'} />
          <span>{refreshing ? 'Refreshing...' : 'Refresh Data'}</span>
        </button>
      </header>

      {/* Privacy Safeguard Pill */}
      <div className="rounded-2xl border border-blue-500/25 bg-blue-950/20 px-4 py-3 flex items-start sm:items-center gap-3 text-xs text-blue-200">
        <Lock size={15} className="text-blue-400 shrink-0 mt-0.5 sm:mt-0" />
        <p className="leading-relaxed">
          <strong className="text-white">Privacy-Safe Scope:</strong> This dashboard surfaces
          account roster metadata, signups, Telegram link status, broadcast views, and aggregate
          module totals. Private user tasks, finances, notes, passwords, and AI chats remain isolated.
        </p>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-950/30 px-4 py-3.5 text-xs sm:text-sm text-rose-200 flex items-start gap-2.5">
          <AlertCircle size={17} className="text-rose-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-rose-100">Could not load live owner metrics</p>
            <p className="text-xs text-rose-200/80 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {metrics && usersSummary && moduleUsage && (
        <>
          {/* Primary User Growth Bento Cards */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="rounded-2xl border border-blue-500/25 bg-gradient-to-br from-slate-900 to-blue-950/20 p-4 space-y-2">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[11px] font-semibold uppercase tracking-wider">Total Users</span>
                <Users size={16} className="text-blue-400" />
              </div>
              <p className="text-2xl sm:text-3xl font-bold text-white tabular-nums">
                {usersSummary.total}
              </p>
              <p className="text-[11px] text-slate-400">
                {usersSummary.googleUsers} Google · {usersSummary.emailUsers} Email
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-slate-900 to-emerald-950/20 p-4 space-y-2">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[11px] font-semibold uppercase tracking-wider">Verified</span>
                <UserCheck size={16} className="text-emerald-400" />
              </div>
              <p className="text-2xl sm:text-3xl font-bold text-emerald-300 tabular-nums">
                {usersSummary.verified}
              </p>
              <p className="text-[11px] text-slate-400">
                {usersSummary.unverified} pending confirmation
              </p>
            </div>

            <div className="rounded-2xl border border-purple-500/25 bg-gradient-to-br from-slate-900 to-purple-950/20 p-4 space-y-2">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[11px] font-semibold uppercase tracking-wider">Active (7d)</span>
                <Activity size={16} className="text-purple-400" />
              </div>
              <p className="text-2xl sm:text-3xl font-bold text-purple-300 tabular-nums">
                {usersSummary.activeLast7d}
              </p>
              <p className="text-[11px] text-slate-400">
                {usersSummary.activeLast24h} active in last 24h · +{usersSummary.newLast7d} new (7d)
              </p>
            </div>

            <div className="rounded-2xl border border-cyan-500/25 bg-gradient-to-br from-slate-900 to-cyan-950/20 p-4 space-y-2">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[11px] font-semibold uppercase tracking-wider">Telegram Link</span>
                <Send size={16} className="text-cyan-400" />
              </div>
              <p className="text-2xl sm:text-3xl font-bold text-cyan-300 tabular-nums">
                {usersSummary.telegramConnected}
              </p>
              <p className="text-[11px] text-slate-400">
                {moduleUsage.activeSchedulesCount} active cron schedules
              </p>
            </div>
          </section>

          {/* Module Usage Totals (Aggregate Counts Only) */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-1">
              Platform Activity Totals (Aggregate)
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <CheckSquare size={13} className="text-blue-400" />
                  <span>Tasks</span>
                </div>
                <p className="text-lg font-bold text-white tabular-nums">{moduleUsage.tasksTotal}</p>
                <p className="text-[11px] text-emerald-400 font-medium">
                  {moduleUsage.taskCompletionRate}% completed
                </p>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Wallet size={13} className="text-emerald-400" />
                  <span>Transactions</span>
                </div>
                <p className="text-lg font-bold text-white tabular-nums">
                  {moduleUsage.transactionsCount}
                </p>
                <p className="text-[11px] text-slate-500">Ledger records</p>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <StickyNote size={13} className="text-amber-400" />
                  <span>Notes</span>
                </div>
                <p className="text-lg font-bold text-white tabular-nums">{moduleUsage.notesCount}</p>
                <p className="text-[11px] text-slate-500">Saved notes</p>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Flame size={13} className="text-orange-400" />
                  <span>Habits</span>
                </div>
                <p className="text-lg font-bold text-white tabular-nums">{moduleUsage.habitsCount}</p>
                <p className="text-[11px] text-slate-500">{moduleUsage.habitLogsCount} check-ins</p>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <MessageSquare size={13} className="text-indigo-400" />
                  <span>AI Chats</span>
                </div>
                <p className="text-lg font-bold text-white tabular-nums">
                  {moduleUsage.chatSessionsCount}
                </p>
                <p className="text-[11px] text-slate-500">{moduleUsage.chatMessagesCount} messages</p>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Sparkles size={13} className="text-amber-300" />
                  <span>2027 Vault</span>
                </div>
                <p className="text-lg font-bold text-white tabular-nums">
                  {moduleUsage.queuedPlansCount}
                </p>
                <p className="text-[11px] text-slate-500">Queued goals</p>
              </div>
            </div>
          </section>

          {/* Registered Users Directory (Safe Account Metadata Only) */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                  <Users size={16} className="text-blue-400" />
                  <span>Registered Accounts</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-mono">
                    {filteredUsers.length}
                  </span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Sorted by most recent activity · +{usersSummary.newLast30d} joined in last 30d
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name, email, theme..."
                    className="w-full sm:w-56 pl-8 pr-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex items-center gap-1 overflow-x-auto p-0.5 rounded-xl bg-slate-950 border border-slate-800">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'google', label: 'Google' },
                      { id: 'email', label: 'Email' },
                      { id: 'telegram', label: 'Telegram' },
                      { id: 'unverified', label: 'Pending' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setRosterFilter(f.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                        rosterFilter === f.id
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredUsers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No accounts match the selected filter.
              </div>
            ) : (
              <>
                {/* Mobile Card List */}
                <div className="divide-y divide-slate-800/70 sm:hidden">
                  {filteredUsers.map((u) => {
                    const showAvatar = Boolean(u.avatarUrl && !brokenAvatars[u.id]);
                    return (
                      <div key={u.id} className="p-3.5 space-y-2">
                        <div className="flex items-center gap-3 min-w-0">
                          {showAvatar ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={u.avatarUrl!}
                              alt={u.fullName}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              onError={() => setBrokenAvatars((p) => ({ ...p, [u.id]: true }))}
                              className="w-9 h-9 rounded-full object-cover border border-slate-700 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-bold text-slate-300 shrink-0 uppercase">
                              {u.fullName.slice(0, 2)}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-white truncate">{u.fullName}</p>
                            <p className="text-xs text-slate-400 truncate">{u.email}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                          <span
                            className={`px-2 py-0.5 rounded-md border font-medium ${
                              u.isVerified
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                            }`}
                          >
                            {u.isVerified ? 'Verified' : 'Pending'}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300 capitalize">
                            {u.provider}
                          </span>
                          {u.hasTelegram && (
                            <span className="px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                              Telegram
                            </span>
                          )}
                          <span className="text-slate-500 ml-auto">
                            Active {formatRelativeTime(u.lastSignInAt || u.createdAt)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Tablet & Desktop Table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-950/60 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="px-4 py-3 font-semibold">User</th>
                        <th className="px-4 py-3 font-semibold">Auth</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold">Telegram</th>
                        <th className="px-4 py-3 font-semibold">Theme</th>
                        <th className="px-4 py-3 font-semibold">Joined</th>
                        <th className="px-4 py-3 font-semibold">Last Active</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {filteredUsers.map((u) => {
                        const showAvatar = Boolean(u.avatarUrl && !brokenAvatars[u.id]);
                        return (
                          <tr key={u.id} className="hover:bg-slate-800/30 transition-colors">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2.5 min-w-0">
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
                                    className="w-8 h-8 rounded-full object-cover border border-slate-700 shrink-0"
                                  />
                                ) : (
                                  <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-[11px] font-bold text-slate-300 shrink-0 uppercase">
                                    {u.fullName.slice(0, 2)}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="font-semibold text-white truncate max-w-[180px]">
                                    {u.fullName}
                                  </p>
                                  <p className="text-[11px] text-slate-400 truncate max-w-[220px]">
                                    {u.email}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 capitalize text-slate-300">{u.provider}</td>
                            <td className="px-4 py-3">
                              {u.isVerified ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold">
                                  <CheckCircle2 size={11} />
                                  Verified
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-semibold">
                                  <Clock size={11} />
                                  Pending
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {u.hasTelegram ? (
                                <span className="text-cyan-300 font-medium">Linked</span>
                              ) : (
                                <span className="text-slate-600">&mdash;</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-400">{u.theme}</td>
                            <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                              {formatShortDate(u.createdAt)}
                            </td>
                            <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                              {formatRelativeTime(u.lastSignInAt || u.createdAt)}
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

          {/* Popup Broadcast Reach Summary */}
          {metrics.broadcastStats.length > 0 && (
            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Megaphone size={16} className="text-purple-400" />
                  <span>Popup Broadcast Reach</span>
                </h2>
                <span className="text-[11px] text-slate-400">
                  {metrics.broadcastStats.length} campaign
                  {metrics.broadcastStats.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {metrics.broadcastStats.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{b.title}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {b.dismissalsCount} user acknowledgment
                        {b.dismissalsCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold shrink-0 ${
                        b.isActive
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                          : 'bg-slate-800 border-slate-700 text-slate-400'
                      }`}
                    >
                      {b.isActive ? 'Live' : 'Paused'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
