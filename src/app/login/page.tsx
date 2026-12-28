'use client';

import { useState, useEffect, useMemo, useRef, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import EvolveLogoMark from '@/components/EvolveLogoMark';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  UserPlus,
  LogIn,
  CheckCircle2,
  AlertCircle,
  User,
  Send,
  HelpCircle,
  ShieldCheck,
  ArrowLeft,
  Palette,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import { validatePlainTextField } from '@/lib/input-validation';
import { sanitizeRedirectPath } from '@/lib/url-safety';

type AuthMode = 'signin' | 'signup' | 'forgot_password';

/**
 * Computes a concise strength label and indicator width for signup passwords.
 */
function getPasswordStrength(password: string): {
  label: string;
  percent: number;
  toneClass: string;
} {
  if (!password) {
    return {
      label: 'Minimum 6 characters',
      percent: 0,
      toneClass: 'bg-zinc-700',
    };
  }
  if (password.length < 6) {
    return {
      label: 'Too short (minimum 6 characters)',
      percent: 30,
      toneClass: 'bg-amber-500',
    };
  }
  if (password.length < 10) {
    return {
      label: 'Good password strength',
      percent: 68,
      toneClass: 'bg-[var(--accent)]',
    };
  }
  return {
    label: 'Strong password',
    percent: 100,
    toneClass: 'bg-emerald-500',
  };
}

// ---------------------------------------------------------------------------
// Login & Authentication Page
// ---------------------------------------------------------------------------

/**
 * Bold, playful authentication experience supporting instant zero-cost account
 * creation via `/api/auth/signup`, password sign-in, aesthetic theme preview,
 * and password reset recovery.
 */
export default function LoginPage() {
  const router = useRouter();
  const supabase = createClient();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState<'female' | 'male'>('male');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [signupMode, setSignupMode] = useState<'open' | 'invite_only' | 'paused'>('open');
  const [message, setMessage] = useState<{
    type: 'error' | 'success' | 'info';
    text: string;
    canResend?: boolean;
  } | null>(null);

  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);
  const hasRedirectedRef = useRef(false);

  const passwordMeter = useMemo(() => getPasswordStrength(password), [password]);

  /**
   * Updates the selected aesthetic vibe, saves it to `localStorage`,
   * and toggles the `theme-female` CSS class on `document.documentElement`.
   */
  const handleGenderSelect = (val: 'female' | 'male') => {
    setGender(val);
    if (typeof window !== 'undefined') {
      localStorage.setItem('bibo_user_gender', val);
      if (val === 'female') {
        document.documentElement.classList.add('theme-female');
      } else {
        document.documentElement.classList.remove('theme-female');
      }
    }
  };

  /**
   * Resolves the post-auth destination safely from `?redirectTo=`.
   */
  const getSafeRedirect = (): string => {
    if (typeof window === 'undefined') return '/';
    const params = new URLSearchParams(window.location.search);
    return sanitizeRedirectPath(params.get('redirectTo'), '/');
  };

  // Sync saved theme preference, fetch signup mode, handle verification callbacks
  useEffect(() => {
    fetch('/api/platform/config', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (cfg?.signupMode === 'invite_only' || cfg?.signupMode === 'paused') {
          setSignupMode(cfg.signupMode);
        }
      })
      .catch(() => {});

    if (typeof window !== 'undefined') {
      const savedGender = localStorage.getItem('bibo_user_gender');
      if (savedGender === 'female' || savedGender === 'male') {
        setGender(savedGender);
      }

      const params = new URLSearchParams(window.location.search);
      const confirmed = params.get('confirmed');
      const err = params.get('error');
      const errDesc = params.get('error_description');
      const infoMsg = params.get('info');

      if (confirmed) {
        setMessage({
          type: 'success',
          text: infoMsg
            ? decodeURIComponent(infoMsg)
            : 'Verified and ready to roll! Enter your password below to jump in.',
        });
        setMode('signin');
      } else if (err || errDesc) {
        setMessage({
          type: 'error',
          text: decodeURIComponent(
            errDesc || err || 'That verification link expired or took a wrong turn.'
          ),
          canResend: true,
        });
      }

      supabase.auth.getUser().then(({ data }: any) => {
        if (data?.user) {
          if (!hasRedirectedRef.current) {
        hasRedirectedRef.current = true;
        router.push(getSafeRedirect());
      }
        }
      });
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((event: any, session: any) => {
      if ((event === 'SIGNED_IN' || event === 'USER_UPDATED') && session?.user) {
        setMessage({
          type: 'success',
          text: 'You are in! Firing up your command center...',
        });
        setTimeout(() => {
          if (!hasRedirectedRef.current) {
        hasRedirectedRef.current = true;
        router.push(getSafeRedirect());
      }
        }, 350);
      }
    });

    if (typeof window !== 'undefined') {
      (window as any).__evolveCompleteMobileAuth = async (
        accessToken: string,
        refreshToken: string
      ) => {
        try {
          setOauthLoading(true);
          setMessage(null);
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
          if (!hasRedirectedRef.current) {
            hasRedirectedRef.current = true;
            router.push(getSafeRedirect());
          }
        } catch (err: any) {
          setOauthLoading(false);
          setMessage({
            type: 'error',
            text: err?.message || 'Could not complete Google sign-in in the app.',
          });
        }
      };

      (window as any).__evolveMobileAuthError = (msg: string) => {
        setOauthLoading(false);
        setMessage({
          type: 'error',
          text: msg || 'Google sign-in was cancelled or failed.',
        });
      };
    }

    return () => {
      authListener?.subscription?.unsubscribe();
      if (typeof window !== 'undefined') {
        delete (window as any).__evolveCompleteMobileAuth;
        delete (window as any).__evolveMobileAuthError;
      }
    };
  }, [router, supabase]);

  /**
   * Resets the Cloudflare Turnstile widget cleanly so single-use tokens can be refreshed.
   */
  const resetTurnstile = () => {
    setTurnstileToken('');
    if (typeof window === 'undefined') return;
    const api = (window as any).turnstile;
    if (api && turnstileWidgetIdRef.current !== null) {
      try {
        api.reset(turnstileWidgetIdRef.current);
      } catch {
        // Ignore stale widget handle
      }
    }
  };

  // Mount and explicitly render Cloudflare Turnstile during Create Account when configured
  useEffect(() => {
    if (mode !== 'signup' || !turnstileSiteKey || typeof window === 'undefined') {
      setTurnstileToken('');
      return;
    }

    let cancelled = false;

    const mountWidget = () => {
      const api = (window as any).turnstile;
      if (cancelled || !api || !turnstileContainerRef.current) return;

      if (turnstileWidgetIdRef.current !== null) {
        try {
          api.remove(turnstileWidgetIdRef.current);
        } catch {
          // Ignore cleanup race
        }
        turnstileWidgetIdRef.current = null;
      }

      turnstileContainerRef.current.innerHTML = '';
      turnstileWidgetIdRef.current = api.render(turnstileContainerRef.current, {
        sitekey: turnstileSiteKey,
        theme: 'dark',
        size: 'flexible',
        callback: (token: string) => {
          if (!cancelled) setTurnstileToken(token);
        },
        'expired-callback': () => {
          if (!cancelled) setTurnstileToken('');
        },
        'error-callback': () => {
          if (!cancelled) setTurnstileToken('');
        },
      });
    };

    if ((window as any).turnstile) {
      mountWidget();
    } else {
      let script = document.querySelector<HTMLScriptElement>(
        'script[data-turnstile-api="true"]'
      );
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.dataset.turnstileApi = 'true';
        document.head.appendChild(script);
      }
      script.addEventListener('load', mountWidget);

      return () => {
        cancelled = true;
        script?.removeEventListener('load', mountWidget);
        const api = (window as any).turnstile;
        if (api && turnstileWidgetIdRef.current !== null) {
          try {
            api.remove(turnstileWidgetIdRef.current);
          } catch {
            // Ignore cleanup race
          }
          turnstileWidgetIdRef.current = null;
        }
      };
    }

    return () => {
      cancelled = true;
      const api = (window as any).turnstile;
      if (api && turnstileWidgetIdRef.current !== null) {
        try {
          api.remove(turnstileWidgetIdRef.current);
        } catch {
          // Ignore cleanup race
        }
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [mode, turnstileSiteKey]);

  /**
   * Starts Google OAuth sign-in / account creation and routes back via `/auth/callback`.
   */
  async function handleGoogleSignIn() {
    setOauthLoading(true);
    setMessage(null);

    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem('bibo_user_gender', gender);
        if (signupMode === 'invite_only' && inviteCode.trim()) {
          document.cookie = `evolve_invite_code=${encodeURIComponent(inviteCode.trim())}; Path=/; Max-Age=300; SameSite=Lax`;
        }
        const androidBridge = (window as any).EvolveAndroid;
        if (androidBridge && typeof androidBridge.startGoogleLogin === 'function') {
          androidBridge.startGoogleLogin();
          return;
        }
      }

      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const nextPath = encodeURIComponent(getSafeRedirect());
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${origin}/auth/callback?flow=oauth&next=${nextPath}`,
        },
      });

      if (error) {
        setMessage({
          type: 'error',
          text:
            error.message ||
            'Google sign-in is not ready yet—please verify Google provider credentials in auth settings.',
        });
        setOauthLoading(false);
      }
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.message || 'Could not start Google sign-in right now.',
      });
      setOauthLoading(false);
    }
  }

  /**
   * Handles form submissions across Sign In, instant zero-cost Create Account,
   * and Forgot Password flows.
   */
  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage(null);

    const cleanEmail = email.trim();
    const emailError = validatePlainTextField(cleanEmail, 'Email address');
    if (emailError) {
      setMessage({ type: 'error', text: emailError });
      setLoading(false);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setMessage({ type: 'error', text: 'Please enter a valid email address.' });
      setLoading(false);
      return;
    }

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const emailRedirectTo = `${origin}/auth/callback`;

    try {
      // 1. Password Reset Mode
      if (mode === 'forgot_password') {
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: emailRedirectTo,
        });

        if (error) {
          setMessage({ type: 'error', text: error.message });
        } else {
          setMessage({
            type: 'success',
            text: `Password reset link sent to ${cleanEmail}. Check your inbox or spam folder.`,
          });
        }
        setLoading(false);
        return;
      }

      // 2. Instant Zero-Cost Sign Up Mode (server-verified, zero SMTP rate limit)
      if (mode === 'signup') {
        const nameError = validatePlainTextField(fullName, 'Full name', { allowEmpty: true });
        if (nameError) {
          setMessage({ type: 'error', text: nameError });
          setLoading(false);
          return;
        }

        const passwordError =
          !password || /[\x00-\x1F\x7F]/.test(password)
            ? 'Please enter a valid password without control characters.'
            : null;
        if (passwordError) {
          setMessage({ type: 'error', text: passwordError });
          setLoading(false);
          return;
        }

        if (password.length < 6) {
          setMessage({
            type: 'error',
            text: 'Password must be at least 6 characters long.',
          });
          setLoading(false);
          return;
        }

        if (turnstileSiteKey && !turnstileToken) {
          setMessage({
            type: 'error',
            text: 'Please complete the human verification check below first.',
          });
          setLoading(false);
          return;
        }

        const signupRes = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            password,
            fullName: fullName.trim(),
            gender,
            turnstileToken,
            inviteCode: inviteCode.trim(),
          }),
        });

        const signupPayload = await signupRes.json().catch(() => ({}));
        if (!signupRes.ok) {
          resetTurnstile();
          setMessage({
            type: 'error',
            text:
              signupPayload?.error ||
              'Unable to create your account right now. Please review your details.',
          });
          setLoading(false);
          return;
        }

        if (typeof window !== 'undefined') {
          localStorage.setItem('bibo_user_gender', gender);
        }

        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (signInError) {
          setMessage({
            type: 'success',
            text: 'Account created. Sign in below to continue.',
          });
          setMode('signin');
          setLoading(false);
          return;
        }

        setMessage({
          type: 'success',
          text: 'Account created. Opening your workspace...',
        });
        if (!hasRedirectedRef.current) {
          hasRedirectedRef.current = true;
          router.push(getSafeRedirect());
        }
        return;
      }

      // 3. Sign In Mode
      if (mode === 'signin') {
        const passwordError =
          !password || /[\x00-\x1F\x7F]/.test(password)
            ? 'Please enter a valid password without control characters.'
            : null;
        if (passwordError) {
          setMessage({ type: 'error', text: passwordError });
          setLoading(false);
          return;
        }

        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (!error) {
          setMessage({ type: 'success', text: 'Signed in. Opening your workspace...' });
          if (!hasRedirectedRef.current) {
            hasRedirectedRef.current = true;
            router.push(getSafeRedirect());
          }
          return;
        }

        if (error.message.toLowerCase().includes('email not confirmed')) {
          setMessage({
            type: 'error',
            text: 'This account still requires email confirmation. Resend the link below or check your inbox.',
            canResend: true,
          });
          setLoading(false);
          return;
        }

        if (error.message.toLowerCase().includes('invalid login credentials')) {
          setMessage({
            type: 'error',
            text: 'Incorrect email or password. If you do not have an account yet, switch to Create account.',
          });
          setLoading(false);
          return;
        }

        setMessage({ type: 'error', text: error.message });
      }
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.message || 'Something went wrong while signing in. Please try again.',
      });
    } finally {
      setLoading(false);
    }
  }

  /**
   * Resends a signup confirmation email for legacy unconfirmed accounts.
   */
  async function handleResendConfirmation() {
    const cleanEmail = email.trim();
    const emailError = validatePlainTextField(cleanEmail, 'Email address');
    if (emailError) {
      setMessage({ type: 'error', text: emailError });
      return;
    }

    setResending(true);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: cleanEmail,
        options: {
          emailRedirectTo: `${origin}/auth/callback`,
        },
      });

      if (error) {
        setMessage({
          type: 'error',
          text: 'Confirmation email cooldown is active—give it a minute or try signing up with a fresh address.',
          canResend: true,
        });
      } else {
        setMessage({
          type: 'success',
          text: `Fresh confirmation link sent to ${cleanEmail}.`,
        });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Failed to resend confirmation.' });
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="flex min-h-[100dvh] w-full max-w-full flex-col items-center justify-center overflow-x-hidden bg-[var(--bg-canvas)] px-4 py-8 sm:px-6">
      <div className="w-full min-w-0 max-w-[420px]">
        {/* Brand Header */}
        <div className="mb-6 flex items-center gap-3">
          <EvolveLogoMark size={32} />
          <div className="min-w-0">
            <span className="block text-base font-semibold tracking-[-0.02em] text-zinc-100">
              Evolve
            </span>
            <span className="block text-xs text-zinc-400">Personal Life OS</span>
          </div>
        </div>

        {/* Auth Card */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
          {/* Card Heading */}
          <div className="mb-5">
            <h1 className="text-xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-2xl">
              {mode === 'signup'
                ? 'Create your account'
                : mode === 'forgot_password'
                ? 'Reset password'
                : 'Sign in to Evolve'}
            </h1>
            <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-zinc-400">
              {mode === 'signup'
                ? 'Set up your workspace in seconds to manage tasks, habits, and finances.'
                : mode === 'forgot_password'
                ? 'Enter your email address and we will send a password reset link.'
                : 'Access your tasks, schedule, and financial tracking in one place.'}
            </p>
          </div>

          {/* Status Banner */}
          {message && (
            <div
              role={message.type === 'error' ? 'alert' : 'status'}
              className={`mb-5 rounded-lg border p-3.5 text-sm ${
                message.type === 'error'
                  ? 'border-red-500/30 bg-red-500/10 text-red-200'
                  : message.type === 'info'
                  ? 'border-[var(--border-strong)] bg-[var(--accent-soft)] text-zinc-200'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {message.type === 'error' ? (
                  <AlertCircle size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-red-400" aria-hidden="true" />
                ) : message.type === 'info' ? (
                  <HelpCircle size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-emerald-400" aria-hidden="true" />
                )}
                <div className="flex-1 leading-relaxed">{message.text}</div>
              </div>

              {message.canResend && (
                <div className="mt-2.5 flex justify-end border-t border-[var(--border-subtle)] pt-2.5">
                  <button
                    type="button"
                    onClick={handleResendConfirmation}
                    disabled={resending}
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] hover:text-zinc-100 disabled:opacity-50"
                  >
                    <Send size={13} strokeWidth={1.75} aria-hidden="true" />
                    {resending ? 'Sending...' : 'Resend confirmation email'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Mode Switcher */}
          {mode !== 'forgot_password' && (
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="mb-5 grid grid-cols-2 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                onClick={() => {
                  setMode('signin');
                  setMessage(null);
                }}
                className={`flex min-h-[38px] min-w-0 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors sm:text-sm ${
                  mode === 'signin'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <LogIn size={15} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                <span className="truncate">Sign in</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => {
                  setMode('signup');
                  setMessage(null);
                }}
                className={`flex min-h-[38px] min-w-0 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors sm:text-sm ${
                  mode === 'signup'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <UserPlus size={15} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                <span className="truncate">Create account</span>
              </button>
            </div>
          )}

          {/* Auth Form */}
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {mode === 'signup' && (
              <>
                {signupMode === 'paused' && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                    New account registration is currently paused by the administrator.
                  </div>
                )}

                {signupMode === 'invite_only' && (
                  <div>
                    <label
                      htmlFor="inviteCode"
                      className="mb-1.5 block text-xs font-medium text-zinc-300"
                    >
                      Invite code
                    </label>
                    <input
                      id="inviteCode"
                      type="text"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value)}
                      placeholder="Enter invite code"
                      required
                      className="input min-h-[42px]"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="fullName"
                    className="mb-1.5 flex items-center justify-between text-xs font-medium text-zinc-300"
                  >
                    <span>Full name</span>
                    <span className="text-[11px] text-zinc-500">Optional</span>
                  </label>
                  <div className="relative">
                    <User
                      size={16}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
                    />
                    <input
                      id="fullName"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your name"
                      autoComplete="name"
                      maxLength={80}
                      className="input min-h-[42px] pl-9"
                    />
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                    <Palette size={13} strokeWidth={1.75} className="text-zinc-400" aria-hidden="true" />
                    <span>Default accent preference</span>
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleGenderSelect('male')}
                      aria-pressed={gender === 'male'}
                      className={`flex min-h-[44px] min-w-0 items-center justify-between rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                        gender === 'male'
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-zinc-100'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-zinc-400 hover:border-[var(--border-strong)] hover:text-zinc-200'
                      }`}
                    >
                      <span>Slate Blue</span>
                      <span className="h-2.5 w-2.5 rounded-full bg-blue-500" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleGenderSelect('female')}
                      aria-pressed={gender === 'female'}
                      className={`flex min-h-[44px] min-w-0 items-center justify-between rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                        gender === 'female'
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-zinc-100'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-zinc-400 hover:border-[var(--border-strong)] hover:text-zinc-200'
                      }`}
                    >
                      <span>Rose</span>
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-500" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Email */}
            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-xs font-medium text-zinc-300"
              >
                Email address
              </label>
              <div className="relative">
                <Mail
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
                />
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  autoComplete="email"
                  className="input min-h-[42px] pl-9"
                />
              </div>
            </div>

            {/* Password */}
            {mode !== 'forgot_password' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="password"
                    className="text-xs font-medium text-zinc-300"
                  >
                    Password
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot_password');
                        setMessage(null);
                      }}
                      className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock
                    size={16}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
                  />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signup' ? 'At least 6 characters' : 'Enter your password'}
                    required
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    className="input min-h-[42px] pl-9 pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-[var(--bg-elevated)] hover:text-zinc-100"
                  >
                    {showPassword ? (
                      <EyeOff size={16} strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <Eye size={16} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </button>
                </div>

                {mode === 'signup' && (
                  <div className="mt-2 space-y-1">
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${passwordMeter.toneClass}`}
                        style={{ width: `${passwordMeter.percent}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-zinc-400">{passwordMeter.label}</p>
                  </div>
                )}
              </div>
            )}

            {/* Cloudflare Turnstile Anti-Bot Shield */}
            {mode === 'signup' && turnstileSiteKey && (
              <div className="w-full min-w-0 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2">
                <div ref={turnstileContainerRef} className="w-full min-w-0" />
              </div>
            )}

            {/* Primary CTA */}
            <button
              type="submit"
              disabled={loading || oauthLoading || (mode === 'signup' && signupMode === 'paused')}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <>
                  <div
                    className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                    aria-hidden="true"
                  />
                  <span>
                    {mode === 'signup'
                      ? 'Creating account...'
                      : mode === 'forgot_password'
                      ? 'Sending reset link...'
                      : 'Signing in...'}
                  </span>
                </>
              ) : mode === 'signup' ? (
                <span>Create account</span>
              ) : mode === 'forgot_password' ? (
                <span>Send reset link</span>
              ) : (
                <span>Sign in</span>
              )}
            </button>
          </form>

          {/* Google OAuth */}
          {mode !== 'forgot_password' && (
            <div className="mt-4 space-y-3">
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[var(--border-subtle)]" />
                <span className="mx-3 shrink-0 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  or
                </span>
                <div className="flex-grow border-t border-[var(--border-subtle)]" />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading || oauthLoading}
                className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2 text-sm font-medium text-zinc-100 transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {oauthLoading ? (
                  <div
                    className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-400 border-t-white"
                    aria-hidden="true"
                  />
                ) : (
                  <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
                    <path
                      fill="#EA4335"
                      d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.31-2.04 3.02l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.48 0-.72-.06-1.41-.19-2.08H12z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 22c2.75 0 5.06-.91 6.75-2.46l-3.3-2.56c-.91.61-2.08.97-3.45.97-2.65 0-4.9-1.79-5.7-4.2H2.89v2.64A10 10 0 0 0 12 22z"
                    />
                    <path
                      fill="#4A90E2"
                      d="M6.3 13.75A6.01 6.01 0 0 1 6 12c0-.61.11-1.2.3-1.75V7.61H2.89A10 10 0 0 0 2 12c0 1.61.39 3.13 1.07 4.39l3.23-2.64z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M12 6.05c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 2.99 14.74 2 12 2A10 10 0 0 0 2.89 7.61l3.41 2.64c.8-2.41 3.05-4.2 5.7-4.2z"
                    />
                  </svg>
                )}
                <span>
                  {oauthLoading ? 'Connecting to Google...' : 'Continue with Google'}
                </span>
              </button>
            </div>
          )}

          {/* Back link */}
          {mode === 'forgot_password' && (
            <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setMessage(null);
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[var(--accent-text)] hover:bg-[var(--bg-elevated)] hover:text-zinc-100"
              >
                <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Back to sign in</span>
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="mt-5 flex items-center gap-2 text-xs text-zinc-500">
          <ShieldCheck size={14} strokeWidth={1.75} className="shrink-0 text-zinc-400" aria-hidden="true" />
          <span>Private workspace with user-isolated data.</span>
        </div>
      </div>
    </div>
  );
}
