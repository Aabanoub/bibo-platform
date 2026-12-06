-- Migration: Align notification ecosystem, tasks.completed_at, active_study_timers, and RPC execute permissions
-- Applied to live project expsjwoenopbjonqnqdw on 2026-12-06

ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS event_id TEXT;
CREATE INDEX IF NOT EXISTS idx_notifications_user_event ON public.notifications (user_id, event_id);

CREATE TABLE IF NOT EXISTS public.notification_preferences (
    id                      UUID PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
    user_id                 UUID NOT NULL UNIQUE REFERENCES auth.users (id) ON DELETE CASCADE,
    in_app_enabled          BOOLEAN NOT NULL DEFAULT true,
    browser_enabled         BOOLEAN NOT NULL DEFAULT true,
    push_enabled            BOOLEAN NOT NULL DEFAULT true,
    task_reminders          BOOLEAN NOT NULL DEFAULT true,
    countdown_reminders     BOOLEAN NOT NULL DEFAULT true,
    finance_alerts          BOOLEAN NOT NULL DEFAULT true,
    salary_reminders        BOOLEAN NOT NULL DEFAULT true,
    habit_reminders         BOOLEAN NOT NULL DEFAULT true,
    ai_notifications        BOOLEAN NOT NULL DEFAULT true,
    quiet_hours_enabled     BOOLEAN NOT NULL DEFAULT false,
    quiet_hours_start       TEXT NOT NULL DEFAULT '22:00',
    quiet_hours_end         TEXT NOT NULL DEFAULT '08:00',
    timezone                TEXT NOT NULL DEFAULT 'UTC',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notif_prefs_user_id ON public.notification_preferences (user_id);
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own notification preferences" ON public.notification_preferences;
DROP POLICY IF EXISTS "Users can insert own notification preferences" ON public.notification_preferences;
DROP POLICY IF EXISTS "Users can update own notification preferences" ON public.notification_preferences;
DROP POLICY IF EXISTS "Users can delete own notification preferences" ON public.notification_preferences;

CREATE POLICY "Users can view own notification preferences" ON public.notification_preferences FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "Users can insert own notification preferences" ON public.notification_preferences FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Users can update own notification preferences" ON public.notification_preferences FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Users can delete own notification preferences" ON public.notification_preferences FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.scheduled_notifications (
    id                  UUID PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
    user_id             UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    idempotency_key     TEXT NOT NULL,
    title               TEXT NOT NULL,
    message             TEXT NOT NULL,
    category            TEXT NOT NULL DEFAULT 'reminder',
    action_url          TEXT DEFAULT '/',
    scheduled_for       TIMESTAMPTZ NOT NULL,
    status              TEXT NOT NULL DEFAULT 'pending',
    retry_count         INT NOT NULL DEFAULT 0,
    last_error          TEXT,
    sent_at             TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_scheduled_notifications_idempotency UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_scheduled_notifications_pending ON public.scheduled_notifications (status, scheduled_for) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_scheduled_notifications_user ON public.scheduled_notifications (user_id);
ALTER TABLE public.scheduled_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own scheduled notifications" ON public.scheduled_notifications;
DROP POLICY IF EXISTS "Users can insert own scheduled notifications" ON public.scheduled_notifications;
DROP POLICY IF EXISTS "Users can update own scheduled notifications" ON public.scheduled_notifications;
DROP POLICY IF EXISTS "Users can delete own scheduled notifications" ON public.scheduled_notifications;

CREATE POLICY "Users can view own scheduled notifications" ON public.scheduled_notifications FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "Users can insert own scheduled notifications" ON public.scheduled_notifications FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Users can update own scheduled notifications" ON public.scheduled_notifications FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Users can delete own scheduled notifications" ON public.scheduled_notifications FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

ALTER TABLE public.active_study_timers ADD COLUMN IF NOT EXISTS duration_minutes INTEGER NOT NULL DEFAULT 30;
ALTER TABLE public.active_study_timers ADD COLUMN IF NOT EXISTS total_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.active_study_timers ALTER COLUMN total_duration_seconds SET DEFAULT 0;
UPDATE public.active_study_timers SET total_seconds = COALESCE(NULLIF(total_seconds, 0), total_duration_seconds, 0) WHERE total_seconds = 0;

CREATE INDEX IF NOT EXISTS idx_salary_cycles_plan_id ON public.salary_distribution_cycles (plan_id);
CREATE INDEX IF NOT EXISTS idx_salary_cycles_source_tx_id ON public.salary_distribution_cycles (source_transaction_id);

REVOKE ALL ON FUNCTION public.reset_user_data(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_user_data(UUID) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
