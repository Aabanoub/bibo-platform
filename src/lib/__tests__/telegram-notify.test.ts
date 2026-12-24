import { describe, expect, it } from 'vitest';
import {
  escapeTelegramText,
  formatTelegramNotificationMessage,
} from '../telegram-notify';

describe('telegram-notify', () => {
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
});
