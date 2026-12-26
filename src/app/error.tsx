'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';

interface RouteErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Route-level React Error Boundary rendered by Next.js App Router whenever
 * any page throws an unexpected runtime error, allowing instant recovery
 * without crashing the sidebar or overall application shell.
 */
export default function RouteError({ error, reset }: RouteErrorProps) {
  useEffect(() => {
    console.error('[Evolve Route Error]:', error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border border-rose-500/30 bg-[var(--bg-surface)] p-6 text-center shadow-lg">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/15 text-rose-400">
          <AlertTriangle size={24} />
        </div>
        <h2 className="text-lg font-bold text-white">Something went wrong on this page</h2>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">
          An unexpected rendering error occurred. Your saved data is safe.
        </p>
        {error.digest && (
          <p className="mt-1 text-[10px] font-mono text-slate-500">
            Reference: {error.digest}
          </p>
        )}
        <div className="mt-6 flex items-center justify-center gap-3">
          <button type="button" onClick={reset} className="btn-primary text-xs">
            <RotateCcw size={14} />
            <span>Try Again</span>
          </button>
          <Link href="/" className="btn-secondary text-xs">
            <Home size={14} />
            <span>Dashboard</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
