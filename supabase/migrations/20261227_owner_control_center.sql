-- ============================================================================
-- Migration: Owner Control Center (Platform Settings, Feature Flags, Quotas,
--            Audit Logs, Error Logs, and User Feedback Inbox)
-- ============================================================================

-- 1. Global Singleton Platform Settings (service-role accessed only)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id TEXT PRIMARY KEY DEFAULT 'global',
  maintenance_mode BOOLEAN NOT NULL DEFAULT false,
  maintenance_message TEXT NOT NULL DEFAULT 'We are performing scheduled upgrades on Evolve. Your data is safe—please check back shortly.',
  maintenance_eta TEXT NOT NULL DEFAULT '',
  signup_mode TEXT NOT NULL DEFAULT 'open' CHECK (signup_mode IN ('open', 'invite_only', 'paused')),
  signup_invite_code TEXT NOT NULL DEFAULT '',
  seasonal_override TEXT NOT NULL DEFAULT 'auto' CHECK (seasonal_override IN ('auto', 'force_on', 'force_off')),
  feature_flags JSONB NOT NULL DEFAULT '{}'::jsonb,
  ai_provider_order JSONB NOT NULL DEFAULT '["groq","cerebras","gemini","openrouter"]'::jsonb,
  ai_model_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  ai_daily_quotas JSONB NOT NULL DEFAULT '{}'::jsonb,
  owner_telegram_alerts JSONB NOT NULL DEFAULT '{}'::jsonb,
  cron_status JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

-- Seed default singleton row safely if absent
INSERT INTO public.platform_settings (id)
VALUES ('global')
ON CONFLICT (id) DO NOTHING;

-- 2. Daily Per-User AI Quota Accounting (service-role accessed only)
CREATE TABLE IF NOT EXISTS public.user_daily_ai_usage (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  chat_count INT NOT NULL DEFAULT 0,
  tools_count INT NOT NULL DEFAULT 0,
  media_count INT NOT NULL DEFAULT 0,
  last_route TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_user_daily_ai_usage_date
  ON public.user_daily_ai_usage (usage_date DESC);

ALTER TABLE public.user_daily_ai_usage ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.consume_user_ai_quota(
  p_user_id UUID,
  p_usage_date DATE,
  p_bucket TEXT,
  p_limit INT,
  p_global_cap INT,
  p_route TEXT DEFAULT NULL
)
RETURNS TABLE (
  allowed BOOLEAN,
  current_count INT,
  global_count INT,
  reason TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.user_daily_ai_usage%ROWTYPE;
  v_global INT := 0;
  v_cur INT := 0;
BEGIN
  -- Compute aggregate usage for today across all users
  SELECT COALESCE(SUM(chat_count + tools_count + media_count), 0)::INT
    INTO v_global
    FROM public.user_daily_ai_usage
   WHERE usage_date = p_usage_date;

  IF p_global_cap > 0 AND v_global >= p_global_cap THEN
    RETURN QUERY SELECT false, 0, v_global, 'global_cap'::TEXT;
    RETURN;
  END IF;

  INSERT INTO public.user_daily_ai_usage (user_id, usage_date, chat_count, tools_count, media_count, last_route, updated_at)
  VALUES (p_user_id, p_usage_date, 0, 0, 0, p_route, now())
  ON CONFLICT (user_id, usage_date) DO NOTHING;

  SELECT *
    INTO v_row
    FROM public.user_daily_ai_usage
   WHERE user_id = p_user_id AND usage_date = p_usage_date
   FOR UPDATE;

  IF p_bucket = 'chat' THEN
    v_cur := v_row.chat_count;
  ELSIF p_bucket = 'media' THEN
    v_cur := v_row.media_count;
  ELSE
    v_cur := v_row.tools_count;
  END IF;

  IF p_limit >= 0 AND v_cur >= p_limit THEN
    RETURN QUERY SELECT false, v_cur, v_global, 'user_limit'::TEXT;
    RETURN;
  END IF;

  UPDATE public.user_daily_ai_usage
     SET chat_count = chat_count + CASE WHEN p_bucket = 'chat' THEN 1 ELSE 0 END,
         media_count = media_count + CASE WHEN p_bucket = 'media' THEN 1 ELSE 0 END,
         tools_count = tools_count + CASE WHEN p_bucket NOT IN ('chat', 'media') THEN 1 ELSE 0 END,
         last_route = COALESCE(p_route, last_route),
         updated_at = now()
   WHERE user_id = p_user_id AND usage_date = p_usage_date;

  RETURN QUERY SELECT true, v_cur + 1, v_global + 1, 'ok'::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_user_ai_quota(UUID, DATE, TEXT, INT, INT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_user_ai_quota(UUID, DATE, TEXT, INT, INT, TEXT) TO service_role;

-- 3. Immutable Owner Audit Logs (service-role accessed only)
CREATE TABLE IF NOT EXISTS public.owner_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT 'system',
  target_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_owner_audit_logs_created
  ON public.owner_audit_logs (created_at DESC);

ALTER TABLE public.owner_audit_logs ENABLE ROW LEVEL SECURITY;

-- 4. User Feedback & Bug Reports Inbox
CREATE TABLE IF NOT EXISTS public.user_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_email TEXT,
  category TEXT NOT NULL DEFAULT 'bug' CHECK (category IN ('bug', 'feature', 'other')),
  message TEXT NOT NULL,
  page_path TEXT,
  viewport TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'resolved', 'dismissed')),
  owner_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_feedback_status_created
  ON public.user_feedback (status, created_at DESC);

ALTER TABLE public.user_feedback ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'user_feedback'
      AND policyname = 'Users read and submit own feedback'
  ) THEN
    CREATE POLICY "Users read and submit own feedback"
      ON public.user_feedback
      FOR ALL
      TO authenticated
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- 5. Application Error Telemetry Logs (service-role accessed only)
CREATE TABLE IF NOT EXISTS public.app_error_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'error' CHECK (severity IN ('warn', 'error', 'critical')),
  message TEXT NOT NULL,
  user_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  resolved BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_app_error_logs_resolved_created
  ON public.app_error_logs (resolved, created_at DESC);

ALTER TABLE public.app_error_logs ENABLE ROW LEVEL SECURITY;
