import type { SupabaseClient } from '@supabase/supabase-js';
import { getConfiguredTelegramChatId, sendTelegramMarkdown } from '@/lib/telegram-client';
import { isOwnerEmail } from '@/lib/admin-auth';
import { sanitizeRedirectPath } from '@/lib/security-utils';

/**
 * Telegram-first notification dispatcher.
 * Routes all platform alerts (tasks, habits, countdowns, finance, salary, daily summaries)
 * directly to the user's linked Telegram chat instead of in-app notification bells or Web Push.
 */

export type TelegramAlertCategory =
  | 'task'
  | 'countdown'
  | 'finance'
  | 'salary'
  | 'habit'
  | 'ai'
  | 'reminder'
  | 'info'
  | 'success';

const CATEGORY_EMOJI: Record<TelegramAlertCategory, string> = {
  task: '⏰',
  countdown: '⏳',
  finance: '💸',
  salary: '💵',
  habit: '🎉',
  ai: '🤖',
  reminder: '🔔',
  info: '📌',
  success: '✅',
};

/** Escapes Markdown control characters so user-entered titles/descriptions never break Telegram parsing. */
export function escapeTelegramText(raw: string): string {
  return String(raw || '').replace(/[*_`[\]]/g, '');
}

/**
 * Formats a platform notification into a clean Telegram Markdown message, optionally
 * appending a direct link back into Evolve.
 */
export function formatTelegramNotificationMessage(params: {
  title: string;
  message: string;
  category?: TelegramAlertCategory;
  actionUrl?: string | null;
  siteUrl?: string;
}): string {
  const emoji = CATEGORY_EMOJI[params.category || 'reminder'] || '🔔';
  const safeTitle = escapeTelegramText(params.title).trim() || 'Evolve Alert';
  const safeBody = escapeTelegramText(params.message).trim();
  const baseUrl = (
    params.siteUrl ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://bibo-platform.vercel.app'
  ).replace(/\/+$/, '');
  const safePath = sanitizeRedirectPath(params.actionUrl || '/', '/');

  const lines = [`${emoji} *${safeTitle}*`];
  if (safeBody) lines.push('', safeBody);
  lines.push('', `🔗 [Open in Evolve](${baseUrl}${safePath})`);
  return lines.join('\n');
}

/**
 * Resolves a user's Telegram chat ID strictly from their profile (`telegram_chat_id`),
 * falling back to `TELEGRAM_DEFAULT_CHAT_ID` only when the authenticated user is the
 * configured app owner — AND actively blocking any non-owner account from routing
 * schedules or alerts to the owner's `TELEGRAM_DEFAULT_CHAT_ID` (even if legacy
 * profile rows stored that ID before verification was enforced).
 */
export async function resolveUserTelegramChatId(params: {
  supabase: SupabaseClient;
  userId: string;
  userEmail?: string | null;
  prefetchedChatId?: string | null;
}): Promise<string | null> {
  let candidate =
    params.prefetchedChatId && String(params.prefetchedChatId).trim()
      ? String(params.prefetchedChatId).trim()
      : '';

  if (!candidate) {
    const { data: profile } = await params.supabase
      .from('profiles')
      .select('telegram_chat_id')
      .eq('id', params.userId)
      .maybeSingle();

    candidate = profile?.telegram_chat_id ? String(profile.telegram_chat_id).trim() : '';
  }

  const configuredChatId = getConfiguredTelegramChatId();
  const ownerOnlyChatId = configuredChatId || '';

  // Helper to resolve email only when owner verification is needed
  const resolveEmail = async (): Promise<string | null> => {
    if (params.userEmail) return params.userEmail;
    try {
      const { data } = await params.supabase.auth.admin.getUserById(params.userId);
      return data?.user?.email || null;
    } catch {
      return null;
    }
  };

  if (candidate) {
    // Hard isolation guard: never route a non-owner user's notifications/schedules to owner's TELEGRAM_DEFAULT_CHAT_ID
    if (ownerOnlyChatId && candidate === ownerOnlyChatId) {
      const email = await resolveEmail();
      if (!isOwnerEmail(email)) {
        return null;
      }
    }
    return candidate;
  }

  const email = await resolveEmail();
  if (isOwnerEmail(email)) {
    return configuredChatId || null;
  }

  return null;
}

/**
 * Dispatches an immediate notification to the user's Telegram bot chat if configured.
 */
export async function sendUserTelegramNotification(params: {
  supabase: SupabaseClient;
  userId: string;
  userEmail?: string | null;
  prefetchedChatId?: string | null;
  title: string;
  message: string;
  category?: TelegramAlertCategory;
  actionUrl?: string | null;
}): Promise<{ sent: boolean; skippedReason?: string }> {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) {
    return { sent: false, skippedReason: 'missing_bot_token' };
  }

  const chatId = await resolveUserTelegramChatId({
    supabase: params.supabase,
    userId: params.userId,
    userEmail: params.userEmail,
    prefetchedChatId: params.prefetchedChatId,
  });

  if (!chatId) {
    return { sent: false, skippedReason: 'no_telegram_chat_linked' };
  }

  const formatted = formatTelegramNotificationMessage({
    title: params.title,
    message: params.message,
    category: params.category,
    actionUrl: params.actionUrl,
  });

  await sendTelegramMarkdown(token, chatId, formatted);
  return { sent: true };
}
