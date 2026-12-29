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

/**
 * Returns the dedicated Study Mode Parent Report Bot token (`TELEGRAM_STUDY_BOT_TOKEN`).
 * Intentionally does NOT fall back to `TELEGRAM_BOT_TOKEN` so the personal Daily Brief
 * bot and the Parent Review bot remain strictly separated.
 */
export function getStudyReportBotToken(): string | null {
  const token = process.env.TELEGRAM_STUDY_BOT_TOKEN?.trim();
  return token || null;
}

/** Validates a numeric Telegram chat ID (positive for users, negative for groups/channels). */
export function isValidTelegramChatId(value: string | number | null | undefined): boolean {
  if (value === null || value === undefined) return false;
  return /^-?\d{5,20}$/.test(String(value).trim());
}

/**
 * Sends a PDF (or other binary document) via the Telegram Bot API `/sendDocument` endpoint.
 * Retries without `parse_mode` if Markdown formatting in the caption triggers HTTP 400.
 */
export async function sendTelegramDocument(params: {
  token: string;
  chatId: number | string;
  fileBuffer: Uint8Array | ArrayBuffer;
  filename: string;
  caption?: string;
  mimeType?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { token, chatId, fileBuffer, filename, caption, mimeType = 'application/pdf' } = params;

  const buildForm = (includeMarkdown: boolean) => {
    const form = new FormData();
    form.append('chat_id', String(chatId).trim());
    const bytes =
      fileBuffer instanceof Uint8Array
        ? new Uint8Array(fileBuffer)
        : new Uint8Array(fileBuffer);
    form.append('document', new Blob([bytes], { type: mimeType }), filename);
    if (caption) {
      const safeCaption = includeMarkdown
        ? caption.slice(0, 1024)
        : caption.replace(/[*_`[\]]/g, '').slice(0, 1024);
      form.append('caption', safeCaption);
      if (includeMarkdown) form.append('parse_mode', 'Markdown');
    }
    return form;
  };

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: 'POST',
      body: buildForm(true),
    });
    if (res.ok) return { ok: true };

    if (res.status === 400 && caption) {
      const fallbackRes = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
        method: 'POST',
        body: buildForm(false),
      });
      if (fallbackRes.ok) return { ok: true };
      const errBody = await fallbackRes.json().catch(() => ({}));
      return { ok: false, error: errBody?.description || `Telegram HTTP ${fallbackRes.status}` };
    }

    const errBody = await res.json().catch(() => ({}));
    return { ok: false, error: errBody?.description || `Telegram HTTP ${res.status}` };
  } catch (err) {
    console.error('[Telegram] sendDocument failure:', err);
    return { ok: false, error: 'Network error reaching Telegram API.' };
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
