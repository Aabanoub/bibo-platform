import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@/lib/supabase-server';
import webpush from 'web-push';
import { initWebPush, checkVapidStatus } from '@/lib/vapid';
import { safeSecretEqual, sanitizeRedirectPath } from '@/lib/security-utils';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Creates a Supabase admin client using the service role key (when valid) or the anon key fallback.
 *
 * Throws if `NEXT_PUBLIC_SUPABASE_URL` or a valid key is unavailable.
 *
 * @returns A configured Supabase client for background notification dispatch.
 */
function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const key =
    serviceKey && serviceKey.startsWith('eyJ') && serviceKey !== 'placeholder-service-key'
      ? serviceKey
      : anonKey;

  if (!url || !key) {
    throw new Error('Missing Supabase admin environment variables.');
  }
  return createClient(url, key);
}

// ---------------------------------------------------------------------------
// GET or POST /api/cron/notifications — Background Notification Dispatcher
// Evaluates due items in `scheduled_notifications` and delivers in-app + push
// ---------------------------------------------------------------------------
/**
 * Processes and delivers all due pending entries from `scheduled_notifications`.
 *
 * Authorizes either a `CRON_SECRET` bearer token (processes all users) or a signed-in user
 * session (scoped strictly to that user's notifications). Locks up to 50 due items as
 * `'processing'`, prefetches user preferences/push subscriptions/existing notifications,
 * enforces category toggles, inserts idempotent in-app notifications, dispatches Web Push
 * messages, prunes expired (`404`/`410`) push endpoints, and marks items `'sent'` or retries up to 3 times.
 *
 * Side effects:
 * - Reads/updates `scheduled_notifications`, `notification_preferences`, `notifications`, and `push_subscriptions`.
 * - Sends Web Push requests via `webpush.sendNotification`.
 *
 * @param req - Incoming `GET` or `POST` Next.js request.
 * @returns JSON summary containing `sentCount`, `total`, `latencyMs`, `results`, and `timestamp`.
 */
async function processDueNotifications(req: NextRequest) {
  const startTime = Date.now();
  const cronSecret = process.env.CRON_SECRET;

  // Authorize either cron secret (all users) OR authenticated browser session (own notifications only)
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
    supabase = getSupabaseAdmin();
  } catch (err: any) {
    console.warn('[cron/notifications] Supabase admin init warning:', err?.message);
    return NextResponse.json({ message: 'Cron skipped: Supabase credentials unavailable.', processed: 0 });
  }

  const nowISO = new Date().toISOString();

  // 1. Fetch pending notifications scheduled for <= now
  let dueItems: any[] = [];
  try {
    let query = supabase
      .from('scheduled_notifications')
      .select('id, user_id, idempotency_key, title, message, category, action_url, scheduled_for, status, retry_count')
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
  } catch (err: any) {
    console.warn('[cron/notifications] Query error:', err?.message);
    return NextResponse.json({ message: 'No notifications processed.', processed: 0 });
  }

  if (!dueItems || dueItems.length === 0) {
    return NextResponse.json({
      message: 'No pending scheduled notifications due at this time.',
      processed: 0,
      timestamp: nowISO,
    });
  }

  // 2. Lock items atomically to 'processing' to prevent concurrent worker collisions
  const itemIds = dueItems.map((item) => item.id);
  await supabase
    .from('scheduled_notifications')
    .update({ status: 'processing', updated_at: nowISO })
    .in('id', itemIds);

  let vapidReady = false;
  try {
    if (checkVapidStatus().isConfigured) {
      initWebPush();
      vapidReady = true;
    }
  } catch {}

  const results: { id: string; status: 'sent' | 'skipped' | 'failed'; error?: string }[] = [];

  // 2.5 Prefetch preferences, subscriptions, and existing idempotency keys in 1 parallel batch (eliminates 3xN queries)
  const uniqueUserIds = Array.from(new Set(dueItems.map((item) => item.user_id)));
  const idempotencyKeys = Array.from(
    new Set(dueItems.map((item) => item.idempotency_key).filter(Boolean))
  );

  const [prefsRes, subsRes, existingNotifsRes] = await Promise.all([
    supabase
      .from('notification_preferences')
      .select('user_id, in_app_enabled, push_enabled, task_reminders, countdown_reminders, finance_alerts, salary_reminders, habit_reminders, ai_notifications')
      .in('user_id', uniqueUserIds),
    vapidReady
      ? supabase
          .from('push_subscriptions')
          .select('id, user_id, subscription')
          .in('user_id', uniqueUserIds)
      : Promise.resolve({ data: [] as any[] }),
    idempotencyKeys.length > 0
      ? supabase
          .from('notifications')
          .select('user_id, event_id')
          .in('user_id', uniqueUserIds)
          .in('event_id', idempotencyKeys)
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const prefMap = new Map<string, any>();
  for (const p of prefsRes.data ?? []) {
    prefMap.set(p.user_id, p);
  }

  const subMap = new Map<string, { id: string; subscription: unknown }[]>();
  for (const s of subsRes.data ?? []) {
    const arr = subMap.get(s.user_id) ?? [];
    arr.push({ id: s.id, subscription: s.subscription });
    subMap.set(s.user_id, arr);
  }

  const deliveredEventSet = new Set<string>(
    (existingNotifsRes.data ?? []).map((n: any) => `${n.user_id}:${n.event_id}`)
  );

  // 3. Process each due notification
  for (const item of dueItems) {
    try {
      const pref = prefMap.get(item.user_id) ?? null;

      const inAppAllowed = pref ? pref.in_app_enabled : true;
      const pushAllowed = pref ? pref.push_enabled : true;

      // Check category toggle
      let categoryAllowed = true;
      if (pref) {
        if (item.category === 'task' && !pref.task_reminders) categoryAllowed = false;
        if (item.category === 'countdown' && !pref.countdown_reminders) categoryAllowed = false;
        if (item.category === 'finance' && !pref.finance_alerts) categoryAllowed = false;
        if (item.category === 'salary' && !pref.salary_reminders) categoryAllowed = false;
        if (item.category === 'habit' && !pref.habit_reminders) categoryAllowed = false;
        if (item.category === 'ai' && !pref.ai_notifications) categoryAllowed = false;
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

      // A. Deliver In-App Notification (Idempotent by event_id)
      const eventKey = `${item.user_id}:${item.idempotency_key}`;
      if (inAppAllowed && !deliveredEventSet.has(eventKey)) {
        await supabase.from('notifications').insert({
          user_id: item.user_id,
          title: item.title,
          message: item.message,
          type: item.category === 'ai' ? 'ai' : 'reminder',
          action_url: sanitizeRedirectPath(item.action_url, '/'),
          event_id: item.idempotency_key,
          is_read: false,
          created_at: new Date().toISOString(),
        });
        deliveredEventSet.add(eventKey);
      }

      // B. Deliver Web Push Notification to active devices
      let pushSent = false;
      if (pushAllowed && vapidReady) {
        const subscriptions = subMap.get(item.user_id);

        if (subscriptions && subscriptions.length > 0) {
          const payload = JSON.stringify({
            title: item.title,
            body: item.message,
            url: sanitizeRedirectPath(item.action_url, '/'),
            tag: `evolve-${item.category}-${item.idempotency_key}`,
            timestamp: Date.now(),
          });

          const staleIds: string[] = [];
          await Promise.all(
            subscriptions.map(
              /**
               * Sends a Web Push payload to one registered device subscription and records stale endpoints.
               *
               * @param sub - Push subscription record containing its DB `id` and `PushSubscription` object.
               */
              async (sub) => {
                try {
                  await webpush.sendNotification(sub.subscription as webpush.PushSubscription, payload, {
                    urgency: 'high',
                    TTL: 86400,
                  });
                  pushSent = true;
                } catch (pErr: unknown) {
                  const code = pErr instanceof webpush.WebPushError ? pErr.statusCode : undefined;
                  if (code === 410 || code === 404) {
                    staleIds.push(sub.id);
                  }
                }
              }
            )
          );

          if (staleIds.length > 0) {
            const staleSet = new Set(staleIds);
            subMap.set(
              item.user_id,
              subscriptions.filter((s) => !staleSet.has(s.id))
            );
            await supabase.from('push_subscriptions').delete().in('id', staleIds);
          }
        }
      }

      // Mark scheduled notification as sent
      await supabase
        .from('scheduled_notifications')
        .update({
          status: 'sent',
          sent_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', item.id);

      results.push({ id: item.id, status: 'sent' });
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

  const latencyMs = Date.now() - startTime;
  const sentCount = results.filter((r) => r.status === 'sent').length;

  return NextResponse.json({
    message: `Processed ${results.length} due notification(s). ${sentCount} successfully sent.`,
    sentCount,
    total: results.length,
    latencyMs,
    results,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Handles `GET /api/cron/notifications` by delegating to {@link processDueNotifications}.
 *
 * @param req - Incoming Next.js GET request.
 * @returns JSON dispatch report from `processDueNotifications`.
 */
export async function GET(req: NextRequest) {
  return processDueNotifications(req);
}

/**
 * Handles `POST /api/cron/notifications` by delegating to {@link processDueNotifications}.
 *
 * @param req - Incoming Next.js POST request.
 * @returns JSON dispatch report from `processDueNotifications`.
 */
export async function POST(req: NextRequest) {
  return processDueNotifications(req);
}
