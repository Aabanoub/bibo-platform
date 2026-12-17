import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@/lib/supabase-server';
import webpush from 'web-push';
import { initWebPush, checkVapidStatus } from '@/lib/vapid';
import {
  parseSubscriptionSafe,
  safeSecretEqual,
  sanitizeRedirectPath,
} from '@/lib/security-utils';

export const dynamic = 'force-dynamic';

/**
 * Creates a Supabase admin client using the service role key (when valid) or the anon key fallback.
 *
 * Throws if `NEXT_PUBLIC_SUPABASE_URL` or a valid key is missing.
 *
 * @returns A configured Supabase client for managing push subscriptions and preferences.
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
// GET /api/notifications — Safe diagnostic check & public key delivery
// ---------------------------------------------------------------------------
/**
 * Handles `GET /api/notifications` to report VAPID Web Push configuration status and public key.
 *
 * Side effects:
 * - Reads VAPID configuration and environment variables via `checkVapidStatus`.
 *
 * @returns JSON `{ status, vapid: { isConfigured, publicKey, subject, error }, timestamp }`.
 */
export async function GET() {
  const status = checkVapidStatus();
  let isAuthenticated = false;
  try {
    const sessionClient = await createServerClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();
    isAuthenticated = Boolean(user);
  } catch {}

  return NextResponse.json({
    status: status.isConfigured ? 'healthy' : 'misconfigured',
    vapid: {
      isConfigured: status.isConfigured,
      publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY || null,
      // Only expose internal VAPID contact email & diagnostic error details to signed-in users
      ...(isAuthenticated
        ? { subject: status.subject, error: status.error || null }
        : {}),
    },
    timestamp: new Date().toISOString(),
  });
}

// ---------------------------------------------------------------------------
// POST /api/notifications — Authoritative push subscription registration
// ---------------------------------------------------------------------------
/**
 * Handles `POST /api/notifications` to register or refresh a user's Web Push subscription.
 *
 * Validates the JSON payload, authenticates the caller via Supabase Auth (ensuring `userId === user.id`),
 * and performs an idempotent upsert in `push_subscriptions` matched by `subscription.endpoint`.
 *
 * Side effects:
 * - Reads and inserts or updates rows in `push_subscriptions`.
 *
 * @param req - Next.js request with `{ userId, subscription: { endpoint, expirationTime?, keys: { p256dh, auth } } }`.
 * @returns JSON `{ success: true, action: 'created' | 'updated', endpoint }`, or a `400`/`401`/`403`/`500` error.
 */
export async function POST(req: NextRequest) {
  try {
    let body: {
      userId?: string;
      subscription?: {
        endpoint?: string;
        expirationTime?: number | null;
        keys?: {
          p256dh?: string;
          auth?: string;
        };
      };
    };

    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
    }

    const sessionClient = await createServerClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const { userId, subscription } = body;

    if (!userId || typeof userId !== 'string') {
      return NextResponse.json({ error: '`userId` is required.' }, { status: 400 });
    }
    if (userId !== user.id) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    if (!subscription || !subscription.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
      return NextResponse.json(
        { error: 'Valid subscription object containing endpoint and keys (p256dh, auth) is required.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();

    // Check if endpoint already exists for this user to ensure idempotency
    const { data: existingRows } = await supabase
      .from('push_subscriptions')
      .select('id, subscription')
      .eq('user_id', userId);

    const existingMatch = existingRows?.find(
      /**
       * Checks whether a stored subscription row matches the incoming push endpoint URL.
       *
       * @param row - Database row from `push_subscriptions`.
       * @returns `true` if the parsed subscription endpoint matches `subscription.endpoint`.
       */
      (row: any) => {
        const subObj = parseSubscriptionSafe(row.subscription);
        return subObj?.endpoint === subscription.endpoint;
      }
    );

    if (existingMatch) {
      // Update existing subscription record with fresh keys/expiration
      const { error: updateErr } = await supabase
        .from('push_subscriptions')
        .update({
          subscription,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existingMatch.id);

      if (updateErr) {
        console.error('[POST /api/notifications] Update error:', updateErr);
        return NextResponse.json({ error: updateErr.message }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        action: 'updated',
        endpoint: subscription.endpoint,
      });
    }

    // Insert new subscription
    const { error: insertErr } = await supabase
      .from('push_subscriptions')
      .insert({
        user_id: userId,
        subscription,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

    if (insertErr) {
      console.error('[POST /api/notifications] Insert error:', insertErr);
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      action: 'created',
      endpoint: subscription.endpoint,
    });
  } catch (err: unknown) {
    console.error('[POST /api/notifications] Fatal error:', err);
    const msg = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// PUT /api/notifications — Dispatch Web Push message to user devices
// ---------------------------------------------------------------------------
/**
 * Handles `PUT /api/notifications` to send a Web Push notification to all active devices of a user.
 *
 * Initializes VAPID Web Push, authorizes either a `CRON_SECRET` bearer token or the matching
 * authenticated user, checks `notification_preferences` (including per-category toggles),
 * sends push notifications in parallel, and deletes expired (`404`/`410`) subscriptions.
 *
 * Side effects:
 * - Reads `notification_preferences` and `push_subscriptions`; deletes stale rows from `push_subscriptions`.
 * - Dispatches external Web Push messages via `webpush.sendNotification`.
 *
 * @param req - Next.js request with `{ userId, title, message, actionUrl?, tag?, category? }`.
 * @returns JSON delivery counts (`success`, `sent`, `failed`, `pruned`, `total`), skip reason, or error status.
 */
export async function PUT(req: NextRequest) {
  try {
    initWebPush();

    let body: {
      userId?: string;
      title?: string;
      message?: string;
      actionUrl?: string;
      tag?: string;
      category?: string;
    };

    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
    }

    const { userId, title, message, actionUrl, tag, category } = body;

    const cronSecret = process.env.CRON_SECRET;
    const authHeader = req.headers.get('authorization');
    const isCronAuthorized = Boolean(
      cronSecret && safeSecretEqual(`Bearer ${cronSecret}`, authHeader)
    );

    if (!isCronAuthorized) {
      const sessionClient = await createServerClient();
      const {
        data: { user },
      } = await sessionClient.auth.getUser();
      if (!user) {
        return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
      }
      if (userId && userId !== user.id) {
        return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
      }
    }

    if (!userId || typeof userId !== 'string') {
      return NextResponse.json({ error: '`userId` is required.' }, { status: 400 });
    }

    if (!title || !message) {
      return NextResponse.json({ error: '`title` and `message` are required.' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();

    // Check user preferences and fetch push subscriptions in parallel
    const [{ data: pref }, { data: subscriptions, error: fetchErr }] = await Promise.all([
      supabase
        .from('notification_preferences')
        .select('push_enabled, task_reminders, countdown_reminders, finance_alerts, salary_reminders, habit_reminders, ai_notifications')
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('push_subscriptions')
        .select('id, subscription')
        .eq('user_id', userId),
    ]);

    if (pref) {
      if (!pref.push_enabled) {
        return NextResponse.json({
          skipped: true,
          reason: 'push_disabled_in_preferences',
        });
      }

      // Check category-specific preferences if category is passed
      if (category === 'task' && !pref.task_reminders) {
        return NextResponse.json({ skipped: true, reason: 'task_reminders_disabled' });
      }
      if (category === 'countdown' && !pref.countdown_reminders) {
        return NextResponse.json({ skipped: true, reason: 'countdown_reminders_disabled' });
      }
      if (category === 'finance' && !pref.finance_alerts) {
        return NextResponse.json({ skipped: true, reason: 'finance_alerts_disabled' });
      }
      if (category === 'salary' && !pref.salary_reminders) {
        return NextResponse.json({ skipped: true, reason: 'salary_reminders_disabled' });
      }
      if (category === 'habit' && !pref.habit_reminders) {
        return NextResponse.json({ skipped: true, reason: 'habit_reminders_disabled' });
      }
      if (category === 'ai' && !pref.ai_notifications) {
        return NextResponse.json({ skipped: true, reason: 'ai_notifications_disabled' });
      }
    }

    if (fetchErr) {
      console.error('[PUT /api/notifications] Fetch error:', fetchErr);
      return NextResponse.json({ error: 'Failed to query user subscriptions.' }, { status: 500 });
    }

    if (!subscriptions || subscriptions.length === 0) {
      return NextResponse.json(
        { error: 'No active push subscriptions found for this user.' },
        { status: 404 }
      );
    }

    const payload = JSON.stringify({
      title,
      body: message,
      url: sanitizeRedirectPath(actionUrl, '/'),
      tag: tag || 'evolve-general',
      timestamp: Date.now(),
    });

    const staleIds: string[] = [];

    const results = await Promise.allSettled(
      subscriptions.map(
        /**
         * Dispatches the Web Push payload to a single subscription and records stale (`404`/`410`) IDs for pruning.
         *
         * @param sub - Database row containing the device's `PushSubscription` object.
         * @returns `{ endpoint, success: true }` when delivered; rethrows on failure.
         */
        async (sub) => {
          const pushSub = sub.subscription as webpush.PushSubscription;
          try {
            await webpush.sendNotification(pushSub, payload, {
              urgency: 'high',
              TTL: 86400, // 24 hours
            });
            return { endpoint: pushSub.endpoint, success: true };
          } catch (err: unknown) {
            const statusCode = err instanceof webpush.WebPushError ? err.statusCode : undefined;
            // HTTP 410 Gone or 404 Not Found indicates subscription expired / uninstalled
            if (statusCode === 410 || statusCode === 404) {
              staleIds.push(sub.id);
            }
            throw err;
          }
        }
      )
    );

    // Prune stale subscriptions asynchronously
    if (staleIds.length > 0) {
      await supabase.from('push_subscriptions').delete().in('id', staleIds);
    }

    const sent = results.filter((r) => r.status === 'fulfilled').length;
    const failed = results.filter((r) => r.status === 'rejected').length;

    return NextResponse.json({
      success: sent > 0,
      sent,
      failed,
      pruned: staleIds.length,
      total: subscriptions.length,
    });
  } catch (err: unknown) {
    console.error('[PUT /api/notifications] Fatal error:', err);
    const msg = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/notifications — Unsubscribe a specific device/endpoint
// ---------------------------------------------------------------------------
/**
 * Handles `DELETE /api/notifications` to unsubscribe one push endpoint or all devices for the user.
 *
 * Authenticates the caller via Supabase Auth (`userId === user.id`). If `endpoint` is provided,
 * removes only the matching row in `push_subscriptions`; otherwise removes all subscriptions for `userId`.
 *
 * Side effects:
 * - Reads and deletes rows in `push_subscriptions`.
 *
 * @param req - Next.js request with `{ userId: string, endpoint?: string }`.
 * @returns JSON `{ success: true }` on completion, or a `400`/`401`/`403`/`500` error response.
 */
export async function DELETE(req: NextRequest) {
  try {
    let body: { userId?: string; endpoint?: string };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
    }

    const sessionClient = await createServerClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const { userId, endpoint } = body;
    if (!userId || typeof userId !== 'string') {
      return NextResponse.json({ error: '`userId` is required.' }, { status: 400 });
    }
    if (userId !== user.id) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const supabase = getSupabaseAdmin();

    if (endpoint) {
      const { data: rows } = await supabase
        .from('push_subscriptions')
        .select('id, subscription')
        .eq('user_id', userId);

      const match = rows?.find(
        /**
         * Finds the subscription row whose endpoint matches the requested `endpoint` to delete.
         *
         * @param r - Database row from `push_subscriptions`.
         * @returns `true` if the row's subscription endpoint equals `endpoint`.
         */
        (r: any) => {
          const sub = parseSubscriptionSafe(r.subscription);
          return sub?.endpoint === endpoint;
        }
      );

      if (match) {
        await supabase.from('push_subscriptions').delete().eq('id', match.id);
      }
    } else {
      // Remove all subscriptions for user if no endpoint specified
      await supabase.from('push_subscriptions').delete().eq('user_id', userId);
    }

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    console.error('[DELETE /api/notifications] Error:', err);
    const msg = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
