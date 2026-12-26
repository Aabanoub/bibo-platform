import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  DEFAULT_PLATFORM_SETTINGS,
  normalizePlatformSettings,
  resolveUserTier,
  isUserAccountLocked,
  isFeatureEnabledForUser,
  buildResolvedFeatureMap,
  enforcePlatformFeatureAccess,
  sendOwnerTelegramAlert,
} from '../platform-controls';
import { isWinterHolidaySeason } from '../seasonal-event';

describe('platform-controls', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it('normalizes partial settings safely with sensible defaults', () => {
    const normalized = normalizePlatformSettings({
      maintenance_mode: true,
      signup_mode: 'invite_only',
      signup_invite_code: 'EVOLVE2027',
      ai_daily_quotas: {
        standard: { chat: 10, ai_tools: 5, media: 2 },
        beta: { chat: 50, ai_tools: 25, media: 10 },
        vip: { chat: 200, ai_tools: 100, media: 50 },
        global_daily_cap: 1200,
      },
    });

    expect(normalized.maintenance_mode).toBe(true);
    expect(normalized.signup_mode).toBe('invite_only');
    expect(normalized.signup_invite_code).toBe('EVOLVE2027');
    expect(normalized.ai_daily_quotas.standard.chat).toBe(10);
    expect(normalized.ai_provider_order).toEqual(['groq', 'cerebras', 'gemini', 'openrouter']);
    expect(normalized.feature_flags.ai_chat.enabled).toBe(true);
  });

  it('resolves user tiers and server lock state accurately', () => {
    expect(resolveUserTier({ id: 'u1', app_metadata: { tier: 'vip' } })).toBe('vip');
    expect(resolveUserTier({ id: 'u2', app_metadata: { tier: 'beta' } })).toBe('beta');
    expect(resolveUserTier({ id: 'u3', app_metadata: {} })).toBe('standard');

    const unlocked = isUserAccountLocked({ id: 'u1', email: 'a@example.com', app_metadata: {} });
    expect(unlocked.locked).toBe(false);

    const lockedMeta = isUserAccountLocked({
      id: 'u2',
      email: 'b@example.com',
      app_metadata: { is_locked: true, locked_reason: 'Spam alert' },
    });
    expect(lockedMeta).toEqual({ locked: true, reason: 'Spam alert' });

    vi.stubEnv('LOCKED_EMAILS', 'blocked@example.com');
    const lockedEnv = isUserAccountLocked({ id: 'u3', email: 'BLOCKED@example.com' });
    expect(lockedEnv.locked).toBe(true);
  });

  it('enforces feature rollout audience rules (all / beta / owner_only) and owner bypass', () => {
    const settings = normalizePlatformSettings({
      ...DEFAULT_PLATFORM_SETTINGS,
      feature_flags: {
        ...DEFAULT_PLATFORM_SETTINGS.feature_flags,
        ai_chat: { enabled: false, audience: 'all' },
        voice_notes: { enabled: true, audience: 'beta' },
        speed_test: { enabled: true, audience: 'owner_only' },
      },
    });

    const standardUser = { id: 's1', email: 'std@example.com', app_metadata: { tier: 'standard' } };
    const betaUser = { id: 'b1', email: 'beta@example.com', app_metadata: { tier: 'beta' } };
    const ownerUser = {
      id: 'o1',
      email: 'abanoubtamer52@gmail.com',
      email_confirmed_at: '2026-01-01T00:00:00Z',
      app_metadata: { provider: 'google', providers: ['google'] },
    };

    expect(isFeatureEnabledForUser(settings, 'ai_chat', standardUser)).toBe(false);
    expect(isFeatureEnabledForUser(settings, 'voice_notes', standardUser)).toBe(false);
    expect(isFeatureEnabledForUser(settings, 'voice_notes', betaUser)).toBe(true);
    expect(isFeatureEnabledForUser(settings, 'speed_test', betaUser)).toBe(false);

    // Owner always retains access for live testing & administration
    const ownerMap = buildResolvedFeatureMap(settings, ownerUser);
    expect(ownerMap.ai_chat).toBe(true);
    expect(ownerMap.voice_notes).toBe(true);
    expect(ownerMap.speed_test).toBe(true);
  });

  it('blocks locked accounts immediately via enforcePlatformFeatureAccess without owner status', async () => {
    const lockedStd = {
      id: 'u-locked',
      email: 'locked@example.com',
      app_metadata: { is_locked: true, locked_reason: 'Paused by admin' },
    };
    const res = await enforcePlatformFeatureAccess({
      user: lockedStd,
      featureKey: 'focus_mode',
    });
    expect(res?.status).toBe(403);
    const body = await res?.json();
    expect(body?.error).toBe('Paused by admin');

    const allowedStd = { id: 'u-ok', email: 'ok@example.com', app_metadata: {} };
    const okRes = await enforcePlatformFeatureAccess({
      user: allowedStd,
      featureKey: 'focus_mode',
    });
    expect(okRes).toBeNull();
  });

  it('falls back to TELEGRAM_DEFAULT_CHAT_ID in sendOwnerTelegramAlert when TELEGRAM_CHAT_ID is unset', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-bot-token');
    vi.stubEnv('TELEGRAM_CHAT_ID', '');
    vi.stubEnv('TELEGRAM_DEFAULT_CHAT_ID', '987654321');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    const ok = await sendOwnerTelegramAlert('Owner test ping');
    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body || '{}'));
    expect(body.chat_id).toBe('987654321');

    vi.unstubAllGlobals();
  });

  it('supports seasonal overrides in isWinterHolidaySeason', () => {
    const july = new Date(2026, 6, 10);
    const dec25 = new Date(2026, 11, 25);
    expect(isWinterHolidaySeason(july, 'auto')).toBe(false);
    expect(isWinterHolidaySeason(july, 'force_on')).toBe(true);
    expect(isWinterHolidaySeason(dec25, 'auto')).toBe(true);
    expect(isWinterHolidaySeason(dec25, 'force_off')).toBe(false);
  });
});
