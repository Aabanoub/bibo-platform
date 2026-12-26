import { describe, expect, it } from 'vitest';
import { APP_FEATURES, FEATURE_CATEGORIES } from '../app-features';
import { buildTelegramWelcomeGuide } from '../telegram-actions';

describe('app-features & welcome guide', () => {
  it('defines valid feature entries mapped to categories and internal routes', () => {
    const validCategories = new Set(FEATURE_CATEGORIES.map((c) => c.id));
    expect(APP_FEATURES.length).toBeGreaterThanOrEqual(8);
    for (const feat of APP_FEATURES) {
      expect(validCategories.has(feat.category)).toBe(true);
      expect(feat.href.startsWith('/')).toBe(true);
      expect(feat.highlights.length).toBeGreaterThan(0);
    }
  });

  it('builds a clean bilingual-ready Telegram welcome tour with /guide link', () => {
    const guide = buildTelegramWelcomeGuide('Alice *Bot*', '12345');
    expect(guide).toContain('Welcome to Evolve Life OS, Alice Bot!');
    expect(guide).toContain('12345');
    expect(guide).toContain('مراجعة نحو');
    expect(guide).toContain('/guide');
  });
});
