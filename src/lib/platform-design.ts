import { getSupabaseAdmin, hasValidServiceRoleKey } from '@/lib/supabase-admin';
import { isWinterHolidaySeason } from '@/lib/seasonal-event';
import { sanitizePopupUrl } from '@/lib/broadcast-types';

/**
 * Global visual branding, custom CSS palette, seasonal effects, top announcement
 * banner, and `/login` copy controlled exclusively by the platform owner.
 */

export type SeasonalOverrideMode = 'auto' | 'on' | 'off';
export type BannerStyle = 'cyan' | 'purple' | 'emerald' | 'amber' | 'rose';

export interface PlatformDesignConfig {
  id: string;
  brand_name: string;
  brand_tagline: string;
  logo_url: string;
  brand_gradient_from: string;
  brand_gradient_via: string;
  brand_gradient_to: string;
  default_theme: string;
  custom_colors_enabled: boolean;
  bg_color: string;
  surface_color: string;
  accent_color: string;
  text_color: string;
  card_radius_px: number;
  snow_mode: SeasonalOverrideMode;
  santa_hat_mode: SeasonalOverrideMode;
  banner_enabled: boolean;
  banner_text: string;
  banner_link: string;
  banner_style: BannerStyle;
  login_badge: string;
  login_headline: string;
  login_subline: string;
  updated_by?: string | null;
  updated_at?: string | null;
}

export const DEFAULT_PLATFORM_DESIGN: PlatformDesignConfig = {
  id: 'global',
  brand_name: 'Evolve',
  brand_tagline: 'Personal AI Operating System',
  logo_url: '/logo-sm.webp',
  brand_gradient_from: '#60a5fa',
  brand_gradient_via: '#67e8f9',
  brand_gradient_to: '#818cf8',
  default_theme: 'midnight-pulse',
  custom_colors_enabled: false,
  bg_color: '#080e1c',
  surface_color: '#14213a',
  accent_color: '#3b82f6',
  text_color: '#eaf2ff',
  card_radius_px: 16,
  snow_mode: 'auto',
  santa_hat_mode: 'auto',
  banner_enabled: false,
  banner_text: '',
  banner_link: '',
  banner_style: 'cyan',
  login_badge: '',
  login_headline: '',
  login_subline: '',
};

const CACHE_TTL_MS = 20_000;
let cachedDesign: { value: PlatformDesignConfig; expiresAt: number } | null = null;

/** Clears cached platform design settings after owner updates. */
export function invalidatePlatformDesignCache(): void {
  cachedDesign = null;
}

/**
 * Resolves a seasonal visual feature (`snow_mode` or `santa_hat_mode`), honoring
 * explicit `'on'` / `'off'` owner overrides or falling back to `isWinterHolidaySeason`.
 */
export function resolveSeasonalOverride(
  mode: SeasonalOverrideMode | string | undefined,
  now: Date = new Date()
): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return isWinterHolidaySeason(now);
}

/** Validates hex color codes (`#RGB` / `#RRGGBB`), returning `fallback` on invalid input. */
export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

const VALID_THEMES = new Set([
  'midnight-pulse',
  'forest-gravity',
  'violet-dream',
  'rose-aura',
  'ios-glass',
]);
const VALID_BANNER_STYLES = new Set<BannerStyle>([
  'cyan',
  'purple',
  'emerald',
  'amber',
  'rose',
]);
const VALID_SEASONAL = new Set<SeasonalOverrideMode>(['auto', 'on', 'off']);

/**
 * Normalizes and validates untrusted Platform Design Studio payloads before saving.
 */
export function sanitizePlatformDesign(raw: any): Omit<PlatformDesignConfig, 'id'> {
  const str = (val: unknown, max: number, fallback: string): string => {
    if (typeof val !== 'string') return fallback;
    const t = val.trim();
    return t ? t.slice(0, max) : fallback;
  };

  const optStr = (val: unknown, max: number): string =>
    typeof val === 'string' ? val.trim().slice(0, max) : '';

  const radiusNum = Number(raw?.card_radius_px);
  const cardRadius = Number.isFinite(radiusNum)
    ? Math.min(32, Math.max(6, Math.round(radiusNum)))
    : DEFAULT_PLATFORM_DESIGN.card_radius_px;

  const rawLogo = sanitizePopupUrl(raw?.logo_url);
  const logoUrl = rawLogo || DEFAULT_PLATFORM_DESIGN.logo_url;

  return {
    brand_name: str(raw?.brand_name, 36, DEFAULT_PLATFORM_DESIGN.brand_name),
    brand_tagline: str(raw?.brand_tagline, 90, DEFAULT_PLATFORM_DESIGN.brand_tagline),
    logo_url: logoUrl,
    brand_gradient_from: sanitizeHexColor(
      raw?.brand_gradient_from,
      DEFAULT_PLATFORM_DESIGN.brand_gradient_from
    ),
    brand_gradient_via: sanitizeHexColor(
      raw?.brand_gradient_via,
      DEFAULT_PLATFORM_DESIGN.brand_gradient_via
    ),
    brand_gradient_to: sanitizeHexColor(
      raw?.brand_gradient_to,
      DEFAULT_PLATFORM_DESIGN.brand_gradient_to
    ),
    default_theme: VALID_THEMES.has(raw?.default_theme)
      ? raw.default_theme
      : DEFAULT_PLATFORM_DESIGN.default_theme,
    custom_colors_enabled: Boolean(raw?.custom_colors_enabled),
    bg_color: sanitizeHexColor(raw?.bg_color, DEFAULT_PLATFORM_DESIGN.bg_color),
    surface_color: sanitizeHexColor(
      raw?.surface_color,
      DEFAULT_PLATFORM_DESIGN.surface_color
    ),
    accent_color: sanitizeHexColor(
      raw?.accent_color,
      DEFAULT_PLATFORM_DESIGN.accent_color
    ),
    text_color: sanitizeHexColor(raw?.text_color, DEFAULT_PLATFORM_DESIGN.text_color),
    card_radius_px: cardRadius,
    snow_mode: VALID_SEASONAL.has(raw?.snow_mode) ? raw.snow_mode : 'auto',
    santa_hat_mode: VALID_SEASONAL.has(raw?.santa_hat_mode)
      ? raw.santa_hat_mode
      : 'auto',
    banner_enabled: Boolean(raw?.banner_enabled),
    banner_text: optStr(raw?.banner_text, 200),
    banner_link: sanitizePopupUrl(raw?.banner_link),
    banner_style: VALID_BANNER_STYLES.has(raw?.banner_style)
      ? raw.banner_style
      : 'cyan',
    login_badge: optStr(raw?.login_badge, 48),
    login_headline: optStr(raw?.login_headline, 140),
    login_subline: optStr(raw?.login_subline, 240),
  };
}

/**
 * Loads global platform design settings from Supabase with short server-side caching,
 * safely returning `DEFAULT_PLATFORM_DESIGN` during build/offline conditions.
 */
export async function loadPlatformDesignConfig(): Promise<PlatformDesignConfig> {
  const now = Date.now();
  if (cachedDesign && cachedDesign.expiresAt > now) {
    return cachedDesign.value;
  }

  try {
    if (!hasValidServiceRoleKey() && !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      return DEFAULT_PLATFORM_DESIGN;
    }

    const client = getSupabaseAdmin({ requireServiceRole: false });
    const { data, error } = await client
      .from('platform_design_config')
      .select('*')
      .eq('id', 'global')
      .maybeSingle();

    if (error || !data) {
      return DEFAULT_PLATFORM_DESIGN;
    }

    const merged: PlatformDesignConfig = {
      ...DEFAULT_PLATFORM_DESIGN,
      ...(data as Partial<PlatformDesignConfig>),
    };

    cachedDesign = {
      value: merged,
      expiresAt: now + CACHE_TTL_MS,
    };
    return merged;
  } catch {
    return DEFAULT_PLATFORM_DESIGN;
  }
}
