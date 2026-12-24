-- 2027 Midnight Vault Queue: holds pre-New-Year 2027 blueprints safely until
-- local Jan 1, 2027 00:00:00 before creating tasks/habits and firing Telegram kickoff.

CREATE TABLE IF NOT EXISTS public.new_year_queued_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_year INTEGER NOT NULL DEFAULT 2027,
  timezone TEXT NOT NULL DEFAULT 'Africa/Cairo',
  blueprint JSONB NOT NULL,
  save_note BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'launching', 'launched', 'cancelled')),
  launched_at TIMESTAMPTZ,
  telegram_sent BOOLEAN NOT NULL DEFAULT false,
  commit_summary JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_new_year_queued_status
  ON public.new_year_queued_plans (status, target_year, user_id);

ALTER TABLE public.new_year_queued_plans ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'new_year_queued_plans' AND policyname = 'Users manage own new year queued plans'
  ) THEN
    CREATE POLICY "Users manage own new year queued plans"
      ON public.new_year_queued_plans
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;
