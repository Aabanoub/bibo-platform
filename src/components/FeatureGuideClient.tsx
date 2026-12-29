'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  Compass,
  Search,
  ArrowRight,
  Check,
  Play,
} from 'lucide-react';
import {
  APP_FEATURES,
  FEATURE_CATEGORIES,
  type FeatureCategory,
} from '@/lib/app-features';
import { useNavigation } from '@/context/NavigationContext';
import WelcomeOnboardingModal from '@/components/WelcomeOnboardingModal';

/**
 * Interactive Feature Directory showing core workflows, AI capabilities,
 * Telegram integration, and built-in utility studios in Evolve.
 */
export default function FeatureGuideClient() {
  const { currentUser, isFeatureEnabled, isOwner } = useNavigation();
  const [category, setCategory] = useState<FeatureCategory>('all');
  const [search, setSearch] = useState('');
  const [tourOpen, setTourOpen] = useState(false);

  const enabledFeatures = useMemo(
    () =>
      APP_FEATURES.filter(
        (f) => (!f.ownerOnly || isOwner) && (!f.featureKey || isFeatureEnabled(f.featureKey))
      ),
    [isFeatureEnabled, isOwner]
  );

  const visibleFeatures = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enabledFeatures.filter((f) => {
      if (category !== 'all' && f.category !== category) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.tagline.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.highlights.some((h) => h.toLowerCase().includes(q))
      );
    });
  }, [category, search, enabledFeatures]);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-6 text-zinc-100">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 border-b border-[var(--border-subtle)] pb-5 pt-1 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-400">
            <Compass size={14} strokeWidth={1.75} className="text-[var(--accent-text)]" />
            <span>Workspace directory</span>
            <span className="text-zinc-600">/</span>
            <span className="tabular-nums">{enabledFeatures.length} modules</span>
          </div>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-3xl">
            Features &amp; Tools
          </h1>
          <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-zinc-400">
            Overview of every task manager, finance workflow, Telegram tool, and studio built into your workspace.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setTourOpen(true)}
          className="inline-flex shrink-0 items-center gap-2 self-start rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-hover)] sm:self-auto"
        >
          <Play size={14} strokeWidth={1.75} />
          <span>Start walkthrough</span>
        </button>
      </header>

      {/* Filter & Search Bar */}
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
          {FEATURE_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                category === cat.id
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search
            size={15}
            strokeWidth={1.75}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tools, Telegram, AI..."
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder-zinc-500 focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
      </div>

      {/* Directory Grid */}
      {visibleFeatures.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center">
          <p className="text-sm font-medium text-zinc-200">
            No modules match &ldquo;{search}&rdquo;
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            Try clearing your search or switching back to all categories.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setCategory('all');
            }}
            className="mt-3 text-xs font-medium text-[var(--accent-text)] hover:underline"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {visibleFeatures.map((feat) => (
            <article
              key={feat.id}
              className="flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 transition-colors hover:border-[var(--border-strong)]"
            >
              <div className="space-y-3">
                <div>
                  <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    {feat.category === 'core'
                      ? 'Daily core'
                      : feat.category === 'ai'
                      ? 'AI tools'
                      : feat.category === 'telegram'
                      ? 'Telegram'
                      : 'Studio'}
                  </span>
                  <h2 className="mt-1 text-base font-semibold tracking-tight text-zinc-100">
                    {feat.title}
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">{feat.tagline}</p>
                </div>

                <p className="max-w-[65ch] text-xs leading-relaxed text-zinc-300">
                  {feat.description}
                </p>

                <ul className="space-y-1.5 border-t border-[var(--border-subtle)] pt-3">
                  {feat.highlights.map((h) => (
                    <li
                      key={h}
                      className="flex items-start gap-2 text-xs leading-snug text-zinc-400"
                    >
                      <Check
                        size={13}
                        strokeWidth={1.75}
                        className="mt-0.5 shrink-0 text-[var(--accent-text)]"
                      />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                <Link
                  href={feat.href}
                  className="inline-flex w-full items-center justify-between text-xs font-medium text-[var(--accent-text)] hover:text-zinc-100"
                >
                  <span>{feat.ctaLabel}</span>
                  <ArrowRight size={14} strokeWidth={1.75} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}

      <WelcomeOnboardingModal
        isOpen={tourOpen}
        userName={currentUser?.name || 'Friend'}
        onComplete={() => setTourOpen(false)}
      />
    </div>
  );
}
