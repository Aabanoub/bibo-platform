import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { safeSecretEqual } from '@/lib/security-utils';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { isOwnerUser } from '@/lib/admin-auth';
import {
  sendUserTelegramNotification,
  type TelegramAlertCategory,
} from '@/lib/telegram-notify';

export const dynamic = 'force-dynamic';

/**
 * Checks whether a notification category is enabled in the user's metadata/DB preferences.
 */
function isCategoryEnabled(prefs: Record<string, any> | null | undefined, category?: string): boolean {
  if (!prefs) return true;
  if (category === 'task' && prefs.task_reminders === false) return false;
  if (category === 'countdown' && prefs.countdown_reminders === false) return false;
  if (category === 'finance' && prefs.finance_alerts === false) return false;
  if (category === 'salary' && prefs.salary_reminders === false) return false;
  if (category === 'habit' && prefs.habit_reminders === false) return false;
  if (category === 'ai' && prefs.ai_notifications === false) return false;
  return true;
}

/**
 * GET /api/notifications
 * Reports Telegram notification readiness and whether the signed-in user's profile
 * has a linked Telegram chat ID.
 */
export async function GET() {
  try {
    const sessionClient = await createServerClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const botConfigured = Boolean((process.env.TELEGRAM_BOT_TOKEN || '').trim());
    const supabase = getSupabaseAdmin({ requireServiceRole: true });
    const { data: profile } = await supabase
      .from('profiles')
      .select('telegram_chat_id')
      .eq('id', user.id)
      .maybeSingle();

    const linked = Boolean(
      profile?.telegram_chat_id ||
        (isOwnerUser(user) && process.env.TELEGRAM_DEFAULT_CHAT_ID)
    );

    return NextResponse.json({
      status: botConfigured ? 'healthy' : 'unconfigured',
      channel: 'telegram',
      linked,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[api/notifications GET] Error:', err);
    return NextResponse.json({ error: 'Failed to check notification status.' }, { status: 500 });
  }
}

/**
 * Shared Telegram notification handler used by both `POST` and `PUT /api/notifications`.
 */
async function dispatchTelegramAlert(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
    }

    const cronSecret = process.env.CRON_SECRET;
    const authHeader = req.headers.get('authorization');
    const isCronAuthorized = Boolean(
      cronSecret && safeSecretEqual(`Bearer ${cronSecret}`, authHeader)
    );

    let targetUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
    let userEmail: string | null = null;
    let userMetaPrefs: Record<string, any> | null = null;

    if (!isCronAuthorized) {
      const sessionClient = await createServerClient();
      const {
        data: { user },
      } = await sessionClient.auth.getUser();
      if (!user) {
        return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
      }
      if (targetUserId && targetUserId !== user.id) {
        return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
      }
      targetUserId = user.id;
      userEmail = user.email || null;
      userMetaPrefs =
        (user.user_metadata?.notification_preferences as Record<string, any> | undefined) || null;
    }

    if (!targetUserId) {
      return NextResponse.json({ error: '`userId` is required.' }, { status: 400 });
    }

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const category =
      typeof body.category === 'string'
        ? (body.category.trim() as TelegramAlertCategory)
        : 'reminder';
    const actionUrl = typeof body.actionUrl === 'string' ? body.actionUrl.trim() : '/';

    if (!title || !message) {
      return NextResponse.json(
        { error: '`title` and `message` are required.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin({ requireServiceRole: true });

    if (!userMetaPrefs) {
      const { data: prefRow } = await supabase
        .from('notification_preferences')
        .select(
          'task_reminders, countdown_reminders, finance_alerts, salary_reminders, habit_reminders, ai_notifications'
        )
        .eq('user_id', targetUserId)
        .maybeSingle();
      userMetaPrefs = prefRow || null;
    }

    if (!isCategoryEnabled(userMetaPrefs, category)) {
      return NextResponse.json({
        success: true,
        skipped: true,
        reason: `${category}_disabled`,
      });
    }

    const result = await sendUserTelegramNotification({
      supabase,
      userId: targetUserId,
      userEmail,
      title,
      message,
      category,
      actionUrl,
    });

    return NextResponse.json({
      success: true,
      channel: 'telegram',
      sent: result.sent,
      skippedReason: result.skippedReason || null,
    });
  } catch (err: unknown) {
    console.error('[api/notifications] Error:', err);
    return NextResponse.json({ error: 'Failed to dispatch notification.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return dispatchTelegramAlert(req);
}

export async function PUT(req: NextRequest) {
  return dispatchTelegramAlert(req);
}
