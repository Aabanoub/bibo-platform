import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { dispatchDueScheduledNotifications } from '@/lib/notification-dispatcher';
import { dispatchDueTelegramSchedules } from '@/lib/telegram-actions';
import { releaseDueNewYearPlans } from '@/lib/new-year-release';
import {
  recordAuditLog,
  recordCronStatus,
  sendOwnerTelegramAlert,
} from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/owner/cron-run
 * Allows the verified owner to manually trigger scheduled background dispatchers
 * or send a test Owner Telegram alert directly from `/owner`.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    if (!isOwnerUser(user)) {
      return NextResponse.json({ error: 'Forbidden. Owner access required.' }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    const job = body?.job as 'daily_summary' | 'notifications' | 'test_alert' | undefined;
    const actorEmail = user.email || 'owner';

    if (job === 'test_alert') {
      const sent = await sendOwnerTelegramAlert(
        `Evolve Owner Control Test\nTriggered by ${actorEmail} at ${new Date().toISOString()}`
      );
      if (!sent) {
        return NextResponse.json(
          { error: 'Telegram alert failed. Check TELEGRAM_BOT_TOKEN and Owner Chat ID.' },
          { status: 400 }
        );
      }
      await recordAuditLog({
        actorEmail,
        action: 'cron_test_alert',
        targetType: 'telegram',
      });
      return NextResponse.json({ ok: true, message: 'Test alert sent to your Owner Telegram chat.' });
    }

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';

    if (job === 'notifications') {
      const summary = await dispatchDueScheduledNotifications(admin);
      const statusMsg =
        summary.total === 0
          ? 'No pending notifications due'
          : `Sent ${summary.sentCount}/${summary.total} notification(s)`;
      await recordCronStatus('notifications', true, statusMsg);
      await recordAuditLog({
        actorEmail,
        action: 'manual_cron_notifications',
        targetType: 'cron',
        details: { sentCount: summary.sentCount, total: summary.total },
      });
      return NextResponse.json({ ok: true, message: statusMsg });
    }

    if (job === 'daily_summary') {
      const [schedRes, nyRes] = await Promise.all([
        botToken ? dispatchDueTelegramSchedules(admin, botToken) : Promise.resolve({ sent: 0 }),
        releaseDueNewYearPlans(admin, botToken),
      ]);
      const statusMsg = `Schedules dispatched: ${schedRes.sent}, 2027 vault released: ${nyRes.launched}`;
      await recordCronStatus('daily_summary', true, statusMsg);
      await recordAuditLog({
        actorEmail,
        action: 'manual_cron_daily_summary',
        targetType: 'cron',
        details: { schedulesSent: schedRes.sent, vaultReleased: nyRes.launched },
      });
      return NextResponse.json({ ok: true, message: statusMsg });
    }

    return NextResponse.json({ error: 'Invalid cron job name.' }, { status: 400 });
  } catch (err: any) {
    console.error('[api/owner/cron-run POST] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to run owner maintenance task.' },
      { status: 500 }
    );
  }
}
