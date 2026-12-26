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
    <div className="min-h-[100dvh] w-full bg-[var(--bg-canvas)] px-4 py-10 text-zinc-200 sm:px-6">
      <div className="mx-auto w-full max-w-[68ch] space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <EvolveLogoMark size={28} />
            <span className="text-base font-semibold tracking-tight text-zinc-100">Evolve</span>
          </div>
          <Link
            href="/login"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-[var(--bg-elevated)] hover:text-white"
          >
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Back to sign in</span>
          </Link>
        </div>

        <article className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 space-y-6">
          <header className="space-y-1.5 border-b border-[var(--border-subtle)] pb-5">
            <p className="text-xs font-medium text-[var(--accent-text)]">Privacy Policy</p>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-3xl">
              Your workspace belongs only to you
            </h1>
            <p className="text-xs text-zinc-400">
              Effective December 24, 2026
            </p>
          </header>

          <section className="space-y-2 text-sm leading-relaxed text-zinc-300">
            <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
              <Database size={16} strokeWidth={1.75} className="text-zinc-400" aria-hidden="true" />
              <span>1. Information We Collect</span>
            </h2>
            <p>
              When you create an account or sign in (via email/password or Google OAuth),
              Evolve stores only your account identifier, email address, display name,
              theme preference, and the personal productivity data you actively enter—such
              as tasks, notes, study focus sessions, habits, goals, and expense logs.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-zinc-300">
            <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
              <Lock size={16} strokeWidth={1.75} className="text-zinc-400" aria-hidden="true" />
              <span>2. Data Isolation &amp; Security</span>
            </h2>
            <p>
              All user records are strictly isolated per authenticated user ID using
              row-level access policies. Evolve never sells your data, serves third-party
              advertisements, or shares your personal content with other users.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-zinc-300">
            <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
              <Bot size={16} strokeWidth={1.75} className="text-zinc-400" aria-hidden="true" />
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
