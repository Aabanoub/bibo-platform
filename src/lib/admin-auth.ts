/**
 * Owner/Admin authorization helpers restricting global AI training & studio access
 * strictly to verified application owner accounts.
 */

const DEFAULT_OWNER_EMAILS: readonly string[] = ['abanoubtamer52@gmail.com'];

/**
 * Resolves the normalized list of owner email addresses allowed to manage
 * global AI behavior across the platform.
 */
export function getConfiguredOwnerEmails(): string[] {
  const raw = process.env.ADMIN_OWNER_EMAILS;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = raw
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean);
    if (parsed.length > 0) return parsed;
  }
  return [...DEFAULT_OWNER_EMAILS];
}

/**
 * Checks whether an email string belongs to a configured app owner.
 */
export function isOwnerEmail(email?: string | null): boolean {
  if (typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return getConfiguredOwnerEmails().includes(normalized);
}

/**
 * Verifies that an authenticated Supabase user holds a verified email
 * matching an authorized application owner, rejecting unverified
 * `instant_password` accounts unless claimed via verified OAuth.
 */
export function isOwnerUser(
  user:
    | {
        email?: string | null;
        email_confirmed_at?: string | null;
        confirmed_at?: string | null;
        app_metadata?: Record<string, unknown> | null;
      }
    | null
    | undefined
): boolean {
  if (!user || !isOwnerEmail(user.email)) return false;

  const provider = String(user.app_metadata?.provider || '').toLowerCase();
  const providers = Array.isArray(user.app_metadata?.providers)
    ? (user.app_metadata?.providers as unknown[]).map((p) => String(p).toLowerCase())
    : [];
  const isGoogleVerified = provider === 'google' || providers.includes('google');

  // Block unverified instant-password accounts from owner elevation even if added to ADMIN_OWNER_EMAILS later
  if (user.app_metadata?.email_verified_by_inbox === false && !isGoogleVerified) {
    return false;
  }

  return Boolean(user.email_confirmed_at || user.confirmed_at || isGoogleVerified);
}
