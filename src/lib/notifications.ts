import { createClient } from '@/lib/supabase';
import type { NotificationPreference } from '@/types';

/**
 * Client-side helpers for Telegram-routed alerts, background scheduled
 * reminders (`scheduled_notifications`), and alert category preferences.
 */

export type TelegramAlertCategory =
  | 'task'
  | 'countdown'
  | 'salary'
  | 'habit'
  | 'finance'
  | 'ai'
  | 'reminder'
  | 'info'
  | 'success';

export interface ScheduleNotificationParams {
  userId: string;
  title: string;
  message: string;
  category: 'task' | 'countdown' | 'salary' | 'habit' | 'finance' | 'ai' | 'reminder';
  scheduledFor: Date | string;
  idempotencyKey: string;
  actionUrl?: string;
}

/**
 * Sends an immediate notification through `/api/notifications`, which routes
 * delivery straight to the user's connected Telegram bot chat.
 */
export async function sendTelegramNotification(params: {
  userId?: string;
  title: string;
  message: string;
  category?: TelegramAlertCategory;
  actionUrl?: string | null;
}): Promise<boolean> {
  try {
    const res = await fetch('/api/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: params.userId,
        title: params.title,
        message: params.message,
        category: params.category || 'reminder',
        actionUrl: params.actionUrl || '/',
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Schedules a future reminder in `scheduled_notifications` using an idempotency
 * key so `/api/cron/notifications` delivers it to Telegram when `scheduledFor` arrives.
 */
export async function scheduleBackgroundNotification(
  params: ScheduleNotificationParams
): Promise<boolean> {
  try {
    const supabase = createClient();
    const scheduledISO =
      params.scheduledFor instanceof Date
        ? params.scheduledFor.toISOString()
        : new Date(params.scheduledFor).toISOString();

    const { error } = await supabase.from('scheduled_notifications').upsert(
      {
        user_id: params.userId,
        idempotency_key: params.idempotencyKey,
        title: params.title,
        message: params.message,
        category: params.category,
        action_url: params.actionUrl || '/',
        scheduled_for: scheduledISO,
        status: 'pending',
        retry_count: 0,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,idempotency_key' }
    );

    if (error) {
      console.error('Error scheduling Telegram reminder:', error);
      return false;
    }

    return true;
  } catch (err) {
    console.error('Failed to schedule Telegram reminder:', err);
    return false;
  }
}

function getDefaultNotificationPreferences(userId: string): NotificationPreference {
  return {
    user_id: userId,
    in_app_enabled: false,
    browser_enabled: false,
    push_enabled: true,
    task_reminders: true,
    countdown_reminders: true,
    finance_alerts: true,
    salary_reminders: true,
    habit_reminders: true,
    ai_notifications: true,
    quiet_hours_enabled: false,
    quiet_hours_start: '22:00',
    quiet_hours_end: '08:00',
    timezone:
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        : 'UTC',
  };
}

/**
 * Fetches the user's Telegram alert category preferences from Supabase Auth
 * metadata and `localStorage` fallback.
 */
export async function fetchNotificationPreferences(
  userId: string
): Promise<NotificationPreference> {
  const defaults = getDefaultNotificationPreferences(userId);
  let cached: Partial<NotificationPreference> = {};

  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(`evolve_notif_prefs_${userId}`);
      if (raw) cached = JSON.parse(raw);
    } catch {}
  }

  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const remote = (user?.user_metadata?.notification_preferences ||
      {}) as Partial<NotificationPreference>;
    const merged: NotificationPreference = {
      ...defaults,
      ...cached,
      ...remote,
      user_id: userId,
    };
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(`evolve_notif_prefs_${userId}`, JSON.stringify(merged));
      } catch {}
    }
    return merged;
  } catch {
    return { ...defaults, ...cached, user_id: userId };
  }
}

/**
 * Persists alert category toggles locally, in Supabase Auth user metadata, and
 * best-effort into `notification_preferences` so background cron jobs respect them.
 */
export async function updateNotificationPreferences(
  userId: string,
  updates: Partial<NotificationPreference>
): Promise<NotificationPreference | null> {
  const current = await fetchNotificationPreferences(userId);
  const next: NotificationPreference = {
    ...current,
    ...updates,
    user_id: userId,
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`evolve_notif_prefs_${userId}`, JSON.stringify(next));
    } catch {}
  }

  try {
    const supabase = createClient();
    await Promise.all([
      supabase.auth.updateUser({
        data: { notification_preferences: next },
      }),
      supabase.from('notification_preferences').upsert(
        {
          user_id: userId,
          task_reminders: next.task_reminders,
          countdown_reminders: next.countdown_reminders,
          finance_alerts: next.finance_alerts,
          salary_reminders: next.salary_reminders,
          habit_reminders: next.habit_reminders,
          ai_notifications: next.ai_notifications,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      ),
    ]);
  } catch (err) {
    console.error('Error updating Telegram alert preferences:', err);
  }

  return next;
}
