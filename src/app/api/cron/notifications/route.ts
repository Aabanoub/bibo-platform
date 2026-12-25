import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { safeSecretEqual, sanitizeRedirectPath } from '@/lib/security-utils';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import {
  sendUserTelegramNotification,
  type TelegramAlertCategory,
} from '@/lib/telegram-notify';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Processes all due pending entries from `scheduled_notifications` and delivers
 * each reminder directly to the user's connected Telegram chat (with category
 * preference filtering and up to 3 automatic retries).
 */
async function processDueNotifications(req: NextRequest) {
  const startTime = Date.now();
  const cronSecret = process.env.CRON_SECRET;

  const authHeader = req.headers.get('authorization');
  const isCronSecretValid = Boolean(
    cronSecret && safeSecretEqual(`Bearer ${cronSecret}`, authHeader)
  );

  let scopedUserId: string | null = null;
  if (!isCronSecretValid) {
    try {
      const sessionClient = await createServerClient();
      const {
        data: { user },
      } = await sessionClient.auth.getUser();
      if (!user) {
        return NextResponse.json({ error: 'Unauthorized cron dispatch.' }, { status: 401 });
      }
      scopedUserId = user.id;
    } catch {
      return NextResponse.json({ error: 'Unauthorized cron dispatch.' }, { status: 401 });
    }
  }

  let supabase: any;
  try {
    supabase = getSupabaseAdmin({ requireServiceRole: !scopedUserId });
  } catch (err: any) {
    console.warn('[cron/notifications] Supabase admin init warning:', err?.message);
    return NextResponse.json({
      message: 'Cron skipped: Supabase credentials unavailable.',
      processed: 0,
    });
  }

  const nowISO = new Date().toISOString();

  let dueItems: any[] = [];
  let claimedByRpc = false;
  try {
    // Prefer atomic FOR UPDATE SKIP LOCKED claim RPC so concurrent runners never double-send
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
        console.warn('[cron/notifications] Fetch warning:', fetchErr.message);
        return NextResponse.json({ message: 'No notifications pending.', processed: 0 });
      }
      dueItems = data || [];
    }
  } catch (err: any) {
    console.warn('[cron/notifications] Query error:', err?.message);
    return NextResponse.json({ message: 'No notifications processed.', processed: 0 });
  }

  if (dueItems.length === 0) {
    return NextResponse.json({
      message: 'No pending scheduled notifications due at this time.',
      processed: 0,
      timestamp: nowISO,
    });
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
    supabase
      .from('profiles')
      .select('id, telegram_chat_id')
      .in('id', uniqueUserIds),
  ]);

  const prefMap = new Map<string, any>();
  for (const p of prefsRes.data ?? []) {
    prefMap.set(p.user_id, p);
  }

  const chatMap = new Map<string, string | null>();
  for (const prof of profilesRes.data ?? []) {
    chatMap.set(prof.id, prof.telegram_chat_id || null);
  }

  const results: { id: string; status: 'sent' | 'skipped' | 'failed'; error?: string }[] = [];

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
      console.error(`[cron/notifications] Failed processing item ${item.id}:`, errorMsg);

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

  return NextResponse.json({
    message: `Processed ${results.length} due Telegram notification(s).`,
    sentCount: results.filter((r) => r.status === 'sent').length,
    total: results.length,
    latencyMs: Date.now() - startTime,
    results,
    timestamp: new Date().toISOString(),
  });
}

export async function GET(req: NextRequest) {
  return processDueNotifications(req);
}

export async function POST(req: NextRequest) {
  return processDueNotifications(req);
}
