-- ============================================================================
-- Migration: Mobile Device Pairing Tokens for Android Widgets & Notifications
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.mobile_device_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  device_label TEXT NOT NULL DEFAULT 'Android App',
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mobile_device_tokens_user_id
  ON public.mobile_device_tokens (user_id, created_at DESC);

ALTER TABLE public.mobile_device_tokens ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'mobile_device_tokens' AND policyname = 'Users manage own mobile tokens'
  ) THEN
    CREATE POLICY "Users manage own mobile tokens"
      ON public.mobile_device_tokens
      FOR ALL
      USING ((select auth.uid()) = user_id)
      WITH CHECK ((select auth.uid()) = user_id);
  END IF;
END $$;
