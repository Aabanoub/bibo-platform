import { describe, expect, it } from 'vitest';
import { isOwnerEmail, isOwnerUser } from '../admin-auth';
import {
  compileAiTrainingPrompt,
  DEFAULT_AI_TRAINING_CONFIG,
} from '../ai-training';

describe('admin-auth & ai-training', () => {
  it('allows only verified configured owner emails', () => {
    expect(isOwnerEmail('abanoubtamer52@gmail.com')).toBe(true);
    expect(isOwnerEmail('  ABANOUBTAMER52@GMAIL.COM ')).toBe(true);
    expect(isOwnerEmail('stranger@example.com')).toBe(false);
    expect(isOwnerEmail(null)).toBe(false);

    expect(
      isOwnerUser({
        email: 'abanoubtamer52@gmail.com',
        email_confirmed_at: '2026-11-16T14:38:42Z',
      })
    ).toBe(true);

    // Unconfirmed email matching owner must still be rejected
    expect(
      isOwnerUser({
        email: 'abanoubtamer52@gmail.com',
        email_confirmed_at: null,
        confirmed_at: null,
      })
    ).toBe(false);

    expect(
      isOwnerUser({
        email: 'otheruser@gmail.com',
        email_confirmed_at: '2026-12-24T10:00:00Z',
      })
    ).toBe(false);
  });

  it('compiles enabled rules, guardrails, and active examples into system prompt', () => {
    const compiled = compileAiTrainingPrompt(
      {
        ...DEFAULT_AI_TRAINING_CONFIG,
        identity_prompt: 'Be ultra-kind and laser concise.',
        warmth: 5,
        rules: [
          {
            id: 'r1',
            title: 'Active Rule',
            instruction: 'Celebrate every completed task.',
            category: 'psychology',
            enabled: true,
          },
          {
            id: 'r2',
            title: 'Disabled Rule',
            instruction: 'SHOULD_NOT_APPEAR',
            category: 'tone',
            enabled: false,
          },
        ],
        never_do: ['Never shame users.'],
        custom_playbook: 'Always greet returning users warmly.',
      },
      [
        {
          id: 'ex1',
          title: 'Encouragement',
          category: 'psychology',
          user_message: 'I failed my quiz',
          ideal_reply: 'That stings, let us fix the weak topic cleanly.',
          is_active: true,
          sort_order: 1,
        },
        {
          id: 'ex2',
          title: 'Muted Example',
          category: 'tone',
          user_message: 'MUTED_USER',
          ideal_reply: 'MUTED_REPLY',
          is_active: false,
          sort_order: 2,
        },
      ]
    );

    expect(compiled).toContain('Be ultra-kind and laser concise.');
    expect(compiled).toContain('Warmth=5/5');
    expect(compiled).toContain('[Active Rule]: Celebrate every completed task.');
    expect(compiled).not.toContain('SHOULD_NOT_APPEAR');
    expect(compiled).toContain('- Never shame users.');
    expect(compiled).toContain('Always greet returning users warmly.');
    expect(compiled).toContain('I failed my quiz');
    expect(compiled).not.toContain('MUTED_USER');
  });
});
