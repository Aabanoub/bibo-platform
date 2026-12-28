import { describe, expect, it } from 'vitest';
import { isOwnerUser } from '@/lib/admin-auth';
import { safeSecretEqual } from '@/lib/security-utils';
import { sanitizeRedirectPath, sanitizeSvgMarkup } from '@/lib/url-safety';
import { shouldSkipMiddlewareAuth } from '@/lib/security-headers.mjs';

describe('url-safety & security-utils', () => {
  describe('sanitizeRedirectPath', () => {
    it('allows clean internal relative paths with query and hash', () => {
      expect(sanitizeRedirectPath('/tasks?filter=today#top')).toBe('/tasks?filter=today#top');
      expect(sanitizeRedirectPath('  /finance  ')).toBe('/finance');
    });

    it('blocks open-redirect and protocol payloads', () => {
      expect(sanitizeRedirectPath('//evil.com/phish')).toBe('/');
      expect(sanitizeRedirectPath('/\\evil.com')).toBe('/');
      expect(sanitizeRedirectPath('https://evil.com/tasks')).toBe('/');
      expect(sanitizeRedirectPath('javascript:alert(1)')).toBe('/');
      expect(sanitizeRedirectPath('/tasks\r\nSet-Cookie: a=b')).toBe('/');
      expect(sanitizeRedirectPath('', '/home')).toBe('/home');
    });
  });

  describe('sanitizeSvgMarkup', () => {
    it('strips scripts, foreignObject, inline event handlers, and javascript URIs', () => {
      const dirty =
        '<svg onload="alert(1)"><script>fetch("/x")</script><foreignObject><div>hi</div></foreignObject><a href="javascript:alert(2)"><rect width="10" height="10" onclick=evil()/></a></svg>';
      const clean = sanitizeSvgMarkup(dirty);
      expect(clean).not.toContain('<script');
      expect(clean).not.toContain('foreignObject');
      expect(clean).not.toContain('onload');
      expect(clean).not.toContain('onclick');
      expect(clean.toLowerCase()).not.toContain('javascript:');
      expect(clean).toContain('<rect');
    });
  });

  describe('safeSecretEqual', () => {
    it('matches identical non-empty secrets and rejects mismatches or empty values', () => {
      expect(safeSecretEqual('Bearer secret-123', 'Bearer secret-123')).toBe(true);
      expect(safeSecretEqual('Bearer secret-123', 'Bearer secret-124')).toBe(false);
      expect(safeSecretEqual('Bearer secret-123', 'Bearer secret-12')).toBe(false);
      expect(safeSecretEqual('', '')).toBe(false);
      expect(safeSecretEqual('Bearer x', null)).toBe(false);
    });
  });

  describe('shouldSkipMiddlewareAuth', () => {
    it('skips Supabase auth roundtrips for static PWA files and machine webhook/cron routes', () => {
      expect(shouldSkipMiddlewareAuth('/sw.js')).toBe(true);
      expect(shouldSkipMiddlewareAuth('/manifest.json')).toBe(true);
      expect(shouldSkipMiddlewareAuth('/icon-192.png')).toBe(true);
      expect(shouldSkipMiddlewareAuth('/api/telegram')).toBe(true);
      expect(shouldSkipMiddlewareAuth('/api/cron/notifications')).toBe(true);
      expect(shouldSkipMiddlewareAuth('/api/mobile/sync')).toBe(true);
      expect(shouldSkipMiddlewareAuth('/api/mobile/version')).toBe(true);
      expect(shouldSkipMiddlewareAuth('/.well-known/assetlinks.json')).toBe(true);
      expect(shouldSkipMiddlewareAuth('/auth/callback')).toBe(true);
    });

    it('keeps middleware auth enabled for protected pages and user API routes', () => {
      expect(shouldSkipMiddlewareAuth('/')).toBe(false);
      expect(shouldSkipMiddlewareAuth('/tasks')).toBe(false);
      expect(shouldSkipMiddlewareAuth('/finance')).toBe(false);
      expect(shouldSkipMiddlewareAuth('/notes')).toBe(false);
      expect(shouldSkipMiddlewareAuth('/login')).toBe(false);
      expect(shouldSkipMiddlewareAuth('/api/ai')).toBe(false);
      expect(shouldSkipMiddlewareAuth('/api/mobile/token')).toBe(false);
      expect(shouldSkipMiddlewareAuth('/api/telegram/schedule')).toBe(false);
      expect(shouldSkipMiddlewareAuth('/api/telegram/briefing')).toBe(false);
      expect(shouldSkipMiddlewareAuth('/api/speed')).toBe(false);
    });
  });

  describe('isOwnerUser', () => {
    it('blocks unverified instant_password accounts from owner elevation unless Google-verified', () => {
      expect(
        isOwnerUser({
          email: 'abanoubtamer52@gmail.com',
          email_confirmed_at: '2026-12-26T00:00:00Z',
          app_metadata: { signup_channel: 'instant_password', email_verified_by_inbox: false },
        })
      ).toBe(false);

      expect(
        isOwnerUser({
          email: 'abanoubtamer52@gmail.com',
          email_confirmed_at: '2026-12-26T00:00:00Z',
          app_metadata: { provider: 'google', email_verified_by_inbox: false },
        })
      ).toBe(true);
    });
  });
});
