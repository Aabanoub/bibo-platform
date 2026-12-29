-- ============================================================================
-- Migration: Study Mode Daily Report Events & Separate Parent Telegram Bot
-- Keeps parent study reports strictly separate from personal Daily Brief bot
-- (`profiles.telegram_chat_id` remains untouched).
-- ============================================================================

-- 1. Separate Parent Study Report Telegram settings on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS study_report_chat_id TEXT,
  ADD COLUMN IF NOT EXISTS study_report_auto_send BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS study_report_send_time TEXT NOT NULL DEFAULT '21:00',
  ADD COLUMN IF NOT EXISTS study_report_student_label TEXT;

-- 2. Chronological Study Mode session & pause event log (for real daily PDFs)
CREATE TABLE IF NOT EXISTS public.study_session_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  task_title TEXT NOT NULL,
  subject_name TEXT,
  event_date DATE NOT NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN ('start', 'pause', 'resume', 'finish', 'break_start', 'break_end')
  ),
  pause_source TEXT CHECK (
    pause_source IS NULL OR pause_source IN ('manual', 'noise_guard', 'webcam_away', 'system')
  ),
  pause_reason TEXT,
  planned_minutes INTEGER,
  duration_seconds INTEGER,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_study_session_events_user_date
  ON public.study_session_events (user_id, event_date, created_at);

CREATE INDEX IF NOT EXISTS idx_study_session_events_session
  ON public.study_session_events (user_id, session_id, created_at);

ALTER TABLE public.study_session_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own study session events" ON public.study_session_events;
CREATE POLICY "Users manage own study session events"
  ON public.study_session_events
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
