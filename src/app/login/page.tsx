'use client';

import { useState, useEffect, useMemo, useRef, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import EvolveLogoMark from '@/components/EvolveLogoMark';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  Sparkles,
  UserPlus,
  LogIn,
  CheckCircle2,
  AlertCircle,
  User,
  Send,
  HelpCircle,
  Zap,
  Shuffle,
  ShieldCheck,
  ArrowLeft,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import { validatePlainTextField } from '@/lib/input-validation';
import { sanitizeRedirectPath } from '@/lib/url-safety';

// ---------------------------------------------------------------------------
// Types & Playful Copy
// ---------------------------------------------------------------------------

type AuthMode = 'signin' | 'signup' | 'forgot_password';

interface Quip {
  headline: string;
  subline: string;
  badge: string;
}

const WITTY_QUIPS: readonly Quip[] = [
  {
    headline: 'Your 47 open tabs called. They want a manager.',
    subline: 'Tasks, study sprints, habits, AI co-pilot, and finances—tamed in one bold headquarters.',
    badge: 'CHAOS TAMER v2',
  },
  {
    headline: 'Zero email hoops. Straight into your workspace.',
    subline: 'Create an account in three seconds flat—no waiting on slow confirmation pigeons.',
    badge: 'INSTANT VIP ACCESS',
  },
  {
    headline: 'Turns "I will start Monday" into an actual Tuesday.',
    subline: 'Smart psychology-driven scheduling that adapts when life goes sideways.',
    badge: 'PROCRASTINATION BUSTER',
  },
  {
    headline: 'Brainstorming at 2 AM? We kept the receipts.',
    subline: 'Dump messy thoughts, voice notes, or exam panic—Evolve builds the game plan.',
    badge: 'NIGHT-OWL READY',
  },
];

// ---------------------------------------------------------------------------
// Helper: Playful Password Meter
// ---------------------------------------------------------------------------

/**
 * Computes a lighthearted visual strength label and bar fill for signup passwords.
 */
function getPasswordHumor(password: string): {
  label: string;
  percent: number;
  toneClass: string;
} {
  if (!password) {
    return {
      label: 'Waiting for your secret handshake...',
      percent: 8,
      toneClass: 'bg-slate-600',
    };
  }
  if (password.length < 6) {
    return {
      label: 'Too short — a sleepy goldfish could guess that',
      percent: 28,
      toneClass: 'bg-amber-400',
    };
  }
  if (password.length < 10) {
    return {
      label: 'Solid! The velvet-rope bouncer nods approvingly',
      percent: 68,
      toneClass: 'bg-cyan-400',
    };
  }
  return {
    label: 'Fort Knox just asked for your autograph',
    percent: 100,
    toneClass: 'bg-emerald-400',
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
  const [quipIndex, setQuipIndex] = useState(0);
  const [message, setMessage] = useState<{
    type: 'error' | 'success' | 'info';
    text: string;
    canResend?: boolean;
  } | null>(null);

  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);
  const hasRedirectedRef = useRef(false);

  const activeQuip = WITTY_QUIPS[quipIndex % WITTY_QUIPS.length];
  const passwordMeter = useMemo(() => getPasswordHumor(password), [password]);
  const isFemaleVibe = gender === 'female';

  /**
   * Cycles to the next witty hero slogan so visitors can play with the card.
   */
  const handleShuffleQuip = () => {
    setQuipIndex((prev) => (prev + 1) % WITTY_QUIPS.length);
  };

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

  // Sync saved theme preference, handle verification callbacks, and listen for sessions
  useEffect(() => {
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

    return () => {
      authListener?.subscription?.unsubscribe();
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
            text: `Rescue link dispatched to ${cleanEmail}. Check your inbox (and spam hideout)!`,
          });
        }
        setLoading(false);
        return;
      }

      // 2. Instant Zero-Cost Sign Up Mode (server-verified, zero SMTP rate limit!)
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
            text: 'Password needs at least 6 characters—give the bouncer something to work with!',
          });
          setLoading(false);
          return;
        }

        if (turnstileSiteKey && !turnstileToken) {
          setMessage({
            type: 'error',
            text: 'Please complete the quick human verification check below first!',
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
          }),
        });

        const signupPayload = await signupRes.json().catch(() => ({}));
        if (!signupRes.ok) {
          resetTurnstile();
          setMessage({
            type: 'error',
            text:
              signupPayload?.error ||
              'Could not mint your account right now. Please double-check your details.',
          });
          setLoading(false);
          return;
        }

        if (typeof window !== 'undefined') {
          localStorage.setItem('bibo_user_gender', gender);
        }

        // Immediately sign the newly minted, pre-verified user into their session
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (signInError) {
          setMessage({
            type: 'success',
            text: 'Account created and verified! Tap Sign In to hop straight inside.',
          });
          setMode('signin');
          setLoading(false);
          return;
        }

        setMessage({
          type: 'success',
          text: 'Account minted & verified instantly! Teleporting you inside...',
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
          setMessage({ type: 'success', text: 'Access granted! Opening your dashboard...' });
          if (!hasRedirectedRef.current) {
        hasRedirectedRef.current = true;
        router.push(getSafeRedirect());
      }
          return;
        }

        if (error.message.toLowerCase().includes('email not confirmed')) {
          setMessage({
            type: 'error',
            text: 'This older account still awaits confirmation. Tap resend below or check your inbox.',
            canResend: true,
          });
          setLoading(false);
          return;
        }

        if (error.message.toLowerCase().includes('invalid login credentials')) {
          setMessage({
            type: 'error',
            text: 'Wrong email or password! Plot twist: if you are new here, flip to Create Account.',
          });
          setLoading(false);
          return;
        }

        setMessage({ type: 'error', text: error.message });
      }
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err?.message || 'A tiny cosmic hiccup occurred. Give it another shot!',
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

  const accentGradient = isFemaleVibe
    ? 'from-fuchsia-500 via-pink-500 to-rose-500'
    : 'from-cyan-400 via-blue-500 to-violet-500';

  const cardShadowTone = isFemaleVibe
    ? 'shadow-[0_20px_70px_-15px_rgba(236,72,153,0.35)] border-pink-500/35'
    : 'shadow-[0_20px_70px_-15px_rgba(59,130,246,0.32)] border-cyan-400/25';

  const displayNamePreview = fullName.trim() || 'Superhuman';

  return (
    <div className="relative flex min-h-[100dvh] w-full max-w-full items-center justify-center overflow-x-hidden bg-[#070b14] px-3 py-6 sm:px-6 sm:py-8 lg:px-10">
      {/* Bold Cyber-Studio Ambient Backdrop */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div
          className="absolute inset-0 opacity-[0.14]"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.35) 1px, transparent 0)',
            backgroundSize: '26px 26px',
          }}
        />
        <div
          className={`absolute -top-36 -right-32 h-96 w-96 rounded-full blur-3xl transition-colors duration-700 ${
            isFemaleVibe ? 'bg-pink-500/25' : 'bg-cyan-500/20'
          }`}
        />
        <div
          className={`absolute -bottom-40 -left-32 h-96 w-96 rounded-full blur-3xl transition-colors duration-700 ${
            isFemaleVibe ? 'bg-purple-500/25' : 'bg-blue-600/20'
          }`}
        />
      </div>

      {/* Main Responsive Stage */}
      <div className="relative z-10 grid w-full max-w-5xl grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
        {/* Left Showcase Column (Desktop hero + interactive status) */}
        <section className="hidden min-w-0 lg:col-span-6 lg:flex lg:flex-col lg:gap-6 animate-fade-in">
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-slate-700/80 bg-slate-900/80 px-3.5 py-1.5 text-xs font-bold tracking-wider text-slate-200 shadow-lg">
            <span
              className={`h-2 w-2 rounded-full animate-pulse ${
                isFemaleVibe ? 'bg-pink-400' : 'bg-cyan-400'
              }`}
            />
            <span>{activeQuip.badge}</span>
            <span className="text-slate-500">•</span>
            <button
              type="button"
              onClick={handleShuffleQuip}
              aria-label="Shuffle witty slogan"
              className="inline-flex min-h-[24px] items-center gap-1 rounded-full px-1.5 text-[11px] font-semibold text-cyan-300 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <Shuffle size={12} aria-hidden="true" />
              <span>Next vibe</span>
            </button>
          </div>

          <div className="space-y-4">
            <h2 className="text-4xl font-black leading-[1.1] tracking-tight text-white xl:text-5xl">
              {activeQuip.headline}
            </h2>
            <p className="max-w-lg text-base leading-relaxed text-slate-300/90">
              {activeQuip.subline}
            </p>
          </div>

          {/* Interactive Live Preview Card */}
          <div
            className={`rounded-2xl border bg-slate-900/80 p-5 backdrop-blur-md transition-all duration-500 ${
              isFemaleVibe
                ? 'border-pink-500/30 shadow-[8px_8px_0px_0px_rgba(236,72,153,0.22)]'
                : 'border-cyan-400/25 shadow-[8px_8px_0px_0px_rgba(34,211,238,0.18)]'
            }`}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-800 text-sm">
                  {mode === 'signup' ? '🚀' : mode === 'forgot_password' ? '🛟' : '⚡'}
                </span>
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                    Live Vibe Check
                  </p>
                  <p className="text-sm font-bold text-white">
                    {mode === 'signup'
                      ? `Preparing desk for ${displayNamePreview}`
                      : mode === 'forgot_password'
                      ? 'Password rescue unit on standby'
                      : 'Dashboard engines warmed up'}
                  </p>
                </div>
              </div>
              <span
                className={`rounded-lg px-2.5 py-1 text-[11px] font-black tracking-wide text-slate-950 bg-gradient-to-r ${accentGradient}`}
              >
                $0 FOREVER
              </span>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-2.5 py-2.5">
                <div className="text-base font-black text-white">0 sec</div>
                <div className="text-[11px] text-slate-400">Email Wait</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-2.5 py-2.5">
                <div className="text-base font-black text-white">AI Ready</div>
                <div className="text-[11px] text-slate-400">Study &amp; Tasks</div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-2.5 py-2.5">
                <div className="text-base font-black text-white">Locked</div>
                <div className="text-[11px] text-slate-400">Your Data Only</div>
              </div>
            </div>
          </div>
        </section>

        {/* Right Auth Column (Works solo & full-width on Mobile, balanced card on Desktop) */}
        <section className="mx-auto w-full min-w-0 max-w-md lg:col-span-6 animate-fade-in">
          {/* Mobile Playful Vibe Bar */}
          <div className="mb-4 flex w-full min-w-0 items-center justify-between gap-2 rounded-full border border-slate-800 bg-slate-900/85 px-3 py-1.5 lg:hidden">
            <span className="min-w-0 flex-1 truncate text-[11px] font-bold tracking-wide text-slate-200">
              {activeQuip.badge} • {activeQuip.headline}
            </span>
            <button
              type="button"
              onClick={handleShuffleQuip}
              aria-label="Shuffle witty slogan"
              className="flex min-h-[28px] min-w-[28px] shrink-0 items-center justify-center rounded-full bg-slate-800 text-cyan-300 hover:text-white"
            >
              <Shuffle size={13} aria-hidden="true" />
            </button>
          </div>

          {/* Main Card */}
          <div
            className={`relative overflow-hidden rounded-3xl border bg-slate-900/90 p-5 backdrop-blur-xl transition-all duration-500 sm:p-7 ${cardShadowTone}`}
          >
            {/* Top Neon Strip */}
            <div
              className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r ${accentGradient}`}
              aria-hidden="true"
            />

            {/* Logo & Header */}
            <div className="mb-5 pt-1 text-center">
              <EvolveLogoMark size={64} className="mx-auto mb-3 animate-evolve-float" />
              <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/70 bg-slate-800/80 px-3 py-0.5 text-[11px] font-bold uppercase tracking-widest text-slate-300">
                <Sparkles size={11} className="text-amber-300" aria-hidden="true" />
                <span>Personal Life OS</span>
              </div>
              <h1 className="mt-2.5 text-2xl font-black tracking-tight text-white sm:text-3xl">
                {mode === 'signup' ? (
                  <>
                    Join{' '}
                    <span className={`bg-gradient-to-r bg-clip-text text-transparent ${accentGradient}`}>
                      Evolve
                    </span>{' '}
                    in 3s
                  </>
                ) : mode === 'forgot_password' ? (
                  'Password Rescue'
                ) : (
                  <>
                    Welcome back to{' '}
                    <span className={`bg-gradient-to-r bg-clip-text text-transparent ${accentGradient}`}>
                      Evolve
                    </span>
                  </>
                )}
              </h1>
              <p className="mt-1 text-xs text-slate-400 sm:text-sm">
                {mode === 'signup'
                  ? 'Zero email waiting rooms—create & launch right now'
                  : mode === 'forgot_password'
                  ? 'Drop your email and we will send a rescue link'
                  : 'Clock in, crush your goals, look weirdly organized'}
              </p>
            </div>

            {/* Status Banner */}
            {message && (
              <div
                role="status"
                className={`mb-5 animate-slide-in rounded-2xl p-3.5 text-xs sm:text-sm ${
                  message.type === 'error'
                    ? 'border border-red-500/40 bg-red-500/15 text-red-200'
                    : message.type === 'info'
                    ? 'border border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                    : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {message.type === 'error' ? (
                    <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-400" aria-hidden="true" />
                  ) : message.type === 'info' ? (
                    <HelpCircle size={18} className="mt-0.5 shrink-0 text-cyan-400" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-400" aria-hidden="true" />
                  )}
                  <div className="flex-1 leading-relaxed">{message.text}</div>
                </div>

                {message.canResend && (
                  <div className="mt-2.5 flex justify-end border-t border-slate-700/60 pt-2.5">
                    <button
                      type="button"
                      onClick={handleResendConfirmation}
                      disabled={resending}
                      className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-cyan-300 hover:bg-slate-800 hover:text-white disabled:opacity-50"
                    >
                      <Send size={13} aria-hidden="true" />
                      {resending ? 'Sending...' : 'Resend confirmation email'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Tactile Mode Switcher */}
            {mode !== 'forgot_password' && (
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="mb-5 grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-800 bg-slate-950/90 p-1.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  onClick={() => {
                    setMode('signin');
                    setMessage(null);
                  }}
                  className={`flex min-h-[44px] min-w-0 items-center justify-center gap-1 rounded-xl px-2 text-xs font-bold transition-all sm:gap-1.5 sm:text-sm ${
                    mode === 'signin'
                      ? `bg-gradient-to-r ${accentGradient} text-white shadow-lg`
                      : 'text-slate-400 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <LogIn size={15} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">Sign In</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => {
                    setMode('signup');
                    setMessage(null);
                  }}
                  className={`flex min-h-[44px] min-w-0 items-center justify-center gap-1 rounded-xl px-2 text-xs font-bold transition-all sm:gap-1.5 sm:text-sm ${
                    mode === 'signup'
                      ? `bg-gradient-to-r ${accentGradient} text-white shadow-lg`
                      : 'text-slate-400 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <UserPlus size={15} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">Create Account</span>
                </button>
              </div>
            )}

            {/* Auth Form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <>
                  {/* Name */}
                  <div>
                    <label
                      htmlFor="fullName"
                      className="mb-1.5 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-300"
                    >
                      <span>What should we call you?</span>
                      <span className="text-[10px] font-medium normal-case text-slate-500">
                        Optional
                      </span>
                    </label>
                    <div className="relative">
                      <User
                        size={16}
                        aria-hidden="true"
                        className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500"
                      />
                      <input
                        id="fullName"
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Captain Focus"
                        autoComplete="name"
                        maxLength={80}
                        className="input min-h-[44px] pl-10"
                      />
                    </div>
                  </div>

                  {/* Vibe / Aesthetic Selector */}
                  <div>
                    <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-300">
                      Pick your workspace drip
                    </span>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleGenderSelect('female')}
                        aria-pressed={gender === 'female'}
                        className={`flex min-h-[54px] min-w-0 items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-all active:scale-95 ${
                          gender === 'female'
                            ? 'border-pink-400 bg-pink-500/20 text-pink-100 shadow-lg shadow-pink-500/20 ring-2 ring-pink-400/40'
                            : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-pink-500/40 hover:text-pink-200'
                        }`}
                      >
                        <span className="text-xl" aria-hidden="true">🌸</span>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-white">Rose Bloom</div>
                          <div className="truncate text-[10px] text-pink-300/80">Female vibe</div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleGenderSelect('male')}
                        aria-pressed={gender === 'male'}
                        className={`flex min-h-[54px] min-w-0 items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-all active:scale-95 ${
                          gender === 'male'
                            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100 shadow-lg shadow-cyan-500/20 ring-2 ring-cyan-400/40'
                            : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-cyan-500/40 hover:text-cyan-200'
                        }`}
                      >
                        <span className="text-xl" aria-hidden="true">⚡</span>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-white">Cyber Slate</div>
                          <div className="truncate text-[10px] text-cyan-300/80">Male vibe</div>
                        </div>
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* Email */}
              <div>
                <label
                  htmlFor="email"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-300"
                >
                  Email address
                </label>
                <div className="relative">
                  <Mail
                    size={16}
                    aria-hidden="true"
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500"
                  />
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="legend@example.com"
                    required
                    autoComplete="email"
                    className="input min-h-[44px] pl-10"
                  />
                </div>
              </div>

              {/* Password */}
              {mode !== 'forgot_password' && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="password"
                      className="text-xs font-bold uppercase tracking-wider text-slate-300"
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
                        className="inline-flex min-h-[32px] items-center rounded-lg px-2 py-1 text-xs font-semibold text-cyan-300 hover:bg-slate-800 hover:text-white"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock
                      size={16}
                      aria-hidden="true"
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500"
                    />
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your secret handshake'}
                      required
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      className="input min-h-[44px] pl-10 pr-12"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      title={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
                    >
                      {showPassword ? (
                        <EyeOff size={16} aria-hidden="true" />
                      ) : (
                        <Eye size={16} aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  {/* Playful Password Humor Meter (Signup only) */}
                  {mode === 'signup' && (
                    <div className="mt-2 space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${passwordMeter.toneClass}`}
                          style={{ width: `${passwordMeter.percent}%` }}
                        />
                      </div>
                      <p className="text-[11px] font-medium text-slate-400">
                        {passwordMeter.label}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Cloudflare Turnstile Anti-Bot Shield (Create Account) */}
              {mode === 'signup' && turnstileSiteKey && (
                <div className="w-full min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/60 p-2.5">
                  <div ref={turnstileContainerRef} className="w-full min-w-0" />
                </div>
              )}

              {/* Primary CTA */}
              <button
                type="submit"
                disabled={loading || oauthLoading}
                className={`group relative flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r px-5 py-3 text-sm font-black tracking-wide text-white shadow-xl transition-all hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${accentGradient}`}
              >
                {loading ? (
                  <>
                    <div
                      className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white"
                      aria-hidden="true"
                    />
                    <span>
                      {mode === 'signup'
                        ? 'Minting your account...'
                        : mode === 'forgot_password'
                        ? 'Dispatching rescue link...'
                        : 'Unlocking vault...'}
                    </span>
                  </>
                ) : mode === 'signup' ? (
                  <>
                    <Zap size={17} aria-hidden="true" />
                    <span>Launch My Free Account</span>
                  </>
                ) : mode === 'forgot_password' ? (
                  <>
                    <Send size={17} aria-hidden="true" />
                    <span>Send Rescue Link</span>
                  </>
                ) : (
                  <>
                    <LogIn size={17} aria-hidden="true" />
                    <span>Beam Me In</span>
                  </>
                )}
              </button>
            </form>

            {/* Instant Google OAuth Section */}
            {mode !== 'forgot_password' && (
              <div className="mt-4 space-y-3">
                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-800" />
                  <span className="mx-3 shrink-0 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    or quick access
                  </span>
                  <div className="flex-grow border-t border-slate-800" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={loading || oauthLoading}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-2xl border border-slate-700/80 bg-slate-950/80 px-4 py-2.5 text-sm font-bold text-slate-100 transition-all hover:border-slate-500 hover:bg-slate-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {oauthLoading ? (
                    <div
                      className="h-4 w-4 animate-spin rounded-full border-2 border-slate-400 border-t-white"
                      aria-hidden="true"
                    />
                  ) : (
                    <svg
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0"
                      viewBox="0 0 24 24"
                    >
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

            {/* Forgot password back link */}
            {mode === 'forgot_password' && (
              <div className="mt-5 border-t border-slate-800 pt-4 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setMessage(null);
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-cyan-300 hover:bg-slate-800 hover:text-white"
                >
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>Back to Sign In</span>
                </button>
              </div>
            )}
          </div>

          {/* Clean User-Friendly Footer */}
          <div className="mt-5 space-y-1 text-center">
            <p className="flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-400">
              <ShieldCheck size={14} className="text-emerald-400" aria-hidden="true" />
              <span>Private &amp; User-Isolated • End-to-End Protected</span>
            </p>
            <p className="text-[11px] text-slate-500">
              Built for deep focus, habits, study &amp; money clarity — zero subscription BS.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
