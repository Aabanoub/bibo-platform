-- ============================================================================
-- Migration: Track Missing Admin/Feature Tables & Enforce Row-Level Security
-- Covers: popup_broadcasts, popup_broadcast_dismissals, ai_training_config,
--         ai_training_examples, and telegram_link_tokens
-- ============================================================================

-- 1. Owner Popup Broadcast Campaigns (accessed exclusively via service-role API routes)
CREATE TABLE IF NOT EXISTS public.popup_broadcasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL DEFAULT 'Announcement',
  is_active BOOLEAN NOT NULL DEFAULT true,
  show_frequency TEXT NOT NULL DEFAULT 'once' CHECK (show_frequency IN ('once', 'daily', 'always')),
  canvas_width INT NOT NULL DEFAULT 680,
  canvas_height INT NOT NULL DEFAULT 420,
  background JSONB NOT NULL DEFAULT '{}'::jsonb,
  elements JSONB NOT NULL DEFAULT '[]'::jsonb,
  backdrop_style TEXT NOT NULL DEFAULT 'dark-blur' CHECK (backdrop_style IN ('dark-blur', 'neon-glow', 'soft-tint')),
  border_color TEXT NOT NULL DEFAULT 'rgba(56,189,248,0.35)',
  border_radius INT NOT NULL DEFAULT 24,
  target_mode TEXT NOT NULL DEFAULT 'all' CHECK (target_mode IN ('all', 'segment', 'specific_users')),
  target_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  starts_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_popup_broadcasts_active_updated
  ON public.popup_broadcasts (is_active, updated_at DESC);

ALTER TABLE public.popup_broadcasts ENABLE ROW LEVEL SECURITY;

-- 2. Per-User Popup Broadcast Dismissals
CREATE TABLE IF NOT EXISTS public.popup_broadcast_dismissals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_id UUID NOT NULL REFERENCES public.popup_broadcasts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dismissed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_popup_broadcast_dismissals UNIQUE (broadcast_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_popup_broadcast_dismissals_user
  ON public.popup_broadcast_dismissals (user_id, broadcast_id);

ALTER TABLE public.popup_broadcast_dismissals ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'popup_broadcast_dismissals'
      AND policyname = 'Users manage own broadcast dismissals'
  ) THEN
    CREATE POLICY "Users manage own broadcast dismissals"
      ON public.popup_broadcast_dismissals
      FOR ALL
      TO authenticated
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- 3. Global Owner AI Behavior Training Config (service-role only)
CREATE TABLE IF NOT EXISTS public.ai_training_config (
  id TEXT PRIMARY KEY DEFAULT 'global',
  identity_prompt TEXT NOT NULL DEFAULT '',
  tone_preset TEXT NOT NULL DEFAULT 'warm-coach',
  warmth INT NOT NULL DEFAULT 4,
  directness INT NOT NULL DEFAULT 4,
  humor INT NOT NULL DEFAULT 3,
  emoji_level TEXT NOT NULL DEFAULT 'subtle',
  language_style TEXT NOT NULL DEFAULT 'match_user_bilingual',
  rules JSONB NOT NULL DEFAULT '[]'::jsonb,
  never_do TEXT[] NOT NULL DEFAULT '{}',
  custom_playbook TEXT NOT NULL DEFAULT '',
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.ai_training_config ENABLE ROW LEVEL SECURITY;

-- 4. Global Owner AI Behavior Few-Shot Examples (service-role only)
CREATE TABLE IF NOT EXISTS public.ai_training_examples (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  user_message TEXT NOT NULL,
  ideal_reply TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_training_examples_order
  ON public.ai_training_examples (sort_order ASC, created_at ASC);

ALTER TABLE public.ai_training_examples ENABLE ROW LEVEL SECURITY;

-- 5. Short-Lived Telegram 1-Tap Link & OTP Verification Tokens
CREATE TABLE IF NOT EXISTS public.telegram_link_tokens (
  token TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pending_chat_id TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_telegram_link_tokens_user_expires
  ON public.telegram_link_tokens (user_id, expires_at DESC);

ALTER TABLE public.telegram_link_tokens ENABLE ROW LEVEL SECURITY;

-- 6. Distributed Signup Rate Limits (service-role / SECURITY DEFINER RPC only)
CREATE TABLE IF NOT EXISTS public.signup_rate_limits (
  rate_key TEXT PRIMARY KEY,
  attempts TIMESTAMPTZ[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.signup_rate_limits ENABLE ROW LEVEL SECURITY;
