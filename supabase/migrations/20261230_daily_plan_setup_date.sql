-- ============================================================================
-- Migration: Track daily first-time Morning Setup completion per user in Supabase
-- So completing (or skipping) the daily Study Mode setup on laptop prevents
-- it from popping up again on the phone on the same day.
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS daily_plan_setup_date DATE;
