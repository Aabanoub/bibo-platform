import { NextResponse } from 'next/server';
import { getSupabaseAdmin, hasValidServiceRoleKey } from '@/lib/supabase-admin';
import { isOwnerUser } from '@/lib/admin-auth';
import {
  setRuntimeAiOverrides,
  type ProviderId,
} from '@/lib/ai-providers';
import { getDateStrInTimeZone } from '@/lib/date-utils';
import type { SeasonalOverrideMode } from '@/lib/seasonal-event';

// ---------------------------------------------------------------------------
// Types & Defaults
// ---------------------------------------------------------------------------

export type SignupMode = 'open' | 'invite_only' | 'paused';
export type UserTier = 'standard' | 'beta' | 'vip';
export type FeatureRolloutAudience = 'all' | 'beta' | 'owner_only';
export type QuotaBucket = 'chat' | 'ai_tools' | 'media';

export type FeatureKey =
  | 'ai_chat'
  | 'voice_notes'
  | 'vision_scanner'
  | 'curriculum_builder'
  | 'syllabus_import'
  | 'focus_mode'
  | 'enhance_studio'
  | 'qr_studio'
  | 'speed_test'
  | 'new_year_vault'
  | 'telegram_bot'
  | 'weekly_review';

export interface FeatureFlagConfig {
  enabled: boolean;
  audience: FeatureRolloutAudience;
}

export interface TierQuotaLimits {
  chat: number;
  ai_tools: number;
  media: number;
}

export interface AiDailyQuotasConfig {
  standard: TierQuotaLimits;
  beta: TierQuotaLimits;
  vip: TierQuotaLimits;
  global_daily_cap: number;
}

export interface AiModelOverridesConfig {
  gemini_model: string;
  groq_model: string;
  openrouter_model: string;
}

export interface OwnerTelegramAlertsConfig {
  on_new_signup: boolean;
  on_ai_error: boolean;
  owner_chat_id: string;
}

export interface CronJobStatusEntry {
  last_run_at: string;
  ok: boolean;
  summary: string;
}

export interface PlatformSettings {
  id: string;
  maintenance_mode: boolean;
  maintenance_message: string;
  maintenance_eta: string;
  signup_mode: SignupMode;
  signup_invite_code: string;
  seasonal_override: SeasonalOverrideMode;
  feature_flags: Record<FeatureKey, FeatureFlagConfig>;
  ai_provider_order: ProviderId[];
  ai_model_overrides: AiModelOverridesConfig;
  ai_daily_quotas: AiDailyQuotasConfig;
  owner_telegram_alerts: OwnerTelegramAlertsConfig;
  cron_status: {
    daily_summary?: CronJobStatusEntry;
    notifications?: CronJobStatusEntry;
  };
  updated_by?: string | null;
  updated_at?: string | null;
}

export const ALL_FEATURE_KEYS: readonly { key: FeatureKey; label: string; description: string }[] = [
  { key: 'ai_chat', label: 'AI Chat Assistant', description: 'Conversational AI copilot and tool actions' },
  { key: 'voice_notes', label: 'Voice Notes & Transcription', description: 'Bilingual audio transcription and extraction' },
  { key: 'vision_scanner', label: 'Receipt & Document Vision', description: 'Image OCR and exam-table extraction' },
  { key: 'curriculum_builder', label: 'AI Course Builder', description: 'Multi-lesson curriculum generator & recall quiz' },
  { key: 'syllabus_import', label: 'Syllabus PDF / Image Import', description: 'Extract study roadmaps from uploaded files' },
  { key: 'focus_mode', label: 'Focus Studio & Noise Guard', description: 'Deep-work focus timer and rain audio' },
  { key: 'enhance_studio', label: 'Photo Enhancer', description: 'Client-side photo upscale and retouch studio' },
  { key: 'qr_studio', label: 'QR Code Studio', description: 'Custom QR generator and saved codes' },
  { key: 'speed_test', label: 'WiFi Speed Tester', description: 'Download, upload, and bufferbloat diagnostics' },
  { key: 'new_year_vault', label: 'New Year 2027 Studio', description: '2026 review and midnight-vaulted 2027 plans' },
  { key: 'telegram_bot', label: 'Telegram Bot & Briefings', description: 'Two-way bot commands and custom schedules' },
  { key: 'weekly_review', label: 'Weekly Life Review', description: 'Weekly AI report and 365-day Life Wall' },
];

export const DEFAULT_FEATURE_FLAGS: Record<FeatureKey, FeatureFlagConfig> = {
  ai_chat: { enabled: true, audience: 'all' },
  voice_notes: { enabled: true, audience: 'all' },
  vision_scanner: { enabled: true, audience: 'all' },
  curriculum_builder: { enabled: true, audience: 'all' },
  syllabus_import: { enabled: true, audience: 'all' },
  focus_mode: { enabled: true, audience: 'all' },
  enhance_studio: { enabled: true, audience: 'all' },
  qr_studio: { enabled: true, audience: 'all' },
  speed_test: { enabled: true, audience: 'all' },
  new_year_vault: { enabled: true, audience: 'all' },
  telegram_bot: { enabled: true, audience: 'all' },
  weekly_review: { enabled: true, audience: 'all' },
};

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  id: 'global',
  maintenance_mode: false,
  maintenance_message:
    'We are performing scheduled upgrades on Evolve. Your data is safe—please check back shortly.',
  maintenance_eta: '',
  signup_mode: 'open',
  signup_invite_code: '',
  seasonal_override: 'auto',
  feature_flags: DEFAULT_FEATURE_FLAGS,
  ai_provider_order: ['groq', 'cerebras', 'gemini', 'openrouter'],
  ai_model_overrides: {
    gemini_model: '',
    groq_model: '',
    openrouter_model: '',
  },
  ai_daily_quotas: {
    standard: { chat: 40, ai_tools: 25, media: 15 },
    beta: { chat: 100, ai_tools: 60, media: 35 },
    vip: { chat: 250, ai_tools: 150, media: 80 },
    global_daily_cap: 5000,
  },
  owner_telegram_alerts: {
    on_new_signup: false,
    on_ai_error: false,
    owner_chat_id: '',
  },
  cron_status: {},
};

// ---------------------------------------------------------------------------
// Warm In-Memory Cache & Normalization
// ---------------------------------------------------------------------------

let cachedSettings: { value: PlatformSettings; expiresAt: number } | null = null;
let lastAlertSentAt = 0;

export function invalidatePlatformSettingsCache(): void {
  cachedSettings = null;
}

export function normalizePlatformSettings(raw: Partial<PlatformSettings> | null | undefined): PlatformSettings {
  const base = DEFAULT_PLATFORM_SETTINGS;
  const r = raw || {};

  const mergedFlags: Record<FeatureKey, FeatureFlagConfig> = { ...DEFAULT_FEATURE_FLAGS };
  if (r.feature_flags && typeof r.feature_flags === 'object') {
    for (const { key } of ALL_FEATURE_KEYS) {
      const candidate = (r.feature_flags as Record<string, Partial<FeatureFlagConfig> | undefined>)[key];
      if (candidate && typeof candidate === 'object') {
        const audience =
          candidate.audience === 'beta' || candidate.audience === 'owner_only'
            ? candidate.audience
            : 'all';
        mergedFlags[key] = {
          enabled: candidate.enabled !== false,
          audience,
        };
      }
    }
  }

  const validProviders: ProviderId[] = ['groq', 'cerebras', 'gemini', 'openrouter'];
  const parsedOrder = Array.isArray(r.ai_provider_order)
    ? Array.from(
        new Set(
          r.ai_provider_order.filter((p): p is ProviderId =>
            validProviders.includes(p as ProviderId)
          )
        )
      )
    : [];
  for (const p of validProviders) {
    if (!parsedOrder.includes(p)) parsedOrder.push(p);
  }

  const sanitizePositiveInt = (val: unknown, fallback: number): number => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
  };

  const qRaw = (r.ai_daily_quotas || {}) as Partial<AiDailyQuotasConfig>;
  const normalizeTier = (t: Partial<TierQuotaLimits> | undefined, fb: TierQuotaLimits): TierQuotaLimits => ({
    chat: sanitizePositiveInt(t?.chat, fb.chat),
    ai_tools: sanitizePositiveInt(t?.ai_tools, fb.ai_tools),
    media: sanitizePositiveInt(t?.media, fb.media),
  });

  const signupMode: SignupMode =
    r.signup_mode === 'invite_only' || r.signup_mode === 'paused' ? r.signup_mode : 'open';
  const seasonalOverride: SeasonalOverrideMode =
    r.seasonal_override === 'force_on' || r.seasonal_override === 'force_off'
      ? r.seasonal_override
      : 'auto';

  const alertsRaw = (r.owner_telegram_alerts || {}) as Partial<OwnerTelegramAlertsConfig>;
  const modelsRaw = (r.ai_model_overrides || {}) as Partial<AiModelOverridesConfig>;

  return {
    id: 'global',
    maintenance_mode: Boolean(r.maintenance_mode),
    maintenance_message:
      typeof r.maintenance_message === 'string' && r.maintenance_message.trim()
        ? r.maintenance_message.trim()
        : base.maintenance_message,
    maintenance_eta: typeof r.maintenance_eta === 'string' ? r.maintenance_eta.trim() : '',
    signup_mode: signupMode,
    signup_invite_code: typeof r.signup_invite_code === 'string' ? r.signup_invite_code.trim() : '',
    seasonal_override: seasonalOverride,
    feature_flags: mergedFlags,
    ai_provider_order: parsedOrder,
    ai_model_overrides: {
      gemini_model: typeof modelsRaw.gemini_model === 'string' ? modelsRaw.gemini_model.trim() : '',
      groq_model: typeof modelsRaw.groq_model === 'string' ? modelsRaw.groq_model.trim() : '',
      openrouter_model:
        typeof modelsRaw.openrouter_model === 'string' ? modelsRaw.openrouter_model.trim() : '',
    },
    ai_daily_quotas: {
      standard: normalizeTier(qRaw.standard, base.ai_daily_quotas.standard),
      beta: normalizeTier(qRaw.beta, base.ai_daily_quotas.beta),
      vip: normalizeTier(qRaw.vip, base.ai_daily_quotas.vip),
      global_daily_cap: sanitizePositiveInt(
        qRaw.global_daily_cap,
        base.ai_daily_quotas.global_daily_cap
      ),
    },
    owner_telegram_alerts: {
      on_new_signup: Boolean(alertsRaw.on_new_signup),
      on_ai_error: Boolean(alertsRaw.on_ai_error),
      owner_chat_id: typeof alertsRaw.owner_chat_id === 'string' ? alertsRaw.owner_chat_id.trim() : '',
    },
    cron_status:
      r.cron_status && typeof r.cron_status === 'object' ? r.cron_status : {},
    updated_by: r.updated_by ?? null,
    updated_at: r.updated_at ?? null,
  };
}

/**
 * Syncs live AI routing overrides into the AI provider selector module.
 */
export function syncRuntimeAiOverridesFromSettings(settings: PlatformSettings): void {
  setRuntimeAiOverrides({
    providerOrder: settings.ai_provider_order,
    geminiModel: settings.ai_model_overrides.gemini_model || null,
    groqModel: settings.ai_model_overrides.groq_model || null,
    openrouterModel: settings.ai_model_overrides.openrouter_model || null,
  });
}

/**
 * Loads global `platform_settings` (cached 5 seconds in warm server memory).
 * Falls back safely to defaults when service credentials or migration tables are absent.
 */
export async function getPlatformSettings(options: { bypassCache?: boolean } = {}): Promise<PlatformSettings> {
  const now = Date.now();
  if (!options.bypassCache && cachedSettings && now < cachedSettings.expiresAt) {
    return cachedSettings.value;
  }

  if (!hasValidServiceRoleKey()) {
    syncRuntimeAiOverridesFromSettings(DEFAULT_PLATFORM_SETTINGS);
    return DEFAULT_PLATFORM_SETTINGS;
  }

  try {
    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { data, error } = await admin
      .from('platform_settings')
      .select('*')
      .eq('id', 'global')
      .maybeSingle();

    if (error || !data) {
      syncRuntimeAiOverridesFromSettings(DEFAULT_PLATFORM_SETTINGS);
      return DEFAULT_PLATFORM_SETTINGS;
    }

    const normalized = normalizePlatformSettings(data as Partial<PlatformSettings>);
    cachedSettings = { value: normalized, expiresAt: now + 5000 };
    syncRuntimeAiOverridesFromSettings(normalized);
    return normalized;
  } catch {
    syncRuntimeAiOverridesFromSettings(DEFAULT_PLATFORM_SETTINGS);
    return DEFAULT_PLATFORM_SETTINGS;
  }
}

/**
 * Persists owner platform control updates to Supabase and clears warm cache immediately.
 */
export async function updatePlatformSettings(
  patch: Partial<Omit<PlatformSettings, 'id'>>,
  actorEmail: string
): Promise<PlatformSettings> {
  const current = await getPlatformSettings({ bypassCache: true });
  const merged = normalizePlatformSettings({
    ...current,
    ...patch,
    feature_flags: patch.feature_flags
      ? { ...current.feature_flags, ...patch.feature_flags }
      : current.feature_flags,
    ai_model_overrides: patch.ai_model_overrides
      ? { ...current.ai_model_overrides, ...patch.ai_model_overrides }
      : current.ai_model_overrides,
    ai_daily_quotas: patch.ai_daily_quotas
      ? { ...current.ai_daily_quotas, ...patch.ai_daily_quotas }
      : current.ai_daily_quotas,
    owner_telegram_alerts: patch.owner_telegram_alerts
      ? { ...current.owner_telegram_alerts, ...patch.owner_telegram_alerts }
      : current.owner_telegram_alerts,
    cron_status: patch.cron_status
      ? { ...current.cron_status, ...patch.cron_status }
      : current.cron_status,
    updated_by: actorEmail,
    updated_at: new Date().toISOString(),
  });

  const admin = getSupabaseAdmin({ requireServiceRole: true });
  const { error } = await admin.from('platform_settings').upsert(
    {
      id: 'global',
      maintenance_mode: merged.maintenance_mode,
      maintenance_message: merged.maintenance_message,
      maintenance_eta: merged.maintenance_eta,
      signup_mode: merged.signup_mode,
      signup_invite_code: merged.signup_invite_code,
      seasonal_override: merged.seasonal_override,
      feature_flags: merged.feature_flags,
      ai_provider_order: merged.ai_provider_order,
      ai_model_overrides: merged.ai_model_overrides,
      ai_daily_quotas: merged.ai_daily_quotas,
      owner_telegram_alerts: merged.owner_telegram_alerts,
      cron_status: merged.cron_status,
      updated_by: actorEmail,
      updated_at: merged.updated_at,
    },
    { onConflict: 'id' }
  );

  if (error) {
    throw new Error(error.message || 'Failed to save platform settings.');
  }

  cachedSettings = { value: merged, expiresAt: Date.now() + 5000 };
  syncRuntimeAiOverridesFromSettings(merged);
  return merged;
}

// ---------------------------------------------------------------------------
// User Tier, Lock & Feature Access Evaluation
// ---------------------------------------------------------------------------

export interface AuthUserLike {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
  app_metadata?: Record<string, unknown> | null;
}

export function resolveUserTier(user?: AuthUserLike | null): UserTier {
  const raw = String(user?.app_metadata?.tier || '').toLowerCase().trim();
  if (raw === 'beta' || raw === 'vip') return raw;
  return 'standard';
}

export function isUserAccountLocked(user?: AuthUserLike | null): { locked: boolean; reason: string } {
  if (!user) return { locked: false, reason: '' };
  const email = (user.email || '').toLowerCase().trim();
  const envLocked = (process.env.LOCKED_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (email && envLocked.includes(email)) {
    return { locked: true, reason: 'This account is temporarily locked by the administrator.' };
  }
  if (user.app_metadata?.is_locked === true) {
    const reason =
      typeof user.app_metadata?.locked_reason === 'string' && user.app_metadata.locked_reason.trim()
        ? user.app_metadata.locked_reason.trim()
        : 'This account is temporarily locked by the administrator.';
    return { locked: true, reason };
  }
  return { locked: false, reason: '' };
}

export function isFeatureEnabledForUser(
  settings: PlatformSettings,
  featureKey: FeatureKey,
  user?: AuthUserLike | null
): boolean {
  const flag = settings.feature_flags[featureKey];
  if (!flag) return true;
  if (isOwnerUser(user)) return true;
  if (!flag.enabled) return false;
  if (flag.audience === 'owner_only') return false;
  if (flag.audience === 'beta') {
    const tier = resolveUserTier(user);
    return tier === 'beta' || tier === 'vip';
  }
  return true;
}

export function buildResolvedFeatureMap(
  settings: PlatformSettings,
  user?: AuthUserLike | null
): Record<FeatureKey, boolean> {
  const map = {} as Record<FeatureKey, boolean>;
  for (const { key } of ALL_FEATURE_KEYS) {
    map[key] = isFeatureEnabledForUser(settings, key, user);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Unified API Route Guard & Daily Quota Enforcement
// ---------------------------------------------------------------------------

/**
 * Checks maintenance mode, user account lock, and feature flag rollout access
 * without consuming AI quota (ideal for non-AI feature toggles & schedules).
 */
export async function enforcePlatformFeatureAccess(params: {
  user: AuthUserLike;
  featureKey: FeatureKey;
  bypassCache?: boolean;
}): Promise<NextResponse | null> {
  const { user, featureKey, bypassCache = false } = params;
  const owner = isOwnerUser(user);

  const lockStatus = isUserAccountLocked(user);
  if (lockStatus.locked && !owner) {
    return NextResponse.json({ error: lockStatus.reason }, { status: 403 });
  }

  const settings = await getPlatformSettings({ bypassCache });
  if (settings.maintenance_mode && !owner) {
    return NextResponse.json(
      { error: settings.maintenance_message || 'Evolve is undergoing scheduled maintenance.' },
      { status: 503 }
    );
  }

  if (!isFeatureEnabledForUser(settings, featureKey, user)) {
    return NextResponse.json(
      { error: 'This feature is temporarily paused or restricted by the administrator.' },
      { status: 403 }
    );
  }

  return null;
}

/**
 * Checks maintenance mode, user account lock, feature flag access, and daily AI quota
 * for an authenticated user hitting an AI or studio endpoint. Returns `null` when
 * permitted, or a ready-to-return `NextResponse` (403/429/503) when blocked.
 */
export async function enforcePlatformAccessAndQuota(params: {
  user: AuthUserLike;
  featureKey: FeatureKey;
  quotaBucket: QuotaBucket;
  routeLabel: string;
}): Promise<NextResponse | null> {
  const { user, featureKey, quotaBucket, routeLabel } = params;
  const blocked = await enforcePlatformFeatureAccess({ user, featureKey, bypassCache: true });
  if (blocked) return blocked;

  const owner = isOwnerUser(user);
  const settings = await getPlatformSettings({ bypassCache: true });

  if (owner || !hasValidServiceRoleKey()) {
    return null;
  }

  const tier = resolveUserTier(user);
  const tierLimits = settings.ai_daily_quotas[tier];
  const limit =
    quotaBucket === 'chat'
      ? tierLimits.chat
      : quotaBucket === 'media'
      ? tierLimits.media
      : tierLimits.ai_tools;
  const globalCap = settings.ai_daily_quotas.global_daily_cap;
  const usageDate = getDateStrInTimeZone('Africa/Cairo', new Date());

  try {
    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { data, error } = await admin
      .rpc('consume_user_ai_quota', {
        p_user_id: user.id,
        p_usage_date: usageDate,
        p_bucket: quotaBucket,
        p_limit: limit,
        p_global_cap: globalCap,
        p_route: routeLabel,
      })
      .maybeSingle();

    if (!error && data) {
      const row = data as { allowed?: boolean; reason?: string; current_count?: number };
      if (row.allowed === false) {
        const msg =
          row.reason === 'global_cap'
            ? 'Platform AI capacity has reached its daily safety cap. Please try again tomorrow.'
            : `Daily ${quotaBucket.replace('_', ' ')} quota reached (${row.current_count ?? limit}/${limit}). Resets tomorrow.`;
        return NextResponse.json({ error: msg }, { status: 429 });
      }
    }
  } catch {
    // Non-fatal if migration not yet applied
  }

  return null;
}

// ---------------------------------------------------------------------------
// Audit Logging, Error Telemetry & Owner Telegram Alerts
// ---------------------------------------------------------------------------

export async function recordAuditLog(params: {
  actorEmail: string;
  action: string;
  targetType?: string;
  targetId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  if (!hasValidServiceRoleKey()) return;
  try {
    const admin = getSupabaseAdmin({ requireServiceRole: true });
    await admin.from('owner_audit_logs').insert({
      actor_email: params.actorEmail,
      action: params.action,
      target_type: params.targetType || 'system',
      target_id: params.targetId || null,
      details: params.details || {},
    });
  } catch {
    // Non-fatal telemetry write
  }
}

export async function sendOwnerTelegramAlert(message: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return false;
  try {
    const settings = await getPlatformSettings({ bypassCache: true });
    const chatId =
      settings.owner_telegram_alerts.owner_chat_id ||
      process.env.TELEGRAM_CHAT_ID ||
      process.env.TELEGRAM_DEFAULT_CHAT_ID ||
      '';
    if (!chatId) return false;

    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: message.slice(0, 3800),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function recordAppError(params: {
  source: string;
  message: string;
  severity?: 'warn' | 'error' | 'critical';
  userId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  if (!hasValidServiceRoleKey()) return;
  try {
    const admin = getSupabaseAdmin({ requireServiceRole: true });
    await admin.from('app_error_logs').insert({
      source: params.source.slice(0, 120),
      severity: params.severity || 'error',
      message: params.message.slice(0, 1000),
      user_id: params.userId || null,
      metadata: params.metadata || {},
    });

    const settings = await getPlatformSettings();
    if (settings.owner_telegram_alerts.on_ai_error) {
      const now = Date.now();
      if (now - lastAlertSentAt > 120_000) {
        lastAlertSentAt = now;
        await sendOwnerTelegramAlert(
          `Evolve System Alert (${params.source}):\n${params.message.slice(0, 400)}`
        );
      }
    }
  } catch {
    // Non-fatal telemetry write
  }
}

export async function recordCronStatus(
  job: 'daily_summary' | 'notifications',
  ok: boolean,
  summary: string
): Promise<void> {
  if (!hasValidServiceRoleKey()) return;
  try {
    const settings = await getPlatformSettings({ bypassCache: true });
    const nextCron = {
      ...settings.cron_status,
      [job]: {
        last_run_at: new Date().toISOString(),
        ok,
        summary: summary.slice(0, 300),
      },
    };
    const admin = getSupabaseAdmin({ requireServiceRole: true });
    await admin
      .from('platform_settings')
      .update({ cron_status: nextCron })
      .eq('id', 'global');
    invalidatePlatformSettingsCache();
  } catch {
    // Non-fatal telemetry write
  }
}

/**
 * Broadcasts an instant live-control invalidation event over Supabase Realtime
 * (`platform_controls_live` -> `controls_updated`) so connected browser sessions
 * immediately re-fetch `/api/platform/config` and close any forbidden feature.
 */
export async function broadcastPlatformControlsUpdate(scope?: {
  userId?: string | null;
}): Promise<void> {
  if (!hasValidServiceRoleKey()) return;
  try {
    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const channel = admin.channel('platform_controls_live');
    await channel.httpSend('controls_updated', {
      userId: scope?.userId || null,
      at: Date.now(),
    });
    await admin.removeChannel(channel).catch(() => {});
  } catch {
    // Non-fatal if Realtime broadcast is unavailable; polling fallback catches within seconds
  }
}


