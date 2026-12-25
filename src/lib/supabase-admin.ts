import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Options controlling how {@link getSupabaseAdmin} resolves API keys.
 */
export interface SupabaseAdminOptions {
  /**
   * When `true` (recommended for background cron jobs), throws if a valid JWT
   * `SUPABASE_SERVICE_ROLE_KEY` is missing rather than silently falling back to the anon key.
   */
  requireServiceRole?: boolean;
}

/**
 * Returns `true` if `serviceKey` looks like a real Supabase JWT secret key
 * rather than an unset or placeholder string.
 */
export function hasValidServiceRoleKey(serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY): boolean {
  return Boolean(
    serviceKey &&
      typeof serviceKey === 'string' &&
      serviceKey.startsWith('eyJ') &&
      serviceKey !== 'placeholder-service-key'
  );
}

/**
 * Centralized server-only Supabase admin client factory.
 * Eliminates duplicated `getSupabaseAdmin()` helpers across API routes and prevents
 * cron jobs from silently degrading to the anon key when service credentials are absent.
 *
 * @param options - Configuration controlling strict service-role enforcement.
 * @returns Configured Supabase client instance.
 */
export function getSupabaseAdmin(options: SupabaseAdminOptions = {}): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL environment variable.');
  }

  const validServiceKey = hasValidServiceRoleKey(serviceKey);
  if (options.requireServiceRole && !validServiceKey) {
    throw new Error('Missing valid SUPABASE_SERVICE_ROLE_KEY for privileged cron/admin access.');
  }

  const resolvedKey = validServiceKey ? serviceKey : anonKey;
  if (!resolvedKey) {
    throw new Error('Missing Supabase API key environment variables.');
  }

  return createClient(url, resolvedKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      // Prevent Next.js App Router Data Cache from returning stale PostgREST GET reads in cron/API handlers
      fetch: (input: RequestInfo | URL, init?: RequestInit) =>
        fetch(input, { ...init, cache: 'no-store' }),
    },
  });
}
