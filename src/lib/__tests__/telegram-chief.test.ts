import { describe, expect, it } from 'vitest';
import {
  formatChiefOfStaffBriefing,
  inferTelegramCategory,
  parseTelegramCommand,
} from '@/lib/telegram-chief';
import { normalizeGroqAudioFilename } from '@/lib/ai-media-server';

describe('telegram-chief', () => {
  it('parses expense and income logging commands with category inference', () => {
    expect(parseTelegramCommand('spent 45 food coffee')).toEqual({
      kind: 'log_transaction',
      txType: 'expense',
      amount: 45,
      category: 'Food',
      description: 'food coffee',
    });

    expect(parseTelegramCommand('earned $1250.50 freelance logo')).toEqual({
      kind: 'log_transaction',
      txType: 'income',
      amount: 1250.5,
      category: 'Freelance',
      description: 'freelance logo',
    });

    expect(parseTelegramCommand('log a $1 food expense')).toEqual({
      kind: 'log_transaction',
      txType: 'expense',
      amount: 1,
      category: 'Food',
      description: 'food',
    });

    expect(inferTelegramCategory('uber ride home', 'expense')).toBe('Transport');
  });

  it('parses task completion and quick task creation commands cleanly', () => {
    expect(parseTelegramCommand('done 2')).toEqual({
      kind: 'complete_task',
      selector: '2',
      indexNumber: 2,
    });

    expect(parseTelegramCommand('done Organic Chemistry Ch 4')).toEqual({
      kind: 'complete_task',
      selector: 'Organic Chemistry Ch 4',
      indexNumber: null,
    });

    expect(parseTelegramCommand('add Review Calculus notes')).toEqual({
      kind: 'add_task',
      title: 'Review Calculus notes',
    });
  });

  it('routes slash commands and falls back to AI chat for freeform questions', () => {
    expect(parseTelegramCommand('/status')).toEqual({ kind: 'status' });
    expect(parseTelegramCommand('/tasks')).toEqual({ kind: 'tasks' });
    expect(parseTelegramCommand('/habits')).toEqual({ kind: 'habits' });
    expect(parseTelegramCommand('/balance')).toEqual({ kind: 'balance' });
    expect(parseTelegramCommand('/exams')).toEqual({ kind: 'exams' });
    expect(parseTelegramCommand('/dopamine')).toEqual({ kind: 'dopamine' });
    expect(parseTelegramCommand('/plan')).toEqual({ kind: 'plan', generate: false });
    expect(parseTelegramCommand('/genplan')).toEqual({ kind: 'plan', generate: true });
    expect(parseTelegramCommand('/briefing')).toEqual({ kind: 'briefing' });
    expect(parseTelegramCommand('habit Deep Reading')).toEqual({
      kind: 'check_habit',
      habitName: 'Deep Reading',
    });
    expect(parseTelegramCommand('note Benzene reacts with Br2 using FeBr3')).toEqual({
      kind: 'save_note',
      title: 'Benzene reacts with Br2 using FeBr3',
      content: 'Benzene reacts with Br2 using FeBr3',
    });
    expect(parseTelegramCommand('remind 30m check oven')).toEqual({
      kind: 'remind',
      delayMinutes: 30,
      message: 'check oven',
    });
    expect(parseTelegramCommand('/notes organic')).toEqual({
      kind: 'notes_list',
      query: 'organic',
    });
    expect(parseTelegramCommand('What should I focus on first today?')).toEqual({
      kind: 'chat',
      prompt: 'What should I focus on first today?',
    });
  });

  it('formats morning and evening executive briefings with numbered tasks and exam alert', () => {
    const morning = formatChiefOfStaffBriefing({
      mode: 'morning',
      userName: 'Abanoub',
      dateLabel: '2026-12-24',
      netBalance: 1450.75,
      todaySpending: 35,
      openTasks: [{ title: 'Finish Lab Report' }, { title: 'Pay Internet Bill' }],
      completedTodayCount: 1,
      habitsCompletedCount: 2,
      totalHabitsCount: 4,
      primaryExam: { name: 'Physics', daysLeft: 1 },
    });

    expect(morning).toContain('Morning Chief of Staff');
    expect(morning).toContain('Exam Survival:* Physics (TOMORROW)');
    expect(morning).toContain('1. Finish Lab Report');
    expect(morning).toContain('`done 1`');
  });

  it('normalizes Telegram .oga voice files to Groq-compatible .ogg filenames', () => {
    expect(normalizeGroqAudioFilename('voice.oga')).toBe('voice.ogg');
    expect(normalizeGroqAudioFilename('clip.webm')).toBe('clip.webm');
    expect(normalizeGroqAudioFilename('unknown.bin')).toBe('voice.ogg');
  });
});
