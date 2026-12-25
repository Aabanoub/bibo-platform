-- Audience Segment and Specific-User Targeting for Owner Popup Broadcasts

ALTER TABLE IF EXISTS public.popup_broadcasts
  ADD COLUMN IF NOT EXISTS target_mode TEXT NOT NULL DEFAULT 'all'
    CHECK (target_mode IN ('all', 'segment', 'specific_users')),
  ADD COLUMN IF NOT EXISTS target_config JSONB NOT NULL DEFAULT '{}'::jsonb;
