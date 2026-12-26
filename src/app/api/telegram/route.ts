import { NextRequest, NextResponse } from 'next/server';
import { safeSecretEqual } from '@/lib/security-utils';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import {
  getPlatformSettings,
  isFeatureEnabledForUser,
  isUserAccountLocked,
} from '@/lib/platform-controls';
import { isOwnerUser } from '@/lib/admin-auth';
import { fetchUserPlatformData } from '@/lib/user-context';
import {
  buildTelegramWelcomeGuide,
  DEFAULT_HOME_KEYBOARD,
  handleFastTelegramCommand,
  handleTelegramCallbackQuery,
  handleTelegramDocumentMessage,
  handleTelegramPhotoMessage,
  handleTelegramVoiceMessage,
  isTelegramChatAllowed,
  resolveTelegramOwnerUserId,
  resolveTelegramUserIdForChat,
  sendTelegramMarkdown,
} from '@/lib/telegram-actions';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Strips Markdown control characters from Telegram display names. */
function cleanMdForStart(raw: string): string {
  return String(raw || '').replace(/[*_`[\]]/g, '');
}

/**
 * Resolves a trusted same-origin base URL strictly from verified server environment variables
 * (never from the untrusted client `Host` header) to prevent SSRF and secret leakage.
 */
function getTrustedInternalOrigin(): string | null {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (siteUrl && /^https?:\/\//i.test(siteUrl)) {
    return siteUrl.replace(/\/+$/, '');
  }
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    return `https://${vercelUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }
  if (process.env.NODE_ENV !== 'production') {
    return `http://127.0.0.1:${process.env.PORT || 3000}`;
  }
  return null;
}

/**
 * Forwards an open-ended natural language request (typed or voice transcript)
 * to the internal `/api/ai` endpoint with full owner `userId` and live platform
 * context so every database tool (`create_task`, `complete_habit`, etc.) works cleanly.
 */
async function forwardToInternalAi(
  token: string,
  chatId: number | string,
  text: string,
  senderName: string,
  supabaseAdmin: any,
  ownerUserId: string | null
): Promise<boolean> {
  const trustedOrigin = getTrustedInternalOrigin();
  const internalSecret = process.env.CRON_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!trustedOrigin || !internalSecret) {
    await sendTelegramMarkdown(token, chatId, '⚠️ Internal AI bridge is not configured.');
    return false;
  }

  let userContext: any = undefined;
  if (supabaseAdmin && ownerUserId) {
    try {
      userContext = await fetchUserPlatformData(supabaseAdmin, ownerUserId, text);
    } catch (ctxErr) {
      console.warn('[/api/telegram] Context load warning:', ctxErr);
    }
  }

  const aiRes = await fetch(`${trustedOrigin}/api/ai`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-internal-secret': internalSecret,
    },
    body: JSON.stringify({
      messages: [{ role: 'user', content: text }],
      persona: 'executive-assistant',
      userName: senderName,
      userId: ownerUserId || undefined,
      userContext,
    }),
  });

  if (aiRes.ok) {
    const aiData = await aiRes.json();
    let replyText = aiData.reply || 'Action processed.';
    if (aiData.action?.message) {
      replyText += `\n\n✅ *${aiData.action.message}*`;
    }
    await sendTelegramMarkdown(token, chatId, replyText);
    return true;
  }

  await sendTelegramMarkdown(
    token,
    chatId,
    '⚠️ Sorry, I could not process your request right now. Please try again in a moment.'
  );
  return false;
}

/**
 * Verifies whether a resolved Evolve user currently has permission to use the
 * Telegram Bot (checks user lock, global maintenance mode, and `telegram_bot` flag).
 */
async function getTelegramBlockedMessage(
  supabaseAdmin: any,
  userId: string
): Promise<string | null> {
  try {
    const [settings, userRes] = await Promise.all([
      getPlatformSettings({ bypassCache: true }),
      supabaseAdmin?.auth?.admin?.getUserById
        ? supabaseAdmin.auth.admin.getUserById(userId)
        : Promise.resolve({ data: { user: null } }),
    ]);
    const authUser = userRes?.data?.user || { id: userId };
    if (isOwnerUser(authUser)) return null;

    const lockInfo = isUserAccountLocked(authUser);
    if (lockInfo.locked) {
      return `⛔ ${lockInfo.reason}`;
    }
    if (settings.maintenance_mode) {
      return `🛠️ ${settings.maintenance_message || 'Evolve is undergoing scheduled maintenance.'}`;
    }
    if (!isFeatureEnabledForUser(settings, 'telegram_bot', authUser)) {
      return '⏸️ Telegram Bot access is temporarily disabled or restricted by the administrator.';
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Handles `POST /api/telegram`, the upgraded 2-way Telegram Chief of Staff webhook.
 * Supports:
 * - Interactive inline button taps (`callback_query`)
 * - Voice messages (`message.voice` / `message.audio`) transcribed via Groq Whisper
 * - Photo scans (`message.photo`) for receipts, study notes, or syllabi via Gemini Vision
 * - Fast deterministic commands across Tasks, Habits, Finance, Exams, Dopamine XP, Planner, Notes & Reminders
 * - Open-ended AI Assistant fallback with full autonomous DB tool execution
 *
 * @param req - Incoming Telegram webhook `NextRequest`.
 * @returns JSON status response.
 */
export async function POST(req: NextRequest) {
  try {
    const token = process.env.TELEGRAM_BOT_TOKEN;

    if (!token) {
      return NextResponse.json({
        status: 'warning',
        message: 'TELEGRAM_BOT_TOKEN is not configured.',
      });
    }

    const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return NextResponse.json(
        { error: 'TELEGRAM_WEBHOOK_SECRET is not configured.' },
        { status: 503 }
      );
    }

    const incomingSecret = req.headers.get('x-telegram-bot-api-secret-token');
    if (!safeSecretEqual(webhookSecret, incomingSecret)) {
      return NextResponse.json({ error: 'Unauthorized Telegram webhook.' }, { status: 401 });
    }

    const body = await req.json();

    let supabaseAdmin: any = null;
    try {
      supabaseAdmin = getSupabaseAdmin({ requireServiceRole: true });
    } catch (err) {
      console.warn('[/api/telegram] Admin client unavailable:', err);
    }

    // 1. Handle Inline Keyboard button taps (callback_query)
    if (body?.callback_query) {
      const cb = body.callback_query;
      const cbChatId = cb.message?.chat?.id;
      const targetUserId =
        supabaseAdmin && cbChatId
          ? await resolveTelegramUserIdForChat(supabaseAdmin, cbChatId)
          : null;
      if (cbChatId && !targetUserId && !isTelegramChatAllowed(cbChatId)) {
        return NextResponse.json({ error: 'Forbidden Telegram chat.' }, { status: 403 });
      }
      if (supabaseAdmin && targetUserId) {
        const blockedMsg = await getTelegramBlockedMessage(supabaseAdmin, targetUserId);
        if (blockedMsg) {
          if (cbChatId) await sendTelegramMarkdown(token, cbChatId, blockedMsg);
          return NextResponse.json({ status: 'blocked', mode: 'callback_query' });
        }
        const senderName = String(cb.from?.first_name || 'User').slice(0, 80);
        await handleTelegramCallbackQuery(token, supabaseAdmin, targetUserId, cb, senderName);
      }
      return NextResponse.json({ status: 'ok', mode: 'callback_query' });
    }

    const message = body?.message;
    if (!message || !message.chat?.id) {
      return NextResponse.json({ status: 'ignored' });
    }

    const chatId = message.chat.id;
    const senderName = String(message.from?.first_name || 'User').slice(0, 80);
    const rawIncomingText = typeof message.text === 'string' ? message.text.trim() : '';

    // 1b. Handle 1-tap Telegram account linking deep links: `/start link_<token>`
    if (/^\/start\s+link_[a-zA-Z0-9_-]{8,128}$/.test(rawIncomingText) && supabaseAdmin) {
      const linkToken = rawIncomingText.replace(/^\/start\s+link_/, '').trim();
      const { data: tokenRow } = await supabaseAdmin
        .from('telegram_link_tokens')
        .select('token, user_id, expires_at')
        .eq('token', linkToken)
        .maybeSingle();

      if (!tokenRow || Date.parse(tokenRow.expires_at) <= Date.now()) {
        await sendTelegramMarkdown(
          token,
          chatId,
          '⚠️ That link token has expired or is invalid. Open *Settings → Telegram Assistant* in Evolve and tap Connect again.'
        );
        return NextResponse.json({ status: 'ok', mode: 'link-expired' });
      }

      const { error: bindErr } = await supabaseAdmin
        .from('profiles')
        .update({
          telegram_chat_id: String(chatId),
          updated_at: new Date().toISOString(),
        })
        .eq('id', tokenRow.user_id);

      await supabaseAdmin.from('telegram_link_tokens').delete().eq('token', linkToken);

      if (bindErr) {
        const isDuplicate = bindErr.code === '23505';
        await sendTelegramMarkdown(
          token,
          chatId,
          isDuplicate
            ? '⚠️ This Telegram chat is already connected to a different Evolve account. Unlink it there first.'
            : '⚠️ Could not connect your Telegram right now. Please try again.'
        );
        return NextResponse.json({ status: 'ok', mode: 'link-error' });
      }

      await sendTelegramMarkdown(
        token,
        chatId,
        `✅ *Telegram Connected Securely!*\n\n${buildTelegramWelcomeGuide(senderName, chatId)}`,
        DEFAULT_HOME_KEYBOARD
      );
      return NextResponse.json({ status: 'ok', mode: 'link-success' });
    }

    const ownerUserId = supabaseAdmin
      ? await resolveTelegramUserIdForChat(supabaseAdmin, chatId)
      : null;

    // Allow unlinked users to run /start cleanly so they receive their Chat ID to link in Settings
    if (!ownerUserId) {
      const rawText = rawIncomingText;
      if (rawText === '/start' || rawText === '/help') {
        const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://bibo-platform.vercel.app').replace(
          /\/+$/,
          ''
        );
        await sendTelegramMarkdown(
          token,
          chatId,
          `👋 *Welcome to Evolve, ${cleanMdForStart(senderName)}!*\n\n🆔 *Your Telegram Chat ID:* \`${chatId}\`\n\nUse *Connect in 1 Tap* or paste this Chat ID inside *Settings → Telegram Assistant* at ${siteUrl}/settings to link your account!`
        );
        return NextResponse.json({ status: 'ok', mode: 'link-prompt' });
      }
      if (!isTelegramChatAllowed(chatId)) {
        return NextResponse.json({ error: 'Forbidden Telegram chat.' }, { status: 403 });
      }
    }

    if (supabaseAdmin && ownerUserId) {
      const blockedMsg = await getTelegramBlockedMessage(supabaseAdmin, ownerUserId);
      if (blockedMsg) {
        await sendTelegramMarkdown(token, chatId, blockedMsg);
        return NextResponse.json({ status: 'blocked', mode: 'message' });
      }
    }

    // 2. Handle Voice / Audio messages via Groq Whisper + Brain-Dump / AI
    const voiceObj = message.voice || message.audio;
    if (voiceObj?.file_id && supabaseAdmin && ownerUserId) {
      try {
        const { handled, transcript } = await handleTelegramVoiceMessage(
          token,
          supabaseAdmin,
          ownerUserId,
          voiceObj.file_id,
          senderName,
          chatId
        );
        if (!handled && transcript) {
          await forwardToInternalAi(token, chatId, transcript, senderName, supabaseAdmin, ownerUserId);
        }
      } catch (voiceErr: unknown) {
        console.error('[/api/telegram] Voice processing error:', voiceErr);
        await sendTelegramMarkdown(
          token,
          chatId,
          '⚠️ Voice processing error: Could not transcribe audio right now. Please try a clearer clip or text message.'
        );
      }
      return NextResponse.json({ status: 'ok', mode: 'voice' });
    }

    // 3. Handle Photo uploads (Receipt OCR / Note Scan / Syllabus Import)
    if (Array.isArray(message.photo) && message.photo.length > 0 && supabaseAdmin && ownerUserId) {
      const bestPhoto = message.photo[message.photo.length - 1];
      const caption = typeof message.caption === 'string' ? message.caption : '';
      try {
        await handleTelegramPhotoMessage(
          token,
          supabaseAdmin,
          ownerUserId,
          bestPhoto.file_id,
          caption,
          chatId
        );
      } catch (photoErr: unknown) {
        console.error('[/api/telegram] Photo scan error:', photoErr);
        await sendTelegramMarkdown(
          token,
          chatId,
          '⚠️ Photo scan error: Could not analyze image right now. Please try another photo.'
        );
      }
      return NextResponse.json({ status: 'ok', mode: 'photo' });
    }

    // 3b. Handle Document uploads (External 2027 Year Plan PDF / Markdown / Text)
    if (message.document?.file_id && supabaseAdmin && ownerUserId) {
      const doc = message.document;
      const caption = typeof message.caption === 'string' ? message.caption : '';
      try {
        await handleTelegramDocumentMessage(
          token,
          supabaseAdmin,
          ownerUserId,
          doc.file_id,
          String(doc.file_name || 'plan.pdf'),
          String(doc.mime_type || ''),
          Number(doc.file_size || 0),
          caption,
          chatId
        );
      } catch (docErr: unknown) {
        console.error('[/api/telegram] Document import error:', docErr);
        await sendTelegramMarkdown(
          token,
          chatId,
          '⚠️ Document import error: Could not parse this Year Plan document right now.'
        );
      }
      return NextResponse.json({ status: 'ok', mode: 'document' });
    }

    // 4. Handle Text messages & Commands
    if (typeof message.text !== 'string' || !message.text.trim()) {
      return NextResponse.json({ status: 'ignored' });
    }

    const text = message.text.trim().slice(0, 4000);

    if (supabaseAdmin && ownerUserId) {
      const fastResp = await handleFastTelegramCommand(
        supabaseAdmin,
        ownerUserId,
        text,
        senderName,
        chatId
      );
      if (fastResp) {
        await sendTelegramMarkdown(token, chatId, fastResp.text, fastResp.replyMarkup);
        return NextResponse.json({ status: 'ok', mode: 'fast-command' });
      }
    } else if (text === '/start') {
      await sendTelegramMarkdown(
        token,
        chatId,
        `👋 Hello ${senderName}! Your Chat ID: \`${chatId}\`\nReply \`/status\`, \`spent 45 food\`, \`done 1\`, or send a voice note / receipt photo!`
      );
      return NextResponse.json({ status: 'ok' });
    }

    // 5. Open-ended AI Assistant fallback with full platform context + write tools
    await forwardToInternalAi(token, chatId, text, senderName, supabaseAdmin, ownerUserId);
    return NextResponse.json({ status: 'ok', mode: 'ai-chat' });
  } catch (err: unknown) {
    console.error('[/api/telegram] Error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * Handles `GET /api/telegram` as a minimal liveness endpoint.
 */
export async function GET() {
  return NextResponse.json({ ok: true });
}
