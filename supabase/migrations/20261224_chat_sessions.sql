-- Multi-Chat Sessions: splits one giant cumulative chat_messages feed into
-- isolated ChatGPT/Gemini-style conversations while preserving legacy history.

CREATE TABLE IF NOT EXISTS public.chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'New Chat',
  persona TEXT NOT NULL DEFAULT 'executive-assistant',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_updated_desc
  ON public.chat_sessions (user_id, updated_at DESC);

ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_sessions' AND policyname = 'Users manage own chat sessions'
  ) THEN
    CREATE POLICY "Users manage own chat sessions"
      ON public.chat_sessions
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES public.chat_sessions(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_chat_messages_session_created
  ON public.chat_messages (user_id, session_id, created_at DESC);

DO $$
DECLARE
  rec RECORD;
  legacy_id UUID;
BEGIN
  FOR rec IN
    SELECT DISTINCT user_id
    FROM public.chat_messages
    WHERE session_id IS NULL
  LOOP
    INSERT INTO public.chat_sessions (user_id, title, created_at, updated_at)
    SELECT
      rec.user_id,
      COALESCE(
        NULLIF(LEFT(TRIM((
          SELECT content FROM public.chat_messages m2
          WHERE m2.user_id = rec.user_id AND m2.role = 'user' AND m2.session_id IS NULL
          ORDER BY m2.created_at ASC LIMIT 1
        )), 48), ''),
        'Previous Chat'
      ),
      COALESCE((SELECT MIN(created_at) FROM public.chat_messages m3 WHERE m3.user_id = rec.user_id AND m3.session_id IS NULL), now()),
      COALESCE((SELECT MAX(created_at) FROM public.chat_messages m4 WHERE m4.user_id = rec.user_id AND m4.session_id IS NULL), now())
    RETURNING id INTO legacy_id;

    UPDATE public.chat_messages
    SET session_id = legacy_id
    WHERE user_id = rec.user_id AND session_id IS NULL;
  END LOOP;
END $$;
