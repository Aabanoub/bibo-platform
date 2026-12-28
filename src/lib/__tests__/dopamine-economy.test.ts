import { describe, expect, it } from 'vitest';
import {
  calculateDopamineEconomy,
  resolveDopamineTier,
} from '@/lib/dopamine-economy';

describe('dopamine-economy', () => {
  it('resolves discipline tiers and progress milestones cleanly', () => {
    expect(resolveDopamineTier(0)).toEqual({
      name: 'Warming Up',
      minXp: 0,
      nextXp: 75,
      progressPct: 0,
    });
    expect(resolveDopamineTier(200).name).toBe('Locked In');
    expect(resolveDopamineTier(850)).toEqual({
      name: 'Legendary Discipline',
      minXp: 700,
      nextXp: null,
      progressPct: 100,
    });
  });

  it('aggregates trailing 7-day tasks, focus, and habits XP and deducts weekly entertainment spend', () => {
    const now = new Date(2026, 9, 10, 14, 0, 0); // Oct 10, 2026 -> window [2026-10-04 .. 2026-10-10]

    const result = calculateDopamineEconomy({
      now,
      rewardPerXp: 1,
      standaloneFocusMinutes: 25,
      tasks: [
        { status: 'done', priority: 'urgent', completed_at: '2026-10-09T10:00:00Z' }, // +40 XP
        { status: 'done', priority: 'high', completed_at: '2026-10-05T10:00:00Z' }, // +25 XP
        { status: 'done', priority: 'urgent', completed_at: '2026-09-01T10:00:00Z' }, // outside window
        { status: 'todo', priority: 'urgent', completed_at: '2026-10-09T10:00:00Z' }, // not done
      ],
      scheduleItems: [
        { is_completed: true, session_type: 'task', date: '2026-10-08', actual_duration_minutes: 35 }, // +35m
        { is_completed: true, session_type: 'break', date: '2026-10-08', actual_duration_minutes: 15 }, // break ignored
        { is_completed: false, session_type: 'task', date: '2026-10-08', duration_minutes: 60 }, // incomplete ignored
      ],
      habitLogs: [
        { completed_at: '2026-10-06' }, // +15 XP
        { completed_at: '2026-10-10' }, // +15 XP
        { completed_at: '2026-09-20' }, // outside window
      ],
      transactions: [
        { type: 'expense', category: 'Entertainment', amount: 80, date: '2026-10-09' },
        { type: 'expense', category: 'Food', amount: 500, date: '2026-10-09' }, // non-entertainment ignored
      ],
    });

    expect(result.tasksCompletedCount).toBe(2);
    expect(result.tasksXp).toBe(65);
    expect(result.focusMinutes).toBe(60); // 25 + 35
    expect(result.focusXp).toBe(120); // 60 * 2
    expect(result.habitCheckinsCount).toBe(2);
    expect(result.habitsXp).toBe(30);
    expect(result.totalXp).toBe(215);
    expect(result.tier.name).toBe('Locked In');
    expect(result.unlockedAmount).toBe(215);
    expect(result.spentFunAmount).toBe(80);
    expect(result.remainingFunAmount).toBe(135);
  });

  it('clamps remaining guilt-free budget at zero when entertainment expenses exceed unlocked rewards', () => {
    const now = new Date(2026, 9, 10, 14, 0, 0);
    const result = calculateDopamineEconomy({
      now,
      rewardPerXp: 0.5,
      tasks: [{ status: 'done', priority: 'low', completed_at: '2026-10-10T09:00:00Z' }],
      scheduleItems: [],
      habitLogs: [],
      transactions: [{ type: 'expense', category: 'Entertainment', amount: 500, date: '2026-10-10' }],
    });

    expect(result.unlockedAmount).toBe(4);
    expect(result.remainingFunAmount).toBe(0);
  });

  it('never awards planned focus XP when a session finishes with actual_duration_minutes === 0', () => {
    const now = new Date(2026, 9, 10, 14, 0, 0);
    const result = calculateDopamineEconomy({
      now,
      scheduleItems: [
        {
          is_completed: true,
          session_type: 'task',
          date: '2026-10-10',
          duration_minutes: 120,
          actual_duration_minutes: 0,
        },
      ],
      tasks: [],
      habitLogs: [],
      transactions: [],
    });

    expect(result.focusMinutes).toBe(0);
    expect(result.focusXp).toBe(0);
  });
});
