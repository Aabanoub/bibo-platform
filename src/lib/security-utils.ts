import crypto from 'crypto';
export { sanitizeRedirectPath } from '@/lib/url-safety';

/**
 * Server-side constant-time secret comparison and safe database JSON helpers.
 */

/**
 * Performs a constant-time comparison between two secret strings to prevent
 * timing side-channel attacks on webhook and cron bearer tokens.
 *
 * @param expected - Trusted server secret (e.g. `process.env.CRON_SECRET`).
 * @param incoming - Caller-supplied header or token string.
 * @returns `true` only when both strings are non-empty and byte-identical.
 */
export function safeSecretEqual(
  expected: string | null | undefined,
  incoming: string | null | undefined
): boolean {
  if (!expected || !incoming) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(incoming, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Safely parses a stored push subscription column without throwing on malformed JSON.
 *
 * @param raw - Subscription JSON string or pre-parsed object.
 * @returns Parsed object with optional `endpoint`, or `null` on parse error.
 */
export function parseSubscriptionSafe(raw: unknown): { endpoint?: string } | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as { endpoint?: string };
    } catch {
      return null;
    }
  }
  return typeof raw === 'object' ? (raw as { endpoint?: string }) : null;
}
