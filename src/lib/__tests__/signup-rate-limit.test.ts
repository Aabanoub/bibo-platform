import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkSignupRateLimit,
  isValidSignupEmail,
  normalizeSignupEmail,
  resetSignupRateLimiter,
} from '../signup-rate-limit';

describe('signup-rate-limit', () => {
  beforeEach(() => {
    resetSignupRateLimiter();
  });

  it('normalizes email trimming and case', () => {
    expect(normalizeSignupEmail('  Legend@Example.COM  ')).toBe('legend@example.com');
  });

  it('validates email format cleanly', () => {
    expect(isValidSignupEmail('alice@evolve.app')).toBe(true);
    expect(isValidSignupEmail('  bob.smith+dev@sub.domain.co ')).toBe(true);
    expect(isValidSignupEmail('not-an-email')).toBe(false);
    expect(isValidSignupEmail('missing@tld')).toBe(false);
    expect(isValidSignupEmail('')).toBe(false);
  });

  it('enforces per-key sliding window limits and resets after expiry', () => {
    const t0 = 1_700_000_000_000;

    expect(checkSignupRateLimit('1.2.3.4', { maxRequests: 2, windowMs: 10_000, now: t0 })).toEqual({
      allowed: true,
      remaining: 1,
      retryAfterSeconds: 0,
    });

    expect(checkSignupRateLimit('1.2.3.4', { maxRequests: 2, windowMs: 10_000, now: t0 + 100 })).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterSeconds: 0,
    });

    const blocked = checkSignupRateLimit('1.2.3.4', { maxRequests: 2, windowMs: 10_000, now: t0 + 500 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(10);

    // Separate caller remains unaffected
    expect(checkSignupRateLimit('5.6.7.8', { maxRequests: 2, windowMs: 10_000, now: t0 + 500 }).allowed).toBe(true);

    // First request (t0) expired at t0 + 10_001 while second (t0 + 100) stays active -> 1 slot filled
    const afterFirstExpiry = checkSignupRateLimit('1.2.3.4', { maxRequests: 2, windowMs: 10_000, now: t0 + 10_001 });
    expect(afterFirstExpiry.allowed).toBe(true);
    expect(afterFirstExpiry.remaining).toBe(0);

    // After full window passes from previous entries, full remaining capacity returns
    const afterFullReset = checkSignupRateLimit('1.2.3.4', { maxRequests: 2, windowMs: 10_000, now: t0 + 25_000 });
    expect(afterFullReset.allowed).toBe(true);
    expect(afterFullReset.remaining).toBe(1);
  });
});
