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
 * configured app owner (preventing cross-user notification leaks on public deployments).
 */
export async function resolveUserTelegramChatId(params: {
  supabase: SupabaseClient;
  userId: string;
  userEmail?: string | null;
  prefetchedChatId?: string | null;
}): Promise<string | null> {
  if (params.prefetchedChatId && String(params.prefetchedChatId).trim()) {
    return String(params.prefetchedChatId).trim();
  }

  const { data: profile } = await params.supabase
    .from('profiles')
    .select('telegram_chat_id')
    .eq('id', params.userId)
    .maybeSingle();

  const linked = profile?.telegram_chat_id ? String(profile.telegram_chat_id).trim() : '';
  if (linked) return linked;

  // Resolve owner fallback cleanly if userEmail is known or check auth.admin
  let email = params.userEmail;
  if (!email) {
    try {
      const { data } = await params.supabase.auth.admin.getUserById(params.userId);
      email = data?.user?.email;
    } catch {
      email = null;
    }
  }

  if (isOwnerEmail(email)) {
    const defaultId = getConfiguredTelegramChatId();
    return defaultId || null;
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
