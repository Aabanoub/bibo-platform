'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase';
import { extractUserAvatarUrl } from '@/lib/avatar-utils';
import type { Notification } from '@/types';
import {
  StickyNote,
  CheckSquare,
  Flame,
  Wallet,
  Activity,
  QrCode,
  Award,
  MessageSquare,
  Settings as SettingsIcon,
  Wand2,
  Wifi,
  Sparkles,
  LucideIcon,
} from 'lucide-react';

export interface NavOption {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  description: string;
}

export const AVAILABLE_NAV_OPTIONS: NavOption[] = [
  { id: 'notes', label: 'Notes', href: '/notes', icon: StickyNote, description: 'Notes & documents' },
  { id: 'tasks', label: 'Tasks', href: '/tasks', icon: CheckSquare, description: 'Tasks & to-dos' },
  { id: 'finance', label: 'Finance', href: '/finance', icon: Wallet, description: 'Expenses & balance' },
  { id: 'focus', label: 'Focus Mode', href: '/focus', icon: Flame, description: 'Pomodoro timer' },
  { id: 'habits', label: 'Habits', href: '/habits', icon: Activity, description: 'Daily streaks' },
  { id: 'chat', label: 'AI Chat', href: '/chat', icon: MessageSquare, description: 'AI assistant' },
  { id: 'qr', label: 'QR Studio', href: '/qr', icon: QrCode, description: 'QR generator' },
  { id: 'enhance', label: 'Photo Enhancer', href: '/enhance', icon: Wand2, description: 'AI photo quality enhancer' },
  { id: 'speed', label: 'WiFi Speed', href: '/speed', icon: Wifi, description: 'Internet & WiFi speed test' },
  { id: 'review', label: 'Life Review', href: '/review', icon: Award, description: 'Weekly AI review' },
  { id: 'new-year', label: 'New Year 2027', href: '/new-year', icon: Sparkles, description: '2026 Wrapped & 2027 AI Planner' },
  { id: 'settings', label: 'Settings', href: '/settings', icon: SettingsIcon, description: 'Platform settings' },
];

export const NAV_OPTIONS_MAP: Record<string, NavOption> = Object.fromEntries(
  AVAILABLE_NAV_OPTIONS.map((opt) => [opt.id, opt])
);

export const DEFAULT_NAV_SLOTS: [string, string, string, string] = [
  'notes',
  'tasks',
  'finance',
  'chat',
];

export interface AuthUserSummary {
  id: string;
  email?: string;
  name?: string;
  avatar?: string;
}

interface NavigationContextType {
  slots: [string, string, string, string];
  updateSlot: (slotIndex: 0 | 1 | 2 | 3, itemId: string) => void;
  resetSlots: () => void;
  isStudyLockdownActive: boolean;
  setStudyLockdownActive: (active: boolean) => void;
  authReady: boolean;
  isOwner: boolean;
  currentUser: AuthUserSummary | null;
  notifications: Notification[];
  unreadCount: number;
  notificationsLoading: boolean;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotificationById: (notificationId: string) => Promise<void>;
  clearAllNotifications: () => Promise<void>;
}

const NavigationContext = createContext<NavigationContextType>({
  slots: DEFAULT_NAV_SLOTS,
  updateSlot: () => {},
  resetSlots: () => {},
  isStudyLockdownActive: false,
  setStudyLockdownActive: () => {},
  authReady: false,
  isOwner: false,
  currentUser: null,
  notifications: [],
  unreadCount: 0,
  notificationsLoading: false,
  refreshNotifications: async () => {},
  markNotificationRead: async () => {},
  markAllNotificationsRead: async () => {},
  deleteNotificationById: async () => {},
  clearAllNotifications: async () => {},
});

/** Maps a raw Supabase `User` object into the lightweight `AuthUserSummary` kept in shared context. */
function toUserSummary(u: any): AuthUserSummary {
  return {
    id: u.id,
    email: u.email,
    name: u.user_metadata?.full_name || u.user_metadata?.name || u.email?.split('@')[0] || 'User',
    avatar: extractUserAvatarUrl(u),
  };
}

/**
 * Global Navigation & Notification Context Provider.
 * Centralizes mobile bottom nav slot customization, deep-study lockdown state,
 * current auth user summary, and a single shared Supabase Realtime notifications channel.
 */
export function NavigationProvider({ children }: { children: React.ReactNode }) {
  const [slots, setSlots] = useState<[string, string, string, string]>(DEFAULT_NAV_SLOTS);
  const [isStudyLockdownActive, setStudyLockdownActive] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<AuthUserSummary | null>(null);
  const [isOwner, setIsOwner] = useState<boolean>(false);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [supabase] = useState(() => createClient());

  useEffect(() => {
    /** Syncs `isStudyLockdownActive` whenever the active study guard broadcasts custom events. */
    const handleLockdownEvent = (e: Event) => {
      const customEvent = e as CustomEvent<{ active: boolean }>;
      if (typeof customEvent.detail?.active === 'boolean') {
        setStudyLockdownActive(customEvent.detail.active);
      }
    };

    window.addEventListener('study_lockdown_change', handleLockdownEvent);
    return () => {
      window.removeEventListener('study_lockdown_change', handleLockdownEvent);
    };
  }, []);

  /** Fetches the latest 30 notifications for `userId` and updates unread badge state. */
  const loadNotificationsForUser = useCallback(
    async (userId: string) => {
      setNotificationsLoading(true);
      try {
        const { data, error } = await supabase
          .from('notifications')
          .select('id, user_id, title, message, type, is_read, action_url, event_id, created_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(30);

        if (!error && data) {
          const rows = data as Notification[];
          setNotifications(rows);
          setUnreadCount(rows.filter((n) => !n.is_read).length);
        }
      } finally {
        setNotificationsLoading(false);
      }
    },
    [supabase]
  );

  /** Re-fetches notifications on demand (triggered when the user opens the notification bell). */
  const refreshNotifications = useCallback(async () => {
    if (!currentUser?.id) return;
    await loadNotificationsForUser(currentUser.id);
  }, [currentUser?.id, loadNotificationsForUser]);

  // Authenticated, visibility-aware notification dispatch heartbeat with cross-tab throttle
  useEffect(() => {
    if (!authReady || !currentUser?.id) return;

    /** Triggers scheduled notification processing only while visible and at most once per 55s across all tabs. */
    const dispatchIfVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      try {
        const now = Date.now();
        const lockKey = 'evolve_notif_cron_ts';
        const lastRun = Number(localStorage.getItem(lockKey) || '0');
        if (Number.isFinite(lastRun) && now - lastRun < 55_000) {
          return;
        }
        localStorage.setItem(lockKey, String(now));
      } catch {
        // Ignore storage errors and proceed safely
      }
      fetch('/api/cron/notifications').catch(() => {});
    };

    dispatchIfVisible();
    const timer = setInterval(dispatchIfVisible, 60_000);
    return () => clearInterval(timer);
  }, [authReady, currentUser?.id]);

  // Single auth check + nav slots + single shared notifications subscription
  useEffect(() => {
    try {
      const stored = localStorage.getItem('bibo_mobile_nav_slots');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (
          Array.isArray(parsed) &&
          parsed.length === 4 &&
          parsed.every((id) => NAV_OPTIONS_MAP[id])
        ) {
          setSlots([parsed[0], parsed[1], parsed[2], parsed[3]]);
        }
      }
    } catch (e) {
      console.warn('Could not load mobile nav slots:', e);
    }

    let active = true;
    let channel: any = null;

    /** Subscribes a single Postgres Realtime channel for notifications belonging to `userId`. */
    const subscribeNotifications = (userId: string) => {
      if (channel) {
        supabase.removeChannel(channel);
        channel = null;
      }
      channel = supabase
        .channel(`notifications-shared-${userId}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
          (payload: any) => {
            const newNotification = payload.new as Notification;
            setNotifications((prev) => {
              if (prev.some((n) => n.id === newNotification.id)) return prev;
              const next = [newNotification, ...prev].slice(0, 30);
              setUnreadCount(next.filter((n) => !n.is_read).length);
              return next;
            });
          }
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
          (payload: any) => {
            const updated = payload.new as Notification;
            setNotifications((prev) => {
              const next = prev.map((n) => (n.id === updated.id ? updated : n));
              setUnreadCount(next.filter((n) => !n.is_read).length);
              return next;
            });
          }
        )
        .on(
          'postgres_changes',
          { event: 'DELETE', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
          (payload: any) => {
            const deletedId = payload.old?.id;
            if (deletedId) {
              setNotifications((prev) => {
                const next = prev.filter((n) => n.id !== deletedId);
                setUnreadCount(next.filter((n) => !n.is_read).length);
                return next;
              });
            }
          }
        )
        .subscribe();
    };

    /** Performs one-time mount authentication, loads custom nav slots + notifications, and attaches Realtime. */
    async function initSessionAndShell() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!active) return;

        if (!user) {
          setCurrentUser(null);
          return;
        }

        setCurrentUser(toUserSummary(user));

        // Fetch profile nav_slots, owner role, and initial notifications in parallel using the same user
        const [profileRes, roleRes] = await Promise.all([
          supabase.from('profiles').select('nav_slots').eq('id', user.id).maybeSingle(),
          fetch('/api/auth/role', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : { isOwner: false }))
            .catch(() => ({ isOwner: false })),
          loadNotificationsForUser(user.id),
        ]);

        if (active) {
          setIsOwner(Boolean(roleRes?.isOwner));
        }

        const profile = profileRes?.data;
        if (
          active &&
          profile?.nav_slots &&
          Array.isArray(profile.nav_slots) &&
          profile.nav_slots.length === 4 &&
          profile.nav_slots.every((id: string) => NAV_OPTIONS_MAP[id])
        ) {
          const remoteSlots: [string, string, string, string] = [
            profile.nav_slots[0],
            profile.nav_slots[1],
            profile.nav_slots[2],
            profile.nav_slots[3],
          ];
          setSlots(remoteSlots);
          try {
            localStorage.setItem('bibo_mobile_nav_slots', JSON.stringify(remoteSlots));
          } catch {}
        }

        if (active) subscribeNotifications(user.id);
      } catch (err) {
        console.warn('NavigationProvider init error:', err);
      } finally {
        if (active) setAuthReady(true);
      }
    }

    initSessionAndShell();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event: any, session: any) => {
      if (!active) return;
      if (session?.user) {
        setCurrentUser(toUserSummary(session.user));
        fetch('/api/auth/role', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : { isOwner: false }))
          .then((d) => {
            if (active) setIsOwner(Boolean(d?.isOwner));
          })
          .catch(() => {});
      } else {
        setCurrentUser(null);
        setIsOwner(false);
        setNotifications([]);
        setUnreadCount(0);
        if (channel) {
          supabase.removeChannel(channel);
          channel = null;
        }
      }
    });

    return () => {
      active = false;
      subscription?.unsubscribe?.();
      if (channel) supabase.removeChannel(channel);
    };
  }, [supabase, loadNotificationsForUser]);

  /** Marks a single notification row as read and decrements the unread badge count. */
  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('id', notificationId);

      if (!error) {
        setNotifications((prev) => {
          const next = prev.map((n) => (n.id === notificationId ? { ...n, is_read: true } : n));
          setUnreadCount(next.filter((n) => !n.is_read).length);
          return next;
        });
      }
    },
    [supabase]
  );

  /** Marks every unread notification belonging to the current user as read. */
  const markAllNotificationsRead = useCallback(async () => {
    if (!currentUser?.id) return;
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', currentUser.id)
      .eq('is_read', false);

    if (!error) {
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    }
  }, [supabase, currentUser?.id]);

  /** Permanently deletes a notification row by ID and syncs local state. */
  const deleteNotificationById = useCallback(
    async (notificationId: string) => {
      const { error } = await supabase.from('notifications').delete().eq('id', notificationId);
      if (!error) {
        setNotifications((prev) => {
          const next = prev.filter((n) => n.id !== notificationId);
          setUnreadCount(next.filter((n) => !n.is_read).length);
          return next;
        });
      }
    },
    [supabase]
  );

  /** Clears all notifications for the current user in Supabase and resets badge state. */
  const clearAllNotifications = useCallback(async () => {
    if (!currentUser?.id || notifications.length === 0) return;
    const { error } = await supabase
      .from('notifications')
      .delete()
      .eq('user_id', currentUser.id);
    if (!error) {
      setNotifications([]);
      setUnreadCount(0);
    }
  }, [supabase, currentUser?.id, notifications.length]);

  /** Assigns a navigation tool ID to one of the 4 customizable mobile bottom bar slots and persists to DB. */
  const updateSlot = async (slotIndex: 0 | 1 | 2 | 3, itemId: string) => {
    if (!NAV_OPTIONS_MAP[itemId]) return;
    const updated: [string, string, string, string] = [...slots];
    updated[slotIndex] = itemId;
    setSlots(updated);

    try {
      localStorage.setItem('bibo_mobile_nav_slots', JSON.stringify(updated));
    } catch {}

    try {
      const uid = currentUser?.id || (await supabase.auth.getUser()).data.user?.id;
      if (uid) {
        await supabase.from('profiles').upsert(
          {
            id: uid,
            nav_slots: updated,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );
      }
    } catch (err) {
      console.warn('Failed to persist nav slots to database:', err);
    }
  };

  /** Restores all 4 mobile bottom bar slots back to `DEFAULT_NAV_SLOTS`. */
  const resetSlots = async () => {
    setSlots(DEFAULT_NAV_SLOTS);
    try {
      localStorage.setItem('bibo_mobile_nav_slots', JSON.stringify(DEFAULT_NAV_SLOTS));
    } catch {}

    try {
      const uid = currentUser?.id || (await supabase.auth.getUser()).data.user?.id;
      if (uid) {
        await supabase.from('profiles').upsert(
          {
            id: uid,
            nav_slots: DEFAULT_NAV_SLOTS,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );
      }
    } catch (err) {
      console.warn('Failed to reset nav slots in database:', err);
    }
  };

  return (
    <NavigationContext.Provider
      value={{
        slots,
        updateSlot,
        resetSlots,
        isStudyLockdownActive,
        setStudyLockdownActive,
        authReady,
        isOwner,
        currentUser,
        notifications,
        unreadCount,
        notificationsLoading,
        refreshNotifications,
        markNotificationRead,
        markAllNotificationsRead,
        deleteNotificationById,
        clearAllNotifications,
      }}
    >
      {children}
    </NavigationContext.Provider>
  );
}

/** Hook to consume shared navigation slots, auth user summary, study lockdown status, and notifications. */
export function useNavigation() {
  return useContext(NavigationContext);
}
