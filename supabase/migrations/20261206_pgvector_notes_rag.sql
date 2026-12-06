-- Migration: Enable pgvector Semantic Search ("Second Brain" RAG) on Notes
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

ALTER TABLE public.notes
ADD COLUMN IF NOT EXISTS embedding extensions.vector(768);

CREATE INDEX IF NOT EXISTS idx_notes_embedding_hnsw
ON public.notes USING hnsw (embedding extensions.vector_cosine_ops);

CREATE OR REPLACE FUNCTION public.match_notes(
    query_embedding extensions.vector(768),
    match_threshold DOUBLE PRECISION DEFAULT 0.35,
    match_count INTEGER DEFAULT 6
)
RETURNS TABLE (
    id UUID,
    title TEXT,
    content TEXT,
    tags TEXT[],
    is_pinned BOOLEAN,
    updated_at TIMESTAMPTZ,
    similarity DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
AS $$
    SELECT
        n.id,
        n.title,
        n.content,
        n.tags,
        n.is_pinned,
        n.updated_at,
        (1 - (n.embedding <=> query_embedding))::DOUBLE PRECISION AS similarity
    FROM public.notes n
    WHERE n.user_id = (SELECT auth.uid())
      AND n.embedding IS NOT NULL
      AND (1 - (n.embedding <=> query_embedding)) >= match_threshold
    ORDER BY n.embedding <=> query_embedding ASC
    LIMIT GREATEST(1, LEAST(match_count, 20));
$$;

REVOKE ALL ON FUNCTION public.match_notes(extensions.vector(768), DOUBLE PRECISION, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_notes(extensions.vector(768), DOUBLE PRECISION, INTEGER) TO authenticated;
