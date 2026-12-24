/**
 * Pure helper utilities for safely extracting OAuth / Google profile image URLs
 * from Supabase Auth user objects without exposing unsafe URL schemes.
 */

/**
 * Validates that a candidate avatar URL is a clean `https://` URL.
 */
function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Extracts a safe `https://` avatar URL from a Supabase user object, checking
 * `user_metadata.avatar_url`, `user_metadata.picture`, and linked OAuth identities
 * (such as Google sign-in).
 *
 * @param user - Supabase Auth `User` or compatible metadata object.
 * @returns Sanitized HTTPS avatar URL, or `undefined` when unavailable.
 */
export function extractUserAvatarUrl(user: any): string | undefined {
  if (!user || typeof user !== 'object') return undefined;

  const meta = user.user_metadata;
  const direct =
    sanitizeAvatarUrl(meta?.avatar_url) || sanitizeAvatarUrl(meta?.picture);
  if (direct) return direct;

  if (Array.isArray(user.identities)) {
    for (const identity of user.identities) {
      const idData = identity?.identity_data;
      const fromIdentity =
        sanitizeAvatarUrl(idData?.avatar_url) || sanitizeAvatarUrl(idData?.picture);
      if (fromIdentity) return fromIdentity;
    }
  }

  return undefined;
}
