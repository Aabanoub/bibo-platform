import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { isOwnerEmail } from '@/lib/admin-auth';
import { getDateStrInTimeZone } from '@/lib/date-utils';

export interface AuthUserRecord {
  id: string;
  email: string | null;
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
  created_at?: string | null;
  last_sign_in_at?: string | null;
  app_metadata?: {
    provider?: string | null;
    providers?: string[] | null;
    is_locked?: boolean;
    locked_reason?: string | null;
    tier?: string | null;
  } | null;
  user_metadata?: {
    full_name?: string | null;
    name?: string | null;
    avatar_url?: string | null;
    picture?: string | null;
  } | null;
}

export interface ProfileMetadataRecord {
  id: string;
  full_name?: string | null;
  avatar_url?: string | null;
  theme?: string | null;
  telegram_chat_id?: string | null;
  daily_mood?: string | null;
  daily_mood_date?: string | null;
  updated_at?: string | null;
}

export interface BroadcastSummaryRow {
  id: string;
  title: string;
  is_active: boolean;
  updated_at: string;
}

export interface BroadcastDismissalRow {
  broadcast_id: string;
}

export interface OwnerUserDirectoryEntry {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  provider: string;
  isVerified: boolean;
  createdAt: string | null;
  lastSignInAt: string | null;
  theme: string;
  hasTelegram: boolean;
  tier: 'standard' | 'beta' | 'vip';
  isLocked: boolean;
  lockedReason: string;
  isOwner: boolean;
  todayAiCount: number;
}

export interface OwnerBroadcastStat {
  id: string;
  title: string;
  isActive: boolean;
  dismissalsCount: number;
  updatedAt: string;
}

export interface OwnerMetricsSnapshot {
  generatedAt: string;
  usersSummary: {
    total: number;
    verified: number;
    unverified: number;
    googleUsers: number;
    emailUsers: number;
    newLast24h: number;
    newLast7d: number;
    newLast30d: number;
    activeLast24h: number;
    activeLast7d: number;
    telegramConnected: number;
  };
  moduleUsage: {
    tasksTotal: number;
    tasksDone: number;
    taskCompletionRate: number;
    transactionsCount: number;
    notesCount: number;
    habitsCount: number;
    habitLogsCount: number;
    chatSessionsCount: number;
    chatMessagesCount: number;
    activeSchedulesCount: number;
    queuedPlansCount: number;
  };
  broadcastStats: OwnerBroadcastStat[];
  usersDirectory: OwnerUserDirectoryEntry[];
}

export interface OwnerMetricsRawInputs {
  authUsers: AuthUserRecord[];
  profiles: ProfileMetadataRecord[];
  moduleCounts: {
    tasksTotal: number;
    tasksDone: number;
    transactionsCount: number;
    notesCount: number;
    habitsCount: number;
    habitLogsCount: number;
    chatSessionsCount: number;
    chatMessagesCount: number;
    activeSchedulesCount: number;
    queuedPlansCount: number;
  };
  broadcasts: BroadcastSummaryRow[];
  dismissals: BroadcastDismissalRow[];
  dailyAiUsage?: Array<{ user_id: string; chat_count?: number; tools_count?: number; media_count?: number }>;
  now?: Date;
}

function parseTimestampMs(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Pure aggregator building privacy-safe platform analytics and an account
 * metadata roster without exposing private user content (notes, tasks,
 * transactions, or AI chat messages).
 */
export function buildOwnerMetricsSnapshot(input: OwnerMetricsRawInputs): OwnerMetricsSnapshot {
  const nowDate = input.now ?? new Date();
  const nowMs = nowDate.getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  const profileMap = new Map<string, ProfileMetadataRecord>();
  for (const profile of input.profiles) {
    if (profile?.id) profileMap.set(profile.id, profile);
  }

  const aiUsageMap = new Map<string, number>();
  for (const row of input.dailyAiUsage || []) {
    if (!row?.user_id) continue;
    const total = Number(row.chat_count || 0) + Number(row.tools_count || 0) + Number(row.media_count || 0);
    aiUsageMap.set(row.user_id, total);
  }

  let verified = 0;
  let unverified = 0;
  let googleUsers = 0;
  let emailUsers = 0;
  let newLast24h = 0;
  let newLast7d = 0;
  let newLast30d = 0;
  let activeLast24h = 0;
  let activeLast7d = 0;
  let telegramConnected = 0;

  const directory: OwnerUserDirectoryEntry[] = input.authUsers.map((authUser) => {
    const profile = profileMap.get(authUser.id);
    const provider = String(authUser.app_metadata?.provider || 'email').toLowerCase();
    const isGoogle =
      provider === 'google' ||
      Boolean(authUser.app_metadata?.providers?.some((p) => String(p).toLowerCase() === 'google'));

    const isVerified = Boolean(
      authUser.email_confirmed_at || authUser.confirmed_at || isGoogle
    );

    if (isVerified) verified += 1;
    else unverified += 1;

    if (isGoogle) googleUsers += 1;
    else emailUsers += 1;

    const createdMs = parseTimestampMs(authUser.created_at);
    if (createdMs !== null) {
      const ageMs = nowMs - createdMs;
      if (ageMs <= dayMs) newLast24h += 1;
      if (ageMs <= 7 * dayMs) newLast7d += 1;
      if (ageMs <= 30 * dayMs) newLast30d += 1;
    }

    const lastSignInMs = parseTimestampMs(authUser.last_sign_in_at);
    const profileUpdatedMs = parseTimestampMs(profile?.updated_at);
    const latestActivityMs = Math.max(lastSignInMs ?? 0, profileUpdatedMs ?? 0);
    if (latestActivityMs > 0) {
      const idleMs = nowMs - latestActivityMs;
      if (idleMs <= dayMs) activeLast24h += 1;
      if (idleMs <= 7 * dayMs) activeLast7d += 1;
    }

    const hasTelegram = Boolean(profile?.telegram_chat_id && profile.telegram_chat_id.trim());
    if (hasTelegram) telegramConnected += 1;

    const fullName =
      profile?.full_name?.trim() ||
      authUser.user_metadata?.full_name?.trim() ||
      authUser.user_metadata?.name?.trim() ||
      authUser.email?.split('@')[0] ||
      'User';

    const avatarUrl =
      profile?.avatar_url ||
      authUser.user_metadata?.avatar_url ||
      authUser.user_metadata?.picture ||
      null;

    const rawTier = String(authUser.app_metadata?.tier || '').toLowerCase();
    const tier: 'standard' | 'beta' | 'vip' =
      rawTier === 'beta' || rawTier === 'vip' ? rawTier : 'standard';

    return {
      id: authUser.id,
      email: authUser.email || 'unknown',
      fullName,
      avatarUrl,
      provider: isGoogle ? 'google' : provider || 'email',
      isVerified,
      createdAt: authUser.created_at || null,
      lastSignInAt: authUser.last_sign_in_at || null,
      theme: profile?.theme || 'ios-glass',
      hasTelegram,
      tier,
      isLocked: authUser.app_metadata?.is_locked === true,
      lockedReason: String(authUser.app_metadata?.locked_reason || ''),
      isOwner: isOwnerEmail(authUser.email),
      todayAiCount: aiUsageMap.get(authUser.id) || 0,
    };
  });

  // Sort most recently active / joined users first
  directory.sort((a, b) => {
    const aMs = parseTimestampMs(a.lastSignInAt) ?? parseTimestampMs(a.createdAt) ?? 0;
    const bMs = parseTimestampMs(b.lastSignInAt) ?? parseTimestampMs(b.createdAt) ?? 0;
    return bMs - aMs;
  });

  const dismissalCounts = new Map<string, number>();
  for (const row of input.dismissals) {
    if (!row?.broadcast_id) continue;
    dismissalCounts.set(row.broadcast_id, (dismissalCounts.get(row.broadcast_id) || 0) + 1);
  }

  const broadcastStats: OwnerBroadcastStat[] = input.broadcasts.map((b) => ({
    id: b.id,
    title: b.title || 'Untitled Broadcast',
    isActive: Boolean(b.is_active),
    dismissalsCount: dismissalCounts.get(b.id) || 0,
    updatedAt: b.updated_at,
  }));

  const { tasksTotal, tasksDone } = input.moduleCounts;
  const taskCompletionRate =
    tasksTotal > 0 ? Math.round((tasksDone / tasksTotal) * 100) : 0;

  return {
    generatedAt: nowDate.toISOString(),
    usersSummary: {
      total: input.authUsers.length,
      verified,
      unverified,
      googleUsers,
      emailUsers,
      newLast24h,
      newLast7d,
      newLast30d,
      activeLast24h,
      activeLast7d,
      telegramConnected,
    },
    moduleUsage: {
      ...input.moduleCounts,
      taskCompletionRate,
    },
    broadcastStats,
    usersDirectory: directory,
  };
}

async function safeHeadCount(
  queryPromise: PromiseLike<{ count: number | null; error: unknown }>
): Promise<number> {
  try {
    const { count, error } = await queryPromise;
    if (error || typeof count !== 'number') return 0;
    return count;
  } catch {
    return 0;
  }
}

async function listAllAuthUsers(admin: SupabaseClient): Promise<AuthUserRecord[]> {
  const allUsers: AuthUserRecord[] = [];
  const perPage = 200;
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(error.message || 'Failed to list authenticated users.');
    }
    const batch = (data?.users ?? []) as AuthUserRecord[];
    allUsers.push(...batch);
    if (batch.length < perPage) break;
  }
  return allUsers;
}

/**
 * Loads live owner-only platform analytics and safe user directory metadata
 * from Supabase using privileged service-role credentials on the server.
 */
export async function loadOwnerMetrics(): Promise<OwnerMetricsSnapshot> {
  const admin = getSupabaseAdmin({ requireServiceRole: true });

  const [
    authUsers,
    profilesRes,
    tasksTotal,
    tasksDone,
    transactionsCount,
    notesCount,
    habitsCount,
    habitLogsCount,
    chatSessionsCount,
    chatMessagesCount,
    activeSchedulesCount,
    queuedPlansCount,
    broadcastsRes,
    dismissalsRes,
    aiUsageRes,
  ] = await Promise.all([
    listAllAuthUsers(admin),
    admin
      .from('profiles')
      .select('id, full_name, avatar_url, theme, telegram_chat_id, daily_mood, daily_mood_date, updated_at'),
    safeHeadCount(admin.from('tasks').select('*', { count: 'exact', head: true })),
    safeHeadCount(
      admin.from('tasks').select('*', { count: 'exact', head: true }).eq('status', 'done')
    ),
    safeHeadCount(admin.from('transactions').select('*', { count: 'exact', head: true })),
    safeHeadCount(admin.from('notes').select('*', { count: 'exact', head: true })),
    safeHeadCount(admin.from('habits').select('*', { count: 'exact', head: true })),
    safeHeadCount(admin.from('habit_logs').select('*', { count: 'exact', head: true })),
    safeHeadCount(admin.from('chat_sessions').select('*', { count: 'exact', head: true })),
    safeHeadCount(admin.from('chat_messages').select('*', { count: 'exact', head: true })),
    safeHeadCount(
      admin.from('telegram_schedules').select('*', { count: 'exact', head: true }).eq('is_active', true)
    ),
    safeHeadCount(
      admin.from('new_year_queued_plans').select('*', { count: 'exact', head: true })
    ),
    admin
      .from('popup_broadcasts')
      .select('id, title, is_active, updated_at')
      .order('updated_at', { ascending: false }),
    admin.from('popup_broadcast_dismissals').select('broadcast_id'),
    admin
      .from('user_daily_ai_usage')
      .select('user_id, chat_count, tools_count, media_count')
      .eq('usage_date', getDateStrInTimeZone('Africa/Cairo', new Date())),
  ]);

  const profiles = (profilesRes.error ? [] : profilesRes.data || []) as ProfileMetadataRecord[];
  const broadcasts = (broadcastsRes.error ? [] : broadcastsRes.data || []) as BroadcastSummaryRow[];
  const dismissals = (dismissalsRes.error ? [] : dismissalsRes.data || []) as BroadcastDismissalRow[];
  const dailyAiUsage = (aiUsageRes.error ? [] : aiUsageRes.data || []) as Array<{
    user_id: string;
    chat_count?: number;
    tools_count?: number;
    media_count?: number;
  }>;

  return buildOwnerMetricsSnapshot({
    authUsers,
    profiles,
    moduleCounts: {
      tasksTotal,
      tasksDone,
      transactionsCount,
      notesCount,
      habitsCount,
      habitLogsCount,
      chatSessionsCount,
      chatMessagesCount,
      activeSchedulesCount,
      queuedPlansCount,
    },
    broadcasts,
    dismissals,
    dailyAiUsage,
  });
}
