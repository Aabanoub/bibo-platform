-- Persist exact cross-device paused duration and active pause timestamp for study timers
alter table public.active_study_timers
  add column if not exists paused_seconds integer not null default 0,
  add column if not exists paused_at timestamptz null;
