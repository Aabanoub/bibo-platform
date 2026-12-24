import { describe, expect, it } from 'vitest';
import {
  buildBlueprintMarkdownNote,
  getNewYearCountdown,
  normalizeNewYearBlueprint,
} from '@/lib/new-year';

describe('new-year 2027 helpers', () => {
  it('computes accurate countdown values before, on, and after Jan 1, 2027', () => {
    const before = new Date(2026, 11, 24, 12, 0, 0);
    const stateBefore = getNewYearCountdown(before, 2027);
    expect(stateBefore.days).toBe(7);
    expect(stateBefore.hours).toBe(12);
    expect(stateBefore.minutes).toBe(0);
    expect(stateBefore.isNewYearDay).toBe(false);
    expect(stateBefore.isPostNewYear).toBe(false);

    const onNewYear = new Date(2027, 0, 1, 9, 30, 0);
    const stateDay = getNewYearCountdown(onNewYear, 2027);
    expect(stateDay.totalMsLeft).toBe(0);
    expect(stateDay.isNewYearDay).toBe(true);
    expect(stateDay.isPostNewYear).toBe(true);
  });

  it('normalizes mixed Arabic + English blueprints and clamps invalid fields', () => {
    const blueprint = normalizeNewYearBlueprint({
      vision_title: '2027 Academic & Health Reset',
      mantra: 'Step by step every day',
      identity_shifts: ['From cramming -> consistent daily study', '  ', 'Early sleeper'],
      folders: [
        {
          name: 'Arabic Revision',
          color: 'neon-pink-invalid',
          icon: 'bad-icon',
          due_date: '2027-05-15T10:00:00Z',
          tasks: [
            {
              title: 'مراجعة نحو - الوحدة الأولى',
              priority: 'extreme-invalid',
              difficulty: 'hard',
              estimated_duration: 71,
              due_date: 'invalid-date',
            },
            {
              title: 'Mock Exam Practice',
              priority: 'high',
              estimated_duration: 9999,
            },
          ],
        },
      ],
      habits: [
        {
          name: 'Daily Quran & Reading',
          frequency: 'daily',
          color: 'emerald',
          icon: 'invalid-emoji',
        },
        {
          name: 'Weekly Budget Audit',
          frequency: 'weekly',
          icon: '💰',
        },
      ],
    });

    expect(blueprint.year).toBe(2027);
    expect(blueprint.identity_shifts).toHaveLength(2);
    expect(blueprint.folders[0].color).toBe('blue');
    expect(blueprint.folders[0].icon).toBe('award');
    expect(blueprint.folders[0].due_date).toBe('2027-05-15');
    expect(blueprint.folders[0].tasks[0]).toMatchObject({
      title: 'مراجعة نحو - الوحدة الأولى',
      priority: 'medium',
      difficulty: 'hard',
      estimated_duration: 71,
      due_date: null,
    });
    expect(blueprint.folders[0].tasks[1].estimated_duration).toBe(30);
    expect(blueprint.habits[0].icon).toBe('🔥');
    expect(blueprint.habits[1]).toMatchObject({
      name: 'Weekly Budget Audit',
      frequency: 'weekly',
      icon: '💰',
    });
  });

  it('builds a clean Markdown note skipping deselected folders, tasks, and habits', () => {
    const bp = normalizeNewYearBlueprint({
      vision_title: '2027 Blueprint',
      mantra: 'Keep going',
      ai_coach_note: 'Stay consistent.',
      folders: [
        {
          name: 'Arabic',
          tasks: [
            { title: 'مراجعة نحو', estimated_duration: 45, priority: 'high', selected: true },
            { title: 'Skipped task', estimated_duration: 20, selected: false },
          ],
        },
        {
          name: 'Hidden Folder',
          selected: false,
          tasks: [{ title: 'Should not appear', selected: true }],
        },
      ],
      habits: [
        { name: 'Morning Walk', frequency: 'daily', icon: '🏃', selected: true },
        { name: 'Disabled Habit', frequency: 'daily', selected: false },
      ],
    });

    const md = buildBlueprintMarkdownNote(bp);
    expect(md).toContain('# 2027 Blueprint');
    expect(md).toContain('مراجعة نحو');
    expect(md).not.toContain('Skipped task');
    expect(md).not.toContain('Hidden Folder');
    expect(md).toContain('Morning Walk');
    expect(md).not.toContain('Disabled Habit');
  });
});
