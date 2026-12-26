import { afterEach, describe, expect, it } from 'vitest';
import {
  escapeTelegramText,
  formatTelegramNotificationMessage,
  resolveUserTelegramChatId,
} from '../telegram-notify';

function createMockSupabase(options: {
  profileChatId?: string | null;
  authEmail?: string | null;
}) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: options.profileChatId ? { telegram_chat_id: options.profileChatId } : null,
            error: null,
          }),
        }),
      }),
    }),
    auth: {
      admin: {
        getUserById: async () => ({
          data: { user: options.authEmail ? { email: options.authEmail } : null },
          error: null,
        }),
      },
    },
  } as never;
}

describe('telegram-notify', () => {
  const originalDefaultChat = process.env.TELEGRAM_DEFAULT_CHAT_ID;

  afterEach(() => {
    if (originalDefaultChat === undefined) {
      delete process.env.TELEGRAM_DEFAULT_CHAT_ID;
    } else {
      process.env.TELEGRAM_DEFAULT_CHAT_ID = originalDefaultChat;
    }
  });

  it('escapes Markdown special characters in dynamic notification fields', () => {
    expect(escapeTelegramText('Finish *Math* [Chapter 1] _now_`!')).toBe(
      'Finish Math Chapter 1 now!'
    );
  });

  it('formats a clean Telegram Markdown alert with category emoji and safe action link', () => {
    const formatted = formatTelegramNotificationMessage({
      title: 'Task Reminder: *Calculus*',
      message: 'Review Lecture [3] tonight',
      category: 'task',
      actionUrl: '/tasks',
      siteUrl: 'https://bibo-platform.vercel.app',
    });

    expect(formatted).toContain('⏰ *Task Reminder: Calculus*');
    expect(formatted).toContain('Review Lecture 3 tonight');
    expect(formatted).toContain('🔗 [Open in Evolve](https://bibo-platform.vercel.app/tasks)');
  });

  it('sanitizes unsafe actionUrl paths back to root', () => {
    const formatted = formatTelegramNotificationMessage({
      title: 'Finance Alert',
      message: 'Budget check',
      category: 'finance',
      actionUrl: '//evil.com/phish',
      siteUrl: 'https://bibo-platform.vercel.app',
    });

    expect(formatted).toContain('💸 *Finance Alert*');
    expect(formatted).toContain('🔗 [Open in Evolve](https://bibo-platform.vercel.app/)');
  });

  it('blocks non-owner users from sending schedules to the owner TELEGRAM_DEFAULT_CHAT_ID', async () => {
    process.env.TELEGRAM_DEFAULT_CHAT_ID = '1137530616';

    // Legacy non-owner profile holding owner's chat ID must be blocked
    const blocked = await resolveUserTelegramChatId({
      supabase: createMockSupabase({
        profileChatId: '1137530616',
        authEmail: 'other-student@gmail.com',
      }),
      userId: 'user-other',
      prefetchedChatId: '1137530616',
    });
    expect(blocked).toBeNull();

    // Non-owner user with their own distinct Telegram chat ID succeeds
    const ownChat = await resolveUserTelegramChatId({
      supabase: createMockSupabase({
        profileChatId: '999888777',
        authEmail: 'other-student@gmail.com',
      }),
      userId: 'user-other',
      prefetchedChatId: '999888777',
    });
    expect(ownChat).toBe('999888777');

    // Verified owner account continues to resolve owner default chat cleanly
    const ownerChat = await resolveUserTelegramChatId({
      supabase: createMockSupabase({
        profileChatId: null,
        authEmail: 'abanoubtamer52@gmail.com',
      }),
      userId: 'user-owner',
    });
    expect(ownerChat).toBe('1137530616');
  });
});
