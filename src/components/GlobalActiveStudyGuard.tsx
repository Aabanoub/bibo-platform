'use client';

import { useEffect, useState, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase';
import { loadActiveTimerFromDb } from '@/lib/active-timer-sync';
import { useNavigation } from '@/context/NavigationContext';
import { Lock, Loader2 } from 'lucide-react';

/**
 * GlobalActiveStudyGuard
 * Enforces website freeze lockdown across all pages:
 * 1. If an active study timer is running in Supabase and the user opens or visits
 *    any other route (e.g. /notes, /finance, /habits, /), this guard immediately
 *    freezes the screen and redirects them straight to /tasks.
 * 2. Intercepts all clicks on navigation links, sidebar, and bottom bar while
 *    lockdown is active, permitting only timer controls (pause, complete).
 */
export default function GlobalActiveStudyGuard() {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = useRef(createClient()).current;
  const { isStudyLockdownActive, currentUser } = useNavigation();
  const [activeStudyTitle, setActiveStudyTitle] = useState<string | null>(null);
  const [isLockedOnOtherRoute, setIsLockedOnOtherRoute] = useState(false);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  // Intercept any click across the website during active lockdown
  useEffect(() => {
    if (!isStudyLockdownActive) return;

    /**
     * Capture-phase click interceptor that blocks navigation and non-timer buttons
     * while study lockdown is active, allowing only elements marked as timer controls.
     */
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      // Allow clicks on study timer controls (pause, complete, resume, dialogs)
      if (target.closest('[data-timer-control="true"]')) {
        return;
      }

      // Block all links, navigation items, and external buttons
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
      return;
    }

    let isMounted = true;
    let realtimeChannel: any = null;

    /**
     * Checks Supabase once per signed-in user for a running study timer and
     * subscribes to realtime timer updates without tearing down on route changes.
     */
    async function initGuardForUser(uid: string) {
      try {
        const adjusted = await loadActiveTimerFromDb(supabase, uid);
        if (isMounted) {
          setActiveStudyTitle(
            adjusted && adjusted.isRunning && !adjusted.isFinished
              ? adjusted.title || 'Study Session'
              : null
          );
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
              } else if (payload.new && (payload.new as any).is_running) {
                const row = payload.new as any;
                setActiveStudyTitle(row.title || 'Study Session');
              } else {
                setActiveStudyTitle(null);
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

  // Effect 2: Pure in-memory route guard (zero DB queries on navigation)
  useEffect(() => {
    if (activeStudyTitle !== null && pathname !== '/tasks') {
      setIsLockedOnOtherRoute(true);
      router.replace('/tasks');
    } else {
      setIsLockedOnOtherRoute(false);
    }
  }, [activeStudyTitle, pathname, router]);

  // Guard: only block non-task routes when an active remote study timer is locked
  if (!isLockedOnOtherRoute || pathname === '/tasks') {
    return null;
  }

  return (
    <div
      data-timer-control="true"
      className="fixed inset-0 top-0 left-0 w-screen h-screen z-[999999] bg-[#070b14] flex flex-col items-center justify-center p-6 text-center select-none animate-in fade-in"
    >
      <div className="relative mb-6">
        <div className="w-20 h-20 rounded-3xl bg-blue-500/20 border border-blue-500/40 flex items-center justify-center text-blue-400 shadow-2xl shadow-blue-500/20 animate-pulse">
          <Lock className="w-10 h-10" />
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
