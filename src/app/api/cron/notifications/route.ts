import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { safeSecretEqual } from '@/lib/security-utils';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { dispatchDueScheduledNotifications } from '@/lib/notification-dispatcher';
import { recordCronStatus } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const maxDuration = 60;

/**
 * Processes all due pending entries from `scheduled_notifications` and delivers
 * each reminder directly to the user's connected Telegram chat.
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

  const summary = await dispatchDueScheduledNotifications(supabase, scopedUserId);
  if (!scopedUserId) {
    await recordCronStatus(
      'notifications',
      true,
      summary.total === 0
        ? 'No pending notifications due'
        : `Sent ${summary.sentCount}/${summary.total} notification(s)`
    );
  }
  if (summary.total === 0) {
    return NextResponse.json({
      message: 'No pending scheduled notifications due at this time.',
      processed: 0,
      timestamp: new Date().toISOString(),
    });
  }

  return NextResponse.json({
    message: `Processed ${summary.total} due Telegram notification(s).`,
    sentCount: summary.sentCount,
    total: summary.total,
    latencyMs: Date.now() - startTime,
    results: summary.results,
    timestamp: new Date().toISOString(),
  });
}

export async function GET(req: NextRequest) {
  return processDueNotifications(req);
}

export async function POST(req: NextRequest) {
  return processDueNotifications(req);
}
