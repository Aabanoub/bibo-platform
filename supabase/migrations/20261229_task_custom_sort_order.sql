-- Allow users to save their own manual custom order on tasks alongside AI scheduling
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS sort_order integer;

CREATE INDEX IF NOT EXISTS idx_tasks_user_sort_order
  ON public.tasks (user_id, sort_order);
