-- Psychology-Driven Scheduling (Folder Affinity, Daily Mood/Hours Check-In)
-- and Per-User Telegram Message Scheduler

ALTER TABLE public.task_folders
  ADD COLUMN IF NOT EXISTS affinity TEXT NOT NULL DEFAULT 'neutral'
  CHECK (affinity IN ('love', 'neutral', 'heavy'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS daily_mood TEXT DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS daily_mood_date DATE,
  ADD COLUMN IF NOT EXISTS daily_hours_available NUMERIC(4,1),
  ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT,
  ADD COLUMN IF NOT EXISTS telegram_timezone TEXT NOT NULL DEFAULT 'Africa/Cairo';

CREATE INDEX IF NOT EXISTS idx_profiles_telegram_chat_id
  ON public.profiles (telegram_chat_id)
  WHERE telegram_chat_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.telegram_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Daily Briefing',
  send_time TEXT NOT NULL DEFAULT '08:00',
  timezone TEXT NOT NULL DEFAULT 'Africa/Cairo',
  days_mode TEXT NOT NULL DEFAULT 'daily' CHECK (days_mode IN ('daily', 'weekdays', 'weekends', 'once')),
  target_date DATE,
  include_sections JSONB NOT NULL DEFAULT '{"tasks":true,"habits":true,"schedule":true,"finance":true,"exams":true,"ai_tip":true}'::jsonb,
  message_mode TEXT NOT NULL DEFAULT 'auto' CHECK (message_mode IN ('auto', 'custom')),
  custom_message TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_sent_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_telegram_schedules_active
  ON public.telegram_schedules (is_active, user_id);

ALTER TABLE public.telegram_schedules ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'telegram_schedules' AND policyname = 'Users manage own telegram schedules'
  ) THEN
    CREATE POLICY "Users manage own telegram schedules"
      ON public.telegram_schedules
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;
