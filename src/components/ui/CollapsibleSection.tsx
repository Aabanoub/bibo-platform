'use client';

import { useState, useEffect, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export type CollapsibleAccent = 'blue' | 'purple' | 'emerald' | 'amber' | 'rose' | 'slate';

const ACCENT_STYLES: Record<
  CollapsibleAccent,
  {
    border: string;
    iconBg: string;
    badge: string;
  }
> = {
  blue: {
    border: 'border-blue-500/25 hover:border-blue-500/40',
    iconBg: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    badge: 'bg-blue-500/15 text-blue-200 border-blue-500/30',
  },
  purple: {
    border: 'border-purple-500/25 hover:border-purple-500/40',
    iconBg: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    badge: 'bg-purple-500/15 text-purple-200 border-purple-500/30',
  },
  emerald: {
    border: 'border-emerald-500/25 hover:border-emerald-500/40',
    iconBg: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    badge: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/30',
  },
  amber: {
    border: 'border-amber-500/30 hover:border-amber-500/45',
    iconBg: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    badge: 'bg-amber-500/15 text-amber-200 border-amber-500/30',
  },
  rose: {
    border: 'border-rose-500/35 hover:border-rose-500/50',
    iconBg: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    badge: 'bg-rose-500/20 text-rose-200 border-rose-500/35',
  },
  slate: {
    border: 'border-slate-800 hover:border-slate-700',
    iconBg: 'bg-slate-800 text-slate-300 border-slate-700',
    badge: 'bg-slate-800 text-slate-300 border-slate-700',
  },
};

export interface CollapsibleSectionProps {
  /** Unique persistence key stored under `evolve_disclosure_<storageKey>` in localStorage. */
  storageKey: string;
  /** Section title rendered on the compact summary strip. */
  title: string;
  /** Single-line live insight shown inline even while collapsed. */
  summary?: string;
  /** Optional status or count pill displayed alongside the title. */
  badge?: string;
  /** Optional leading icon element. */
  icon?: ReactNode;
  /** Visual accent theme matching the parent module. */
  accent?: CollapsibleAccent;
  /** Initial expanded state before localStorage hydration (defaults to `false`). */
  defaultOpen?: boolean;
  /** Optional container margin or styling override. */
  className?: string;
  /** Inner body rendered when expanded. */
  children: ReactNode;
}

/**
 * Progressive-disclosure drawer container that keeps infrequent analytics and
 * secondary tools collapsed by default while surfacing a one-line live insight
 * and persisting each user's expand/collapse preference in `localStorage`.
 */
export default function CollapsibleSection({
  storageKey,
  title,
  summary,
  badge,
  icon,
  accent = 'slate',
  defaultOpen = false,
  className = '',
  children,
}: CollapsibleSectionProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const fullKey = `evolve_disclosure_${storageKey}`;

  useEffect(() => {
    try {
      const saved = localStorage.getItem(fullKey);
      if (saved === '1') setIsOpen(true);
      else if (saved === '0') setIsOpen(false);
    } catch {
      // Ignore storage access restrictions
    }
  }, [fullKey]);

  const handleToggle = () => {
    setIsOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(fullKey, next ? '1' : '0');
      } catch {
        // Ignore storage write failure
      }
      return next;
    });
  };

  const styles = ACCENT_STYLES[accent];

  return (
    <section
      className={`rounded-2xl border bg-slate-900/75 backdrop-blur-sm overflow-hidden transition-colors shadow-sm ${styles.border} ${className}`}
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isOpen}
        className="w-full px-3.5 py-3 sm:px-4 sm:py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-800/40 transition-colors select-none"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {icon && (
            <div
              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${styles.iconBg}`}
            >
              {icon}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs sm:text-sm font-semibold text-white">{title}</span>
              {badge && (
                <span
                  className={`text-[10px] sm:text-[11px] font-semibold px-2 py-0.5 rounded-full border ${styles.badge}`}
                >
                  {badge}
                </span>
              )}
            </div>
            {summary && (
              <p className="text-[11px] sm:text-xs text-slate-400 truncate mt-0.5">
                {summary}
              </p>
            )}
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 shrink-0 pl-2">
          <span className="hidden sm:inline">{isOpen ? 'Hide' : 'Show'}</span>
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800/80 text-slate-300 transition-transform duration-200 ${
              isOpen ? 'rotate-180 text-white' : ''
            }`}
          >
            <ChevronDown size={15} />
          </span>
        </span>
      </button>

      {isOpen && (
        <div className="border-t border-slate-800/80 p-3.5 sm:p-4 bg-slate-950/35">
          {children}
        </div>
      )}
    </section>
  );
}
