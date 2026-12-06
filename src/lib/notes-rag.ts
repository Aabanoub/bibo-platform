import type { SupabaseClient } from '@supabase/supabase-js';
import { generateTextEmbedding768 } from '@/lib/ai-providers';

export interface RagNoteMatch {
  id: string;
  title: string;
  content: string;
  tags: string[];
  is_pinned: boolean;
  updated_at: string;
  similarity: number;
  source: 'vector' | 'keyword';
}

export function formatVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(',')}]`;
}

/**
 * Embeds a single note using gemini-embedding-001 and saves it into public.notes.embedding.
 * Silently degrades if the embedding column/API is unavailable.
 */
export async function embedAndSaveNote(
  supabase: SupabaseClient,
  userId: string,
  note: { id: string; title: string; content?: string | null; tags?: string[] | null }
): Promise<boolean> {
  const combined = `${note.title || 'Untitled Note'}\nTags: ${(note.tags || []).join(', ')}\n\n${
    note.content || ''
  }`.trim();

  if (!combined) return false;

  const vec = await generateTextEmbedding768(combined, 'RETRIEVAL_DOCUMENT');
  if (!vec) return false;

  try {
    const { error } = await supabase
      .from('notes')
      .update({ embedding: formatVectorLiteral(vec) })
      .eq('id', note.id)
      .eq('user_id', userId);

    return !error;
  } catch {
    return false;
  }
}

/**
 * Semantic vector search over user notes (`match_notes`), with fast keyword fallback
 * so unindexed notes are still searchable.
 */
export async function searchUserNotesRag(
  supabase: SupabaseClient,
  userId: string,
  query: string,
  limit: number = 5
): Promise<RagNoteMatch[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const matches: RagNoteMatch[] = [];
  const seenIds = new Set<string>();

  // 1. Vector similarity search via pgvector RPC
  try {
    const queryVec = await generateTextEmbedding768(cleanQuery, 'RETRIEVAL_QUERY');
    if (queryVec) {
      const { data: vecRows, error } = await supabase.rpc('match_notes', {
        query_embedding: formatVectorLiteral(queryVec),
        match_threshold: 0.35,
        match_count: limit,
      });

      if (!error && Array.isArray(vecRows)) {
        for (const r of vecRows) {
          if (!r?.id || seenIds.has(r.id)) continue;
          seenIds.add(r.id);
          matches.push({
            id: r.id,
            title: r.title || 'Untitled Note',
            content: String(r.content || '').slice(0, 600),
            tags: r.tags || [],
            is_pinned: Boolean(r.is_pinned),
            updated_at: r.updated_at || '',
            similarity: Number(r.similarity) || 0,
            source: 'vector',
          });
        }
      }
    }
  } catch {
    // Fall back to keyword search seamlessly
  }

  // 2. Keyword fallback across full notes table when fewer than `limit` vector hits
  if (matches.length < limit) {
    try {
      const keywords = cleanQuery
        .toLowerCase()
        .split(/[\s,.;:!?]+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3)
        .slice(0, 6);

      if (keywords.length > 0) {
        const { data: allNotes } = await supabase
          .from('notes')
          .select('id, title, content, tags, is_pinned, updated_at')
          .eq('user_id', userId)
          .order('updated_at', { ascending: false })
          .limit(60);

        const scored = (allNotes || [])
          .filter((n: any) => !seenIds.has(n.id))
          .map((n: any) => {
            const hay = `${n.title || ''} ${(n.tags || []).join(' ')} ${n.content || ''}`.toLowerCase();
            let hits = 0;
            for (const kw of keywords) {
              if (hay.includes(kw)) hits++;
            }
            return { note: n, score: hits / keywords.length };
          })
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score);

        for (const item of scored.slice(0, limit - matches.length)) {
          seenIds.add(item.note.id);
          matches.push({
            id: item.note.id,
            title: item.note.title || 'Untitled Note',
            content: String(item.note.content || '').slice(0, 600),
            tags: item.note.tags || [],
            is_pinned: Boolean(item.note.is_pinned),
            updated_at: item.note.updated_at || '',
            similarity: Number((item.score * 0.6).toFixed(2)),
            source: 'keyword',
          });
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  return matches.slice(0, limit);
}
