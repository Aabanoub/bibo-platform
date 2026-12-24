'use client';

import React, { useState } from 'react';
import {
  Paintbrush,
  Save,
  RotateCcw,
  Sparkles,
  Snowflake,
  Megaphone,
  Upload,
  CheckCircle2,
  AlertCircle,
  Palette,
  Layout,
  LogIn,
} from 'lucide-react';
import EvolveLogoMark from '@/components/EvolveLogoMark';
import { usePlatformDesign } from '@/context/PlatformDesignContext';
import {
  DEFAULT_PLATFORM_DESIGN,
  type BannerStyle,
  type PlatformDesignConfig,
  type SeasonalOverrideMode,
} from '@/lib/platform-design';

interface DesignStudioProps {
  initialDesign: PlatformDesignConfig;
}

const DESIGN_PRESETS: Array<{
  label: string;
  patch: Partial<PlatformDesignConfig>;
}> = [
  {
    label: 'Cyber Midnight',
    patch: {
      brand_gradient_from: '#60a5fa',
      brand_gradient_via: '#67e8f9',
      brand_gradient_to: '#818cf8',
      custom_colors_enabled: true,
      bg_color: '#070b14',
      surface_color: '#111b33',
      accent_color: '#2563eb',
      text_color: '#eaf2ff',
      card_radius_px: 18,
    },
  },
  {
    label: 'Rose Gold Luxury',
    patch: {
      brand_gradient_from: '#f472b6',
      brand_gradient_via: '#fda4af',
      brand_gradient_to: '#c084fc',
      custom_colors_enabled: true,
      bg_color: '#160b14',
      surface_color: '#2c1527',
      accent_color: '#e11d48',
      text_color: '#fff1f5',
      card_radius_px: 22,
    },
  },
  {
    label: 'Emerald Cyber',
    patch: {
      brand_gradient_from: '#34d399',
      brand_gradient_via: '#a3e635',
      brand_gradient_to: '#22d3ee',
      custom_colors_enabled: true,
      bg_color: '#07120e',
      surface_color: '#11291f',
      accent_color: '#10b981',
      text_color: '#ecfdf5',
      card_radius_px: 16,
    },
  },
  {
    label: 'Festive Snow On',
    patch: {
      snow_mode: 'on',
      santa_hat_mode: 'on',
      banner_enabled: true,
      banner_text: 'Happy Holidays! Wishing you a focused & joyful season.',
      banner_style: 'purple',
    },
  },
];

/**
 * Owner-only live Platform Design Studio letting the account owner control global
 * branding, logo, colors, seasonal snowfall/Santa hat overrides, top announcement
 * banners, and `/login` public hero copy across all users.
 */
export default function DesignStudio({ initialDesign }: DesignStudioProps) {
  const { setDesign } = usePlatformDesign();
  const [draft, setDraft] = useState<PlatformDesignConfig>(initialDesign);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  /** Updates draft state and pushes live local preview to `PlatformDesignContext`. */
  const updateDraft = (partial: Partial<PlatformDesignConfig>) => {
    setDraft((prev) => {
      const next = { ...prev, ...partial };
      setDesign(next);
      return next;
    });
    setBanner(null);
  };

  /** Uploads a custom brand logo image to Supabase Storage via signed owner URL. */
  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    setBanner(null);
    try {
      const prepRes = await fetch('/api/broadcasts/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: file.name }),
      });
      const prep = await prepRes.json();
      if (!prepRes.ok || !prep.signedUrl) {
        setBanner({ type: 'error', text: prep?.error || 'Could not start logo upload.' });
        return;
      }

      const putRes = await fetch(prep.signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type || 'image/png' },
        body: file,
      });
      if (!putRes.ok) {
        setBanner({ type: 'error', text: 'Logo upload failed.' });
        return;
      }

      updateDraft({ logo_url: prep.publicUrl });
      setBanner({ type: 'success', text: 'Custom logo uploaded! Click Save & Publish to make it live for all users.' });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Logo upload error.' });
    } finally {
      setUploading(false);
    }
  }

  /** Publishes the draft platform design globally for all users. */
  async function handlePublish() {
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch('/api/design', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok || !data.design) {
        setBanner({ type: 'error', text: data?.error || 'Could not save design.' });
        return;
      }
      setDraft(data.design);
      setDesign(data.design);
      setBanner({
        type: 'success',
        text: 'Design published globally! Every user now sees your updated branding and styling.',
      });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Save failed.' });
    } finally {
      setSaving(false);
    }
  }

  /** Resets global platform design back to factory Evolve defaults. */
  async function handleReset() {
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch('/api/design', { method: 'DELETE' });
      const data = await res.json();
      const restored = data?.design || DEFAULT_PLATFORM_DESIGN;
      setDraft(restored);
      setDesign(restored);
      setBanner({ type: 'success', text: 'Platform design restored to factory Evolve defaults.' });
    } catch {
      setBanner({ type: 'error', text: 'Failed to reset platform design.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 pb-10">
      {/* Header */}
      <header className="flex flex-col gap-4 rounded-3xl border border-slate-800 bg-slate-900/90 p-5 shadow-xl sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="space-y-1.5 min-w-0">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-cyan-300">
            <Paintbrush size={13} />
            <span>Owner Platform Design Studio</span>
          </div>
          <h1 className="text-xl font-black text-white sm:text-2xl">
            Customize Look, Branding &amp; Seasonal Style
          </h1>
          <p className="text-xs text-slate-400 sm:text-sm">
            Changes preview live on your screen right away and apply across all users when you publish.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="btn-secondary min-h-[42px] text-xs"
          >
            <RotateCcw size={15} />
            <span>Reset Defaults</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handlePublish}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-500 via-blue-600 to-purple-600 px-5 py-2.5 text-sm font-black text-white shadow-lg hover:brightness-110 active:scale-95 disabled:opacity-60"
          >
            <Save size={16} />
            <span>{saving ? 'Publishing...' : 'Publish Globally'}</span>
          </button>
        </div>
      </header>

      {banner && (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-2xl border p-3.5 text-xs sm:text-sm ${
            banner.type === 'error'
              ? 'border-red-500/40 bg-red-500/15 text-red-200'
              : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
          }`}
        >
          {banner.type === 'error' ? (
            <AlertCircle size={17} className="shrink-0 text-red-400" />
          ) : (
            <CheckCircle2 size={17} className="shrink-0 text-emerald-400" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* One-Click Presets */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
        <span className="px-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
          Quick Presets:
        </span>
        {DESIGN_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => updateDraft(preset.patch)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-xs font-bold text-slate-200 hover:border-cyan-400 hover:text-white"
          >
            <Sparkles size={13} className="text-amber-300" />
            <span>{preset.label}</span>
          </button>
        ))}
      </div>

      {/* Main Controls Grid */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* 1. Brand & Logo */}
        <section className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-white">
              <Layout size={16} className="text-cyan-400" />
              <span>Brand Identity &amp; Logo</span>
            </h2>
            <div className="flex items-center gap-2">
              <EvolveLogoMark size={32} />
              <span
                className="text-base font-black bg-clip-text text-transparent"
                style={{
                  backgroundImage: `linear-gradient(to right, ${draft.brand_gradient_from}, ${draft.brand_gradient_via}, ${draft.brand_gradient_to})`,
                }}
              >
                {draft.brand_name || 'Evolve'}
              </span>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-300">App Name</label>
              <input
                type="text"
                value={draft.brand_name}
                onChange={(e) => updateDraft({ brand_name: e.target.value })}
                className="input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-300">Tagline</label>
              <input
                type="text"
                value={draft.brand_tagline}
                onChange={(e) => updateDraft({ brand_tagline: e.target.value })}
                className="input"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-300">Logo Image URL</label>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={draft.logo_url}
                onChange={(e) => updateDraft({ logo_url: e.target.value })}
                className="input min-w-0 flex-1"
              />
              <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 text-xs font-bold text-cyan-300 hover:bg-slate-800">
                <Upload size={14} />
                <span>{uploading ? 'Uploading...' : 'Upload Logo'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={handleLogoUpload}
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-400">
                Wordmark Start
              </label>
              <input
                type="color"
                value={draft.brand_gradient_from}
                onChange={(e) => updateDraft({ brand_gradient_from: e.target.value })}
                className="h-9 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-400">
                Wordmark Mid
              </label>
              <input
                type="color"
                value={draft.brand_gradient_via}
                onChange={(e) => updateDraft({ brand_gradient_via: e.target.value })}
                className="h-9 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-400">
                Wordmark End
              </label>
              <input
                type="color"
                value={draft.brand_gradient_to}
                onChange={(e) => updateDraft({ brand_gradient_to: e.target.value })}
                className="h-9 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950"
              />
            </div>
          </div>
        </section>

        {/* 2. Global Palette & Surface */}
        <section className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-white">
              <Palette size={16} className="text-purple-400" />
              <span>Global Colors &amp; Surfaces</span>
            </h2>
            <button
              type="button"
              onClick={() =>
                updateDraft({ custom_colors_enabled: !draft.custom_colors_enabled })
              }
              className={`rounded-full px-3 py-1 text-xs font-extrabold transition ${
                draft.custom_colors_enabled
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {draft.custom_colors_enabled ? 'Custom Palette ON' : 'User Theme Default'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { key: 'bg_color' as const, label: 'Background' },
              { key: 'surface_color' as const, label: 'Cards' },
              { key: 'accent_color' as const, label: 'Buttons' },
              { key: 'text_color' as const, label: 'Text' },
            ].map((item) => (
              <div key={item.key}>
                <label className="mb-1 block text-[11px] font-bold text-slate-400">
                  {item.label}
                </label>
                <input
                  type="color"
                  value={draft[item.key]}
                  onChange={(e) =>
                    updateDraft({
                      custom_colors_enabled: true,
                      [item.key]: e.target.value,
                    })
                  }
                  className="h-10 w-full cursor-pointer rounded-xl border border-slate-700 bg-slate-950"
                />
              </div>
            ))}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-xs font-bold text-slate-300">
              <span>Card &amp; Button Roundness</span>
              <span className="text-cyan-300">{draft.card_radius_px}px</span>
            </div>
            <input
              type="range"
              min={6}
              max={32}
              value={draft.card_radius_px}
              onChange={(e) =>
                updateDraft({
                  custom_colors_enabled: true,
                  card_radius_px: Number(e.target.value),
                })
              }
              className="w-full accent-cyan-400"
            />
          </div>
        </section>

        {/* 3. Seasonal Effects & Global Top Banner */}
        <section className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/80 p-5">
          <h2 className="flex items-center gap-2 border-b border-slate-800 pb-3 text-sm font-extrabold text-white">
            <Snowflake size={16} className="text-sky-400" />
            <span>Seasonal Effects &amp; Top Banner</span>
          </h2>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-300">
                Winter Snowfall
              </label>
              <select
                value={draft.snow_mode}
                onChange={(e) =>
                  updateDraft({ snow_mode: e.target.value as SeasonalOverrideMode })
                }
                className="input"
              >
                <option value="auto">Auto (Dec 20 – Jan 15)</option>
                <option value="on">Force ON</option>
                <option value="off">Force OFF</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-300">
                Logo Santa Hat
              </label>
              <select
                value={draft.santa_hat_mode}
                onChange={(e) =>
                  updateDraft({ santa_hat_mode: e.target.value as SeasonalOverrideMode })
                }
                className="input"
              >
                <option value="auto">Auto (Dec 20 – Jan 15)</option>
                <option value="on">Force ON</option>
                <option value="off">Force OFF</option>
              </select>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-slate-800 pt-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <Megaphone size={14} className="text-amber-300" />
                <span>Top Announcement Strip</span>
              </span>
              <button
                type="button"
                onClick={() => updateDraft({ banner_enabled: !draft.banner_enabled })}
                className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                  draft.banner_enabled
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {draft.banner_enabled ? 'Visible' : 'Hidden'}
              </button>
            </div>
            <input
              type="text"
              value={draft.banner_text}
              onChange={(e) => updateDraft({ banner_text: e.target.value })}
              placeholder="Top banner message shown across the app..."
              className="input"
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={draft.banner_link}
                onChange={(e) => updateDraft({ banner_link: e.target.value })}
                placeholder="Optional link (e.g. /new-year)"
                className="input"
              />
              <select
                value={draft.banner_style}
                onChange={(e) =>
                  updateDraft({ banner_style: e.target.value as BannerStyle })
                }
                className="input"
              >
                <option value="cyan">Cyan Accent</option>
                <option value="purple">Purple Glow</option>
                <option value="emerald">Emerald Fresh</option>
                <option value="amber">Amber Gold</option>
                <option value="rose">Rose Accent</option>
              </select>
            </div>
          </div>
        </section>

        {/* 4. Login Screen Customization */}
        <section className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/80 p-5">
          <h2 className="flex items-center gap-2 border-b border-slate-800 pb-3 text-sm font-extrabold text-white">
            <LogIn size={16} className="text-emerald-400" />
            <span>Login Screen Hero Copy</span>
          </h2>
          <p className="text-xs text-slate-400">
            Leave blank to keep the rotating witty slogans active, or enter custom text to brand the public `/login` screen.
          </p>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-300">
              Top Badge Text (optional)
            </label>
            <input
              type="text"
              value={draft.login_badge}
              onChange={(e) => updateDraft({ login_badge: e.target.value })}
              placeholder="e.g. NEW YEAR EDITION 2027"
              className="input"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-300">
              Hero Headline (optional)
            </label>
            <input
              type="text"
              value={draft.login_headline}
              onChange={(e) => updateDraft({ login_headline: e.target.value })}
              placeholder="Override rotating slogan with your headline..."
              className="input"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-300">
              Hero Subtitle (optional)
            </label>
            <textarea
              rows={2}
              value={draft.login_subline}
              onChange={(e) => updateDraft({ login_subline: e.target.value })}
              placeholder="Custom description under the headline..."
              className="input"
            />
          </div>
        </section>
      </div>
    </div>
  );
}
