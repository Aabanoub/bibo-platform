import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { enforcePlatformFeatureAccess } from '@/lib/platform-controls';
import { buildLiveChiefOfStaffBriefing } from '@/lib/telegram-actions';
import { resolveUserTelegramChatId, sendUserTelegramNotification } from '@/lib/telegram-notify';
import { sendTelegramMarkdown } from '@/lib/telegram-client';

export const dynamic = 'force-dynamic';

/**
 * Returns a live Morning/Evening Chief of Staff executive digest preview and
 * Telegram bot configuration status for the signed-in user.
 *
 * @param req - Incoming Next.js GET request (`?mode=morning|evening`).
 * @returns JSON `{ briefing, mode, telegramConfigured, chatConfigured }`.
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    const gate = await enforcePlatformFeatureAccess({
      user,
      featureKey: 'telegram_bot',
      bypassCache: true,
    });
    if (gate) return gate;

    const { data: profile } = await supabase
      .from('profiles')
      .select('telegram_timezone')
      .eq('id', user.id)
      .maybeSingle();
    const tz = profile?.telegram_timezone || 'Africa/Cairo';

    const modeParam = req.nextUrl.searchParams.get('mode');
    const localHour = Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hour: 'numeric',
        hour12: false,
      }).format(new Date())
    );
    const mode: 'morning' | 'evening' =
      modeParam === 'morning' || modeParam === 'evening'
        ? modeParam
        : localHour >= 16
        ? 'evening'
        : 'morning';

    const userName =
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email?.split('@')[0] ||
      'Friend';

    const briefing = await buildLiveChiefOfStaffBriefing(supabase, user.id, mode, userName);
    const tokenConfigured = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
    const chatId = await resolveUserTelegramChatId({
      supabase,
      userId: user.id,
      userEmail: user.email,
    });

    return NextResponse.json({
      mode,
      briefing,
      telegramConfigured: tokenConfigured && Boolean(chatId),
      tokenConfigured,
      chatConfigured: Boolean(chatId),
    });
  } catch (err: unknown) {
    console.error('[GET /api/telegram/briefing] Error:', err);
    return NextResponse.json({ error: 'Failed to generate Chief of Staff preview.' }, { status: 500 });
  }
}

/**
 * Sends a live Morning or Evening Chief of Staff digest to the configured Telegram
 * chat for the authenticated user.
 *
 * @param req - Incoming Next.js POST request with optional `{ mode: 'morning' | 'evening' }`.
 * @returns JSON `{ sent, mode, briefing }` or descriptive configuration status.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    const gate = await enforcePlatformFeatureAccess({
      user,
      featureKey: 'telegram_bot',
      bypassCache: true,
    });
    if (gate) return gate;

    const body = await req.json().catch(() => ({}));
    const mode: 'morning' | 'evening' =
      body?.mode === 'morning' || body?.mode === 'evening' ? body.mode : 'morning';

    const userName =
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email?.split('@')[0] ||
      'Friend';

    const briefing = await buildLiveChiefOfStaffBriefing(supabase, user.id, mode, userName);
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const chatId = await resolveUserTelegramChatId({
      supabase,
      userId: user.id,
      userEmail: user.email,
    });

    if (!token || !chatId) {
      const missing: string[] = [];
      if (!token) missing.push('TELEGRAM_BOT_TOKEN');
      if (!chatId) missing.push('your linked Telegram Chat ID');
      return NextResponse.json(
        {
          sent: false,
          mode,
          briefing,
          error: !token
            ? `Missing ${missing.join(' and ')} on the server.`
            : 'No Telegram chat ID linked to your profile yet. Link your Telegram under Settings -> Telegram Assistant.',
        },
        { status: 400 }
      );
    }

    const sent = await sendTelegramMarkdown(token, chatId, briefing);
    if (!sent) {
      return NextResponse.json(
        { sent: false, mode, briefing, error: 'Telegram Bot API rejected the message.' },
        { status: 502 }
      );
    }

    return NextResponse.json({ sent: true, mode, briefing });
  } catch (err: unknown) {
    console.error('[POST /api/telegram/briefing] Error:', err);
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 });
  }
}
