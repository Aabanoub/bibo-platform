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

/**
 * Serializes a numeric embedding vector into the pgvector bracketed string format (`[v1,v2,...]`).
 *
 * @param embedding - Array of floating-point embedding dimensions.
 * @returns pgvector-compatible vector literal string.
 */
export function formatVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(',')}]`;
}

/**
 * Generates a 768-dimensional embedding for a note using `gemini-embedding-001`
 * and stores it in `public.notes.embedding`. Silently returns false if the API or column is unavailable.
 *
 * @param supabase - Authenticated Supabase client scoped to the current user.
 * @param userId - Owner user ID used to guard the row update.
 * @param note - Note payload containing its ID, title, optional body content, and optional tags.
 * @returns Promise resolving to true if the embedding was generated and saved, otherwise false.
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
 * Performs hybrid Retrieval-Augmented Generation (RAG) search over the user's notes.
 * First attempts semantic vector similarity via the `match_notes` pgvector RPC, then fills
 * any remaining slots with a local keyword-overlap fallback across unindexed notes.
 *
 * @param supabase - Authenticated Supabase client.
 * @param userId - Owner user ID to scope keyword fallback queries.
 * @param query - Natural-language search query.
 * @param limit - Maximum number of matching notes to return (defaults to 5).
 * @returns Promise resolving to ranked note matches tagged with their retrieval source (`vector` or `keyword`).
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
      // Tokenize query into up to 6 meaningful keywords (>= 3 chars) to score notes cheaply in-memory
      const keywords = cleanQuery
        .toLowerCase()
        .split(/[\s,.;:!?]+/)
        .map(
          /**
           * Trims surrounding whitespace from a split query token.
           * @param w - Raw token substring.
           * @returns Trimmed lowercase token.
           */
          (w) => w.trim()
        )
        .filter(
          /**
           * Excludes short stop-word fragments under 3 characters from keyword matching.
           * @param w - Trimmed token string.
           * @returns True if the token has at least 3 characters.
           */
          (w) => w.length >= 3
        )
        .slice(0, 6);

      if (keywords.length > 0) {
        const { data: allNotes } = await supabase
          .from('notes')
          .select('id, title, content, tags, is_pinned, updated_at')
          .eq('user_id', userId)
          .order('updated_at', { ascending: false })
          .limit(60);

        const scored = (allNotes || [])
          .filter(
            /**
             * Excludes notes already returned by the primary vector similarity search.
             * @param n - Candidate note row.
             * @returns True if the note ID has not been seen yet.
             */
            (n: any) => !seenIds.has(n.id)
          )
          .map(
            /**
             * Computes a normalized keyword-hit ratio across the note's title, tags, and content.
             * @param n - Candidate note row.
             * @returns Object pairing the note with its `[0..1]` keyword match score.
             */
            (n: any) => {
              const hay = `${n.title || ''} ${(n.tags || []).join(' ')} ${n.content || ''}`.toLowerCase();
              let hits = 0;
              for (const kw of keywords) {
                if (hay.includes(kw)) hits++;
              }
              return { note: n, score: hits / keywords.length };
            }
          )
          .filter(
            /**
             * Drops notes with zero matching keywords.
             * @param x - Scored note entry.
             * @returns True if at least one keyword matched.
             */
            (x) => x.score > 0
          )
          .sort(
            /**
             * Sorts keyword matches from highest match ratio to lowest.
             * @param a - First scored note entry.
             * @param b - Second scored note entry.
             * @returns Negative if `b` has a lower score than `a`, positive otherwise.
             */
            (a, b) => b.score - a.score
          );

        for (const item of scored.slice(0, limit - matches.length)) {
          seenIds.add(item.note.id);
          matches.push({
            id: item.note.id,
            title: item.note.title || 'Untitled Note',
            content: String(item.note.content || '').slice(0, 600),
            tags: item.note.tags || [],
            is_pinned: Boolean(item.note.is_pinned),
            updated_at: item.note.updated_at || '',
            // Scale keyword scores by 0.6 so heuristic matches rank conservatively relative to cosine similarity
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
