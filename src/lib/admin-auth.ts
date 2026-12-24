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
 * Verifies that an authenticated Supabase user holds a confirmed/verified
 * email matching an authorized application owner.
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

  // Require verified email ownership (or Google OAuth session) to prevent unverified spoofing
  const provider = String(user.app_metadata?.provider || '').toLowerCase();
  const isVerified = Boolean(
    user.email_confirmed_at || user.confirmed_at || provider === 'google'
  );
  return isVerified;
}
