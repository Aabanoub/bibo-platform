import { describe, expect, it, vi, beforeEach } from 'vitest';
import { deriveChatSessionTitle, groupChatSessionsByRecency } from '@/lib/chat-utils';
import { runAgentWithTools } from '@/lib/ai-providers';
import type { ChatSession } from '@/types';

describe('chat-utils', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });
  it('derives clean titles from opening English and Arabic messages', () => {
    expect(deriveChatSessionTitle('   ')).toBe('New Chat');
    expect(deriveChatSessionTitle('Plan my 2027 goals and study habits')).toBe(
      'Plan my 2027 goals and study habits'
    );
    expect(deriveChatSessionTitle('عايز أذاكر فيزياء ونحو قبل الامتحانات')).toBe(
      'عايز أذاكر فيزياء ونحو قبل الامتحانات'
    );

    const longMsg = 'A'.repeat(80);
    const derived = deriveChatSessionTitle(longMsg);
    expect(derived.length).toBe(52);
    expect(derived.endsWith('...')).toBe(true);
  });

  it('groups chat sessions accurately by recency', () => {
    const now = new Date(2026, 11, 24, 19, 0, 0);
    const makeSession = (id: string, iso: string): ChatSession => ({
      id,
      user_id: 'u1',
      title: id,
      persona: 'executive-assistant',
      created_at: iso,
      updated_at: iso,
    });

    const groups = groupChatSessionsByRecency(
      [
        makeSession('s-today', new Date(2026, 11, 24, 14, 0, 0).toISOString()),
        makeSession('s-yesterday', new Date(2026, 11, 23, 10, 0, 0).toISOString()),
        makeSession('s-week', new Date(2026, 11, 20, 12, 0, 0).toISOString()),
        makeSession('s-old', new Date(2026, 11, 1, 12, 0, 0).toISOString()),
      ],
      now
    );

    expect(groups.map((g) => g.label)).toEqual([
      'Today',
      'Yesterday',
      'Last 7 Days',
      'Earlier',
    ]);
    expect(groups[0].sessions[0].id).toBe('s-today');
    expect(groups[1].sessions[0].id).toBe('s-yesterday');
    expect(groups[2].sessions[0].id).toBe('s-week');
    expect(groups[3].sessions[0].id).toBe('s-old');
  });

  it('skips text-only providers when chat messages contain PDF or photo attachments', async () => {
    vi.stubEnv('GROQ_API_KEY', 'fake-groq-key');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('GOOGLE_AI_API_KEY', '');
    vi.stubEnv('GOOGLE_GEMINI_API_KEY', '');

    const result = await runAgentWithTools(
      'You are helpful.',
      [
        {
          role: 'user',
          content: 'Summarize this PDF',
          attachments: [
            {
              name: 'plan.pdf',
              mimeType: 'application/pdf',
              base64Data: 'JVBERi0xLjQ=',
              kind: 'pdf',
            },
          ],
        },
      ],
      [],
      async () => ({})
    );

    expect(result).toBeNull();
  });
});
