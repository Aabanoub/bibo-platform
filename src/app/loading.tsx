/**
 * App-wide Suspense loading fallback rendered immediately during client route transitions.
 * Displays animated skeleton cards and rows so pages never flash blank screens.
 */
export default function AppLoading() {
  return (
    <div className="space-y-6 animate-pulse p-1" aria-busy="true" aria-label="Loading page">
      <div className="space-y-2 pt-2">
        <div className="h-7 w-48 rounded-lg bg-slate-800/80" />
        <div className="h-4 w-32 rounded-md bg-slate-800/50" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-28 rounded-2xl border border-slate-800/80 bg-slate-900/60 p-4 space-y-3"
          >
            <div className="h-3.5 w-24 rounded bg-slate-800" />
            <div className="h-6 w-16 rounded bg-slate-800/90" />
            <div className="h-2.5 w-28 rounded bg-slate-800/60" />
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 divide-y divide-slate-800/70">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 flex-1">
              <div className="h-9 w-9 rounded-xl bg-slate-800 shrink-0" />
              <div className="space-y-2 flex-1">
                <div className="h-4 w-44 max-w-full rounded bg-slate-800" />
                <div className="h-3 w-28 rounded bg-slate-800/60" />
              </div>
            </div>
            <div className="h-6 w-16 rounded-lg bg-slate-800/80 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}
