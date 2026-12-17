import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

type CloudChannel = 'discord' | 'telegram' | 'whatsapp';

interface CloudSendPayload {
  channel?: CloudChannel;
  message?: string;
  // Discord
  webhookUrl?: string;
  username?: string;
  // Telegram
  botToken?: string;
  useServerTelegramBot?: boolean;
  chatId?: string;
  // WhatsApp Cloud API
  phoneNumberId?: string;
  accessToken?: string;
  recipientPhone?: string;
}

const DISCORD_WEBHOOK_REGEX = /^\/api\/webhooks\/\d{15,22}\/[A-Za-z0-9_-]{20,120}$/;
const TELEGRAM_TOKEN_REGEX = /^\d{6,16}:[A-Za-z0-9_-]{20,80}$/;
const PHONE_ID_REGEX = /^\d{5,25}$/;
const E164_DIGITS_REGEX = /^\d{7,18}$/;

/**
 * Validates that a supplied Discord webhook URL is strictly HTTPS targeting
 * official `discord.com` / `discordapp.com` webhook paths (prevents SSRF).
 *
 * @param rawUrl - Raw webhook URL submitted by the signed-in user.
 * @returns Normalized Discord webhook URL, or `null` when invalid.
 */
function parseSafeDiscordWebhookUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.port) return null;
    if (parsed.hostname !== 'discord.com' && parsed.hostname !== 'discordapp.com') {
      return null;
    }
    if (!DISCORD_WEBHOOK_REGEX.test(parsed.pathname)) return null;
    return `https://${parsed.hostname}${parsed.pathname}?wait=true`;
  } catch {
    return null;
  }
}

/**
 * Dispatches one message to a validated Discord channel webhook.
 *
 * @param webhookUrl - Verified official Discord webhook URL.
 * @param content - Message text (up to 2,000 characters).
 * @param username - Optional display name override.
 * @returns `{ ok, status, retryAfterMs?, error? }`.
 */
async function sendDiscordWebhookMessage(
  webhookUrl: string,
  content: string,
  username?: string
): Promise<{ ok: boolean; status: number; retryAfterMs?: number; error?: string }> {
  const safeUrl = parseSafeDiscordWebhookUrl(webhookUrl);
  if (!safeUrl) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid Discord Webhook URL. Expected https://discord.com/api/webhooks/...',
    };
  }

  const trimmedContent = content.slice(0, 2000);
  const res = await fetch(safeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content: trimmedContent,
      ...(username?.trim() ? { username: username.trim().slice(0, 80) } : {}),
    }),
  });

  if (res.status === 429) {
    const body = await res.json().catch(() => ({}));
    const retrySec = Number(body?.retry_after) || 1;
    return {
      ok: false,
      status: 429,
      retryAfterMs: Math.min(30_000, Math.ceil(retrySec * 1000)),
      error: `Discord rate limited; retry after ${retrySec.toFixed(1)}s`,
    };
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    return {
      ok: false,
      status: res.status,
      error: errBody?.message || `Discord returned HTTP ${res.status}`,
    };
  }

  return { ok: true, status: 200 };
}

/**
 * Dispatches one message via the official Telegram Bot `sendMessage` API.
 *
 * @param token - Telegram bot token (`<digits>:<secret>`).
 * @param chatId - Numeric Telegram chat ID or `@channel_username`.
 * @param text - Message text (up to 4,096 characters).
 * @returns `{ ok, status, retryAfterMs?, error? }`.
 */
async function sendTelegramBotMessage(
  token: string,
  chatId: string,
  text: string
): Promise<{ ok: boolean; status: number; retryAfterMs?: number; error?: string }> {
  const cleanToken = token.trim();
  if (!TELEGRAM_TOKEN_REGEX.test(cleanToken)) {
    return { ok: false, status: 400, error: 'Invalid Telegram Bot Token format.' };
  }

  const cleanChatId = chatId.trim();
  if (!/^(-?\d{5,20}|@[A-Za-z0-9_]{4,64})$/.test(cleanChatId)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid Telegram Chat ID (expected numeric ID or @username).',
    };
  }

  const res = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: cleanChatId,
      text: text.slice(0, 4096),
    }),
  });

  const data = await res.json().catch(() => ({}));

  if (res.status === 429 || data?.error_code === 429) {
    const retrySec = Number(data?.parameters?.retry_after) || 2;
    return {
      ok: false,
      status: 429,
      retryAfterMs: Math.min(30_000, retrySec * 1000),
      error: `Telegram rate limited; retry after ${retrySec}s`,
    };
  }

  if (!res.ok || !data?.ok) {
    return {
      ok: false,
      status: res.status || 400,
      error: data?.description || `Telegram returned HTTP ${res.status}`,
    };
  }

  return { ok: true, status: 200 };
}

/**
 * Dispatches one text message using Meta's official WhatsApp Business Cloud API.
 *
 * @param phoneNumberId - Meta WhatsApp Business Phone Number ID.
 * @param accessToken - Meta Graph API Bearer token.
 * @param recipientPhone - Recipient phone number in E.164 digits without `+`.
 * @param text - Message text (up to 4,096 characters).
 * @returns `{ ok, status, error? }`.
 */
async function sendWhatsAppCloudMessage(
  phoneNumberId: string,
  accessToken: string,
  recipientPhone: string,
  text: string
): Promise<{ ok: boolean; status: number; error?: string }> {
  const cleanPhoneId = phoneNumberId.trim();
  if (!PHONE_ID_REGEX.test(cleanPhoneId)) {
    return { ok: false, status: 400, error: 'Invalid WhatsApp Phone Number ID.' };
  }

  const cleanToken = accessToken.trim();
  if (cleanToken.length < 20 || /[\r\n]/.test(cleanToken)) {
    return { ok: false, status: 400, error: 'Invalid WhatsApp Cloud API Access Token.' };
  }

  const normalizedRecipient = recipientPhone.replace(/[^\d]/g, '');
  if (!E164_DIGITS_REGEX.test(normalizedRecipient)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid recipient phone number. Include country code digits (e.g. 201012345678).',
    };
  }

  const res = await fetch(`https://graph.facebook.com/v21.0/${cleanPhoneId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cleanToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: normalizedRecipient,
      type: 'text',
      text: { body: text.slice(0, 4096) },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      status: res.status || 400,
      error: data?.error?.message || `WhatsApp API returned HTTP ${res.status}`,
    };
  }

  return { ok: true, status: 200 };
}

/**
 * Handles `GET /api/auto-sender` to report Cloud API capabilities for signed-in users
 * (such as whether the built-in server `TELEGRAM_BOT_TOKEN` is configured, without exposing secrets).
 *
 * @returns JSON `{ authenticated, capabilities: { serverTelegramBot, channels } }`.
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

    return NextResponse.json({
      authenticated: true,
      capabilities: {
        serverTelegramBot: Boolean(process.env.TELEGRAM_BOT_TOKEN),
        channels: ['discord', 'telegram', 'whatsapp'],
      },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to read auto-sender capabilities.' }, { status: 500 });
  }
}

/**
 * Handles `POST /api/auto-sender` to send a single message via an official Cloud messaging API
 * (`discord`, `telegram`, or `whatsapp`) for the signed-in user across mobile and desktop browsers.
 *
 * Side effects:
 * - Authenticates caller via Supabase Auth (`createServerClient`).
 * - Dispatches one outbound HTTPS API request strictly to validated official endpoints.
 *
 * @param req - Next.js request with `{ channel, message, ...channelCredentials }`.
 * @returns JSON `{ ok: true }` on delivery, or an explicit error status (`400`/`401`/`429`/`500`).
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in.' }, { status: 401 });
    }

    let body: CloudSendPayload;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const channel = body.channel;
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!message) {
      return NextResponse.json({ error: 'Message text cannot be empty.' }, { status: 400 });
    }

    if (channel === 'discord') {
      const result = await sendDiscordWebhookMessage(
        body.webhookUrl || '',
        message,
        body.username
      );
      if (!result.ok) {
        return NextResponse.json(
          { ok: false, error: result.error, retryAfterMs: result.retryAfterMs },
          { status: result.status }
        );
      }
      return NextResponse.json({ ok: true, channel: 'discord' });
    }

    if (channel === 'telegram') {
      const resolvedToken = body.useServerTelegramBot
        ? process.env.TELEGRAM_BOT_TOKEN || ''
        : body.botToken || '';

      if (!resolvedToken) {
        return NextResponse.json(
          { ok: false, error: 'Telegram Bot Token is required (or server bot is not configured).' },
          { status: 400 }
        );
      }

      const result = await sendTelegramBotMessage(resolvedToken, body.chatId || '', message);
      if (!result.ok) {
        return NextResponse.json(
          { ok: false, error: result.error, retryAfterMs: result.retryAfterMs },
          { status: result.status }
        );
      }
      return NextResponse.json({ ok: true, channel: 'telegram' });
    }

    if (channel === 'whatsapp') {
      const result = await sendWhatsAppCloudMessage(
        body.phoneNumberId || '',
        body.accessToken || '',
        body.recipientPhone || '',
        message
      );
      if (!result.ok) {
        return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
      }
      return NextResponse.json({ ok: true, channel: 'whatsapp' });
    }

    return NextResponse.json(
      { ok: false, error: 'Unsupported channel. Choose discord, telegram, or whatsapp.' },
      { status: 400 }
    );
  } catch (err: unknown) {
    console.error('[/api/auto-sender] Error:', err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}
