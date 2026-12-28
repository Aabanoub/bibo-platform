import { describe, expect, it } from 'vitest';
import { APP_FEATURES, FEATURE_CATEGORIES } from '../app-features';
import { buildTelegramWelcomeGuide } from '../telegram-actions';
import { ALL_FEATURE_KEYS } from '../platform-controls';

describe('app-features & welcome guide', () => {
  it('defines valid feature entries mapped to categories, feature keys, and internal routes', () => {
    const validCategories = new Set(FEATURE_CATEGORIES.map((c) => c.id));
    const validFeatureKeys = new Set(ALL_FEATURE_KEYS.map((k) => k.key));
    expect(APP_FEATURES.length).toBeGreaterThanOrEqual(14);
    for (const feat of APP_FEATURES) {
      expect(validCategories.has(feat.category)).toBe(true);
      expect(feat.href.startsWith('/')).toBe(true);
      expect(feat.highlights.length).toBeGreaterThan(0);
      if (feat.featureKey) {
        expect(validFeatureKeys.has(feat.featureKey)).toBe(true);
      }
    }

    const ids = new Set(APP_FEATURES.map((f) => f.id));
    expect(ids.has('curriculum-recall')).toBe(true);
    expect(ids.has('exam-countdowns')).toBe(true);
    expect(ids.has('ai-chat')).toBe(true);
    expect(ids.has('speed-diagnostics')).toBe(true);
  });

  it('builds a clean bilingual-ready Telegram welcome tour with /guide link', () => {
    const guide = buildTelegramWelcomeGuide('Alice *Bot*', '12345');
    expect(guide).toContain('Welcome to Evolve Life OS, Alice Bot!');
    expect(guide).toContain('12345');
    expect(guide).toContain('مراجعة نحو');
    expect(guide).toContain('/guide');
  });
});
