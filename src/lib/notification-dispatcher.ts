import type { SupabaseClient } from '@supabase/supabase-js';
import { sanitizeRedirectPath } from '@/lib/security-utils';
import {
  sendUserTelegramNotification,
  type TelegramAlertCategory,
} from '@/lib/telegram-notify';

export interface NotificationDispatchItemResult {
  id: string;
  status: 'sent' | 'skipped' | 'failed';
  error?: string;
}

export interface NotificationDispatchSummary {
  sentCount: number;
  total: number;
  results: NotificationDispatchItemResult[];
}

/**
 * Atomically claims due `scheduled_notifications` rows (using `claim_due_scheduled_notifications`
 * with `FOR UPDATE SKIP LOCKED`) and delivers each reminder to the user's connected Telegram chat
 * while respecting category preferences and up to 3 automatic retries.
 */
export async function dispatchDueScheduledNotifications(
  supabase: SupabaseClient,
  scopedUserId: string | null = null
): Promise<NotificationDispatchSummary> {
  const nowISO = new Date().toISOString();

  let dueItems: any[] = [];
  let claimedByRpc = false;

  try {
    const { data: rpcClaimed, error: rpcErr } = await supabase.rpc(
      'claim_due_scheduled_notifications',
      {
        p_limit: 50,
        p_user_id: scopedUserId,
      }
    );

    if (!rpcErr && Array.isArray(rpcClaimed)) {
      dueItems = rpcClaimed;
      claimedByRpc = true;
    } else {
      let query = supabase
        .from('scheduled_notifications')
        .select(
          'id, user_id, idempotency_key, title, message, category, action_url, scheduled_for, status, retry_count'
        )
        .eq('status', 'pending')
        .lte('scheduled_for', nowISO)
        .order('scheduled_for', { ascending: true })
        .limit(50);

      if (scopedUserId) {
        query = query.eq('user_id', scopedUserId);
      }

      const { data, error: fetchErr } = await query;
      if (fetchErr) {
        console.warn('[notification-dispatcher] Fetch warning:', fetchErr.message);
        return { sentCount: 0, total: 0, results: [] };
      }
      dueItems = data || [];
    }
  } catch (err: any) {
    console.warn('[notification-dispatcher] Query error:', err?.message);
    return { sentCount: 0, total: 0, results: [] };
  }

  if (dueItems.length === 0) {
    return { sentCount: 0, total: 0, results: [] };
  }

  if (!claimedByRpc) {
    const itemIds = dueItems.map((item) => item.id);
    await supabase
      .from('scheduled_notifications')
      .update({ status: 'processing', updated_at: nowISO })
      .in('id', itemIds)
      .eq('status', 'pending');
  }

  const uniqueUserIds = Array.from(new Set(dueItems.map((item) => item.user_id)));

  const [prefsRes, profilesRes] = await Promise.all([
    supabase
      .from('notification_preferences')
      .select(
        'user_id, task_reminders, countdown_reminders, finance_alerts, salary_reminders, habit_reminders, ai_notifications'
      )
      .in('user_id', uniqueUserIds),
    supabase.from('profiles').select('id, telegram_chat_id').in('id', uniqueUserIds),
  ]);

  const prefMap = new Map<string, any>();
  for (const p of prefsRes.data ?? []) {
    prefMap.set(p.user_id, p);
  }

  const chatMap = new Map<string, string | null>();
  for (const prof of profilesRes.data ?? []) {
    chatMap.set(prof.id, prof.telegram_chat_id || null);
  }

  const results: NotificationDispatchItemResult[] = [];

  for (const item of dueItems) {
    try {
      const pref = prefMap.get(item.user_id) ?? null;

      let categoryAllowed = true;
      if (pref) {
        if (item.category === 'task' && pref.task_reminders === false) categoryAllowed = false;
        if (item.category === 'countdown' && pref.countdown_reminders === false) {
          categoryAllowed = false;
        }
        if (item.category === 'finance' && pref.finance_alerts === false) {
          categoryAllowed = false;
        }
        if (item.category === 'salary' && pref.salary_reminders === false) {
          categoryAllowed = false;
        }
        if (item.category === 'habit' && pref.habit_reminders === false) {
          categoryAllowed = false;
        }
        if (item.category === 'ai' && pref.ai_notifications === false) {
          categoryAllowed = false;
        }
      }

      if (!categoryAllowed) {
        await supabase
          .from('scheduled_notifications')
          .update({
            status: 'cancelled',
            last_error: 'User preference disabled for category',
            updated_at: new Date().toISOString(),
          })
          .eq('id', item.id);
        results.push({ id: item.id, status: 'skipped', error: 'category_disabled' });
        continue;
      }

      const tgResult = await sendUserTelegramNotification({
        supabase,
        userId: item.user_id,
        prefetchedChatId: chatMap.get(item.user_id),
        title: item.title,
        message: item.message,
        category: (item.category || 'reminder') as TelegramAlertCategory,
        actionUrl: sanitizeRedirectPath(item.action_url, '/'),
      });

      await supabase
        .from('scheduled_notifications')
        .update({
          status: tgResult.sent ? 'sent' : 'skipped',
          sent_at: tgResult.sent ? new Date().toISOString() : null,
          last_error: tgResult.skippedReason || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', item.id);

      results.push({
        id: item.id,
        status: tgResult.sent ? 'sent' : 'skipped',
        ...(tgResult.skippedReason ? { error: tgResult.skippedReason } : {}),
      });
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error(`[notification-dispatcher] Failed item ${item.id}:`, errorMsg);

      const nextRetry = (item.retry_count || 0) + 1;
      const nextStatus = nextRetry >= 3 ? 'failed' : 'pending';

      await supabase
        .from('scheduled_notifications')
        .update({
          status: nextStatus,
          retry_count: nextRetry,
          last_error: errorMsg,
          updated_at: new Date().toISOString(),
        })
        .eq('id', item.id);

      results.push({ id: item.id, status: 'failed', error: errorMsg });
    }
  }

  return {
    sentCount: results.filter((r) => r.status === 'sent').length,
    total: results.length,
    results,
  };
}
