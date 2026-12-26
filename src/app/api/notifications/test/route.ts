import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { sendUserTelegramNotification } from '@/lib/telegram-notify';

export const dynamic = 'force-dynamic';

/**
 * POST /api/notifications/test
 * Sends a live test alert directly to the signed-in user's connected Telegram chat.
 */
export async function POST(req: NextRequest) {
  const startTime = Date.now();
  try {
    const body = await req.json().catch(() => ({}));
    const sessionClient = await createServerClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const title =
      typeof body?.title === 'string' && body.title.trim()
        ? body.title.trim()
        : 'Evolve Telegram Alert Test';
    const message =
      typeof body?.message === 'string' && body.message.trim()
        ? body.message.trim()
        : 'All Evolve reminders and notifications are now routed straight to Telegram!';

    const supabase = getSupabaseAdmin({ requireServiceRole: true });
    const result = await sendUserTelegramNotification({
      supabase,
      userId: user.id,
      userEmail: user.email,
      title,
      message,
      category: 'info',
      actionUrl: '/settings',
    });

    if (!result.sent) {
      return NextResponse.json(
        {
          success: false,
          error:
            result.skippedReason === 'missing_bot_token'
              ? 'TELEGRAM_BOT_TOKEN is not configured on the server.'
              : 'No Telegram chat ID linked to your profile yet. Link your Chat ID under Settings -> Telegram Chief of Staff.',
          skippedReason: result.skippedReason,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      channel: 'telegram',
      latencyMs: Date.now() - startTime,
    });
  } catch (err: unknown) {
    console.error('[api/notifications/test] Error:', err);
    return NextResponse.json({ success: false, error: 'Test notification failed.' }, { status: 500 });
  }
}
