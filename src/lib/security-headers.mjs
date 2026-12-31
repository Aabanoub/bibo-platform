/**
 * Shared HTTP Security Headers & Nonce-based Content-Security-Policy
 * Eliminates 'unsafe-inline' from script-src via per-request cryptographic nonces.
 */

/** Generates a fresh base64 cryptographic nonce per request for script-src CSP allowlisting. */
export function generateCspNonce() {
  return btoa(crypto.randomUUID());
}

/** Builds the strict Content-Security-Policy string using a per-request script nonce in production. */
export function buildContentSecurityPolicy(
  isProd = process.env.NODE_ENV === 'production',
  nonce = ''
) {
  const scriptTokens = ["'self'", "'wasm-unsafe-eval'", 'https://challenges.cloudflare.com'];
  if (nonce) {
    scriptTokens.push(`'nonce-${nonce}'`);
  }
  if (!isProd) {
    scriptTokens.push("'unsafe-eval'");
  }

  const directives = [
    "default-src 'self'",
    `script-src ${scriptTokens.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://speed.cloudflare.com https://locate.measurementlab.net https://*.measurement-lab.org wss://*.measurement-lab.org https://challenges.cloudflare.com",
    "frame-src 'self' https://challenges.cloudflare.com https://www.youtube.com https://www.youtube-nocookie.com",
    "media-src 'self' blob: data: https://*.supabase.co",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ];

  if (isProd) {
    directives.push('upgrade-insecure-requests');
  }

  return directives.join('; ');
}

/** Returns static HTTP security headers (clickjacking, MIME-sniffing, referrer, permissions, and HSTS). */
export function getStaticSecurityHeaders(isProd = process.env.NODE_ENV === 'production') {
  const headers = [
    {
      key: 'X-Frame-Options',
      value: 'SAMEORIGIN',
    },
    {
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    },
    {
      key: 'Referrer-Policy',
      value: 'strict-origin-when-cross-origin',
    },
    {
      key: 'Permissions-Policy',
      value:
        'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()',
    },
  ];

  if (isProd) {
    headers.push({
      key: 'Strict-Transport-Security',
      value: 'max-age=63072000; includeSubDomains; preload',
    });
  }

  return headers;
}

/**
 * Returns true for static assets, PWA metadata, auth exchange callbacks, and
 * machine webhook/cron routes that do not require per-request `supabase.auth.getUser()`
 * checks inside Edge middleware.
 *
 * @param {string} pathname
 * @returns {boolean}
 */
export function shouldSkipMiddlewareAuth(pathname) {
  if (!pathname) return false;
  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/static/') ||
    pathname.startsWith('/mediapipe/') ||
    pathname === '/api/telegram' ||
    pathname === '/api/telegram/study-webhook' ||
    pathname.startsWith('/api/cron/') ||
    pathname === '/api/mobile/sync' ||
    pathname === '/api/mobile/version' ||
    pathname === '/.well-known/assetlinks.json' ||
    pathname === '/auth/callback' ||
    pathname === '/auth/confirm' ||
    pathname === '/sw.js' ||
    pathname === '/manifest.json' ||
    pathname === '/favicon.ico'
  ) {
    return true;
  }
  return /\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?)$/i.test(pathname);
}

/**
 * Stamps all security headers + per-request nonce CSP onto a NextResponse.
 * @template {Response} T
 * @param {T} response
 * @param {string} [cspHeader]
 * @returns {T}
 */
export function applySecurityHeaders(response, cspHeader) {
  if (cspHeader) {
    response.headers.set('Content-Security-Policy', cspHeader);
  }
  for (const { key, value } of getStaticSecurityHeaders()) {
    response.headers.set(key, value);
  }
  return response;
}
