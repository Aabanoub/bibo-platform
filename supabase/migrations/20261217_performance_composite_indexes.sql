-- Performance Composite Indexes (Audit #13)
-- Local migration only: review & apply to Supabase when ready (NOT auto-applied to production).

-- 1. Tasks: default newest-first listing & completed-today summary queries
CREATE INDEX IF NOT EXISTS idx_tasks_user_created_desc
  ON public.tasks (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tasks_user_status_updated_desc
  ON public.tasks (user_id, status, updated_at DESC);

-- 2. Transactions: default date/created_at descending sort & recent window queries
CREATE INDEX IF NOT EXISTS idx_transactions_user_date_created_desc
  ON public.transactions (user_id, date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_user_created_desc
  ON public.transactions (user_id, created_at DESC);

-- 3. Notes: pinned-first + updated_at ordering and unindexed embedding backfill partial index
CREATE INDEX IF NOT EXISTS idx_notes_user_pinned_updated_desc
  ON public.notes (user_id, is_pinned DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_notes_user_unindexed_embedding
  ON public.notes (user_id)
  WHERE embedding IS NULL;

-- 4. Habit logs: per-user date range scans (365-day view, dashboard, daily summary, weekly review)
CREATE INDEX IF NOT EXISTS idx_habit_logs_user_completed_desc
  ON public.habit_logs (user_id, completed_at DESC);

-- 5. Chat messages: reverse-chronological pagination (.order created_at DESC .limit 61)
CREATE INDEX IF NOT EXISTS idx_chat_messages_user_created_desc
  ON public.chat_messages (user_id, created_at DESC);

-- 6. Notifications: dropdown latest-25 feed & unread count/bulk-read updates
CREATE INDEX IF NOT EXISTS idx_notifications_user_created_desc
  ON public.notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, is_read)
  WHERE is_read = false;

-- 7. Daily schedule items: 90-day lookback planner sort coverage
CREATE INDEX IF NOT EXISTS idx_daily_schedule_items_user_date_sort
  ON public.daily_schedule_items (user_id, date ASC, sort_order ASC, start_time ASC);
