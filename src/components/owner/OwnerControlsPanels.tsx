'use client';

import { useEffect, useState } from 'react';
import {
  Power,
  UserPlus,
  Snowflake,
  Sliders,
  ArrowUp,
  Save,
  Cpu,
  Bell,
  Clock,
  Play,
  Inbox,
  AlertTriangle,
  History,
  Check,
  Trash2,
  X,
  Send,
  ShieldAlert,
} from 'lucide-react';
import type {
  FeatureFlagConfig,
  FeatureKey,
  FeatureRolloutAudience,
  PlatformSettings,
  UserTier,
} from '@/lib/platform-controls';
import type { ProviderId } from '@/lib/ai-providers';
import type { OwnerUserDirectoryEntry } from '@/lib/owner-metrics';

export interface AuditLogRow {
  id: string;
  actor_email: string;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ErrorLogRow {
  id: string;
  source: string;
  severity: string;
  message: string;
  user_id: string | null;
  resolved: boolean;
  created_at: string;
}

export interface FeedbackRow {
  id: string;
  user_id: string;
  user_email: string | null;
  category: 'bug' | 'feature' | 'other';
  message: string;
  page_path: string | null;
  viewport: string | null;
  status: 'new' | 'reviewed' | 'resolved' | 'dismissed';
  owner_note: string;
  created_at: string;
}

export interface FeatureDef {
  key: FeatureKey;
  label: string;
  description: string;
}

// ---------------------------------------------------------------------------
// 1. Platform Switches, Signup Access & Feature Rollout Panel
// ---------------------------------------------------------------------------

interface ControlsPanelProps {
  settings: PlatformSettings;
  featureDefinitions: FeatureDef[];
  saving: boolean;
  onSavePatch: (patch: Partial<PlatformSettings>) => Promise<void>;
}

export function OwnerControlsPanel({
  settings,
  featureDefinitions,
  saving,
  onSavePatch,
}: ControlsPanelProps) {
  const [draft, setDraft] = useState<PlatformSettings>(settings);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const updateFlag = (key: FeatureKey, patch: Partial<FeatureFlagConfig>) => {
    const nextFlags: Record<FeatureKey, FeatureFlagConfig> = {
      ...draft.feature_flags,
      [key]: {
        ...draft.feature_flags[key],
        ...patch,
      },
    };
    setDraft((prev) => ({
      ...prev,
      feature_flags: nextFlags,
    }));
    void onSavePatch({ feature_flags: nextFlags });
  };

  return (
    <div className="space-y-6">
      {/* Top Kill Switches Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Global Maintenance Switch */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-amber-400">
                <Power size={17} strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Maintenance Mode</h3>
                <p className="text-xs text-zinc-400">Blocks all non-owner sessions</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              disabled={saving}
              aria-checked={draft.maintenance_mode}
              onClick={() => {
                const nextMode = !draft.maintenance_mode;
                setDraft((p) => ({ ...p, maintenance_mode: nextMode }));
                void onSavePatch({
                  maintenance_mode: nextMode,
                  maintenance_message: draft.maintenance_message,
                  maintenance_eta: draft.maintenance_eta,
                });
              }}
              className={`h-6 w-11 rounded-full transition-colors p-0.5 disabled:opacity-60 ${
                draft.maintenance_mode ? 'bg-amber-500' : 'bg-[var(--bg-elevated)]'
              }`}
            >
              <span
                className={`block h-5 w-5 rounded-full bg-white transition-transform ${
                  draft.maintenance_mode ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Maintenance Notice
              </label>
              <textarea
                rows={2}
                value={draft.maintenance_message}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, maintenance_message: e.target.value }))
                }
                className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-zinc-100 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Estimated Return (optional)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="e.g. Back in 15 minutes"
                  value={draft.maintenance_eta}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, maintenance_eta: e.target.value }))
                  }
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-zinc-100 focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void onSavePatch({
                      maintenance_mode: draft.maintenance_mode,
                      maintenance_message: draft.maintenance_message,
                      maintenance_eta: draft.maintenance_eta,
                    })
                  }
                  className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                >
                  Apply Text
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Signup Gate */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-[var(--accent-text)]">
              <UserPlus size={17} strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">Signup Access Gate</h3>
              <p className="text-xs text-zinc-400">Controls new registrations</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1">
            {(
              [
                { id: 'open', label: 'Open' },
                { id: 'invite_only', label: 'Invite' },
                { id: 'paused', label: 'Paused' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={saving}
                onClick={() => {
                  setDraft((p) => ({ ...p, signup_mode: opt.id }));
                  if (opt.id !== 'invite_only' || draft.signup_invite_code.trim()) {
                    void onSavePatch({
                      signup_mode: opt.id,
                      ...(opt.id === 'invite_only'
                        ? { signup_invite_code: draft.signup_invite_code.trim() }
                        : {}),
                    });
                  }
                }}
                className={`rounded-md py-1.5 text-xs font-medium transition-colors disabled:opacity-60 ${
                  draft.signup_mode === opt.id
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {draft.signup_mode === 'invite_only' && (
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-zinc-400">
                Required Invite Code
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={draft.signup_invite_code}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, signup_invite_code: e.target.value }))
                  }
                  placeholder="e.g. EVOLVE2027"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-zinc-100 focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={saving || !draft.signup_invite_code.trim()}
                  onClick={() =>
                    void onSavePatch({
                      signup_mode: 'invite_only',
                      signup_invite_code: draft.signup_invite_code.trim(),
                    })
                  }
                  className="shrink-0 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  Apply
                </button>
              </div>
            </div>
          )}

          {draft.signup_mode === 'paused' && (
            <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-2.5 text-xs text-amber-200">
              All new email/password signups via /api/auth/signup will return 403 until reopened.
            </p>
          )}
        </section>

        {/* Seasonal Visual Layer */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-zinc-300">
              <Snowflake size={17} strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">Seasonal Layer</h3>
              <p className="text-xs text-zinc-400">Snowfall &amp; logo hat timing</p>
            </div>
          </div>

          <div className="space-y-1.5">
            {(
              [
                { id: 'auto', label: 'Automatic (Dec 20 – Jan 15)' },
                { id: 'force_on', label: 'Force Seasonal On' },
                { id: 'force_off', label: 'Force Off (Standard UI)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={saving}
                onClick={() => {
                  setDraft((p) => ({ ...p, seasonal_override: opt.id }));
                  void onSavePatch({ seasonal_override: opt.id });
                }}
                className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition-colors disabled:opacity-60 ${
                  draft.seasonal_override === opt.id
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-zinc-100'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <span>{opt.label}</span>
                {draft.seasonal_override === opt.id && (
                  <Check size={14} strokeWidth={1.75} className="text-[var(--accent-text)]" />
                )}
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Feature Flags & Audience Rollout */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-[var(--border-subtle)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Sliders size={16} strokeWidth={1.75} className="text-[var(--accent-text)]" />
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">Feature Kill Switches &amp; Rollouts</h3>
              <p className="text-xs text-zinc-400">
                Disable any module instantly or stage releases to Owner Only / Beta + VIP before All users.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() =>
              onSavePatch({
                maintenance_mode: draft.maintenance_mode,
                maintenance_message: draft.maintenance_message,
                maintenance_eta: draft.maintenance_eta,
                signup_mode: draft.signup_mode,
                signup_invite_code: draft.signup_invite_code,
                seasonal_override: draft.seasonal_override,
                feature_flags: draft.feature_flags,
              })
            }
            className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 sm:self-auto"
          >
            <Save size={14} strokeWidth={1.75} />
            <span>{saving ? 'Saving...' : 'Save Controls & Flags'}</span>
          </button>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {featureDefinitions.map((def) => {
            const flag = draft.feature_flags[def.key] || { enabled: true, audience: 'all' };
            return (
              <div
                key={def.key}
                className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-100">{def.label}</p>
                  <p className="text-xs text-zinc-400">{def.description}</p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <select
                    value={flag.audience}
                    disabled={saving}
                    aria-label={`${def.label} audience`}
                    onChange={(e) =>
                      updateFlag(def.key, {
                        audience: e.target.value as FeatureRolloutAudience,
                      })
                    }
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-[var(--accent)] focus:outline-none disabled:opacity-60"
                  >
                    <option value="all">All Users</option>
                    <option value="beta">Beta &amp; VIP Only</option>
                    <option value="owner_only">Owner Only</option>
                  </select>

                  <button
                    type="button"
                    role="switch"
                    disabled={saving}
                    aria-checked={flag.enabled}
                    aria-label={`Toggle ${def.label}`}
                    onClick={() => updateFlag(def.key, { enabled: !flag.enabled })}
                    className={`min-w-[76px] rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 ${
                      flag.enabled
                        ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                        : 'border-rose-500/30 bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {flag.enabled ? 'Enabled' : 'Paused'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. AI Routing, Model Pinning, Tier Quotas & Telegram Alerts Panel
// ---------------------------------------------------------------------------

interface AiQuotasPanelProps {
  settings: PlatformSettings;
  saving: boolean;
  onSavePatch: (patch: Partial<PlatformSettings>) => Promise<void>;
}

export function OwnerAiQuotasPanel({ settings, saving, onSavePatch }: AiQuotasPanelProps) {
  const [draft, setDraft] = useState<PlatformSettings>(settings);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const moveProviderUp = (idx: number) => {
    if (idx <= 0) return;
    const next = [...draft.ai_provider_order];
    const tmp = next[idx - 1];
    next[idx - 1] = next[idx];
    next[idx] = tmp;
    setDraft((p) => ({ ...p, ai_provider_order: next }));
  };

  const updateTierQuota = (tier: UserTier, field: 'chat' | 'ai_tools' | 'media', val: string) => {
    const parsed = Math.max(0, Number(val) || 0);
    setDraft((p) => ({
      ...p,
      ai_daily_quotas: {
        ...p.ai_daily_quotas,
        [tier]: {
          ...p.ai_daily_quotas[tier],
          [field]: parsed,
        },
      },
    }));
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100">AI Routing, Quotas &amp; Owner Alerts</h3>
          <p className="text-xs text-zinc-400">
            Configure provider fallback order, pinned models, daily rate limits per tier, and Telegram alerts.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() =>
            onSavePatch({
              ai_provider_order: draft.ai_provider_order,
              ai_model_overrides: draft.ai_model_overrides,
              ai_daily_quotas: draft.ai_daily_quotas,
              owner_telegram_alerts: draft.owner_telegram_alerts,
            })
          }
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 shrink-0"
        >
          <Save size={14} strokeWidth={1.75} />
          <span>{saving ? 'Saving...' : 'Save AI & Quotas'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Provider Priority & Pinned Models */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Cpu size={16} strokeWidth={1.75} className="text-[var(--accent-text)]" />
            <h4 className="text-sm font-semibold text-zinc-100">Provider Priority &amp; Model Overrides</h4>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-zinc-400">Fallback Execution Order</p>
            <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
              {draft.ai_provider_order.map((provider: ProviderId, idx: number) => (
                <div key={provider} className="flex items-center justify-between px-3 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-zinc-500 tabular-nums">#{idx + 1}</span>
                    <span className="font-medium uppercase text-zinc-100">{provider}</span>
                  </div>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveProviderUp(idx)}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-zinc-300 hover:bg-[var(--bg-elevated)] disabled:opacity-30"
                  >
                    <ArrowUp size={12} strokeWidth={1.75} />
                    <span>Prioritize</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 pt-1">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Pinned Groq Model (optional override)
              </label>
              <input
                type="text"
                value={draft.ai_model_overrides.groq_model}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    ai_model_overrides: { ...p.ai_model_overrides, groq_model: e.target.value },
                  }))
                }
                placeholder="e.g. openai/gpt-oss-120b"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-zinc-100 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Pinned Gemini Model (optional override)
              </label>
              <input
                type="text"
                value={draft.ai_model_overrides.gemini_model}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    ai_model_overrides: { ...p.ai_model_overrides, gemini_model: e.target.value },
                  }))
                }
                placeholder="e.g. gemini-3.8-flash"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-zinc-100 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Pinned OpenRouter Model (optional override)
              </label>
              <input
                type="text"
                value={draft.ai_model_overrides.openrouter_model}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    ai_model_overrides: {
                      ...p.ai_model_overrides,
                      openrouter_model: e.target.value,
                    },
                  }))
                }
                placeholder="e.g. nvidia/nemotron-3-ultra-550b-a55b:free"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-zinc-100 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* Daily Quotas & Telegram Alerts */}
        <div className="space-y-4">
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
            <h4 className="text-sm font-semibold text-zinc-100">Daily Tier Quotas</h4>
            <div className="space-y-3">
              {(['standard', 'beta', 'vip'] as const).map((tier) => (
                <div key={tier} className="grid grid-cols-4 items-center gap-2 text-xs">
                  <span className="font-medium uppercase text-zinc-200">{tier}</span>
                  <div>
                    <label className="mb-0.5 block text-[10px] text-zinc-500">Chat/day</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.ai_daily_quotas[tier].chat}
                      onChange={(e) => updateTierQuota(tier, 'chat', e.target.value)}
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs tabular-nums text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] text-zinc-500">Tools/day</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.ai_daily_quotas[tier].ai_tools}
                      onChange={(e) => updateTierQuota(tier, 'ai_tools', e.target.value)}
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs tabular-nums text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] text-zinc-500">Media/day</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.ai_daily_quotas[tier].media}
                      onChange={(e) => updateTierQuota(tier, 'media', e.target.value)}
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-xs tabular-nums text-zinc-100"
                    />
                  </div>
                </div>
              ))}

              <div className="border-t border-[var(--border-subtle)] pt-3">
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Global Daily Safety Cap (total AI calls across all non-owner users)
                </label>
                <input
                  type="number"
                  min={0}
                  value={draft.ai_daily_quotas.global_daily_cap}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      ai_daily_quotas: {
                        ...p.ai_daily_quotas,
                        global_daily_cap: Math.max(0, Number(e.target.value) || 0),
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs tabular-nums text-zinc-100"
                />
              </div>
            </div>
          </section>

          {/* Owner Telegram Alerts */}
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Bell size={16} strokeWidth={1.75} className="text-[var(--accent-text)]" />
              <h4 className="text-sm font-semibold text-zinc-100">Owner Telegram Alerts</h4>
            </div>

            <label className="flex items-center justify-between gap-2 text-xs text-zinc-300 cursor-pointer">
              <span>Notify on every new user signup</span>
              <input
                type="checkbox"
                checked={draft.owner_telegram_alerts.on_new_signup}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    owner_telegram_alerts: {
                      ...p.owner_telegram_alerts,
                      on_new_signup: e.target.checked,
                    },
                  }))
                }
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>

            <label className="flex items-center justify-between gap-2 text-xs text-zinc-300 cursor-pointer">
              <span>Notify on AI / system errors (throttled)</span>
              <input
                type="checkbox"
                checked={draft.owner_telegram_alerts.on_ai_error}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    owner_telegram_alerts: {
                      ...p.owner_telegram_alerts,
                      on_ai_error: e.target.checked,
                    },
                  }))
                }
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                Owner Telegram Chat ID override (defaults to env TELEGRAM_DEFAULT_CHAT_ID)
              </label>
              <input
                type="text"
                value={draft.owner_telegram_alerts.owner_chat_id}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    owner_telegram_alerts: {
                      ...p.owner_telegram_alerts,
                      owner_chat_id: e.target.value,
                    },
                  }))
                }
                placeholder="Leave blank to use env TELEGRAM_DEFAULT_CHAT_ID / TELEGRAM_CHAT_ID"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-zinc-100"
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Operations, Cron Triggers, Feedback Inbox, Error Logs & Audit Log
// ---------------------------------------------------------------------------

interface OperationsPanelProps {
  settings: PlatformSettings;
  feedback: FeedbackRow[];
  errorLogs: ErrorLogRow[];
  auditLogs: AuditLogRow[];
  busyAction: string | null;
  onRunCron: (job: 'daily_summary' | 'notifications' | 'test_alert') => Promise<void>;
  onTriageFeedback: (id: string, status: FeedbackRow['status']) => Promise<void>;
  onResolveError: (id: string) => Promise<void>;
  onClearResolvedErrors: () => Promise<void>;
}

export function OwnerOperationsPanel({
  settings,
  feedback,
  errorLogs,
  auditLogs,
  busyAction,
  onRunCron,
  onTriageFeedback,
  onResolveError,
  onClearResolvedErrors,
}: OperationsPanelProps) {
  return (
    <div className="space-y-6">
      {/* Cron Jobs & Telegram Diagnostics */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Clock size={16} strokeWidth={1.75} className="text-[var(--accent-text)]" />
          <h3 className="text-sm font-semibold text-zinc-100">Cron Operations &amp; Health</h3>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-200">Notifications Dispatcher</span>
              {settings.cron_status.notifications && (
                <span
                  className={
                    settings.cron_status.notifications.ok ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  {settings.cron_status.notifications.ok ? 'OK' : 'Failed'}
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400">
              {settings.cron_status.notifications
                ? `${settings.cron_status.notifications.summary} (${new Date(settings.cron_status.notifications.last_run_at).toLocaleString()})`
                : 'No recorded cron runs yet.'}
            </p>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => onRunCron('notifications')}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            >
              <Play size={12} strokeWidth={1.75} />
              <span>{busyAction === 'notifications' ? 'Running...' : 'Run Due Reminders'}</span>
            </button>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-200">Schedules &amp; 2027 Vault</span>
              {settings.cron_status.daily_summary && (
                <span
                  className={
                    settings.cron_status.daily_summary.ok ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  {settings.cron_status.daily_summary.ok ? 'OK' : 'Failed'}
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400">
              {settings.cron_status.daily_summary
                ? `${settings.cron_status.daily_summary.summary} (${new Date(settings.cron_status.daily_summary.last_run_at).toLocaleString()})`
                : 'No recorded cron runs yet.'}
            </p>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => onRunCron('daily_summary')}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-[var(--bg-elevated)] disabled:opacity-50"
            >
              <Play size={12} strokeWidth={1.75} />
              <span>{busyAction === 'daily_summary' ? 'Running...' : 'Dispatch Briefings'}</span>
            </button>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2">
            <span className="block text-xs font-medium text-zinc-200">Owner Alert Bot Test</span>
            <p className="text-[11px] text-zinc-400">
              Verify your Owner Telegram Chat ID receives live system and signup pings.
            </p>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => onRunCron('test_alert')}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Send size={12} strokeWidth={1.75} />
              <span>{busyAction === 'test_alert' ? 'Sending...' : 'Send Test Alert'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Feedback Inbox & Error Telemetry */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Feedback Inbox */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] p-4">
            <div className="flex items-center gap-2">
              <Inbox size={16} strokeWidth={1.75} className="text-[var(--accent-text)]" />
              <h3 className="text-sm font-semibold text-zinc-100">User Feedback Inbox</h3>
            </div>
            <span className="text-xs text-zinc-400 tabular-nums">{feedback.length}</span>
          </div>

          {feedback.length === 0 ? (
            <p className="p-6 text-center text-xs text-zinc-500">No feedback submitted yet.</p>
          ) : (
            <div className="max-h-96 divide-y divide-[var(--border-subtle)] overflow-y-auto">
              {feedback.map((item) => (
                <div key={item.id} className="space-y-2 p-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-300">
                        {item.category}
                      </span>
                      <span className="truncate font-medium text-zinc-200">
                        {item.user_email || item.user_id}
                      </span>
                    </div>
                    <span className="text-[11px] text-zinc-500 shrink-0">
                      {item.status}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-zinc-300">{item.message}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                    <span>
                      {item.page_path || '/'} {item.viewport ? `· ${item.viewport}` : ''}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(['reviewed', 'resolved', 'dismissed'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => onTriageFeedback(item.id, st)}
                          className={`rounded px-2 py-0.5 text-[11px] capitalize border ${
                            item.status === st
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Error Telemetry */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] p-4">
            <div className="flex items-center gap-2">
              <AlertTriangle size={16} strokeWidth={1.75} className="text-amber-400" />
              <h3 className="text-sm font-semibold text-zinc-100">System Error Logs</h3>
            </div>
            <button
              type="button"
              onClick={onClearResolvedErrors}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-[var(--bg-elevated)]"
            >
              <Trash2 size={11} strokeWidth={1.75} />
              <span>Clear Resolved</span>
            </button>
          </div>

          {errorLogs.length === 0 ? (
            <p className="p-6 text-center text-xs text-zinc-500">Zero logged errors.</p>
          ) : (
            <div className="max-h-96 divide-y divide-[var(--border-subtle)] overflow-y-auto">
              {errorLogs.map((errItem) => (
                <div key={errItem.id} className="space-y-1.5 p-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[11px] font-medium text-rose-300">
                      {errItem.source}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-zinc-500">
                        {new Date(errItem.created_at).toLocaleString()}
                      </span>
                      {!errItem.resolved && (
                        <button
                          type="button"
                          onClick={() => onResolveError(errItem.id)}
                          className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/20"
                        >
                          Resolve
                        </button>
                      )}
                    </div>
                  </div>
                  <p className={`text-xs ${errItem.resolved ? 'line-through text-zinc-500' : 'text-zinc-300'}`}>
                    {errItem.message}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Owner Audit Trail */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] p-4">
          <div className="flex items-center gap-2">
            <History size={16} strokeWidth={1.75} className="text-zinc-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Owner Audit Log</h3>
          </div>
          <span className="text-xs text-zinc-400 tabular-nums">Latest {auditLogs.length}</span>
        </div>

        {auditLogs.length === 0 ? (
          <p className="p-6 text-center text-xs text-zinc-500">No owner actions recorded yet.</p>
        ) : (
          <div className="max-h-72 divide-y divide-[var(--border-subtle)] overflow-y-auto text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] text-zinc-200">
                    {log.action}
                  </span>
                  <span className="truncate text-zinc-400">
                    {log.target_type}
                    {log.target_id ? ` · ${log.target_id}` : ''}
                  </span>
                </div>
                <span className="text-[11px] text-zinc-500 shrink-0">
                  {log.actor_email} · {new Date(log.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Inline Per-User Moderation Drawer / Modal (Zero window.prompt/confirm)
// ---------------------------------------------------------------------------

interface UserModerationModalProps {
  user: OwnerUserDirectoryEntry | null;
  busy: boolean;
  onClose: () => void;
  onExecute: (payload: {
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
  }) => Promise<void>;
}

export function UserModerationModal({
  user,
  busy,
  onClose,
  onExecute,
}: UserModerationModalProps) {
  const [lockReason, setLockReason] = useState(user?.lockedReason || '');
  const [dmMessage, setDmMessage] = useState('');

  useEffect(() => {
    setLockReason(user?.lockedReason || '');
    setDmMessage('');
  }, [user?.id, user?.lockedReason]);

  if (!user) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Manage ${user.email}`}
      className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto overscroll-contain bg-black/75 p-3 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-lg space-y-5 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-[var(--border-subtle)] pb-3">
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold text-zinc-100">{user.fullName}</h3>
            <p className="truncate text-xs text-zinc-400">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close user controls"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-[var(--bg-elevated)] hover:text-zinc-100"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        {/* Tier Assignment */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-zinc-300">Account Tier &amp; Quota</label>
          <div className="grid grid-cols-3 gap-2">
            {(['standard', 'beta', 'vip'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                disabled={busy}
                onClick={() => onExecute({ userId: user.id, action: 'set_tier', tier })}
                className={`rounded-lg border py-2 text-xs font-medium uppercase transition-colors ${
                  user.tier === tier
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {tier}
              </button>
            ))}
          </div>
        </div>

        {/* Quick Lifecycle Actions */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-zinc-300">Lifecycle &amp; Session</label>
          <div className="grid grid-cols-2 gap-2">
            {!user.isVerified && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onExecute({ userId: user.id, action: 'verify_email' })}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-[var(--bg-elevated)]"
              >
                Verify Email Now
              </button>
            )}
            <button
              type="button"
              disabled={busy || user.isOwner}
              onClick={() => onExecute({ userId: user.id, action: 'force_signout' })}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-[var(--bg-elevated)] disabled:opacity-40"
            >
              Force Sign-Out
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onExecute({ userId: user.id, action: 'reset_tour' })}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-[var(--bg-elevated)]"
            >
              Retrigger App Tour
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onExecute({ userId: user.id, action: 'reset_quota' })}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-[var(--bg-elevated)]"
            >
              Reset Today Quota ({user.todayAiCount})
            </button>
          </div>
        </div>

        {/* Account Lock Control */}
        {!user.isOwner && (
          <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
              <ShieldAlert size={14} strokeWidth={1.75} className="text-amber-400" />
              <span>{user.isLocked ? 'Account is Locked' : 'Restrict Account Access'}</span>
            </div>
            {user.isLocked ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onExecute({ userId: user.id, action: 'unlock' })}
                className="w-full rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500"
              >
                Unlock Account
              </button>
            ) : (
              <div className="space-y-2">
                <input
                  type="text"
                  value={lockReason}
                  onChange={(e) => setLockReason(e.target.value)}
                  placeholder="Optional reason shown on maintenance screen..."
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-zinc-100"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    onExecute({ userId: user.id, action: 'lock', reason: lockReason })
                  }
                  className="w-full rounded-lg bg-rose-600 px-3 py-2 text-xs font-medium text-white hover:bg-rose-500"
                >
                  Lock User &amp; End Sessions
                </button>
              </div>
            )}
          </div>
        )}

        {/* Direct Telegram DM if Connected */}
        {user.hasTelegram && (
          <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
            <label className="block text-xs font-medium text-zinc-200">
              Send Direct Telegram Message
            </label>
            <textarea
              rows={2}
              value={dmMessage}
              onChange={(e) => setDmMessage(e.target.value)}
              placeholder="Write a message to this user's Telegram bot chat..."
              className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-zinc-100"
            />
            <button
              type="button"
              disabled={busy || !dmMessage.trim()}
              onClick={async () => {
                await onExecute({
                  userId: user.id,
                  action: 'send_telegram_dm',
                  message: dmMessage,
                });
                setDmMessage('');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Send size={12} strokeWidth={1.75} />
              <span>Send Telegram DM</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
