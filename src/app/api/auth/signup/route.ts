import { NextRequest, NextResponse } from 'next/server';
import { isOwnerEmail } from '@/lib/admin-auth';
import { validatePlainTextField } from '@/lib/input-validation';
import {
  checkSignupRateLimit,
  isValidSignupEmail,
  normalizeSignupEmail,
} from '@/lib/signup-rate-limit';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { getPlatformSettings, sendOwnerTelegramAlert } from '@/lib/platform-controls';
import { safeSecretEqual } from '@/lib/security-utils';

export const dynamic = 'force-dynamic';

/**
 * Extracts a trusted client IP string from Vercel/Cloudflare proxy headers
 * before falling back to generic `x-forwarded-for`.
 */
function getClientIp(request: NextRequest): string {
  const vercelIp = request.headers.get('x-vercel-forwarded-for');
  if (vercelIp) return vercelIp.split(',')[0]?.trim() || 'unknown';
  const cfIp = request.headers.get('cf-connecting-ip');
  if (cfIp) return cfIp.trim();
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() || 'unknown';
  }
  return 'unknown';
}

/**
 * Checks whether a Supabase Auth error indicates an existing email account.
 */
function isDuplicateEmailError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('already been registered') ||
    lower.includes('already exists') ||
    lower.includes('email_exists') ||
    lower.includes('duplicate')
  );
}

/**
 * Creates a verified Supabase account directly via the Admin API so new users
 * avoid Supabase's free built-in SMTP 2/hour email rate limit and broken
 * confirmation link redirects—at zero external cost.
 *
 * After a `201` response, the client signs in immediately with `signInWithPassword`.
 */
export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rateCheck = checkSignupRateLimit(clientIp, {
      maxRequests: 6,
      windowMs: 15 * 60 * 1000,
    });

    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: `Easy there, speedrunner! Too many signup attempts—please try again in ${rateCheck.retryAfterSeconds}s.`,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateCheck.retryAfterSeconds) },
        }
      );
    }

    const supabaseAdmin = getSupabaseAdmin({ requireServiceRole: true });

    // Enforce distributed Postgres sliding-window rate limit across serverless instances
    try {
      const { data: dbLimit } = await supabaseAdmin
        .rpc('consume_signup_rate_limit', {
          p_key: `signup:${clientIp}`,
          p_window_seconds: 900,
          p_max_requests: 6,
        })
        .maybeSingle();

      const limitRow = dbLimit as { allowed?: boolean; retry_after_seconds?: number } | null;
      if (limitRow && limitRow.allowed === false) {
        const retrySec = Math.max(1, Number(limitRow.retry_after_seconds) || 60);
        return NextResponse.json(
          {
            error: `Easy there, speedrunner! Too many signup attempts—please try again in ${retrySec}s.`,
          },
          { status: 429, headers: { 'Retry-After': String(retrySec) } }
        );
      }
    } catch {
      // Non-fatal fallback to in-memory limiter already evaluated above
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'Invalid signup payload.' },
        { status: 400 }
      );
    }

    const settings = await getPlatformSettings({ bypassCache: true });
    if (settings.signup_mode === 'paused') {
      return NextResponse.json(
        { error: 'New account registration is temporarily paused by the administrator.' },
        { status: 403 }
      );
    }
    if (settings.signup_mode === 'invite_only') {
      const submittedCode = typeof body.inviteCode === 'string' ? body.inviteCode.trim() : '';
      const requiredCode = settings.signup_invite_code.trim();
      if (!requiredCode || !safeSecretEqual(requiredCode, submittedCode)) {
        return NextResponse.json(
          { error: 'A valid invite code is required to create an account.' },
          { status: 403 }
        );
      }
    }

    const rawEmail = typeof body.email === 'string' ? body.email : '';
    const cleanEmail = normalizeSignupEmail(rawEmail);
    const emailTextError = validatePlainTextField(cleanEmail, 'Email address');
    if (emailTextError) {
      return NextResponse.json({ error: emailTextError }, { status: 400 });
    }
    if (!isValidSignupEmail(cleanEmail)) {
      return NextResponse.json(
        { error: 'Please enter a valid email address (e.g. you@domain.com).' },
        { status: 400 }
      );
    }

    // Per-email rate limit prevents distributed brute-force/enumeration targeting a specific address
    const emailRateCheck = checkSignupRateLimit(`email:${cleanEmail}`, {
      maxRequests: 4,
      windowMs: 15 * 60 * 1000,
    });
    if (!emailRateCheck.allowed) {
      return NextResponse.json(
        { error: 'Too many attempts for this email. Please wait a few minutes or sign in.' },
        { status: 429, headers: { 'Retry-After': String(emailRateCheck.retryAfterSeconds) } }
      );
    }

    if (isOwnerEmail(cleanEmail)) {
      return NextResponse.json(
        {
          error:
            'Could not complete registration with this email. Please sign in or continue with Google instead.',
        },
        { status: 400 }
      );
    }

    const rawName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const nameTextError = validatePlainTextField(rawName, 'Full name', {
      allowEmpty: true,
    });
    if (nameTextError) {
      return NextResponse.json({ error: nameTextError }, { status: 400 });
    }
    if (rawName.length > 80) {
      return NextResponse.json(
        { error: 'Full name must be 80 characters or fewer.' },
        { status: 400 }
      );
    }

    const password = typeof body.password === 'string' ? body.password : '';
    if (!password || /[\x00-\x1F\x7F]/.test(password)) {
      return NextResponse.json(
        { error: 'Please enter a valid password without control characters.' },
        { status: 400 }
      );
    }
    if (password.length < 6) {
      return NextResponse.json(
        { error: 'Password must be at least 6 characters long.' },
        { status: 400 }
      );
    }
    if (password.length > 128) {
      return NextResponse.json(
        { error: 'Password must be 128 characters or fewer.' },
        { status: 400 }
      );
    }

    const gender: 'female' | 'male' = body.gender === 'female' ? 'female' : 'male';
    const resolvedName = rawName || cleanEmail.split('@')[0] || 'Evolver';

    if (process.env.NODE_ENV === 'production' && !process.env.TURNSTILE_SECRET_KEY) {
      return NextResponse.json(
        { error: 'Human verification is not configured on the server.' },
        { status: 503 }
      );
    }

    if (process.env.TURNSTILE_SECRET_KEY) {
      const turnstileToken =
        typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '';
      if (!turnstileToken) {
        return NextResponse.json(
          { error: 'Please complete the quick human verification check first.' },
          { status: 400 }
        );
      }

      const turnstileResult = await verifyTurnstileToken({
        token: turnstileToken,
        remoteIp: clientIp,
      });

      if (!turnstileResult.ok) {
        return NextResponse.json(
          {
            error:
              'Human verification expired or failed—please refresh the check box and try again.',
          },
          { status: 403 }
        );
      }
    }

    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
      app_metadata: {
        signup_channel: 'instant_password',
        email_verified_by_inbox: false,
      },
      user_metadata: {
        full_name: resolvedName,
        name: resolvedName,
        gender,
      },
    });

    if (error || !data?.user) {
      const msg = error?.message || 'Could not create account.';
      if (isDuplicateEmailError(msg)) {
        return NextResponse.json(
          {
            error:
              'Could not complete registration with this email. Please sign in or continue with Google instead.',
          },
          { status: 400 }
        );
      }

      return NextResponse.json(
        { error: 'Could not create your account right now. Please try again.' },
        { status: 400 }
      );
    }

    // Best-effort profile seed so immediate onboarding/UI reads full_name & theme cleanly
    try {
      await supabaseAdmin.from('profiles').upsert(
        {
          id: data.user.id,
          full_name: resolvedName,
          gender,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
    } catch {
      // Non-fatal: downstream pages and triggers also initialize profiles lazily
    }

    if (settings.owner_telegram_alerts.on_new_signup) {
      sendOwnerTelegramAlert(
        `New Evolve Signup:\nName: ${resolvedName}\nEmail: ${data.user.email || cleanEmail}`
      ).catch(() => {});
    }

    return NextResponse.json(
      {
        ok: true,
        user: {
          id: data.user.id,
          email: data.user.email,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[api/auth/signup] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Signup service is temporarily unavailable. Please try again.' },
      { status: 500 }
    );
  }
}
