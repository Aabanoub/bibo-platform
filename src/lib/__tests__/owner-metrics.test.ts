import { describe, it, expect } from 'vitest';
import { buildOwnerMetricsSnapshot } from '@/lib/owner-metrics';

describe('buildOwnerMetricsSnapshot', () => {
  it('computes user growth windows, verification counts, broadcast reach, and excludes private payloads', () => {
    const now = new Date('2026-12-25T12:00:00Z');

    const snapshot = buildOwnerMetricsSnapshot({
      now,
      authUsers: [
        {
          id: 'u1',
          email: 'alice@gmail.com',
          email_confirmed_at: '2026-12-25T08:00:00Z',
          created_at: '2026-12-25T08:00:00Z',
          last_sign_in_at: '2026-12-25T11:30:00Z',
          app_metadata: { provider: 'google', providers: ['google'] },
          user_metadata: { full_name: 'Alice Wonder', avatar_url: 'https://example.com/a.png' },
        },
        {
          id: 'u2',
          email: 'bob@example.com',
          created_at: '2026-12-21T10:00:00Z',
          last_sign_in_at: '2026-12-22T10:00:00Z',
          app_metadata: { provider: 'email' },
        },
        {
          id: 'u3',
          email: 'carol@example.com',
          confirmed_at: '2026-11-01T10:00:00Z',
          created_at: '2026-11-01T10:00:00Z',
          last_sign_in_at: '2026-11-15T10:00:00Z',
          app_metadata: { provider: 'email' },
        },
      ],
      profiles: [
        {
          id: 'u1',
          full_name: 'Alice Wonder',
          theme: 'cyber-navy',
          telegram_chat_id: '123456',
          updated_at: '2026-12-25T11:45:00Z',
        },
        {
          id: 'u2',
          full_name: 'Bob Builder',
          theme: 'girly-pink',
          telegram_chat_id: null,
          updated_at: '2026-12-22T10:00:00Z',
        },
      ],
      moduleCounts: {
        tasksTotal: 40,
        tasksDone: 30,
        transactionsCount: 25,
        notesCount: 12,
        habitsCount: 8,
        habitLogsCount: 54,
        chatSessionsCount: 9,
        chatMessagesCount: 72,
        activeSchedulesCount: 2,
        queuedPlansCount: 3,
      },
      broadcasts: [
        {
          id: 'b1',
          title: 'Welcome Update',
          is_active: true,
          updated_at: '2026-12-25T10:00:00Z',
        },
      ],
      dismissals: [{ broadcast_id: 'b1' }, { broadcast_id: 'b1' }],
    });

    expect(snapshot.usersSummary).toEqual({
      total: 3,
      verified: 2,
      unverified: 1,
      googleUsers: 1,
      emailUsers: 2,
      newLast24h: 1,
      newLast7d: 2,
      newLast30d: 2,
      activeLast24h: 1,
      activeLast7d: 2,
      telegramConnected: 1,
    });

    expect(snapshot.moduleUsage.taskCompletionRate).toBe(75);
    expect(snapshot.broadcastStats).toEqual([
      {
        id: 'b1',
        title: 'Welcome Update',
        isActive: true,
        dismissalsCount: 2,
        updatedAt: '2026-12-25T10:00:00Z',
      },
    ]);

    // Roster sorted newest active first: u1 -> u2 -> u3
    expect(snapshot.usersDirectory.map((u) => u.id)).toEqual(['u1', 'u2', 'u3']);
    expect(snapshot.usersDirectory[0].hasTelegram).toBe(true);
    expect(snapshot.usersDirectory[0].theme).toBe('cyber-navy');
    expect(snapshot.usersDirectory[1].isVerified).toBe(false);
  });
});
