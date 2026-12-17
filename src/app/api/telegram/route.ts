import { NextRequest, NextResponse } from 'next/server';
import { safeSecretEqual } from '@/lib/security-utils';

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
 * Sends a Markdown-formatted reply message to a Telegram chat via the Telegram Bot API.
 *
 * Side effects:
 * - Makes an HTTP POST request to `https://api.telegram.org/bot<token>/sendMessage`.
 * - Logs any network or API error to the server console without throwing.
 *
 * @param token - Telegram bot authentication token.
 * @param chatId - Target Telegram chat ID.
 * @param text - Message body formatted with Telegram Markdown.
 * @returns Resolves when the Telegram API request completes.
 */
async function sendTelegramMessage(token: string, chatId: number | string, text: string) {
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
      }),
    });
  } catch (err) {
    console.error('Failed to send Telegram message:', err);
  }
}

/**
 * Handles `POST /api/telegram`, the incoming Telegram Bot webhook endpoint.
 *
 * Verifies `TELEGRAM_BOT_TOKEN` and optional `TELEGRAM_WEBHOOK_SECRET`, handles `/start`
 * with a welcome message, and forwards any other text message to the internal `/api/ai`
 * endpoint using `x-internal-secret`, then relays the AI reply (and executed action notice)
 * back to the Telegram user.
 *
 * Side effects:
 * - Calls `/api/ai` internally and sends replies via the Telegram Bot API.
 *
 * @param req - Incoming Telegram webhook `NextRequest` containing an update payload.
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
    const text = message.text.trim().slice(0, 4000);
    const senderName = String(message.from?.first_name || 'User').slice(0, 80);

    // Handle commands
    if (text === '/start') {
      const welcome = `👋 Hello ${senderName}!\n\nWelcome to your **EVOLVE Life OS Assistant**.\n\nYou can chat with me or send commands:\n- /balance — Check your current net balance\n- /tasks — View your open tasks\n- Or simply type: *"Spent $15 on lunch"* or *"Add task to call doctor"* and I will automatically update your platform database!`;
      await sendTelegramMessage(token, chatId, welcome);
      return NextResponse.json({ status: 'ok' });
    }

    // Call internal AI engine strictly via verified server origin (blocks Host-header SSRF)
    const trustedOrigin = getTrustedInternalOrigin();
    const internalSecret = process.env.CRON_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!trustedOrigin || !internalSecret) {
      return NextResponse.json({ error: 'Internal AI bridge misconfigured.' }, { status: 500 });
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
      }),
    });

    if (aiRes.ok) {
      const aiData = await aiRes.json();
      let replyText = aiData.reply || 'Action processed.';
      if (aiData.action?.message) {
        replyText += `\n\n✅ *${aiData.action.message}*`;
      }
      await sendTelegramMessage(token, chatId, replyText);
    } else {
      await sendTelegramMessage(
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
    description: 'Bibo Platform Telegram Webhook endpoint is live.',
  });
}
