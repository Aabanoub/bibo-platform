import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import {
  applySecurityHeaders,
  buildContentSecurityPolicy,
  generateCspNonce,
  shouldSkipMiddlewareAuth,
} from "@/lib/security-headers.mjs";

/**
 * Next.js middleware that:
 *   1. Issues a fresh per-request CSP nonce (eliminating 'unsafe-inline' in script-src).
 *   2. Refreshes the Supabase auth session on every request.
 *   3. Redirects unauthenticated users to /login for all protected routes.
 */
export async function middleware(request: NextRequest) {
  const nonce = generateCspNonce();
  const cspHeader = buildContentSecurityPolicy(
    process.env.NODE_ENV === "production",
    nonce
  );

  request.headers.set("x-nonce", nonce);
  request.headers.set("Content-Security-Policy", cspHeader);

  // Start with a plain "next" response carrying nonce headers so Next SSR scripts inherit the nonce.
  let supabaseResponse = NextResponse.next({ request });
  const { pathname } = request.nextUrl;

  // Fast-path static assets, PWA shell files, and machine webhooks/crons without hitting Supabase Auth
  if (shouldSkipMiddlewareAuth(pathname)) {
    return applySecurityHeaders(supabaseResponse, cspHeader);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';

  const supabase = createServerClient(
    url,
    anonKey,
    {
      cookies: {
        /** Reads all incoming request cookies for Supabase SSR token validation. */
        getAll() {
          return request.cookies.getAll();
        },
        /** Mirrors refreshed auth cookies onto both the cloned request and outgoing response. */
        setAll(cookiesToSet: { name: string; value: string; options?: any }[]) {
          // Mirror cookies onto the request (so downstream server code sees them)
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });

          // Recreate response from mutated request (preserves both refreshed cookies & x-nonce/CSP)
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            supabaseResponse.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  // Refresh the session — MUST be called so the auth token stays valid.
  let user = null;
  try {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  } catch {}

  const isAuthenticated = !!user;
  const userEmail = (user?.email || '').toLowerCase().trim();

  // Check if this specific user is locked for updates / maintenance
  // Locked either via LOCKED_EMAILS env variable (comma-separated: e.g. "user@example.com")
  // OR via Supabase user_metadata / app_metadata: { is_locked: true }
  const lockedEmailsRaw = process.env.LOCKED_EMAILS || '';
  const lockedEmails = lockedEmailsRaw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  const isUserLocked =
    isAuthenticated &&
    userEmail &&
    (lockedEmails.includes(userEmail) ||
      (user?.user_metadata as any)?.is_locked === true ||
      (user?.app_metadata as any)?.is_locked === true);

  // If this user is locked for updates
  if (isUserLocked) {
    if (pathname.startsWith('/api/')) {
      return applySecurityHeaders(
        NextResponse.json(
          { error: 'Sorry, we are working on it. Your account is currently undergoing updates.' },
          { status: 503 }
        ),
        cspHeader
      );
    }

    const isAllowedForLocked =
      pathname === '/maintenance' ||
      pathname === '/auth/callback' ||
      pathname === '/auth/confirm' ||
      pathname.startsWith('/_next/') ||
      pathname === '/favicon.ico' ||
      /\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?)$/.test(pathname);

    if (!isAllowedForLocked) {
      const maintenanceUrl = request.nextUrl.clone();
      maintenanceUrl.pathname = '/maintenance';
      return applySecurityHeaders(NextResponse.redirect(maintenanceUrl), cspHeader);
    }

    return applySecurityHeaders(supabaseResponse, cspHeader);
  }

  // If a non-locked user manually visits /maintenance, send them to home
  if (!isUserLocked && pathname === '/maintenance') {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = '/';
    return applySecurityHeaders(NextResponse.redirect(homeUrl), cspHeader);
  }

  const isPublicRoute =
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/privacy" ||
    pathname === "/auth/callback" ||
    pathname === "/auth/confirm" ||
    pathname === "/sw.js" ||
    pathname === "/manifest.json" ||
    pathname === "/icon.svg" ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/static/") ||
    pathname === "/favicon.ico" ||
    /\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?)$/.test(pathname);

  // If user is NOT authenticated and attempting to visit a private route
  if (!isAuthenticated && !isPublicRoute) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("redirectTo", pathname);
    return applySecurityHeaders(NextResponse.redirect(loginUrl), cspHeader);
  }

  // If user IS authenticated and visits /login, redirect directly to dashboard
  if (isAuthenticated && pathname === "/login") {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/";
    return applySecurityHeaders(NextResponse.redirect(homeUrl), cspHeader);
  }

  return applySecurityHeaders(supabaseResponse, cspHeader);
}

/**
 * Run the middleware on every route except Next.js internals and static PWA files.
 */
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.json|icon.*\\.png|apple-icon.*\\.png|apple-touch-icon.*\\.png|favicon-.*\\.png).*)",
  ],
};
