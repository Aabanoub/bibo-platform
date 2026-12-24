import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLATFORM_DESIGN,
  resolveSeasonalOverride,
  sanitizeHexColor,
  sanitizePlatformDesign,
} from '../platform-design';

describe('platform-design', () => {
  it('resolves seasonal overrides across on, off, and auto modes', () => {
    const winterDate = new Date(2026, 11, 25); // Dec 25
    const summerDate = new Date(2026, 6, 15); // Jul 15

    expect(resolveSeasonalOverride('on', summerDate)).toBe(true);
    expect(resolveSeasonalOverride('off', winterDate)).toBe(false);
    expect(resolveSeasonalOverride('auto', winterDate)).toBe(true);
    expect(resolveSeasonalOverride('auto', summerDate)).toBe(false);
  });

  it('validates hex colors cleanly with safe fallbacks', () => {
    expect(sanitizeHexColor('#3b82f6', '#000')).toBe('#3b82f6');
    expect(sanitizeHexColor(' #FFF ', '#000')).toBe('#FFF');
    expect(sanitizeHexColor('red; background:url(x)', '#123456')).toBe('#123456');
  });

  it('sanitizes untrusted platform design payloads and clamps limits', () => {
    const clean = sanitizePlatformDesign({
      brand_name: '  Nova OS  ',
      logo_url: 'javascript:alert(1)',
      bg_color: 'invalid-color',
      accent_color: '#10b981',
      card_radius_px: 200,
      snow_mode: 'on',
      banner_enabled: true,
      banner_text: 'Welcome aboard!',
      banner_link: '//evil.com',
      banner_style: 'emerald',
    });

    expect(clean.brand_name).toBe('Nova OS');
    expect(clean.logo_url).toBe(DEFAULT_PLATFORM_DESIGN.logo_url);
    expect(clean.bg_color).toBe(DEFAULT_PLATFORM_DESIGN.bg_color);
    expect(clean.accent_color).toBe('#10b981');
    expect(clean.card_radius_px).toBe(32);
    expect(clean.snow_mode).toBe('on');
    expect(clean.banner_enabled).toBe(true);
    expect(clean.banner_link).toBe('');
    expect(clean.banner_style).toBe('emerald');
  });
});
