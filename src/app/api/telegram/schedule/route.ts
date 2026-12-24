import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { buildCustomTelegramMessage, sendTelegramMarkdown } from '@/lib/telegram-actions';
import type { TelegramScheduleSections } from '@/types';

export const dynamic = 'force-dynamic';

const DEFAULT_SECTIONS: TelegramScheduleSections = {
  tasks: true,
  habits: true,
  schedule: true,
  finance: true,
  exams: true,
  ai_tip: true,
};

/**
 * Handles `GET /api/telegram/schedule` to load the signed-in user's linked Telegram
 * Chat ID, timezone, and all customizable scheduled Telegram messages.
 */
export async function GET() {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const [{ data: profile }, { data: schedules, error: schedErr }] = await Promise.all([
      supabase
        .from('profiles')
        .select('telegram_chat_id, telegram_timezone')
        .eq('id', user.id)
        .maybeSingle(),
      supabase
        .from('telegram_schedules')
        .select('*')
        .eq('user_id', user.id)
        .order('send_time', { ascending: true }),
    ]);

    if (schedErr) throw schedErr;

    const fallbackEnvChat = process.env.TELEGRAM_DEFAULT_CHAT_ID?.trim() || null;

    return NextResponse.json({
      chatId: profile?.telegram_chat_id || fallbackEnvChat || '',
      timezone: profile?.telegram_timezone || 'Africa/Cairo',
      botUsername: 'bibo_platform1522_bot',
      botConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
      schedules: schedules || [],
    });
  } catch (err: unknown) {
    console.error('[/api/telegram/schedule GET] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load Telegram schedules.' },
      { status: 500 }
    );
  }
}

/**
 * Handles `PATCH /api/telegram/schedule` to link or update the user's personal
 * Telegram Chat ID and default delivery timezone.
 */
export async function PATCH(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const chatId = typeof body?.chatId === 'string' ? body.chatId.trim().slice(0, 64) : '';
    const timezone =
      typeof body?.timezone === 'string' && body.timezone.trim()
        ? body.timezone.trim().slice(0, 64)
        : 'Africa/Cairo';

    const { error } = await supabase
      .from('profiles')
      .update({
        telegram_chat_id: chatId || null,
        telegram_timezone: timezone,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) throw error;
    return NextResponse.json({ ok: true, chatId, timezone });
  } catch (err: unknown) {
    console.error('[/api/telegram/schedule PATCH] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update Telegram profile.' },
      { status: 500 }
    );
  }
}

/**
 * Handles `POST /api/telegram/schedule` for creating/updating a scheduled message,
 * generating a live section-filtered message draft (`action: 'preview'`), or
 * sending a customized message right now (`action: 'send_now'`).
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

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'upsert');
    const sections: TelegramScheduleSections = {
      ...DEFAULT_SECTIONS,
      ...(body?.include_sections || {}),
    };

    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name, telegram_chat_id, telegram_timezone')
      .eq('id', user.id)
      .maybeSingle();

    const userName =
      profile?.full_name ||
      user.user_metadata?.full_name ||
      user.email?.split('@')[0] ||
      'Friend';

    if (action === 'preview') {
      const draft = await buildCustomTelegramMessage(supabase, user.id, userName, sections);
      return NextResponse.json({ draft });
    }

    if (action === 'send_now') {
      const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
      const targetChatId =
        (typeof body?.chatId === 'string' && body.chatId.trim()) ||
        profile?.telegram_chat_id ||
        process.env.TELEGRAM_DEFAULT_CHAT_ID?.trim();

      if (!token || !targetChatId) {
        return NextResponse.json(
          { error: 'Connect your Telegram Chat ID first to send messages.' },
          { status: 400 }
        );
      }

      const textToSend =
        typeof body?.custom_message === 'string' && body.custom_message.trim()
          ? body.custom_message.trim()
          : await buildCustomTelegramMessage(supabase, user.id, userName, sections);

      const sent = await sendTelegramMarkdown(token, targetChatId, textToSend);
      if (!sent) {
        return NextResponse.json(
          { error: 'Telegram rejected the message. Verify your Chat ID started the bot.' },
          { status: 502 }
        );
      }
      return NextResponse.json({ ok: true, sentText: textToSend });
    }

    // Create or update a saved schedule
    const label = String(body?.label || 'Daily Check-In').trim().slice(0, 80);
    const sendTimeRaw = String(body?.send_time || '08:00').trim();
    const sendTime = /^\d{2}:\d{2}$/.test(sendTimeRaw) ? sendTimeRaw : '08:00';
    const timezone = String(body?.timezone || profile?.telegram_timezone || 'Africa/Cairo').slice(0, 64);
    const daysMode = ['daily', 'weekdays', 'weekends', 'once'].includes(body?.days_mode)
      ? body.days_mode
      : 'daily';
    const targetDate = daysMode === 'once' && body?.target_date ? String(body.target_date).slice(0, 10) : null;
    const messageMode = body?.message_mode === 'custom' ? 'custom' : 'auto';
    const customMessage =
      typeof body?.custom_message === 'string' ? body.custom_message.trim().slice(0, 3800) : null;
    const isActive = body?.is_active !== false;

    const payload = {
      user_id: user.id,
      label,
      send_time: sendTime,
      timezone,
      days_mode: daysMode,
      target_date: targetDate,
      include_sections: sections,
      message_mode: messageMode,
      custom_message: customMessage || null,
      is_active: isActive,
      updated_at: new Date().toISOString(),
    };

    if (body?.id) {
      const { data: updated, error } = await supabase
        .from('telegram_schedules')
        .update(payload)
        .eq('id', body.id)
        .eq('user_id', user.id)
        .select('*')
        .single();
      if (error) throw error;
      return NextResponse.json({ schedule: updated });
    }

    const { data: created, error } = await supabase
      .from('telegram_schedules')
      .insert(payload)
      .select('*')
      .single();
    if (error) throw error;
    return NextResponse.json({ schedule: created });
  } catch (err: unknown) {
    console.error('[/api/telegram/schedule POST] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save schedule.' },
      { status: 500 }
    );
  }
}

/** Handles `DELETE /api/telegram/schedule?id=...` to remove a scheduled message. */
export async function DELETE(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    const id = req.nextUrl.searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Schedule id is required.' }, { status: 400 });
    }

    const { error } = await supabase
      .from('telegram_schedules')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Delete failed.' },
      { status: 500 }
    );
  }
}
