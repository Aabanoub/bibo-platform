import { type EmailOtpType } from '@supabase/supabase-js';
import { type NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { safeSecretEqual, sanitizeRedirectPath } from '@/lib/security-utils';
import { extractUserAvatarUrl } from '@/lib/avatar-utils';
import { getSupabaseAdmin, hasValidServiceRoleKey } from '@/lib/supabase-admin';
import { isOwnerEmail } from '@/lib/admin-auth';
import { getPlatformSettings, sendOwnerTelegramAlert } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';

/**
 * Route handler for Supabase Authentication Callback (PKCE and OTP verification).
 * This endpoint handles:
 *  - PKCE auth code exchange (?code=...)
 *  - OTP token hash verification (?token_hash=...&type=signup|recovery|email_change)
 *  - Supabase error redirects (?error=...&error_description=...)
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const token_hash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const next = sanitizeRedirectPath(searchParams.get('next'), '/');
  const isMobileFlow = searchParams.get('mobile') === '1';
  const error = searchParams.get('error');
  const error_description = searchParams.get('error_description');

  // Handle explicit Supabase error redirects (e.g. expired link)
  if (error || error_description) {
    const errorMsg = encodeURIComponent(
      error_description || error || 'Authentication link error'
    );
    if (isMobileFlow) {
      return NextResponse.redirect(`evolve://auth?error=${errorMsg}`);
    }
    return NextResponse.redirect(`${origin}/login?error=${errorMsg}`);
  }

  // Native Android PKCE handoff: forward the authorization code directly back into
  // the Evolve Android app so the device completes token exchange with its code_verifier.
  if (isMobileFlow && code) {
    return NextResponse.redirect(`evolve://auth?code=${encodeURIComponent(code)}`);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // If Supabase credentials are configured, exchange the code/hash
  if (url && anonKey && !url.includes('placeholder')) {
    let response = NextResponse.redirect(new URL(next, origin));

    const supabase = createServerClient(url, anonKey, {
      cookies: {
        /** Reads cookies from the incoming OAuth/magic-link callback request. */
        getAll() {
          return request.cookies.getAll();
        },
        /** Attaches newly exchanged session cookies onto the redirect response. */
        setAll(cookiesToSet: { name: string; value: string; options?: any }[]) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.redirect(new URL(next, origin));
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    });

    // 1. PKCE code exchange flow (OAuth & email confirmations)
    if (code) {
      const { data: exchangeData, error: exchangeError } =
        await supabase.auth.exchangeCodeForSession(code);
      if (!exchangeError) {
        // Persist OAuth display name & Google profile picture into the user's Evolve profile
        const authUser = exchangeData?.user;
        if (authUser) {
          if (hasValidServiceRoleKey() && !isOwnerEmail(authUser.email)) {
            const createdMs = Date.parse(authUser.created_at || '');
            const isFreshOAuthAccount =
              Number.isFinite(createdMs) &&
              Date.now() - createdMs < 120_000 &&
              authUser.app_metadata?.signup_gate_passed !== true;

            if (isFreshOAuthAccount) {
              try {
                const admin = getSupabaseAdmin({ requireServiceRole: true });
                const settings = await getPlatformSettings({ bypassCache: true });
                const rawCookie = request.cookies.get('evolve_invite_code')?.value || '';
                let submittedInvite = '';
                try {
                  submittedInvite = decodeURIComponent(rawCookie).trim();
                } catch {
                  submittedInvite = rawCookie.trim();
                }

                let gateError: string | null = null;
                if (settings.signup_mode === 'paused') {
                  gateError = 'New account registration is temporarily paused by the administrator.';
                } else if (settings.signup_mode === 'invite_only') {
                  const requiredCode = settings.signup_invite_code.trim();
                  if (!requiredCode || !safeSecretEqual(requiredCode, submittedInvite)) {
                    gateError =
                      'New accounts currently require an invite code. Switch to Create Account, enter your invite code, then continue with Google.';
                  }
                }

                if (gateError) {
                  await supabase.auth.signOut().catch(() => {});
                  await admin.auth.admin.deleteUser(authUser.id).catch(() => {});
                  const blockedRes = NextResponse.redirect(
                    `${origin}/login?error=${encodeURIComponent(gateError)}`
                  );
                  blockedRes.cookies.delete('evolve_invite_code');
                  return blockedRes;
                }

                await admin.auth.admin.updateUserById(authUser.id, {
                  app_metadata: {
                    ...authUser.app_metadata,
                    signup_gate_passed: true,
                  },
                });

                if (settings.owner_telegram_alerts.on_new_signup) {
                  const displayName =
                    authUser.user_metadata?.full_name ||
                    authUser.user_metadata?.name ||
                    authUser.email?.split('@')[0] ||
                    'New User';
                  sendOwnerTelegramAlert(
                    `New Evolve Google Signup:\nName: ${displayName}\nEmail: ${authUser.email || authUser.id}`
                  ).catch(() => {});
                }
              } catch (gateErr) {
                console.warn('[auth/callback] Signup gate check warning:', gateErr);
              }
            }
          }

          response.cookies.delete('evolve_invite_code');

          // Neutralize pre-hijacked unverified instant-password accounts when real Google OAuth owner signs in
          const provider = String(authUser.app_metadata?.provider || '').toLowerCase();
          const providers = Array.isArray(authUser.app_metadata?.providers)
            ? (authUser.app_metadata.providers as string[])
            : [];
          const isGoogleSignIn =
            provider === 'google' || providers.includes('google') || searchParams.get('flow') === 'oauth';

          if (
            isGoogleSignIn &&
            authUser.app_metadata?.signup_channel === 'instant_password' &&
            authUser.app_metadata?.email_verified_by_inbox === false &&
            hasValidServiceRoleKey()
          ) {
            try {
              const admin = getSupabaseAdmin({ requireServiceRole: true });
              await admin.auth.admin.updateUserById(authUser.id, {
                password: `${crypto.randomUUID()}-${crypto.randomUUID()}`,
                app_metadata: {
                  ...authUser.app_metadata,
                  email_verified_by_inbox: true,
                  google_claimed: true,
                },
              });
            } catch (claimErr) {
              console.warn('[auth/callback] Could not rotate unverified password on OAuth claim:', claimErr);
            }
          }

          const avatarUrl = extractUserAvatarUrl(authUser);
          const resolvedName =
            authUser.user_metadata?.full_name ||
            authUser.user_metadata?.name ||
            authUser.email?.split('@')[0];

          try {
            const profileUpdate: Record<string, any> = {
              id: authUser.id,
              updated_at: new Date().toISOString(),
            };
            if (resolvedName) profileUpdate.full_name = resolvedName;
            if (avatarUrl) profileUpdate.avatar_url = avatarUrl;

            await supabase
              .from('profiles')
              .upsert(profileUpdate, { onConflict: 'id' });
          } catch {
            // Non-fatal: auth session and user_metadata still provide avatar/name immediately
          }
        }
        return response;
      }
      console.warn('Auth code exchange notice:', exchangeError.message);

      if (searchParams.get('flow') === 'oauth') {
        const oauthError = encodeURIComponent(
          exchangeError.message || 'Google sign-in could not be completed. Please try again.'
        );
        return NextResponse.redirect(`${origin}/login?error=${oauthError}`);
      }

      // If email PKCE exchange failed (e.g. opened in a different browser without code_verifier cookie),
      // Supabase has already marked the email as verified on its backend.
      return NextResponse.redirect(
        `${origin}/login?confirmed=true&info=${encodeURIComponent('Email verified successfully! Please sign in with your email and password.')}`
      );
    }

    // 2. Token hash (OTP) verification flow
    if (token_hash && type) {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        type,
        token_hash,
      });
      if (!verifyError) {
        return response;
      }
      console.warn('OTP verification notice:', verifyError.message);
      return NextResponse.redirect(
        `${origin}/login?confirmed=true&info=${encodeURIComponent('Email verified successfully! Please sign in with your email and password.')}`
      );
    }
  }

  // Fallback: If visited without code/token_hash, redirect to login with confirmed banner
  return NextResponse.redirect(`${origin}/login?confirmed=true`);
}
