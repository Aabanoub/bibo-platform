'use client';

import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase';
import { loadActiveTimerFromDb } from '@/lib/active-timer-sync';
import { useNavigation } from '@/context/NavigationContext';
import { Lock, Loader2, Coffee } from 'lucide-react';

/**
 * GlobalActiveStudyGuard
 * Enforces website freeze lockdown strictly for active STUDY sessions:
 * 1. During active study timers, visiting any route other than `/tasks` redirects
 *    immediately and blocks non-timer clicks.
 * 2. During BREAK timers (`sessionType === 'break'`), the user is completely free
 *    to move around inside Evolve or leave the app, with a subtle floating corner
 *    countdown chip when browsing other tabs.
 */
export default function GlobalActiveStudyGuard() {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = useRef(createClient()).current;
  const { isStudyLockdownActive, currentUser } = useNavigation();
  const [activeStudyTitle, setActiveStudyTitle] = useState<string | null>(null);
  const [activeBreakEndsAtMs, setActiveBreakEndsAtMs] = useState<number | null>(null);
  const [breakSecondsLeft, setBreakSecondsLeft] = useState<number>(0);
  const [isLockedOnOtherRoute, setIsLockedOnOtherRoute] = useState(false);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  // Intercept any click across the website ONLY during active study lockdown (never during breaks)
  useEffect(() => {
    if (!isStudyLockdownActive) return;

    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (target.closest('[data-timer-control="true"]')) {
        return;
      }

      const link = target.closest('a');
      const nav = target.closest('nav, aside, header');
      const button = target.closest('button');

      if (link || nav || button) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener('click', handleGlobalClick, true);
    return () => {
      window.removeEventListener('click', handleGlobalClick, true);
    };
  }, [isStudyLockdownActive]);

  // Effect 1: Fetch active timer state and maintain one persistent Realtime channel per user
  useEffect(() => {
    const userId = currentUser?.id;
    if (!userId) {
      setActiveStudyTitle(null);
      setActiveBreakEndsAtMs(null);
      return;
    }

    let isMounted = true;
    let realtimeChannel: ReturnType<typeof supabase.channel> | null = null;

    async function initGuardForUser(uid: string) {
      try {
        const adjusted = await loadActiveTimerFromDb(supabase, uid);
        if (isMounted) {
          if (adjusted && adjusted.isRunning && !adjusted.isFinished) {
            if (adjusted.sessionType === 'break') {
              setActiveStudyTitle(null);
              setActiveBreakEndsAtMs(Date.now() + adjusted.secondsLeft * 1000);
            } else {
              setActiveBreakEndsAtMs(null);
              setActiveStudyTitle(adjusted.title || 'Study Session');
            }
          } else {
            setActiveStudyTitle(null);
            setActiveBreakEndsAtMs(null);
          }
        }

        if (!isMounted) return;
        realtimeChannel = supabase
          .channel(`global-study-guard-${uid}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'active_study_timers',
              filter: `user_id=eq.${uid}`,
            },
            (payload) => {
              if (!isMounted) return;
              if (payload.eventType === 'DELETE') {
                setActiveStudyTitle(null);
                setActiveBreakEndsAtMs(null);
              } else if (payload.new && (payload.new as { is_running?: boolean }).is_running) {
                const row = payload.new as {
                  session_type?: string;
                  title?: string;
                  seconds_left?: number;
                };
                if (row.session_type === 'break') {
                  // Breaks keep navigation unlocked across the entire app
                  setActiveStudyTitle(null);
                  const sec = Math.max(0, Number(row.seconds_left) || 0);
                  setActiveBreakEndsAtMs(Date.now() + sec * 1000);
                } else {
                  setActiveBreakEndsAtMs(null);
                  setActiveStudyTitle(row.title || 'Study Session');
                }
              } else {
                setActiveStudyTitle(null);
                setActiveBreakEndsAtMs(null);
              }
            }
          )
          .subscribe();
      } catch (err) {
        console.warn('GlobalActiveStudyGuard check error:', err);
      }
    }

    initGuardForUser(userId);

    return () => {
      isMounted = false;
      if (realtimeChannel) {
        supabase.removeChannel(realtimeChannel);
      }
    };
  }, [currentUser?.id, supabase]);

  // Live lightweight countdown tick for floating Break chip when browsing other tabs
  useEffect(() => {
    if (!activeBreakEndsAtMs) {
      setBreakSecondsLeft(0);
      return;
    }
    const update = () => {
      const left = Math.max(0, Math.ceil((activeBreakEndsAtMs - Date.now()) / 1000));
      setBreakSecondsLeft(left);
      if (left <= 0) {
        setActiveBreakEndsAtMs(null);
      }
    };
    update();
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [activeBreakEndsAtMs]);

  // Effect 2: Route guard ONLY for active study sessions (breaks browse freely)
  useEffect(() => {
    if (activeStudyTitle !== null && pathname !== '/tasks') {
      setIsLockedOnOtherRoute(true);
      router.replace('/tasks');
    } else {
      setIsLockedOnOtherRoute(false);
    }
  }, [activeStudyTitle, pathname, router]);

  // Subtle floating Break indicator while freely browsing non-task pages
  if (!isLockedOnOtherRoute && activeBreakEndsAtMs && breakSecondsLeft > 0 && pathname !== '/tasks') {
    const m = Math.floor(breakSecondsLeft / 60);
    const s = breakSecondsLeft % 60;
    return (
      <Link
        href="/tasks"
        className="fixed bottom-20 right-4 lg:bottom-5 lg:right-5 z-40 inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-slate-900/95 backdrop-blur-md px-3.5 py-2 text-xs font-bold text-amber-200 shadow-lg hover:border-amber-400 transition"
      >
        <Coffee className="w-3.5 h-3.5 text-amber-400" />
        <span>Break</span>
        <span className="font-mono tabular-nums text-white">
          {String(m).padStart(2, '0')}:{String(s).padStart(2, '0')}
        </span>
      </Link>
    );
  }

  if (!isLockedOnOtherRoute || pathname === '/tasks') {
    return null;
  }

  return (
    <div
      data-timer-control="true"
      data-fullscreen-lock="true"
      className="fixed inset-0 top-0 left-0 w-screen h-screen z-[999999] bg-[#070b14] flex flex-col items-center justify-center p-6 text-center select-none animate-in fade-in"
    >
      <div className="relative mb-6">
        <div className="w-16 h-16 rounded-2xl bg-[var(--accent-soft)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--accent-text)]">
          <Lock className="w-8 h-8" strokeWidth={1.75} />
        </div>
      </div>
      <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs font-bold uppercase tracking-wider mb-4">
        <span>Deep Study Lockdown Active</span>
      </div>
      <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight mb-2">
        {activeStudyTitle || 'Active Study Session'}
      </h2>
      <p className="text-sm text-slate-400 max-w-md mb-6 leading-relaxed">
        The entire website is frozen so you can concentrate 100% on studying without distractions.
        Taking you to your study session now...
      </p>
      <div className="flex items-center gap-2 text-xs font-semibold text-blue-400 bg-slate-900/80 border border-slate-800 px-4 py-2 rounded-xl">
        <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
        <span>Loading Focus Mode...</span>
      </div>
    </div>
  );
}
