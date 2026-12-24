import Link from 'next/link';
import EvolveLogoMark from '@/components/EvolveLogoMark';
import { ShieldCheck, ArrowLeft, Lock, Database, Bot } from 'lucide-react';

export const metadata = {
  title: 'Privacy Policy — Evolve Personal AI Platform',
  description: 'How Evolve handles, protects, and isolates user data.',
};

/**
 * Public Privacy Policy route required for Google OAuth external publishing
 * and user transparency.
 */
export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-[100dvh] w-full bg-[#070b14] px-4 py-10 text-slate-200 sm:px-6">
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <EvolveLogoMark size={32} />
            <span className="text-lg font-black tracking-tight text-white">Evolve</span>
          </div>
          <Link
            href="/login"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-bold text-cyan-300 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Back to Sign In</span>
          </Link>
        </div>

        <article className="rounded-3xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl sm:p-8 space-y-6">
          <header className="space-y-2 border-b border-slate-800 pb-5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-300">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>Privacy Policy</span>
            </div>
            <h1 className="text-2xl font-black text-white sm:text-3xl">
              Your workspace belongs only to you
            </h1>
            <p className="text-xs text-slate-400">
              Effective date: December 24, 2026
            </p>
          </header>

          <section className="space-y-2 text-sm leading-relaxed text-slate-300">
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <Database size={16} className="text-cyan-400" aria-hidden="true" />
              <span>1. Information We Collect</span>
            </h2>
            <p>
              When you create an account or sign in (via email/password or Google OAuth),
              Evolve stores only your account identifier, email address, display name,
              theme preference, and the personal productivity data you actively enter—such
              as tasks, notes, study focus sessions, habits, goals, and expense logs.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-slate-300">
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <Lock size={16} className="text-emerald-400" aria-hidden="true" />
              <span>2. Data Isolation &amp; Security</span>
            </h2>
            <p>
              All user records are strictly isolated per authenticated user ID using
              row-level access policies. Evolve never sells your data, serves third-party
              advertisements, or shares your personal content with other users.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-slate-300">
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <Bot size={16} className="text-purple-400" aria-hidden="true" />
              <span>3. AI &amp; Optional Integrations</span>
            </h2>
            <p>
              When you invoke AI chat, planning, voice transcription, or Telegram alerts,
              only the prompt or item needed to fulfill your explicit action is processed
              for that request. You can reset or wipe your stored workspace data at any
              time from Settings.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-slate-300">
            <h2 className="text-base font-bold text-white">4. Contact &amp; Deletion</h2>
            <p>
              You can clear your workspace data directly inside the app under{' '}
              <strong className="text-white">Settings</strong> or request full account
              removal by contacting the app support address shown on the consent screen.
            </p>
          </section>
        </article>
      </div>
    </div>
  );
}
