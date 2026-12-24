/**
 * Pure validation and in-memory sliding-window rate-limiting helpers
 * for the zero-cost server-side signup endpoint (`/api/auth/signup`).
 */

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const DEFAULT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_MAX_REQUESTS = 10;
const MAX_TRACKED_KEYS = 2000;

const requestLogByKey = new Map<string, number[]>();

/**
 * Normalizes an email address by trimming surrounding whitespace and
 * converting it to lowercase.
 *
 * @param email - Raw email input string.
 * @returns Normalized lowercase email string.
 */
export function normalizeSignupEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Checks whether a normalized email string matches standard RFC-like structure
 * (`local@domain.tld`) within practical length bounds.
 *
 * @param email - Email address to inspect.
 * @returns `true` if valid, otherwise `false`.
 */
export function isValidSignupEmail(email: string): boolean {
  const normalized = normalizeSignupEmail(email);
  return (
    normalized.length >= 5 &&
    normalized.length <= 254 &&
    EMAIL_FORMAT_REGEX.test(normalized)
  );
}

/**
 * Evaluates a sliding-window per-key rate limit for public signup requests
 * to prevent automated account-creation spam at zero infrastructure cost.
 *
 * @param key - Client identifier (typically derived from request IP).
 * @param options - Optional window duration, request cap, and clock override.
 * @returns Permission status, remaining quota, and wait time in seconds.
 */
export function checkSignupRateLimit(
  key: string,
  options: {
    windowMs?: number;
    maxRequests?: number;
    now?: number;
  } = {}
): {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
} {
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const maxRequests = options.maxRequests ?? DEFAULT_MAX_REQUESTS;
  const now = options.now ?? Date.now();
  const normalizedKey = key.trim() || 'unknown';
  const windowStart = now - windowMs;

  // Prune stale timestamps from this caller's sliding window
  const existing = (requestLogByKey.get(normalizedKey) || []).filter(
    (timestamp) => timestamp > windowStart
  );

  if (existing.length >= maxRequests) {
    const oldestInWindow = existing[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldestInWindow + windowMs - now) / 1000)
    );
    requestLogByKey.set(normalizedKey, existing);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  existing.push(now);

  // Cap map size on long-lived serverless instances to bound memory usage
  if (requestLogByKey.size >= MAX_TRACKED_KEYS && !requestLogByKey.has(normalizedKey)) {
    const oldestKey = requestLogByKey.keys().next().value;
    if (oldestKey !== undefined) {
      requestLogByKey.delete(oldestKey);
    }
  }

  requestLogByKey.set(normalizedKey, existing);
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - existing.length),
    retryAfterSeconds: 0,
  };
}

/**
 * Clears all tracked rate-limit buckets. Intended exclusively for unit tests.
 */
export function resetSignupRateLimiter(): void {
  requestLogByKey.clear();
}
