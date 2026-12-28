import { createServerClient as _createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";

/**
 * Extracts a Supabase Bearer JWT from incoming request headers when present.
 * Ignores Evolve companion widget tokens (`ev_mob_...`), which are validated
 * separately against `public.mobile_device_tokens`.
 */
export function extractBearerJwt(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (!token || token.startsWith("ev_mob_")) return null;
  return token;
}

/**
 * Create a Supabase client for use in Server Components, Route Handlers,
 * and Server Actions (anything that runs on the server in the request scope).
 * Supports both web cookie sessions and native mobile `Authorization: Bearer` JWTs.
 */
export async function createServerClient() {
  const cookieStore = await cookies();
  let bearerJwt: string | null = null;
  try {
    const headerStore = await headers();
    bearerJwt = extractBearerJwt(headerStore.get("authorization"));
  } catch {
    // headers() may be unavailable outside an active request scope
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';

  const client = _createServerClient(
    url,
    anonKey,
    {
      ...(bearerJwt
        ? {
            global: {
              headers: {
                Authorization: `Bearer ${bearerJwt}`,
              },
            },
          }
        : {}),
      cookies: {
        /** Reads request cookies on the Next.js server. */
        getAll() {
          return cookieStore.getAll();
        },
        /** Persists refreshed auth cookies when called inside mutable contexts (API routes/actions). */
        setAll(cookiesToSet: { name: string; value: string; options?: any }[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // setAll is called from a Server Component where cookies cannot be
            // mutated.  The middleware will refresh the session ahead of time so
            // this is safe to ignore.
          }
        },
      },
    }
  );

  if (bearerJwt) {
    const originalGetUser = client.auth.getUser.bind(client.auth);
    client.auth.getUser = (jwt?: string) => originalGetUser(jwt ?? bearerJwt!);
  }

  return client;
}
