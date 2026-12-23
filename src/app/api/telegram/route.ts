import { NextRequest, NextResponse } from 'next/server';
import { safeSecretEqual } from '@/lib/security-utils';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { fetchUserPlatformData } from '@/lib/user-context';
import {
  handleFastTelegramCommand,
  isTelegramChatAllowed,
  resolveTelegramOwnerUserId,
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
 * Handles `POST /api/telegram`, the incoming Telegram Bot webhook endpoint.
 *
 * Verifies `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, and optional
 * `TELEGRAM_ALLOWED_CHAT_IDS`, executes deterministic 2-way Chief of Staff commands
 * (`spent`, `earned`, `done`, `add`, `/status`, `/tasks`, `/balance`, `/briefing`)
 * directly against Supabase, and forwards open-ended messages to `/api/ai` hydrated
 * with the owner's live platform context.
 *
 * @param req - Incoming Telegram webhook `NextRequest`.
 * @returns JSON status `{ status: 'ok' | 'ignored' | 'warning' }` or an error response.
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
    const message = body?.message;

    if (!message || typeof message.text !== 'string' || !message.text.trim()) {
      return NextResponse.json({ status: 'ignored' });
    }

    const chatId = message.chat.id;
    if (!isTelegramChatAllowed(chatId)) {
      return NextResponse.json({ error: 'Forbidden Telegram chat.' }, { status: 403 });
    }

    const text = message.text.trim().slice(0, 4000);
    const senderName = String(message.from?.first_name || 'User').slice(0, 80);

    let supabaseAdmin: any = null;
    let ownerUserId: string | null = null;
    try {
      supabaseAdmin = getSupabaseAdmin({ requireServiceRole: true });
      ownerUserId = await resolveTelegramOwnerUserId(supabaseAdmin);
    } catch (err) {
      console.warn('[/api/telegram] Admin client unavailable:', err);
    }

    // 1. Fast deterministic 2-way Chief of Staff command path (0 AI cost)
    if (supabaseAdmin && ownerUserId) {
      const fastReply = await handleFastTelegramCommand(
        supabaseAdmin,
        ownerUserId,
        text,
        senderName,
        chatId
      );
      if (fastReply) {
        await sendTelegramMarkdown(token, chatId, fastReply);
        return NextResponse.json({ status: 'ok', mode: 'fast-command' });
      }
    } else if (text === '/start') {
      const welcome = `👋 Hello ${senderName}!\n\nWelcome to your *EVOLVE Life OS Assistant*.\nReply \`/status\`, \`spent 45 food\`, \`done 1\`, or ask me any question!`;
      await sendTelegramMarkdown(token, chatId, welcome);
      return NextResponse.json({ status: 'ok' });
    }

    // 2. Open-ended AI fallback with hydrated live user context
    const trustedOrigin = getTrustedInternalOrigin();
    const internalSecret = process.env.CRON_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!trustedOrigin || !internalSecret) {
      return NextResponse.json({ error: 'Internal AI bridge misconfigured.' }, { status: 500 });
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
    } else {
      await sendTelegramMarkdown(
        token,
        chatId,
        '⚠️ Sorry, I could not process your request at the moment. Please check your web dashboard.'
      );
    }

    return NextResponse.json({ status: 'ok' });
  } catch (err: unknown) {
    console.error('[/api/telegram] Error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * Handles `GET /api/telegram` as a health-check endpoint confirming the webhook route is active.
 *
 * @returns JSON `{ status: 'online', description }`.
 */
export async function GET() {
  return NextResponse.json({
    status: 'online',
    description: 'Evolve Platform Telegram Chief of Staff webhook is live.',
  });
}
