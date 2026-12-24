/**
 * Server-side Cloudflare Turnstile verification helper for zero-cost bot
 * protection on public signup endpoints.
 */

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/siteverify';

export interface TurnstileVerificationResult {
  ok: boolean;
  errorCodes: string[];
}

/**
 * Verifies a client-generated Cloudflare Turnstile token against Cloudflare's
 * `/siteverify` API using `TURNSTILE_SECRET_KEY`.
 *
 * @param params - Token string, optional client IP, secret override, and fetch override.
 * @returns Structured verification outcome (`ok` and any Cloudflare error codes).
 */
export async function verifyTurnstileToken(params: {
  token: string;
  remoteIp?: string;
  secretKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileVerificationResult> {
  const token = typeof params.token === 'string' ? params.token.trim() : '';
  const secret = (params.secretKey ?? process.env.TURNSTILE_SECRET_KEY ?? '').trim();

  if (!token || !secret) {
    return {
      ok: false,
      errorCodes: [!token ? 'missing-input-response' : 'missing-input-secret'],
    };
  }

  const body = new URLSearchParams({
    secret,
    response: token,
  });

  if (params.remoteIp && params.remoteIp !== 'unknown') {
    body.set('remoteip', params.remoteIp);
  }

  const doFetch = params.fetchImpl ?? fetch;

  try {
    const res = await doFetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    if (!res.ok) {
      return {
        ok: false,
        errorCodes: [`http-${res.status}`],
      };
    }

    const payload = (await res.json().catch(() => null)) as
      | { success?: unknown; 'error-codes'?: unknown }
      | null;

    const errorCodes = Array.isArray(payload?.['error-codes'])
      ? payload['error-codes'].filter((code): code is string => typeof code === 'string')
      : [];

    return {
      ok: payload?.success === true,
      errorCodes,
    };
  } catch {
    return {
      ok: false,
      errorCodes: ['network-error'],
    };
  }
}
