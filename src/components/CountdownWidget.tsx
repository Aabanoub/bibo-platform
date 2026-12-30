'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Clock,
  Plus,
  Edit2,
  Bell,
  Sparkles,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  X,
  List,
  AlertCircle,
  Flame,
  Cloud,
  CloudOff,
  RefreshCw,
} from 'lucide-react';
import CountdownModal, { REMINDER_OPTIONS } from '@/components/CountdownModal';
import CountdownTransitionModal from '@/components/CountdownTransitionModal';
import UiIcon from '@/components/UiIcon';
import {
  sendTelegramNotification,
  scheduleBackgroundNotification,
} from '@/lib/notifications';
import { createClient } from '@/lib/supabase';
import { useTheme } from '@/context/ThemeContext';
import {
  cleanupFinishedExamSubjectAssets,
} from '@/lib/exam-cleanup';
import {
  computeWakingHoursRemaining,
  formatCountdownClockTime,
  getCountdownUrgencyGuidance,
  getSameDayCountdowns,
  matchCountdownFolderWorkload,
  pickNextActiveCountdownId,
  splitExpiredAndUpcomingCountdowns,
  type PendingCountdownTransition,
} from '@/lib/countdown-utils';
import type { CountdownEvent, ReminderIntervalId, Task, TaskFolder } from '@/types';

/**
 * Builds the user-scoped localStorage key for cached countdown events.
 */
const getStorageKey = (userId?: string | null) =>
  userId ? `bibo_countdown_events_${userId}` : 'bibo_countdown_events_guest';

/**
 * Builds the user-scoped localStorage key storing the currently selected countdown ID.
 */
const getActiveIdKey = (userId?: string | null) =>
  userId ? `bibo_active_countdown_id_${userId}` : 'bibo_active_countdown_id_guest';

const getSeenTransitionKey = (userId?: string | null) =>
  userId ? `bibo_countdown_seen_handoff_${userId}` : 'bibo_countdown_seen_handoff_guest';

const getCountedKey = (userId?: string | null) =>
  userId ? `bibo_countdown_counted_${userId}` : 'bibo_countdown_counted_guest';

const getPendingHandoffKey = (userId?: string | null) =>
  userId ? `bibo_countdown_pending_handoff_${userId}` : 'bibo_countdown_pending_handoff_guest';

const getClearedCountKey = (userId?: string | null) =>
  userId ? `bibo_countdown_cleared_${userId}` : 'bibo_countdown_cleared_guest';

function readStoredIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeStoredIdSet(key: string, set: Set<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-100)));
  } catch {}
}

const COLOR_CLASSES: Record<
  CountdownEvent['color'],
  { border: string; bg: string; text: string; gradient: string; glow: string; bar: string }
> = {
  blue: {
    border: 'border-blue-500/30',
    bg: 'bg-blue-950/20',
    text: 'text-blue-400',
    gradient: 'from-blue-600 to-cyan-500',
    glow: 'shadow-blue-500/15',
    bar: 'from-blue-500 via-cyan-400 to-blue-400',
  },
  purple: {
    border: 'border-purple-500/30',
    bg: 'bg-purple-950/20',
    text: 'text-purple-400',
    gradient: 'from-purple-600 to-indigo-500',
    glow: 'shadow-purple-500/15',
    bar: 'from-purple-500 via-indigo-400 to-purple-400',
  },
  pink: {
    border: 'border-pink-500/30',
    bg: 'bg-pink-950/20',
    text: 'text-pink-400',
    gradient: 'from-pink-600 to-rose-500',
    glow: 'shadow-pink-500/15',
    bar: 'from-pink-500 via-rose-400 to-pink-400',
  },
  emerald: {
    border: 'border-emerald-500/30',
    bg: 'bg-emerald-950/20',
    text: 'text-emerald-400',
    gradient: 'from-emerald-600 to-teal-500',
    glow: 'shadow-emerald-500/15',
    bar: 'from-emerald-500 via-teal-400 to-emerald-400',
  },
  amber: {
    border: 'border-amber-500/30',
    bg: 'bg-amber-950/20',
    text: 'text-amber-400',
    gradient: 'from-amber-600 to-yellow-500',
    glow: 'shadow-amber-500/15',
    bar: 'from-amber-500 via-yellow-400 to-amber-400',
  },
  rose: {
    border: 'border-rose-500/30',
    bg: 'bg-rose-950/20',
    text: 'text-rose-400',
    gradient: 'from-rose-600 to-red-500',
    glow: 'shadow-rose-500/15',
    bar: 'from-rose-500 via-red-400 to-rose-400',
  },
  cyan: {
    border: 'border-cyan-500/30',
    bg: 'bg-cyan-950/20',
    text: 'text-cyan-400',
    gradient: 'from-cyan-600 to-blue-500',
    glow: 'shadow-cyan-500/15',
    bar: 'from-cyan-500 via-blue-400 to-cyan-400',
  },
};

interface TimeRemaining {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isPassed: boolean;
  progress: number; // 0 to 100
}

/**
 * Dashboard hero widget that renders a live ticking countdown timer to a pinned
 * milestone, synchronizes countdown events with Supabase, and dispatches local
 * and background push reminders as intervals become due.
 */
export default function CountdownWidget() {
  const supabase = createClient();
  const router = useRouter();
  const { isGirly } = useTheme();

  const [events, setEvents] = useState<CountdownEvent[]>([]);
  const [activeEventId, setActiveEventId] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CountdownEvent | null>(null);
  const [showEventList, setShowEventList] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [pendingTransition, setPendingTransition] = useState<PendingCountdownTransition | null>(null);
  const [clearedCount, setClearedCount] = useState<number>(0);
  const [folders, setFolders] = useState<Pick<TaskFolder, 'id' | 'name' | 'is_archived'>[]>([]);
  const [pendingTasks, setPendingTasks] = useState<Pick<Task, 'folder_id' | 'status' | 'estimated_duration'>[]>([]);
  const deletingIdsRef = useRef<Set<string>>(new Set());

  // Live countdown state for active event
  const [time, setTime] = useState<TimeRemaining>({
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    isPassed: false,
    progress: 0,
  });

  const purgeExpiredEvents = useCallback(
    async (expiredList: CountdownEvent[], userId?: string | null) => {
      if (expiredList.length === 0) return;

      const toRemove = expiredList.filter((ev) => !deletingIdsRef.current.has(ev.id));
      if (toRemove.length === 0) return;

      for (const ev of toRemove) {
        deletingIdsRef.current.add(ev.id);
      }

      const now = Date.now();
      if (userId) {
        // Deliver final "at time of event" alert only if reached within the last 5 minutes
        for (const ev of toRemove) {
          const targetMs = new Date(ev.target_date).getTime();
          const alreadyTriggered = new Set(ev.triggered_reminders || []);
          const wantsAtTime = (ev.reminder_intervals || []).includes('at_time');
          if (
            wantsAtTime &&
            !alreadyTriggered.has('at_time') &&
            now - targetMs <= 5 * 60 * 1000
          ) {
            sendTelegramNotification({
              userId,
              title: `${ev.emoji} ${ev.title}`,
              message: `Reminder: "${ev.title}" is happening NOW! Target: ${new Date(
                ev.target_date
              ).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`,
              category: 'countdown',
              actionUrl: '/',
            }).catch(() => {});
          }
        }

        try {
          const idsToDelete = toRemove.map((ev) => ev.id);
          await Promise.all([
            supabase
              .from('countdown_events')
              .delete()
              .in('id', idsToDelete)
              .eq('user_id', userId),
            cleanupFinishedExamSubjectAssets(supabase, userId, toRemove),
          ]);
        } catch (err) {
          console.warn('[CountdownWidget] Failed to remove expired countdowns:', err);
        }
      }
    },
    [supabase]
  );

  const hydratePendingHandoffState = useCallback((userId?: string | null) => {
    try {
      const savedCleared = Number(localStorage.getItem(getClearedCountKey(userId)) || '0');
      setClearedCount(Number.isFinite(savedCleared) && savedCleared > 0 ? savedCleared : 0);

      const rawPending = localStorage.getItem(getPendingHandoffKey(userId));
      if (rawPending) {
        const parsed = JSON.parse(rawPending) as PendingCountdownTransition;
        if (parsed?.finishedTitle) {
          setPendingTransition(parsed);
        }
      }
    } catch { }
  }, []);

  const queueExpiredHandoff = useCallback(
    (
      expiredList: CountdownEvent[],
      upcomingList: CountdownEvent[],
      userId?: string | null,
      preferredActiveId?: string | null
    ) => {
      if (expiredList.length === 0) return;

      const seenSet = readStoredIdSet(getSeenTransitionKey(userId));
      const countedSet = readStoredIdSet(getCountedKey(userId));
      const freshExpired = expiredList.filter(
        (ev) => !seenSet.has(ev.id) && !countedSet.has(ev.id)
      );

      if (freshExpired.length === 0) return;

      for (const ev of freshExpired) {
        countedSet.add(ev.id);
      }
      writeStoredIdSet(getCountedKey(userId), countedSet);

      let nextCleared = freshExpired.length;
      try {
        const existingCleared = Number(localStorage.getItem(getClearedCountKey(userId)) || '0');
        if (Number.isFinite(existingCleared) && existingCleared > 0) {
          nextCleared += existingCleared;
        }
        localStorage.setItem(getClearedCountKey(userId), String(nextCleared));
      } catch { }
      setClearedCount(nextCleared);

      const latestFinished = freshExpired.reduce((latest, ev) =>
        new Date(ev.target_date).getTime() > new Date(latest.target_date).getTime() ? ev : latest
      );

      const chosenNextId = pickNextActiveCountdownId(upcomingList, preferredActiveId);
      const nextEv =
        upcomingList.find((ev) => ev.id === chosenNextId) || upcomingList[0] || null;

      let mergedExpiredIds = freshExpired.map((ev) => ev.id);
      let extraCount = freshExpired.length - 1;
      try {
        const prevRaw = localStorage.getItem(getPendingHandoffKey(userId));
        if (prevRaw) {
          const prev = JSON.parse(prevRaw) as PendingCountdownTransition;
          if (Array.isArray(prev?.expiredIds)) {
            mergedExpiredIds = Array.from(new Set([...prev.expiredIds, ...mergedExpiredIds]));
            extraCount = Math.max(0, mergedExpiredIds.length - 1);
          }
        }
      } catch { }

      const transition: PendingCountdownTransition = {
        expiredIds: mergedExpiredIds,
        finishedTitle: latestFinished.title,
        finishedCategory: latestFinished.category,
        extraFinishedCount: extraCount,
        nextEventId: nextEv?.id || null,
        nextTitle: nextEv?.title || null,
        nextTargetDate: nextEv?.target_date || null,
        nextCategory: nextEv?.category || null,
        clearedTotal: nextCleared,
        remainingTotal: upcomingList.length,
        createdAt: new Date().toISOString(),
      };

      try {
        localStorage.setItem(getPendingHandoffKey(userId), JSON.stringify(transition));
      } catch { }
      setPendingTransition(transition);
    },
    []
  );

  const dismissTransitionPopup = useCallback(() => {
    const uid = currentUser?.id;
    const current = pendingTransition;
    if (current) {
      const seenSet = readStoredIdSet(getSeenTransitionKey(uid));
      for (const id of current.expiredIds) {
        seenSet.add(id);
      }
      writeStoredIdSet(getSeenTransitionKey(uid), seenSet);

      if (current.remainingTotal === 0 && events.length === 0) {
        setClearedCount(0);
        try {
          localStorage.removeItem(getClearedCountKey(uid));
        } catch { }
      }
    }
    try {
      localStorage.removeItem(getPendingHandoffKey(uid));
    } catch { }
    setPendingTransition(null);
  }, [currentUser?.id, pendingTransition, events.length]);

  // 1. Initial Load & User-Scoped Sync with Supabase
  /**
   * Loads cached countdown events from localStorage for instant render and syncs
   * authoritative user-scoped records from Supabase when authenticated, pruning
   * any countdowns whose target time has already passed.
   */
  const loadData = useCallback(async () => {
    setIsSyncing(true);
    setDbError(null);

    // Get current authenticated user first
    const {
      data: { user },
    } = await supabase.auth.getUser();

    setCurrentUser(user);
    hydratePendingHandoffState(user?.id);
    const storageKey = getStorageKey(user?.id);
    const activeKey = getActiveIdKey(user?.id);

    // Clean up old legacy non-user-scoped localStorage keys
    try {
      localStorage.removeItem('bibo_countdown_events');
      localStorage.removeItem('bibo_active_countdown_id');
    } catch { }

    // Read this specific user's cached countdowns for instant rendering (excluding expired)
    let cachedEvents: CountdownEvent[] = [];
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          const { expired, upcoming } = splitExpiredAndUpcomingCountdowns(parsed);
          cachedEvents = upcoming;
          if (expired.length > 0) {
            queueExpiredHandoff(expired, upcoming, user?.id, localStorage.getItem(activeKey));
            try {
              localStorage.setItem(storageKey, JSON.stringify(upcoming));
            } catch { }
          }
        }
      }
    } catch (e) {
      console.warn('[CountdownWidget] Could not read user local countdowns:', e);
    }

    if (cachedEvents.length > 0) {
      setEvents(cachedEvents);
    }

    // If authenticated, Supabase is the single source of truth for this user
    if (user) {
      try {
        const { data: dbEvents, error } = await supabase
          .from('countdown_events')
          .select('id, user_id, title, description, target_date, category, emoji, color, is_pinned, reminder_intervals, triggered_reminders, created_at, updated_at')
          .eq('user_id', user.id)
          .order('target_date', { ascending: true });

        if (error) {
          console.warn('[CountdownWidget] Supabase countdown_events error:', error.message);
          setDbError(error.message);
        } else if (dbEvents) {
          const { expired, upcoming } = splitExpiredAndUpcomingCountdowns(
            dbEvents as CountdownEvent[]
          );
          setEvents(upcoming);
          try {
            localStorage.setItem(storageKey, JSON.stringify(upcoming));
          } catch { }

          if (expired.length > 0) {
            queueExpiredHandoff(expired, upcoming, user.id, localStorage.getItem(activeKey));
            void purgeExpiredEvents(expired, user.id);
          }

          const storedActiveId = localStorage.getItem(activeKey);
          const chosenId = pickNextActiveCountdownId(upcoming, storedActiveId);
          setActiveEventId(chosenId);
          try {
            if (chosenId) localStorage.setItem(activeKey, chosenId);
            else localStorage.removeItem(activeKey);
          } catch { }

          try {
            const [folderRes, taskRes] = await Promise.all([
              supabase
                .from('task_folders')
                .select('id, name, is_archived')
                .eq('user_id', user.id),
              supabase
                .from('tasks')
                .select('folder_id, status, estimated_duration')
                .eq('user_id', user.id)
                .neq('status', 'done'),
            ]);
            if (!folderRes.error && folderRes.data) setFolders(folderRes.data);
            if (!taskRes.error && taskRes.data) setPendingTasks(taskRes.data);
          } catch { }

          setDbError(null);
          setIsSyncing(false);
          return;
        }
      } catch (err: any) {
        console.warn('[CountdownWidget] Database sync failed:', err);
      }
    } else {
      // Guest / unauthenticated fallback
      setEvents(cachedEvents);
      const storedActiveId = localStorage.getItem(activeKey);
      const chosenId = pickNextActiveCountdownId(cachedEvents, storedActiveId);
      setActiveEventId(chosenId);
      try {
        if (chosenId) localStorage.setItem(activeKey, chosenId);
        else localStorage.removeItem(activeKey);
      } catch { }
    }

    setIsSyncing(false);
  }, [supabase, purgeExpiredEvents, hydratePendingHandoffState, queueExpiredHandoff]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Auth state listener: immediately switch and clean data when user logs in or out
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setCurrentUser(session?.user || null);
      loadData();
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [supabase, loadData]);

  // Realtime subscription for live sync across devices and browser tabs for THIS user only
  useEffect(() => {
    if (!currentUser?.id) return;

    const channel = supabase
      .channel(`countdown_events_user_${currentUser.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'countdown_events',
          filter: `user_id=eq.${currentUser.id}`,
        },
        () => {
          loadData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, currentUser?.id, loadData]);

  const activeEvent = events.find((e) => e.id === activeEventId) || events[0] || null;

  // 2. High-precision 1-second countdown ticker + instant auto-removal when target is reached
  useEffect(() => {
    if (!activeEvent && events.length === 0) return;

    /**
     * Computes remaining days, hours, minutes, seconds, and completion progress
     * for the active countdown event, and immediately removes any reached event so
     * the next upcoming countdown takes over automatically.
     */
    function calculate() {
      const now = Date.now();
      const { expired, upcoming } = splitExpiredAndUpcomingCountdowns(events, now);

      if (expired.length > 0) {
        const nextActiveId = pickNextActiveCountdownId(upcoming, activeEventId);
        queueExpiredHandoff(expired, upcoming, currentUser?.id, activeEventId);
        setEvents(upcoming);
        setActiveEventId(nextActiveId);

        const storageKey = getStorageKey(currentUser?.id);
        const activeKey = getActiveIdKey(currentUser?.id);
        try {
          localStorage.setItem(storageKey, JSON.stringify(upcoming));
          if (nextActiveId) localStorage.setItem(activeKey, nextActiveId);
          else localStorage.removeItem(activeKey);
        } catch { }

        void purgeExpiredEvents(expired, currentUser?.id);
        return;
      }

      if (!activeEvent) return;
      const target = new Date(activeEvent.target_date).getTime();
      const created = new Date(activeEvent.created_at).getTime();

      const diff = target - now;

      if (diff <= 0) {
        setTime({
          days: 0,
          hours: 0,
          minutes: 0,
          seconds: 0,
          isPassed: true,
          progress: 100,
        });
        return;
      }

      const totalSpan = Math.max(1, target - created);
      const elapsed = Math.max(0, now - created);
      const progress = Math.min(100, Math.max(0, (elapsed / totalSpan) * 100));

      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((diff / (1000 * 60)) % 60);
      const seconds = Math.floor((diff / 1000) % 60);

      setTime({
        days,
        hours,
        minutes,
        seconds,
        isPassed: false,
        progress,
      });
    }

    calculate();
    const interval = setInterval(calculate, 1000);
    return () => clearInterval(interval);
  }, [activeEvent, activeEventId, currentUser?.id, events, purgeExpiredEvents, queueExpiredHandoff]);

  // 3. Automated Reminder Trigger & Push Notification Dispatcher
  // Runs every 15 seconds to evaluate all events for configured reminder intervals
  useEffect(() => {
    if (events.length === 0) return;

    /**
     * Evaluates all countdown events against their configured reminder intervals
     * and dispatches browser, in-app, and web-push alerts for newly due items.
     */
    async function checkReminders() {
      const now = Date.now();
      let hasUpdates = false;

      const updatedEvents = await Promise.all(
        events.map(async (ev) => {
          const targetTime = new Date(ev.target_date).getTime();
          const triggered = new Set(ev.triggered_reminders || []);

          for (const intervalId of ev.reminder_intervals || []) {
            if (triggered.has(intervalId)) continue;

            const opt = REMINDER_OPTIONS.find((o) => o.id === intervalId);
            if (!opt) continue;

            const reminderTime = targetTime - opt.minutes * 60 * 1000;

            // Trigger when now is at or past reminderTime, up to 1 hour past event
            if (now >= reminderTime && now <= targetTime + 60 * 60 * 1000) {
              triggered.add(intervalId);
              hasUpdates = true;

              // Format notification message & deliver directly via Telegram
              const timeLabel = opt.minutes === 0 ? 'is happening NOW' : `is in ${opt.label.replace(' before', '')}`;
              const notifTitle = `${ev.emoji} ${ev.title}`;
              const notifMsg = `Reminder: "${ev.title}" ${timeLabel}! Target: ${new Date(
                ev.target_date
              ).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;

              if (currentUser?.id) {
                sendTelegramNotification({
                  userId: currentUser.id,
                  title: notifTitle,
                  message: notifMsg,
                  category: 'countdown',
                  actionUrl: '/',
                }).catch(() => {});
              }
            }
          }

          if (triggered.size !== (ev.triggered_reminders?.length || 0)) {
            return { ...ev, triggered_reminders: Array.from(triggered) };
          }
          return ev;
        })
      );

      if (hasUpdates) {
        setEvents(updatedEvents);
        const storageKey = getStorageKey(currentUser?.id);
        try {
          localStorage.setItem(storageKey, JSON.stringify(updatedEvents));
        } catch { }

        // Sync only modified events to Supabase concurrently
        if (currentUser?.id) {
          const changedEvents = updatedEvents.filter((ev, idx) => ev !== events[idx]);
          if (changedEvents.length > 0) {
            try {
              await Promise.all(
                changedEvents.map((ev) =>
                  supabase
                    .from('countdown_events')
                    .update({ triggered_reminders: ev.triggered_reminders })
                    .eq('id', ev.id)
                    .eq('user_id', currentUser.id)
                )
              );
            } catch { }
          }
        }
      }
    }

    checkReminders();
    const interval = setInterval(checkReminders, 15000);
    return () => clearInterval(interval);
  }, [events, currentUser, supabase]);

  // 4. Persistence Handlers (Create / Update / Delete)
  /**
   * Updates local state and writes the countdown list to user-scoped localStorage.
   */
  const saveEvents = async (newEvents: CountdownEvent[]) => {
    setEvents(newEvents);
    const storageKey = getStorageKey(currentUser?.id);
    try {
      localStorage.setItem(storageKey, JSON.stringify(newEvents));
    } catch { }
  };

  /**
   * Creates a new countdown event or updates an existing one in local state,
   * localStorage, Supabase, and the background notification scheduler.
   */
  const handleSaveEvent = async (
    data: Omit<CountdownEvent, 'id' | 'created_at'>,
    existingId?: string
  ) => {
    // Ensure we have current authenticated user
    let user = currentUser;
    if (!user) {
      const { data: authData } = await supabase.auth.getUser();
      user = authData?.user || null;
      if (user) setCurrentUser(user);
    }

    const activeKey = getActiveIdKey(user?.id);
    let updatedList: CountdownEvent[] = [];

    if (existingId) {
      // Update existing
      updatedList = events.map((e) =>
        e.id === existingId
          ? {
            ...e,
            ...data,
            updated_at: new Date().toISOString(),
          }
          : data.is_pinned
            ? { ...e, is_pinned: false }
            : e
      );

      if (data.is_pinned) {
        setActiveEventId(existingId);
        try {
          localStorage.setItem(activeKey, existingId);
        } catch { }
      }

      // Supabase update
      if (user?.id) {
        try {
          if (data.is_pinned) {
            await supabase
              .from('countdown_events')
              .update({ is_pinned: false })
              .eq('user_id', user.id);
          }

          const { error: updateErr } = await supabase
            .from('countdown_events')
            .update({
              title: data.title,
              description: data.description || null,
              target_date: data.target_date,
              category: data.category,
              emoji: data.emoji,
              color: data.color,
              is_pinned: !!data.is_pinned,
              reminder_intervals: data.reminder_intervals,
              updated_at: new Date().toISOString(),
            })
            .eq('id', existingId)
            .eq('user_id', user.id);

          if (updateErr) {
            console.error('[CountdownWidget] Error updating countdown in Supabase:', updateErr.message);
            setDbError(updateErr.message);
          } else {
            console.log('[CountdownWidget] Updated countdown event in Supabase successfully.');
            setDbError(null);

            // Schedule background notifications for pending intervals
            if (data.reminder_intervals && data.reminder_intervals.length > 0) {
              const targetTime = new Date(data.target_date).getTime();
              data.reminder_intervals.forEach((intervalId) => {
                const opt = REMINDER_OPTIONS.find((o) => o.id === intervalId);
                if (!opt) return;
                const triggerTime = targetTime - opt.minutes * 60 * 1000;
                if (triggerTime > Date.now()) {
                  const timeLabel = opt.minutes === 0 ? 'is happening NOW' : `is in ${opt.label.replace(' before', '')}`;
                  const notifTitle = `Reminder: ${data.title}`;
                  const notifMsg = `Reminder: "${data.title}" ${timeLabel}! Target: ${new Date(
                    data.target_date
                  ).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;

                  scheduleBackgroundNotification({
                    userId: user.id,
                    idempotencyKey: `countdown_${existingId}_${intervalId}`,
                    title: notifTitle,
                    message: notifMsg,
                    category: 'countdown',
                    actionUrl: '/',
                    scheduledFor: new Date(triggerTime),
                  }).catch(() => { });
                }
              });
            }
          }
        } catch (err: any) {
          console.error('[CountdownWidget] Supabase update failed:', err);
        }
      }
    } else {
      // Create new event
      const newId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `cd_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

      const newEvent: CountdownEvent = {
        ...data,
        id: newId,
        user_id: user?.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      updatedList = data.is_pinned
        ? [newEvent, ...events.map((e) => ({ ...e, is_pinned: false }))]
        : [newEvent, ...events];

      setActiveEventId(newEvent.id);
      try {
        localStorage.setItem(activeKey, newEvent.id);
      } catch { }

      // Supabase insert
      if (user?.id) {
        try {
          // Ensure profile row exists for foreign key constraint
          try {
            await supabase.from('profiles').upsert(
              {
                id: user.id,
                full_name: user.user_metadata?.full_name || user.email?.split('@')[0] || 'User',
              },
              { onConflict: 'id' }
            );
          } catch { }

          if (data.is_pinned) {
            await supabase
              .from('countdown_events')
              .update({ is_pinned: false })
              .eq('user_id', user.id);
          }

          const { error: insertErr } = await supabase.from('countdown_events').insert({
            id: newEvent.id,
            user_id: user.id,
            title: newEvent.title,
            description: newEvent.description || null,
            target_date: newEvent.target_date,
            category: newEvent.category,
            emoji: newEvent.emoji,
            color: newEvent.color,
            is_pinned: !!newEvent.is_pinned,
            reminder_intervals: newEvent.reminder_intervals,
            triggered_reminders: [],
          });

          if (insertErr) {
            console.error('[CountdownWidget] Error inserting countdown to Supabase:', insertErr.message);
            setDbError(insertErr.message);
          } else {
            console.log('[CountdownWidget] Inserted countdown event to Supabase successfully:', newEvent.id);
            setDbError(null);

            // Schedule background notifications for pending intervals
            if (newEvent.reminder_intervals && newEvent.reminder_intervals.length > 0) {
              const targetTime = new Date(newEvent.target_date).getTime();
              newEvent.reminder_intervals.forEach((intervalId) => {
                const opt = REMINDER_OPTIONS.find((o) => o.id === intervalId);
                if (!opt) return;
                const triggerTime = targetTime - opt.minutes * 60 * 1000;
                if (triggerTime > Date.now()) {
                  const timeLabel = opt.minutes === 0 ? 'is happening NOW' : `is in ${opt.label.replace(' before', '')}`;
                  const notifTitle = `Reminder: ${newEvent.title}`;
                  const notifMsg = `Reminder: "${newEvent.title}" ${timeLabel}! Target: ${new Date(
                    newEvent.target_date
                  ).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;

                  scheduleBackgroundNotification({
                    userId: user.id,
                    idempotencyKey: `countdown_${newEvent.id}_${intervalId}`,
                    title: notifTitle,
                    message: notifMsg,
                    category: 'countdown',
                    actionUrl: '/',
                    scheduledFor: new Date(triggerTime),
                  }).catch(() => { });
                }
              });
            }
          }
        } catch (err: any) {
          console.error('[CountdownWidget] Supabase insert failed:', err);
        }
      }
    }

    saveEvents(updatedList);
  };

  /**
   * Deletes a countdown event locally, updates the active selection fallback,
   * and removes the event plus any scheduled notifications from Supabase.
   */
  const handleDeleteEvent = async (id: string) => {
    let user = currentUser;
    if (!user) {
      const { data: authData } = await supabase.auth.getUser();
      user = authData?.user || null;
      if (user) setCurrentUser(user);
    }

    const activeKey = getActiveIdKey(user?.id);
    const updated = events.filter((e) => e.id !== id);
    saveEvents(updated);

    if (activeEventId === id) {
      const nextActive = updated[0]?.id || null;
      setActiveEventId(nextActive);
      try {
        if (nextActive) localStorage.setItem(activeKey, nextActive);
        else localStorage.removeItem(activeKey);
      } catch { }
    }

    if (user?.id) {
      try {
        const { error: delErr } = await supabase
          .from('countdown_events')
          .delete()
          .eq('id', id)
          .eq('user_id', user.id);

        if (delErr) {
          console.error('[CountdownWidget] Error deleting countdown from Supabase:', delErr.message);
        } else {
          console.log('[CountdownWidget] Deleted countdown event from Supabase successfully:', id);
          // Clean up any pending scheduled background notifications
          try {
            await supabase
              .from('scheduled_notifications')
              .delete()
              .eq('user_id', user.id)
              .like('idempotency_key', `countdown_${id}_%`);
          } catch {}
        }
      } catch (err: any) {
        console.error('[CountdownWidget] Supabase delete failed:', err);
      }
    }
  };

  /**
   * Sets the selected countdown event as active, persists the choice, and closes
   * the event selector sheet.
   */
  const handleSelectActive = (id: string) => {
    setActiveEventId(id);
    const activeKey = getActiveIdKey(currentUser?.id);
    try {
      localStorage.setItem(activeKey, id);
    } catch { }
    setShowEventList(false);
  };

  /**
   * Cycles backward to the previous countdown event in the list.
   */
  const handlePrevEvent = () => {
    if (!events.length || !activeEvent) return;
    const currentIndex = events.findIndex((e) => e.id === activeEvent.id);
    const prevIndex = (currentIndex - 1 + events.length) % events.length;
    handleSelectActive(events[prevIndex].id);
  };

  /**
   * Cycles forward to the next countdown event in the list.
   */
  const handleNextEvent = () => {
    if (!events.length || !activeEvent) return;
    const currentIndex = events.findIndex((e) => e.id === activeEvent.id);
    const nextIndex = (currentIndex + 1) % events.length;
    handleSelectActive(events[nextIndex].id);
  };

  const colorStyle = activeEvent ? COLOR_CLASSES[activeEvent.color] || COLOR_CLASSES.blue : COLOR_CLASSES.blue;

  const activeDiffMs = activeEvent
    ? Math.max(0, new Date(activeEvent.target_date).getTime() - Date.now())
    : 0;
  const activeWakingHours = computeWakingHoursRemaining(activeDiffMs);
  const activeUrgency = getCountdownUrgencyGuidance(activeDiffMs, activeEvent?.category);

  const activeWorkload = useMemo(
    () =>
      activeEvent
        ? matchCountdownFolderWorkload(activeEvent.title, folders, pendingTasks)
        : null,
    [activeEvent, folders, pendingTasks]
  );

  const sameDayEvents = useMemo(
    () => getSameDayCountdowns(events, activeEvent),
    [events, activeEvent]
  );
  const hasSameDayMulti = sameDayEvents.length >= 2;

  const transitionWorkload = useMemo(
    () =>
      pendingTransition?.nextTitle
        ? matchCountdownFolderWorkload(pendingTransition.nextTitle, folders, pendingTasks)
        : null,
    [pendingTransition?.nextTitle, folders, pendingTasks]
  );

  const transitionModalNode = (
    <CountdownTransitionModal
      transition={pendingTransition}
      nextWorkload={transitionWorkload}
      onDismiss={dismissTransitionPopup}
      onStartFocus={() => {
        dismissTransitionPopup();
        router.push('/focus');
      }}
      onOpenTasks={() => {
        dismissTransitionPopup();
        router.push('/tasks');
      }}
      onCreateNewCountdown={() => {
        dismissTransitionPopup();
        setEditingEvent(null);
        setIsModalOpen(true);
      }}
    />
  );

  // Format target date for display
  const targetFormatted = activeEvent
    ? new Date(activeEvent.target_date).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
    : '';

  // ── Render: Empty State ───────────────────────────────────────────────────
  if (!activeEvent) {
    return (
      <>
        <section className="relative overflow-hidden rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 sm:p-6 transition-colors">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-white">
                <Clock size={20} strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-semibold tracking-tight text-zinc-100">
                  Anchored Countdown &amp; Reminders
                </h3>
                <p className="mt-1 text-xs sm:text-sm text-zinc-400 max-w-[65ch] leading-relaxed">
                  Pin a live countdown to your dashboard for exams, project launches, or milestones with automated reminders.
                </p>
              </div>
            </div>

            <button
              onClick={() => {
                setEditingEvent(null);
                setIsModalOpen(true);
              }}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-xs sm:text-sm font-medium text-white transition-colors shrink-0"
            >
              <Plus size={15} strokeWidth={1.75} />
              <span>Create Countdown</span>
            </button>
          </div>

          {/* Database sync note if error */}
          {dbError && (
            <div className="mt-4 flex items-center justify-between gap-2 p-2.5 rounded-xl border border-amber-500/30 bg-amber-950/20 text-amber-300 text-xs">
              <div className="flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0 text-amber-400" />
                <span>
                  Supabase database sync: <strong>countdown_events</strong> table not found. Countdowns are stored in local storage until Section 9 of <code>supabase/schema.sql</code> is executed in your Supabase SQL Editor.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDbError(null)}
                className="text-amber-400 hover:text-white px-2 py-0.5 rounded text-[10px]"
              >
                Dismiss
              </button>
            </div>
          )}
        </section>

        <CountdownModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          onSave={handleSaveEvent}
        />
        {transitionModalNode}
      </>
    );
  }

  // ── Render: Active Countdown Hero Card ────────────────────────────────────
  return (
    <>
      <section className="relative overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-6 transition-colors">
        {/* Top Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4">
          {/* Left: Icon, Title, Category */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--accent-text)]">
              <UiIcon value={activeEvent.emoji} fallback="target" size={19} />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-bold text-white truncate tracking-tight">
                  {activeEvent.title}
                </h2>
                <span
                  className={`capitalize px-2 py-0.5 rounded-full text-[10px] font-semibold border ${isGirly
                    ? 'border-pink-500/30 bg-pink-500/15 text-pink-300'
                    : `${colorStyle.border} ${colorStyle.bg} ${colorStyle.text}`
                    }`}
                >
                  {activeEvent.category}
                </span>
                {hasSameDayMulti && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-200">
                    <AlertCircle size={10} className="text-amber-400" />
                    <span>{sameDayEvents.length} Exams Same Day</span>
                  </span>
                )}
                {clearedCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <CheckCircle2 size={10} />
                    <span>{clearedCount} cleared</span>
                  </span>
                )}
                {time.isPassed && (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 animate-pulse">
                    <CheckCircle2 size={11} /> Milestone Reached!
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                <Calendar size={12} className="text-slate-500" />
                <span>{targetFormatted}</span>
                {activeEvent.reminder_intervals && activeEvent.reminder_intervals.length > 0 && (
                  <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-amber-400/90 ml-2">
                    <Bell size={11} />
                    <span>{activeEvent.reminder_intervals.length} Push Reminders</span>
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Right: Controls & Actions */}
          <div className="flex items-center gap-2 self-end sm:self-auto">
            {/* Cloud Sync Status / Refresh button */}
            <button
              type="button"
              onClick={() => loadData()}
              disabled={isSyncing}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium transition ${dbError
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                : currentUser
                  ? 'border-slate-700/80 bg-slate-800/70 hover:bg-slate-700 text-slate-300'
                  : 'border-slate-800 bg-slate-900/50 text-slate-500'
                }`}
              title={
                dbError
                  ? `Supabase sync error: ${dbError}. Run section 9 in schema.sql.`
                  : currentUser
                    ? 'Click to sync with Supabase cloud database'
                    : 'Sign in to sync countdowns to cloud database'
              }
            >
              <RefreshCw size={12} className={isSyncing ? 'animate-spin text-blue-400' : 'text-slate-400'} />
              <span className="hidden sm:inline">
                {isSyncing ? 'Syncing...' : dbError ? 'DB Pending' : currentUser ? 'Cloud Synced' : 'Local Cache'}
              </span>
            </button>
            {/* Multiple events selector with 1-tap prev/next chevrons */}
            {events.length > 1 && (
              <div className="flex items-center rounded-xl border border-slate-700/80 bg-slate-800/70 overflow-hidden shadow-sm">
                <button
                  type="button"
                  onClick={handlePrevEvent}
                  className="px-2 py-1.5 hover:bg-slate-700 text-slate-300 hover:text-white transition active:scale-90"
                  title="Previous countdown"
                >
                  <ChevronLeft size={13} />
                </button>

                <button
                  type="button"
                  onClick={() => setShowEventList(true)}
                  className="px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition flex items-center gap-1.5 border-x border-slate-700/60 active:scale-95"
                  title="View all countdowns"
                >
                  <List size={12} className="text-slate-400" />
                  <span>
                    {events.findIndex((e) => e.id === activeEvent.id) + 1} of {events.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleNextEvent}
                  className="px-2 py-1.5 hover:bg-slate-700 text-slate-300 hover:text-white transition active:scale-90"
                  title="Next countdown"
                >
                  <ChevronRight size={13} />
                </button>
              </div>
            )}

            {/* Edit Event Button */}
            <button
              type="button"
              onClick={() => {
                setEditingEvent(activeEvent);
                setIsModalOpen(true);
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-700/80 bg-slate-800/70 hover:bg-slate-700/80 text-xs font-medium text-slate-300 transition"
              title="Edit Event & Reminder Intervals"
            >
              <Edit2 size={13} />
              <span className="hidden sm:inline">Edit</span>
            </button>

            {/* Add New Event Button */}
            <button
              type="button"
              onClick={() => {
                setEditingEvent(null);
                setIsModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-[var(--accent)] hover:bg-[var(--accent-hover)] transition-colors"
            >
              <Plus size={14} strokeWidth={1.75} />
              <span>New</span>
            </button>
          </div>
        </div>

        {/* Split Same-Day Exams Strip — ensures back-to-back exams are NEVER forgotten */}
        {hasSameDayMulti && (
          <div className="mb-3.5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <AlertCircle size={12} className="text-amber-400 shrink-0" />
                <span>Same-Day Back-to-Back ({sameDayEvents.length})</span>
              </span>
              <span className="text-[10px] text-amber-200/80">
                Tap any exam to view its timer
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {sameDayEvents.map((ev, idx) => {
                const isSelected = ev.id === activeEvent.id;
                const timeStr = formatCountdownClockTime(ev.target_date);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setActiveEventId(ev.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'border-blue-500/60 bg-blue-500/15 text-white'
                        : 'border-slate-700/80 bg-slate-900/70 hover:border-amber-500/40 text-slate-300'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">
                        {idx + 1}. {ev.title}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                        {timeStr || 'Same day'}{isSelected ? ' · Showing above' : ''}
                      </p>
                    </div>
                    <span
                      className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                        isSelected
                          ? 'bg-blue-500/25 text-blue-200'
                          : 'bg-amber-500/20 text-amber-200'
                      }`}
                    >
                      {isSelected ? 'Active' : 'Switch'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Database sync note if error */}
        {dbError && (
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-amber-500/30 bg-amber-950/30 text-amber-300 text-xs mb-3 animate-fade-in">
            <div className="flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0 text-amber-400" />
              <span>
                Database sync note: <strong>countdown_events</strong> ({dbError}). Countdowns are cached in local storage. Execute Section 9 of <code>supabase/schema.sql</code> in your Supabase SQL editor to enable cloud syncing.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDbError(null)}
              className="text-amber-400 hover:text-white px-2 py-0.5 rounded text-[10px]"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* ── DIGITAL COUNTDOWN FLIPPER CARDS ───────────────────────────── */}
        <div className="grid grid-cols-4 gap-2 sm:gap-4 my-2">
          {/* Days */}
          <div className="flex flex-col items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-2.5 sm:p-4">
            <span className="font-mono text-2xl sm:text-4xl font-semibold tracking-tight tabular-nums text-zinc-100">
              {String(time.days).padStart(2, '0')}
            </span>
            <span className="text-[10px] sm:text-xs font-medium uppercase tracking-wider text-zinc-400 mt-1">
              Days
            </span>
          </div>

          {/* Hours */}
          <div className="flex flex-col items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-2.5 sm:p-4">
            <span className="font-mono text-2xl sm:text-4xl font-semibold tracking-tight tabular-nums text-zinc-100">
              {String(time.hours).padStart(2, '0')}
            </span>
            <span className="text-[10px] sm:text-xs font-medium uppercase tracking-wider text-zinc-400 mt-1">
              Hours
            </span>
          </div>

          {/* Minutes */}
          <div className="flex flex-col items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-2.5 sm:p-4">
            <span className="font-mono text-2xl sm:text-4xl font-semibold tracking-tight tabular-nums text-zinc-100">
              {String(time.minutes).padStart(2, '0')}
            </span>
            <span className="text-[10px] sm:text-xs font-medium uppercase tracking-wider text-zinc-400 mt-1">
              Minutes
            </span>
          </div>

          {/* Seconds */}
          <div className="flex flex-col items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-2.5 sm:p-4">
            <span className="font-mono text-2xl sm:text-4xl font-semibold tracking-tight tabular-nums text-[var(--accent-text)]">
              {String(time.seconds).padStart(2, '0')}
            </span>
            <span className="text-[10px] sm:text-xs font-medium uppercase tracking-wider text-zinc-400 mt-1">
              Seconds
            </span>
          </div>
        </div>

        {/* ── PROGRESS BAR TOWARDS TARGET ───────────────────────────────── */}
        <div className="mt-3.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span className="flex flex-wrap items-center gap-1.5 font-medium">
              <Flame size={12} strokeWidth={1.75} className="text-[var(--accent-text)]" />
              <span>~{activeWakingHours} waking hrs left</span>
              <span className="text-zinc-600">·</span>
              <span className="text-zinc-300">{activeUrgency.label}</span>
              {activeWorkload && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-[var(--accent-text)]">
                    {activeWorkload.pendingCount} task{activeWorkload.pendingCount === 1 ? '' : 's'} left in{' '}
                    {activeWorkload.folderName} (~{Math.max(1, Math.round(activeWorkload.totalMinutes / 60))}h)
                  </span>
                </>
              )}
            </span>
            <span className="font-medium tabular-nums text-zinc-300">{Math.round(time.progress)}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-500 ease-out"
              style={{ width: `${time.progress}%` }}
            />
          </div>
        </div>

        {/* Description or Notes (if available) */}
        {activeEvent.description && (
          <p className="mt-3 text-xs text-zinc-400 bg-[var(--bg-canvas)]/60 border border-[var(--border-subtle)] rounded-lg px-3 py-2 leading-relaxed">
            {activeEvent.description}
          </p>
        )}
      </section>

      {/* ── COUNTDOWNS LIST MODAL / BOTTOM SHEET ── */}
      {showEventList && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setShowEventList(false)}
        >
          <div
            className="w-full sm:max-w-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-lg p-5 overflow-y-auto overscroll-contain max-h-[calc(100dvh-2rem)] flex flex-col my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div
                  className={`p-2 rounded-xl border ${isGirly
                    ? 'bg-pink-500/15 border-pink-500/30 text-pink-400'
                    : 'bg-blue-500/15 border-blue-500/30 text-blue-400'
                    }`}
                >
                  <List size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    Your Countdowns
                    <span className="text-[10px] bg-slate-800 px-2 py-0.5 rounded-full text-slate-400 border border-slate-700/60 font-semibold">
                      {events.length}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Tap any event to set it as active
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowEventList(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
              >
                <X size={16} />
              </button>
            </div>

            {/* Event Cards List */}
            <div className="overflow-y-auto py-3 space-y-2 flex-1">
              {events.map((ev) => {
                const isActive = ev.id === activeEvent?.id;
                const isPassed = new Date(ev.target_date).getTime() <= Date.now();
                const daysDiff = Math.ceil(
                  (new Date(ev.target_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
                );

                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => {
                      handleSelectActive(ev.id);
                      setShowEventList(false);
                    }}
                    className={`w-full flex items-center justify-between p-3.5 rounded-2xl border transition-all text-left ${isActive
                      ? isGirly
                        ? 'bg-pink-500/15 border-pink-500/50 shadow-md shadow-pink-500/10'
                        : 'bg-blue-600/15 border-blue-500/50 shadow-md shadow-blue-500/10'
                      : 'bg-slate-950/60 border-slate-800 hover:border-slate-700 hover:bg-slate-850'
                      }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-[var(--accent-text)] flex-shrink-0">
                        <UiIcon value={ev.emoji} fallback="target" size={17} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs sm:text-sm font-bold truncate ${isActive ? 'text-white' : 'text-slate-200'
                              }`}
                          >
                            {ev.title}
                          </span>
                          <span className="text-[10px] capitalize px-2 py-0.5 rounded-full bg-slate-800/80 text-slate-400 border border-slate-700/50 flex-shrink-0">
                            {ev.category}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5">
                          <Calendar size={11} className="text-slate-500" />
                          <span>
                            {new Date(ev.target_date).toLocaleDateString([], {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end flex-shrink-0 ml-2">
                      {isActive && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-md mb-1 bg-[var(--accent-soft)] text-[var(--accent-text)]">
                          Active
                        </span>
                      )}
                      <span className="text-[11px] font-semibold text-slate-400">
                        {isPassed ? 'Passed' : daysDiff === 0 ? 'Today' : `${daysDiff}d left`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Footer: Create New Countdown button */}
            <div className="pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setShowEventList(false);
                  setEditingEvent(null);
                  setIsModalOpen(true);
                }}
                className="w-full py-2.5 rounded-lg text-xs font-medium text-white transition-colors flex items-center justify-center gap-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)]"
              >
                <Plus size={14} />
                <span>Create New Countdown</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal for Creating or Editing */}
      <CountdownModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveEvent}
        onDelete={handleDeleteEvent}
        initialEvent={editingEvent}
      />

      {transitionModalNode}
    </>
  );
}
