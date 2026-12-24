import { NextRequest, NextResponse } from 'next/server';
import { safeSecretEqual } from '@/lib/security-utils';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { fetchUserPlatformData } from '@/lib/user-context';
import {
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
    const ownerUserId = supabaseAdmin
      ? await resolveTelegramUserIdForChat(supabaseAdmin, chatId)
      : null;

    // Allow unlinked users to run /start cleanly so they receive their Chat ID to link in Settings
    if (!ownerUserId) {
      const rawText = typeof message.text === 'string' ? message.text.trim() : '';
      if (rawText === '/start' || rawText === '/help') {
        const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://bibo-platform.vercel.app').replace(
          /\/+$/,
          ''
        );
        await sendTelegramMarkdown(
          token,
          chatId,
          `👋 *Welcome to Evolve, ${senderName}!*\n\n🆔 *Your Telegram Chat ID:* \`${chatId}\`\n\nPaste this Chat ID inside *Settings → Telegram Scheduler* at ${siteUrl}/settings to link your account and customize your scheduled briefings!`
        );
        return NextResponse.json({ status: 'ok', mode: 'link-prompt' });
      }
      if (!isTelegramChatAllowed(chatId)) {
        return NextResponse.json({ error: 'Forbidden Telegram chat.' }, { status: 403 });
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
      } catch (voiceErr: any) {
        await sendTelegramMarkdown(
          token,
          chatId,
          `⚠️ Voice processing error: ${voiceErr?.message || 'Could not transcribe audio.'}`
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
      } catch (photoErr: any) {
        await sendTelegramMarkdown(
          token,
          chatId,
          `⚠️ Photo scan error: ${photoErr?.message || 'Could not analyze image.'}`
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
      } catch (docErr: any) {
        await sendTelegramMarkdown(
          token,
          chatId,
          `⚠️ Document import error: ${docErr?.message || 'Could not parse Year Plan PDF.'}`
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
 * Handles `GET /api/telegram` as a health-check endpoint confirming the webhook route is active.
 */
export async function GET() {
  return NextResponse.json({
    status: 'online',
    description: 'Evolve Platform Telegram Chief of Staff webhook is live.',
  });
}
