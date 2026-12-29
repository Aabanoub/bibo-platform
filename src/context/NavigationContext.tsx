'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase';
import { extractUserAvatarUrl } from '@/lib/avatar-utils';
import {
  StickyNote,
  CheckSquare,
  BookOpen,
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
  { id: 'tasks', label: 'Study Mode', href: '/tasks', icon: BookOpen, description: 'AI subject folders & study planner' },
  { id: 'my-tasks', label: 'Tasks', href: '/my-tasks', icon: CheckSquare, description: 'Quick personal task list' },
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

export const ROUTE_FEATURE_MAP: Record<string, string> = {
  '/chat': 'ai_chat',
  '/focus': 'focus_mode',
  '/enhance': 'enhance_studio',
  '/qr': 'qr_studio',
  '/speed': 'speed_test',
  '/review': 'weekly_review',
  '/new-year': 'new_year_vault',
};

export const NAV_ID_TO_FEATURE_KEY: Record<string, string> = {
  focus: 'focus_mode',
  qr: 'qr_studio',
  enhance: 'enhance_studio',
  speed: 'speed_test',
  review: 'weekly_review',
  'new-year': 'new_year_vault',
  chat: 'ai_chat',
};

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

interface PlatformPublicConfig {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  maintenanceEta: string;
  signupMode: 'open' | 'invite_only' | 'paused';
  seasonalOverride: 'auto' | 'force_on' | 'force_off';
  userLocked: boolean;
  lockedReason: string;
  tier: 'standard' | 'beta' | 'vip';
  tourResetAt: string;
  features: Record<string, boolean>;
}

const DEFAULT_PUBLIC_CONFIG: PlatformPublicConfig = {
  maintenanceMode: false,
  maintenanceMessage: '',
  maintenanceEta: '',
  signupMode: 'open',
  seasonalOverride: 'auto',
  userLocked: false,
  lockedReason: '',
  tier: 'standard',
  tourResetAt: '',
  features: {},
};

interface NavigationContextType {
  slots: [string, string, string, string];
  updateSlot: (slotIndex: 0 | 1 | 2 | 3, itemId: string) => void;
  resetSlots: () => void;
  isStudyLockdownActive: boolean;
  setStudyLockdownActive: (active: boolean) => void;
  authReady: boolean;
  isOwner: boolean;
  currentUser: AuthUserSummary | null;
  platformConfig: PlatformPublicConfig;
  isFeatureEnabled: (featureKey: string) => boolean;
  isNavOptionEnabled: (navId: string) => boolean;
  refreshPlatformConfig: () => Promise<void>;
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
  platformConfig: DEFAULT_PUBLIC_CONFIG,
  isFeatureEnabled: () => true,
  isNavOptionEnabled: () => true,
  refreshPlatformConfig: async () => {},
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
  const [platformConfig, setPlatformConfig] = useState<PlatformPublicConfig>(DEFAULT_PUBLIC_CONFIG);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [supabase] = useState(() => createClient());
  const lastConfigFetchAtRef = useRef<number>(0);

  const refreshPlatformConfig = useCallback(async () => {
    try {
      const now = Date.now();
      if (now - lastConfigFetchAtRef.current < 400) return;
      lastConfigFetchAtRef.current = now;
      const res = await fetch('/api/platform/config', { cache: 'no-store' });
      if (!res.ok) return;
      const configRes = await res.json();
      if (configRes && typeof configRes === 'object') {
        if (configRes.authenticated === false && currentUser?.id) {
          setCurrentUser(null);
          setIsOwner(false);
          try {
            await supabase.auth.signOut({ scope: 'local' });
          } catch {}
          if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
            window.location.replace(
              `/login?error=${encodeURIComponent('Your session ended. Please sign in again.')}`
            );
          }
          return;
        }
        if (typeof configRes.isOwner === 'boolean') {
          setIsOwner(configRes.isOwner);
        }
        setPlatformConfig({
          ...DEFAULT_PUBLIC_CONFIG,
          ...configRes,
          features: configRes.features || {},
        });
      }
    } catch {
      // Non-blocking background sync failure
    }
  }, [currentUser?.id, supabase]);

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

  // Authenticated, visibility-aware scheduled Telegram alert heartbeat with cross-tab throttle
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

  // Real-time platform controls sync (broadcast channel + focus/visibility + fallback polling)
  useEffect(() => {
    if (!authReady || !currentUser?.id) return;

    const channel = supabase
      .channel('platform_controls_live')
      .on('broadcast', { event: 'controls_updated' }, (msg: { payload?: { userId?: string | null } }) => {
        const targetUserId = msg?.payload?.userId;
        if (!targetUserId || targetUserId === currentUser.id) {
          lastConfigFetchAtRef.current = 0;
          void refreshPlatformConfig();
        }
      })
      .subscribe();

    const handleWakeSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void refreshPlatformConfig();
    };

    const handleForcedRefresh = () => {
      lastConfigFetchAtRef.current = 0;
      void refreshPlatformConfig();
    };

    window.addEventListener('focus', handleWakeSync);
    document.addEventListener('visibilitychange', handleWakeSync);
    window.addEventListener('evolve:refresh-controls', handleForcedRefresh);

    const pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void refreshPlatformConfig();
      }
    }, 4_000);

    return () => {
      clearInterval(pollTimer);
      window.removeEventListener('focus', handleWakeSync);
      document.removeEventListener('visibilitychange', handleWakeSync);
      window.removeEventListener('evolve:refresh-controls', handleForcedRefresh);
      void supabase.removeChannel(channel);
    };
  }, [authReady, currentUser?.id, supabase, refreshPlatformConfig]);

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

    /** Performs one-time mount authentication and loads custom nav slots + owner flag. */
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

        const [profileRes, roleRes, configRes] = await Promise.all([
          supabase.from('profiles').select('nav_slots').eq('id', user.id).maybeSingle(),
          fetch('/api/auth/role', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : { isOwner: false }))
            .catch(() => ({ isOwner: false })),
          fetch('/api/platform/config', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ]);

        if (active) {
          setIsOwner(Boolean(roleRes?.isOwner));
          if (configRes && typeof configRes === 'object') {
            setPlatformConfig({
              ...DEFAULT_PUBLIC_CONFIG,
              ...configRes,
              features: configRes.features || {},
            });
          }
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
      }
    });

    return () => {
      active = false;
      subscription?.unsubscribe?.();
    };
  }, [supabase]);

  // Auto-link Android Home Screen Widgets & Background Notifications for the owner account during beta
  useEffect(() => {
    if (!currentUser?.id || !isOwner || typeof window === 'undefined') return;
    const bridge = (window as any).EvolveAndroid;
    if (!bridge) return;

    try {
      bridge.onSignedIn?.(currentUser.id);
      if (typeof bridge.hasDeviceToken === 'function' && !bridge.hasDeviceToken()) {
        fetch('/api/mobile/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceLabel: 'Evolve Android App' }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.token && typeof bridge.saveDeviceToken === 'function') {
              bridge.saveDeviceToken(String(data.token));
            }
          })
          .catch(() => {});
      }
    } catch {
      // Ignore bridge errors when web runs outside Android
    }
  }, [currentUser?.id, isOwner]);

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

  const isFeatureEnabled = (featureKey: string): boolean => {
    if (isOwner) return true;
    if (Object.prototype.hasOwnProperty.call(platformConfig.features, featureKey)) {
      return Boolean(platformConfig.features[featureKey]);
    }
    return true;
  };

  const isNavOptionEnabled = (navId: string): boolean => {
    const featureKey = NAV_ID_TO_FEATURE_KEY[navId];
    if (!featureKey) return true;
    return isFeatureEnabled(featureKey);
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
        platformConfig,
        isFeatureEnabled,
        isNavOptionEnabled,
        refreshPlatformConfig,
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
