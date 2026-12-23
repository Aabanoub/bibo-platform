'use client';

import { useEffect } from 'react';

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Root-level fallback Error Boundary catching fatal layout or provider crashes
 * outside individual route error boundaries.
 */
export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    console.error('[Evolve Global Error]:', error);
  }, [error]);

  return (
    <html lang="en" className="dark">
      <body className="flex min-h-screen items-center justify-center bg-[#0f172a] p-6 font-sans text-slate-200">
        <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center shadow-2xl">
          <h2 className="text-xl font-bold text-white">Application Recovery</h2>
          <p className="mt-2 text-sm text-slate-400">
            {error.message || 'A critical error occurred while rendering Evolve.'}
          </p>
          <button
            type="button"
            onClick={reset}
            className="mt-5 inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
          >
            Reload Application
          </button>
        </div>
      </body>
    </html>
  );
}
