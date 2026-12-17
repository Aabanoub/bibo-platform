import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@/lib/supabase-server';
import webpush from 'web-push';
import { initWebPush, checkVapidStatus } from '@/lib/vapid';
import { parseSubscriptionSafe } from '@/lib/security-utils';

export const dynamic = 'force-dynamic';

/**
 * Creates a Supabase admin client using `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
 *
 * Throws if either required environment variable is missing.
 *
 * @returns A privileged Supabase client instance.
 */
function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('Missing Supabase admin environment variables.');
  }
  return createClient(url, serviceKey);
}

// ---------------------------------------------------------------------------
// POST /api/notifications/test — Comprehensive push diagnostics test trigger
// ---------------------------------------------------------------------------
/**
 * Handles `POST /api/notifications/test` to run a live Web Push diagnostic test for the signed-in user.
 *
 * Verifies VAPID configuration, initializes `web-push`, authenticates the user (`userId === user.id`),
 * loads their registered `push_subscriptions` (optionally filtered to `targetEndpoint`), sends a test
 * push notification to each matching device, and returns delivery counts, latency, and VAPID diagnostics.
 *
 * Side effects:
 * - Queries `push_subscriptions` in Supabase.
 * - Sends real Web Push notifications via `webpush.sendNotification`.
 *
 * @param req - Next.js request with `{ userId, title?, message?, targetEndpoint? }`.
 * @returns JSON test result with `success`, `sent`, `failed`, `total`, `latencyMs`, and `diagnostics`.
 */
export async function POST(req: NextRequest) {
  const startTime = Date.now();
  try {
    const vapidCheck = checkVapidStatus();
    if (!vapidCheck.isConfigured) {
      return NextResponse.json(
        {
          success: false,
          error: `Server VAPID misconfigured: ${vapidCheck.error}`,
          diagnostics: vapidCheck,
        },
        { status: 500 }
      );
    }

    initWebPush();

    let body: {
      userId?: string;
      title?: string;
      message?: string;
      targetEndpoint?: string;
    };

    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }

    const sessionClient = await createServerClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const { userId, title, message, targetEndpoint } = body;

    if (!userId) {
      return NextResponse.json({ error: '`userId` is required.' }, { status: 400 });
    }
    if (userId !== user.id) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const supabase = getSupabaseAdmin();

    const { data: subscriptions, error: subError } = await supabase
      .from('push_subscriptions')
      .select('id, subscription')
      .eq('user_id', userId);

    if (subError) {
      return NextResponse.json(
        { success: false, error: `Database error querying subscriptions: ${subError.message}` },
        { status: 500 }
      );
    }

    if (!subscriptions || subscriptions.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'No active push subscriptions found in database for your user account. Please tap "Enable Now" to register this device first.',
          subscriptionCount: 0,
        },
        { status: 404 }
      );
    }

    // Filter to specific endpoint if provided, or broadcast to all user devices
    let targetSubs = subscriptions;
    if (targetEndpoint) {
      const match = subscriptions.filter(
        /**
         * Matches stored subscription rows whose endpoint equals the requested `targetEndpoint`.
         *
         * @param s - Database row from `push_subscriptions`.
         * @returns `true` when the subscription endpoint matches `targetEndpoint`.
         */
        (s: any) => {
          const sub = parseSubscriptionSafe(s.subscription);
          return sub?.endpoint === targetEndpoint;
        }
      );
      if (match.length > 0) targetSubs = match;
    }

    const payload = JSON.stringify({
      title: title || '🧪 Evolve Push Test',
      body: message || 'Real-time Web Push delivered successfully via VAPID server!',
      url: '/settings',
      tag: 'evolve-test-bench',
      timestamp: Date.now(),
    });

    const dispatchResults = await Promise.allSettled(
      targetSubs.map(
        /**
         * Sends the test Web Push notification to a single target subscription with a 60-second TTL.
         *
         * @param row - Database row containing the target `PushSubscription`.
         * @returns Object `{ endpoint }` upon successful push delivery.
         */
        async (row) => {
          const sub = row.subscription as webpush.PushSubscription;
          await webpush.sendNotification(sub, payload, {
            urgency: 'high',
            TTL: 60, // 1 minute test TTL
          });
          return { endpoint: sub.endpoint };
        }
      )
    );

    const sent = dispatchResults.filter((r) => r.status === 'fulfilled').length;
    const errors = dispatchResults
      .filter((r) => r.status === 'rejected')
      .map((r: any) => r.reason?.message || String(r.reason));

    const latencyMs = Date.now() - startTime;

    if (sent === 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Push delivery failed: ${errors.join(', ')}`,
          sent: 0,
          total: targetSubs.length,
          latencyMs,
          diagnostics: {
            vapid: vapidCheck,
            registeredDevices: subscriptions.length,
          },
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      sent,
      failed: errors.length,
      total: targetSubs.length,
      latencyMs,
      message: `Successfully delivered push to ${sent} active device(s)!`,
      diagnostics: {
        vapid: vapidCheck,
        registeredDevices: subscriptions.length,
      },
    });
  } catch (err: unknown) {
    const latencyMs = Date.now() - startTime;
    console.error('[POST /api/notifications/test] Error:', err);
    const msg = err instanceof Error ? err.message : 'Internal test error';
    return NextResponse.json({ success: false, error: msg, latencyMs }, { status: 500 });
  }
}
