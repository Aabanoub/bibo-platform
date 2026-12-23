import { describe, expect, it } from 'vitest';
import { parseBrainDump } from '@/lib/brain-dump';

describe('brain-dump router', () => {
  it('splits a multi-domain voice transcript into task, finance, and note targets simultaneously', () => {
    const now = new Date(2026, 9, 10, 14, 0, 0); // Oct 10, 2026
    const transcript =
      'Remind me to revise Organic Chemistry chapter 4 tomorrow, spent 120 coffee, and save note that benzene needs Catalyst FeBr3';

    const result = parseBrainDump(
      transcript,
      [{ id: 'folder-chem', name: 'Organic Chemistry' }],
      now
    );

    expect(result.unmatchedClauses).toEqual([]);
    expect(result.items).toHaveLength(3);

    expect(result.items[0]).toEqual({
      target: 'task',
      title: 'revise Organic Chemistry chapter 4',
      priority: 'medium',
      dueDate: '2026-10-11',
      folderId: 'folder-chem',
      folderName: 'Organic Chemistry',
    });

    expect(result.items[1]).toEqual({
      target: 'finance',
      txType: 'expense',
      amount: 120,
      category: 'Food',
      description: 'coffee',
      date: '2026-10-10',
    });

    expect(result.items[2]).toEqual({
      target: 'note',
      title: 'benzene needs Catalyst FeBr3',
      content: 'benzene needs Catalyst FeBr3',
    });
  });

  it('captures urgent priority and passes unrecognized clauses cleanly to unmatchedClauses', () => {
    const now = new Date(2026, 9, 10, 14, 0, 0);
    const result = parseBrainDump(
      'I need to submit the lab report today urgent. What is the weather like?',
      [],
      now
    );

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      target: 'task',
      title: 'submit the lab report',
      priority: 'urgent',
      dueDate: '2026-10-10',
    });
    expect(result.unmatchedClauses).toEqual(['What is the weather like?']);
  });
});
