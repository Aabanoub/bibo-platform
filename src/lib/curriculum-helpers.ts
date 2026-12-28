import type { CurriculumMaterial } from '@/types';

export const MAX_CURRICULUM_UPLOAD_BYTES = 4 * 1024 * 1024;
export const CURRICULUM_STORAGE_BUCKET = 'curriculum-files';

export const ALLOWED_CURRICULUM_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

/**
 * Sanitizes an arbitrary filename into an ASCII-safe storage object key suffix
 * while preserving its file extension.
 *
 * @param fileName - Original filename supplied by the browser.
 * @returns Sanitized filename capped at 80 characters.
 */
export function sanitizeCurriculumFileName(fileName: string): string {
  const clean = (fileName || 'curriculum.pdf').trim();
  const lastDot = clean.lastIndexOf('.');
  const rawBase = lastDot > 0 ? clean.slice(0, lastDot) : clean;
  const rawExt = lastDot > 0 ? clean.slice(lastDot + 1) : '';
  const safeBase =
    rawBase
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 56) || 'material';
  const safeExt = rawExt.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
  return safeExt ? `${safeBase}.${safeExt}` : safeBase;
}

/**
 * Builds the deterministic per-user, per-folder storage path inside the private
 * `curriculum-files` Supabase bucket.
 *
 * @param userId - Owner user UUID.
 * @param folderId - Subject/exam folder UUID.
 * @param fileName - Original filename.
 * @param uniqueSuffix - Unique string (e.g. UUID prefix) preventing collisions.
 * @returns Storage path matching RLS rule `(storage.foldername(name))[1] = auth.uid()::text`.
 */
export function buildCurriculumStoragePath(
  userId: string,
  folderId: string,
  fileName: string,
  uniqueSuffix: string
): string {
  return `${userId}/${folderId}/${uniqueSuffix}-${sanitizeCurriculumFileName(fileName)}`;
}

/**
 * Formats byte count into a concise display label (`"240 KB"`, `"1.8 MB"`).
 */
export function formatFileSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Text';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Ranks uploaded curriculum materials by direct selection (`preferredMaterialId`)
 * and keyword relevance to the active quiz topic, packing up to `maxChars` into
 * a structured study context block for `/api/ai/recall`.
 *
 * @param materials - Candidate `curriculum_materials` rows for the subject folder.
 * @param query - Active lesson/topic title or exam name.
 * @param options - Optional `preferredMaterialId` and `maxChars` budget (default 12,000).
 * @returns Selected material titles, IDs, and compiled prompt context string.
 */
export function selectRelevantCurriculumContext(
  materials: Pick<
    CurriculumMaterial,
    'id' | 'title' | 'file_name' | 'file_type' | 'topics' | 'extracted_text'
  >[],
  query: string,
  options: { preferredMaterialId?: string | null; maxChars?: number } = {}
): {
  contextText: string;
  usedMaterials: { id: string; title: string; file_name: string }[];
} {
  if (!materials || materials.length === 0) {
    return { contextText: '', usedMaterials: [] };
  }

  const maxChars = options.maxChars ?? 12_000;
  const tokens = (query || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const scored = materials
    .filter((m) => (m.extracted_text || '').trim().length > 0)
    .map((m, index) => {
      let score = 0;
      if (options.preferredMaterialId && m.id === options.preferredMaterialId) {
        score += 10_000;
      }
      const haystack = `${m.title} ${m.file_name} ${(m.topics || []).join(' ')} ${m.extracted_text}`.toLowerCase();
      for (const tok of tokens) {
        if (m.title.toLowerCase().includes(tok) || (m.topics || []).some((tp) => tp.toLowerCase().includes(tok))) {
          score += 5;
        } else if (haystack.includes(tok)) {
          score += 2;
        }
      }
      // Slight recency preference for earlier rows when scores tie
      return { material: m, score, index };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    });

  if (scored.length === 0) {
    return { contextText: '', usedMaterials: [] };
  }

  const sections: string[] = [];
  const usedMaterials: { id: string; title: string; file_name: string }[] = [];
  let remainingChars = maxChars;

  for (const { material } of scored) {
    if (remainingChars < 400) break;
    const topicsLine =
      material.topics && material.topics.length > 0
        ? `Topics: ${material.topics.slice(0, 10).join(', ')}\n`
        : '';
    const header = `=== Curriculum File: "${material.title}" (${material.file_name}) ===\n${topicsLine}`;
    const bodyBudget = Math.max(0, remainingChars - header.length - 8);
    if (bodyBudget < 200) break;

    const cleanBody = material.extracted_text.trim().slice(0, bodyBudget);
    const block = `${header}${cleanBody}`;
    sections.push(block);
    usedMaterials.push({
      id: material.id,
      title: material.title,
      file_name: material.file_name,
    });
    remainingChars -= block.length + 2;
  }

  return {
    contextText: sections.join('\n\n'),
    usedMaterials,
  };
}
