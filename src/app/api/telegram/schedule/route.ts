import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { enforcePlatformFeatureAccess } from '@/lib/platform-controls';
import { getSupabaseAdmin, hasValidServiceRoleKey } from '@/lib/supabase-admin';
import { buildCustomTelegramMessage, sendTelegramMarkdown } from '@/lib/telegram-actions';
import { resolveUserTelegramChatId } from '@/lib/telegram-notify';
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
    const gate = await enforcePlatformFeatureAccess({
      user,
      featureKey: 'telegram_bot',
      bypassCache: true,
    });
    if (gate) return gate;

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

    const ownerFallbackChat = isOwnerUser(user)
      ? process.env.TELEGRAM_DEFAULT_CHAT_ID?.trim() || null
      : null;

    let linkUrl = 'https://t.me/bibo_platform1522_bot';
    if (hasValidServiceRoleKey()) {
      try {
        const admin = getSupabaseAdmin({ requireServiceRole: true });
        const token = crypto.randomBytes(12).toString('hex');
        const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
        await admin.from('telegram_link_tokens').delete().eq('user_id', user.id);
        await admin.from('telegram_link_tokens').insert({
          token,
          user_id: user.id,
          expires_at: expiresAt,
        });
        linkUrl = `https://t.me/bibo_platform1522_bot?start=link_${token}`;
      } catch {
        // Fallback to standard bot URL
      }
    }

    return NextResponse.json({
      chatId: profile?.telegram_chat_id || ownerFallbackChat || '',
      timezone: profile?.telegram_timezone || 'Africa/Cairo',
      botUsername: 'bibo_platform1522_bot',
      linkUrl,
      botConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
      schedules: schedules || [],
    });
  } catch (err: unknown) {
    console.error('[/api/telegram/schedule GET] Error:', err);
    return NextResponse.json(
      { error: 'Failed to load Telegram schedules.' },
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
    const gate = await enforcePlatformFeatureAccess({
      user,
      featureKey: 'telegram_bot',
      bypassCache: true,
    });
    if (gate) return gate;

    const body = await req.json().catch(() => ({}));
    const chatId = typeof body?.chatId === 'string' ? body.chatId.trim().slice(0, 64) : '';
    const verificationCode =
      typeof body?.verificationCode === 'string' ? body.verificationCode.trim() : '';
    const timezone =
      typeof body?.timezone === 'string' && body.timezone.trim()
        ? body.timezone.trim().slice(0, 64)
        : 'Africa/Cairo';

    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('telegram_chat_id')
      .eq('id', user.id)
      .maybeSingle();

    const currentChatId = String(existingProfile?.telegram_chat_id || '').trim();
    const isUnlinking = chatId === '';
    const isUnchanged = chatId === currentChatId;
    const isOwnerUsingEnvChat =
      isOwnerUser(user) &&
      Boolean(process.env.TELEGRAM_DEFAULT_CHAT_ID?.trim()) &&
      chatId === process.env.TELEGRAM_DEFAULT_CHAT_ID?.trim();

    if (!isUnlinking && !isUnchanged && !isOwnerUsingEnvChat) {
      if (!/^-?\d{5,20}$/.test(chatId)) {
        return NextResponse.json(
          { error: 'Telegram Chat ID must be a valid numeric ID (send /start to the bot).' },
          { status: 400 }
        );
      }

      const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
      if (token && hasValidServiceRoleKey()) {
        const admin = getSupabaseAdmin({ requireServiceRole: true });

        // Check if Chat ID is already bound to another Evolve account
        const { data: taken } = await admin
          .from('profiles')
          .select('id')
          .eq('telegram_chat_id', chatId)
          .neq('id', user.id)
          .maybeSingle();

        if (taken) {
          return NextResponse.json(
            { error: 'That Telegram Chat ID is already connected to another Evolve account.' },
            { status: 409 }
          );
        }

        if (!verificationCode) {
          const otp = String(crypto.randomInt(100000, 999999));
          const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
          await admin.from('telegram_link_tokens').delete().eq('user_id', user.id);
          await admin.from('telegram_link_tokens').insert({
            token: otp,
            user_id: user.id,
            pending_chat_id: chatId,
            expires_at: expiresAt,
          });

          const sentOtp = await sendTelegramMarkdown(
            token,
            chatId,
            `🔐 *Evolve Verification Code:* \`${otp}\`\n\nEnter this 6-digit code in *Settings → Telegram Assistant* within 10 minutes to connect this chat.`
          );
          if (!sentOtp) {
            return NextResponse.json(
              {
                error:
                  'Could not message that Chat ID. Make sure you pressed Start on @bibo_platform1522_bot first (or use Connect in 1 Tap).',
              },
              { status: 400 }
            );
          }

          // Save timezone update immediately while awaiting OTP confirmation
          await supabase
            .from('profiles')
            .update({ telegram_timezone: timezone, updated_at: new Date().toISOString() })
            .eq('id', user.id);

          return NextResponse.json({
            verificationRequired: true,
            timezone,
            message: 'Sent a 6-digit verification code to your Telegram! Enter it below to confirm.',
          });
        }

        const { data: codeRow } = await admin
          .from('telegram_link_tokens')
          .select('token, pending_chat_id, expires_at')
          .eq('user_id', user.id)
          .eq('token', verificationCode)
          .eq('pending_chat_id', chatId)
          .maybeSingle();

        if (!codeRow || Date.parse(codeRow.expires_at) <= Date.now()) {
          return NextResponse.json(
            { error: 'Invalid or expired verification code. Click Save Connection to send a fresh code.' },
            { status: 400 }
          );
        }

        await admin.from('telegram_link_tokens').delete().eq('token', verificationCode);
      }
    }

    const { error } = await supabase
      .from('profiles')
      .update({
        telegram_chat_id: chatId || null,
        telegram_timezone: timezone,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) {
      if (error.code === '23505') {
        return NextResponse.json(
          { error: 'That Telegram Chat ID is already connected to another Evolve account.' },
          { status: 409 }
        );
      }
      throw error;
    }
    return NextResponse.json({ ok: true, chatId, timezone });
  } catch (err: unknown) {
    console.error('[/api/telegram/schedule PATCH] Error:', err);
    return NextResponse.json(
      { error: 'Failed to update Telegram profile.' },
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
    const gate = await enforcePlatformFeatureAccess({
      user,
      featureKey: 'telegram_bot',
      bypassCache: true,
    });
    if (gate) return gate;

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
      const targetChatId = await resolveUserTelegramChatId({
        supabase,
        userId: user.id,
        userEmail: user.email,
        prefetchedChatId: profile?.telegram_chat_id,
      });

      if (!token || !targetChatId) {
        return NextResponse.json(
          { error: 'Connect and verify your Telegram Chat ID first to send messages.' },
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
      { error: 'Failed to save schedule.' },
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
    const gate = await enforcePlatformFeatureAccess({
      user,
      featureKey: 'telegram_bot',
      bypassCache: true,
    });
    if (gate) return gate;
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
    console.error('[/api/telegram/schedule DELETE] Error:', err);
    return NextResponse.json(
      { error: 'Delete failed.' },
      { status: 500 }
    );
  }
}
