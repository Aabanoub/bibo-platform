'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  Compass,
  Search,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  Play,
} from 'lucide-react';
import {
  APP_FEATURES,
  FEATURE_CATEGORIES,
  type AppFeatureCard,
  type FeatureCategory,
} from '@/lib/app-features';
import { useNavigation } from '@/context/NavigationContext';
import WelcomeOnboardingModal from '@/components/WelcomeOnboardingModal';

const ACCENT_CARD_STYLES: Record<
  AppFeatureCard['accent'],
  { border: string; badge: string; topBar: string; cta: string }
> = {
  blue: {
    border: 'border-blue-500/25 hover:border-blue-400/50',
    badge: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    topBar: 'from-blue-500 to-indigo-500',
    cta: 'bg-blue-600/20 hover:bg-blue-600/35 text-blue-200 border-blue-500/35',
  },
  purple: {
    border: 'border-purple-500/25 hover:border-purple-400/50',
    badge: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    topBar: 'from-purple-500 to-pink-500',
    cta: 'bg-purple-600/20 hover:bg-purple-600/35 text-purple-200 border-purple-500/35',
  },
  emerald: {
    border: 'border-emerald-500/25 hover:border-emerald-400/50',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    topBar: 'from-emerald-500 to-teal-400',
    cta: 'bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-200 border-emerald-500/35',
  },
  amber: {
    border: 'border-amber-500/25 hover:border-amber-400/50',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    topBar: 'from-amber-500 to-orange-500',
    cta: 'bg-amber-600/20 hover:bg-amber-600/35 text-amber-200 border-amber-500/35',
  },
  cyan: {
    border: 'border-cyan-500/25 hover:border-cyan-400/50',
    badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    topBar: 'from-cyan-500 to-blue-500',
    cta: 'bg-cyan-600/20 hover:bg-cyan-600/35 text-cyan-200 border-cyan-500/35',
  },
  rose: {
    border: 'border-rose-500/25 hover:border-rose-400/50',
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    topBar: 'from-rose-500 to-pink-500',
    cta: 'bg-rose-600/20 hover:bg-rose-600/35 text-rose-200 border-rose-500/35',
  },
};

/**
 * Interactive Feature Map & App Guide showing every core capability,
 * AI module, Telegram command workflow, and built-in studio tool in Evolve.
 */
export default function FeatureGuideClient() {
  const { currentUser } = useNavigation();
  const [category, setCategory] = useState<FeatureCategory>('all');
  const [search, setSearch] = useState('');
  const [tourOpen, setTourOpen] = useState(false);

  const visibleFeatures = useMemo(() => {
    const q = search.trim().toLowerCase();
    return APP_FEATURES.filter((f) => {
      if (category !== 'all' && f.category !== category) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.tagline.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.highlights.some((h) => h.toLowerCase().includes(q))
      );
    });
  }, [category, search]);

  return (
    <div className="w-full max-w-6xl mx-auto pb-4 text-slate-100 space-y-6">
      {/* Hero Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600/25 via-indigo-600/25 to-cyan-500/25 border border-blue-500/35 text-cyan-300 shadow-lg">
            <Compass size={22} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Explore Evolve
              </h1>
              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 font-semibold">
                {APP_FEATURES.length} Features
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Interactive guide to every study, finance, AI, and Telegram tool in your workspace
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setTourOpen(true)}
          className="self-start sm:self-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-xs sm:text-sm font-bold text-white shadow-lg shadow-blue-600/25 hover:brightness-110 transition active:scale-95"
        >
          <Play size={14} fill="currentColor" />
          <span>Launch Interactive Tour</span>
        </button>
      </header>

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
          {FEATURE_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                category === cat.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search
            size={15}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tools, Telegram, AI..."
            className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Bento Feature Directory */}
      {visibleFeatures.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center space-y-2">
          <Sparkles className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-300">No features match &quot;{search}&quot;</p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setCategory('all');
            }}
            className="text-xs font-semibold text-blue-400 hover:underline"
          >
            Show all features
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleFeatures.map((feat) => {
            const styles = ACCENT_CARD_STYLES[feat.accent];
            return (
              <article
                key={feat.id}
                className={`rounded-2xl border bg-slate-900/85 overflow-hidden flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 ${styles.border}`}
              >
                <div>
                  <div className={`h-1 w-full bg-gradient-to-r ${styles.topBar} opacity-85`} />
                  <div className="p-4 sm:p-5 space-y-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${styles.badge}`}
                        >
                          {feat.category === 'core'
                            ? 'Daily Core'
                            : feat.category === 'ai'
                            ? 'AI Power'
                            : feat.category === 'telegram'
                            ? 'Telegram'
                            : 'Studio'}
                        </span>
                      </div>
                      <h2 className="text-base font-bold text-white pt-1">{feat.title}</h2>
                      <p className="text-xs font-medium text-slate-400">{feat.tagline}</p>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">{feat.description}</p>

                    <ul className="space-y-1.5 pt-1">
                      {feat.highlights.map((h) => (
                        <li
                          key={h}
                          className="flex items-start gap-2 text-[11px] text-slate-400 leading-snug"
                        >
                          <CheckCircle2
                            size={13}
                            className="text-emerald-400 shrink-0 mt-0.5"
                          />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="px-4 pb-4 sm:px-5 sm:pb-5 pt-1">
                  <Link
                    href={feat.href}
                    className={`w-full inline-flex items-center justify-between px-3.5 py-2 rounded-xl border text-xs font-bold transition ${styles.cta}`}
                  >
                    <span>{feat.ctaLabel}</span>
                    <ArrowRight size={14} />
                  </Link>
                </div>
              </article>
            );
          })}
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
