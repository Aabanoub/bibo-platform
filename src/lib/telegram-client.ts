export interface TelegramInlineButton {
  text: string;
  callback_data: string;
}

export interface TelegramReplyMarkup {
  inline_keyboard: TelegramInlineButton[][];
}

/**
 * Resolves the target Telegram chat ID from environment variables
 * (`TELEGRAM_DEFAULT_CHAT_ID` or the first entry in `TELEGRAM_ALLOWED_CHAT_IDS`).
 */
export function getConfiguredTelegramChatId(): string | null {
  const direct = process.env.TELEGRAM_DEFAULT_CHAT_ID?.trim();
  if (direct) return direct;
  const allowlist = process.env.TELEGRAM_ALLOWED_CHAT_IDS?.trim();
  if (!allowlist) return null;
  const first = allowlist
    .split(',')
    .map((s) => s.trim())
    .find(Boolean);
  return first || null;
}

/**
 * Checks whether an incoming Telegram `chatId` is permitted when
 * `TELEGRAM_ALLOWED_CHAT_IDS` is configured.
 */
export function isTelegramChatAllowed(chatId: string | number): boolean {
  const allowlist = process.env.TELEGRAM_ALLOWED_CHAT_IDS?.trim();
  if (!allowlist) return true;
  const allowed = allowlist
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return allowed.includes(String(chatId));
}

/**
 * Sends a Markdown-formatted message (with optional Inline Keyboard buttons) via
 * the Telegram Bot API, automatically retrying as plain text if Markdown entity
 * parsing fails (`HTTP 400`) so user alerts are never dropped silently.
 */
export async function sendTelegramMarkdown(
  token: string,
  chatId: number | string,
  text: string,
  replyMarkup?: TelegramReplyMarkup
): Promise<boolean> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
    if (res.ok) return true;

    // Fallback to plain text if Markdown syntax in user text caused Telegram HTTP 400
    if (res.status === 400) {
      const plainText = text.replace(/[*_`[\]]/g, '');
      const fallbackRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: plainText,
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
        }),
      });
      return fallbackRes.ok;
    }
    return false;
  } catch (err) {
    console.error('[Telegram] Send failure:', err);
    return false;
  }
}

/** Acknowledges a Telegram inline button tap so the client spinner clears immediately. */
export async function answerTelegramCallbackQuery(
  token: string,
  callbackQueryId: string,
  text?: string
): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        ...(text ? { text: text.slice(0, 180) } : {}),
      }),
    });
  } catch {
    // Non-fatal
  }
}
