import type { ChatSession } from '@/types';

/**
 * Generates a concise, readable chat session title from the user's opening message,
 * preserving both English and Arabic text cleanly.
 */
export function deriveChatSessionTitle(firstMessage: string): string {
  const cleaned = (firstMessage || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New Chat';
  if (cleaned.length <= 52) return cleaned;
  return `${cleaned.slice(0, 49).trimEnd()}...`;
}

export interface ChatSessionGroup {
  label: string;
  sessions: ChatSession[];
}

/**
 * Groups saved `ChatSession` items into chronological buckets (`Today`,
 * `Yesterday`, `Last 7 Days`, and `Earlier`) for clean sidebar display.
 */
export function groupChatSessionsByRecency(
  sessions: ChatSession[],
  now: Date = new Date()
): ChatSessionGroup[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDayMs = 86_400_000;
  const startOfYesterday = startOfToday - oneDayMs;
  const startOfLast7Days = startOfToday - 7 * oneDayMs;

  const today: ChatSession[] = [];
  const yesterday: ChatSession[] = [];
  const last7Days: ChatSession[] = [];
  const earlier: ChatSession[] = [];

  for (const s of sessions) {
    const ts = new Date(s.updated_at || s.created_at).getTime();
    if (Number.isNaN(ts) || ts >= startOfToday) {
      today.push(s);
    } else if (ts >= startOfYesterday) {
      yesterday.push(s);
    } else if (ts >= startOfLast7Days) {
      last7Days.push(s);
    } else {
      earlier.push(s);
    }
  }

  return [
    { label: 'Today', sessions: today },
    { label: 'Yesterday', sessions: yesterday },
    { label: 'Last 7 Days', sessions: last7Days },
    { label: 'Earlier', sessions: earlier },
  ].filter((g) => g.sessions.length > 0);
}
