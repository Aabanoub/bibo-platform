import { NextRequest, NextResponse } from 'next/server';
import { validatePlainTextField } from '@/lib/input-validation';
import {
  checkSignupRateLimit,
  isValidSignupEmail,
  normalizeSignupEmail,
} from '@/lib/signup-rate-limit';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { verifyTurnstileToken } from '@/lib/turnstile';

export const dynamic = 'force-dynamic';

/**
 * Extracts a best-effort client IP string from request headers for
 * lightweight public signup abuse protection.
 */
function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() || 'unknown';
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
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
      maxRequests: 10,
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

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'Invalid signup payload.' },
        { status: 400 }
      );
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
    const passwordTextError = validatePlainTextField(password, 'Password');
    if (passwordTextError) {
      return NextResponse.json({ error: passwordTextError }, { status: 400 });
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

    const supabaseAdmin = getSupabaseAdmin({ requireServiceRole: true });
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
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
              'Looks like this email already has an Evolve pass! Hop over to Sign In instead.',
          },
          { status: 409 }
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
