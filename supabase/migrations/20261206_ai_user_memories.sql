-- Long-term persistent AI memories & user preferences ($0 Personalization Layer)
CREATE TABLE IF NOT EXISTS public.user_memories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL DEFAULT auth.uid(),
  category    TEXT NOT NULL DEFAULT 'preference',
  content     TEXT NOT NULL CHECK (char_length(content) BETWEEN 2 AND 1000),
  importance  INT NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_memories_lookup
  ON public.user_memories (user_id, importance DESC, updated_at DESC);

ALTER TABLE public.user_memories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own memories" ON public.user_memories;
CREATE POLICY "Users can view their own memories"
  ON public.user_memories FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert their own memories" ON public.user_memories;
CREATE POLICY "Users can insert their own memories"
  ON public.user_memories FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update their own memories" ON public.user_memories;
CREATE POLICY "Users can update their own memories"
  ON public.user_memories FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete their own memories" ON public.user_memories;
CREATE POLICY "Users can delete their own memories"
  ON public.user_memories FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);
