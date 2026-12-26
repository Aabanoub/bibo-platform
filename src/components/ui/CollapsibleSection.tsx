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
    border: 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
    iconBg: 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--border-subtle)]',
    badge: 'bg-[var(--bg-elevated)] text-zinc-300 border-[var(--border-subtle)]',
  },
  purple: {
    border: 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
    iconBg: 'bg-[var(--bg-elevated)] text-zinc-300 border-[var(--border-subtle)]',
    badge: 'bg-[var(--bg-elevated)] text-zinc-300 border-[var(--border-subtle)]',
  },
  emerald: {
    border: 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
    iconBg: 'bg-[var(--bg-elevated)] text-emerald-400 border-[var(--border-subtle)]',
    badge: 'bg-[var(--bg-elevated)] text-zinc-300 border-[var(--border-subtle)]',
  },
  amber: {
    border: 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
    iconBg: 'bg-[var(--bg-elevated)] text-amber-400 border-[var(--border-subtle)]',
    badge: 'bg-[var(--bg-elevated)] text-amber-300 border-[var(--border-subtle)]',
  },
  rose: {
    border: 'border-rose-500/30 hover:border-rose-500/45',
    iconBg: 'bg-rose-500/10 text-rose-300 border-rose-500/25',
    badge: 'bg-rose-500/10 text-rose-200 border-rose-500/25',
  },
  slate: {
    border: 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
    iconBg: 'bg-[var(--bg-elevated)] text-zinc-300 border-[var(--border-subtle)]',
    badge: 'bg-[var(--bg-elevated)] text-zinc-300 border-[var(--border-subtle)]',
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
      className={`rounded-xl border bg-[var(--bg-surface)] overflow-hidden transition-colors ${styles.border} ${className}`}
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isOpen}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-elevated)]/60 transition-colors select-none"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {icon && (
            <div
              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${styles.iconBg}`}
            >
              {icon}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-zinc-100">{title}</span>
              {badge && (
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${styles.badge}`}
                >
                  {badge}
                </span>
              )}
            </div>
            {summary && (
              <p className="text-xs text-zinc-400 truncate mt-0.5">
                {summary}
              </p>
            )}
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 shrink-0 pl-2">
          <span className="hidden sm:inline">{isOpen ? 'Hide' : 'Show'}</span>
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-md bg-[var(--bg-elevated)] text-zinc-300 transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-zinc-100' : ''
            }`}
          >
            <ChevronDown size={15} strokeWidth={1.75} />
          </span>
        </span>
      </button>

      {isOpen && (
        <div className="border-t border-[var(--border-subtle)] p-4 bg-[var(--bg-canvas)]/40">
          {children}
        </div>
      )}
    </section>
  );
}
