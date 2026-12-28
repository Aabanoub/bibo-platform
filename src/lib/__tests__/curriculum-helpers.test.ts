import { describe, expect, it } from 'vitest';
import {
  buildCurriculumStoragePath,
  formatFileSizeLabel,
  sanitizeCurriculumFileName,
  selectRelevantCurriculumContext,
} from '@/lib/curriculum-helpers';

describe('curriculum-helpers', () => {
  it('sanitizes filenames safely while preserving extension', () => {
    expect(sanitizeCurriculumFileName('French Unit 3 - Grammar (Final).PDF')).toBe(
      'french-unit-3-grammar-final.pdf'
    );
    expect(sanitizeCurriculumFileName('ملخص الفيزياء الفصل الاول.pdf')).toBe('material.pdf');
    expect(
      buildCurriculumStoragePath('user-1', 'folder-2', 'Chapter 1.pdf', 'abc12345')
    ).toBe('user-1/folder-2/abc12345-chapter-1.pdf');
  });

  it('formats byte labels cleanly', () => {
    expect(formatFileSizeLabel(0)).toBe('Text');
    expect(formatFileSizeLabel(15_360)).toBe('15 KB');
    expect(formatFileSizeLabel(2_621_440)).toBe('2.5 MB');
  });

  it('prioritizes matching material and preferredMaterialId within context character cap', () => {
    const materials = [
      {
        id: 'm-1',
        title: 'Unit 1 Vocabulary',
        file_name: 'unit1.pdf',
        file_type: 'pdf' as const,
        topics: ['Greetings', 'Numbers'],
        extracted_text: 'Bonjour means hello. Un, deux, trois.',
      },
      {
        id: 'm-2',
        title: 'Unit 3 Subjunctive Grammar',
        file_name: 'unit3-grammar.pdf',
        file_type: 'pdf' as const,
        topics: ['Subjunctive Mood', 'Irregular Verbs'],
        extracted_text: 'Use subjunctive after il faut que, bien que, vouloir que.',
      },
    ];

    const byTopic = selectRelevantCurriculumContext(materials, 'Subjunctive Mood Grammar');
    expect(byTopic.usedMaterials.map((m) => m.id)).toEqual(['m-2', 'm-1']);
    expect(byTopic.contextText).toContain('il faut que');

    const pinned = selectRelevantCurriculumContext(materials, 'Subjunctive', {
      preferredMaterialId: 'm-1',
    });
    expect(pinned.usedMaterials[0]?.id).toBe('m-1');
  });
});
