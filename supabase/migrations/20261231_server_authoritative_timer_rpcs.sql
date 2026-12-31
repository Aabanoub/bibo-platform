-- ============================================================================
-- Migration: Server-Authoritative Study Timer (Zero Drift Across All Devices)
-- Postgres `now()` is the single clock. Phone and laptop never send their own
-- `seconds_left` or `paused_seconds`; they call atomic SECURITY INVOKER RPCs
-- and render `ends_at - (Date.now() + clockOffsetMs)`.
-- ============================================================================

ALTER TABLE public.active_study_timers
  ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ;

-- 1. Read active timer + authoritative Postgres `server_now`
CREATE OR REPLACE FUNCTION public.get_study_timer()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now TIMESTAMPTZ := clock_timestamp();
  v_row public.active_study_timers%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('timer', NULL, 'server_now', v_now);
  END IF;

  SELECT * INTO v_row
    FROM public.active_study_timers
   WHERE user_id = v_uid;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('timer', NULL, 'server_now', v_now);
  END IF;

  RETURN jsonb_build_object('timer', to_jsonb(v_row), 'server_now', v_now);
END;
$$;

-- 2. Start a fresh study/break timer using Postgres clock
CREATE OR REPLACE FUNCTION public.start_study_timer(
  p_session_id TEXT,
  p_session_type TEXT,
  p_title TEXT,
  p_duration_minutes INT,
  p_total_seconds INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now TIMESTAMPTZ := clock_timestamp();
  v_total INT := GREATEST(1, COALESCE(p_total_seconds, GREATEST(1, p_duration_minutes) * 60));
  v_row public.active_study_timers%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  INSERT INTO public.active_study_timers (
    user_id,
    session_id,
    session_type,
    title,
    duration_minutes,
    total_duration_seconds,
    total_seconds,
    seconds_left,
    is_running,
    started_at,
    ends_at,
    paused_seconds,
    paused_at,
    updated_at
  )
  VALUES (
    v_uid,
    p_session_id,
    COALESCE(NULLIF(p_session_type, ''), 'task'),
    COALESCE(NULLIF(p_title, ''), 'Study Session'),
    GREATEST(1, COALESCE(p_duration_minutes, ROUND(v_total / 60.0)::INT)),
    v_total,
    v_total,
    v_total,
    TRUE,
    v_now,
    v_now + make_interval(secs => v_total),
    0,
    NULL,
    v_now
  )
  ON CONFLICT (user_id) DO UPDATE SET
    session_id = EXCLUDED.session_id,
    session_type = EXCLUDED.session_type,
    title = EXCLUDED.title,
    duration_minutes = EXCLUDED.duration_minutes,
    total_duration_seconds = EXCLUDED.total_duration_seconds,
    total_seconds = EXCLUDED.total_seconds,
    seconds_left = EXCLUDED.seconds_left,
    is_running = TRUE,
    started_at = v_now,
    ends_at = v_now + make_interval(secs => v_total),
    paused_seconds = 0,
    paused_at = NULL,
    updated_at = v_now
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('timer', to_jsonb(v_row), 'server_now', v_now);
END;
$$;

-- 3. Pause timer atomically using Postgres clock (idempotent!)
CREATE OR REPLACE FUNCTION public.pause_study_timer()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now TIMESTAMPTZ := clock_timestamp();
  v_row public.active_study_timers%ROWTYPE;
  v_remaining INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_row
    FROM public.active_study_timers
   WHERE user_id = v_uid
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('timer', NULL, 'server_now', v_now);
  END IF;

  IF NOT v_row.is_running THEN
    RETURN jsonb_build_object('timer', to_jsonb(v_row), 'server_now', v_now);
  END IF;

  v_remaining := GREATEST(
    0,
    LEAST(
      v_row.total_seconds,
      ROUND(
        EXTRACT(
          EPOCH FROM (
            COALESCE(v_row.ends_at, v_row.started_at + make_interval(secs => v_row.seconds_left)) - v_now
          )
        )
      )::INT
    )
  );

  UPDATE public.active_study_timers
     SET is_running = FALSE,
         seconds_left = v_remaining,
         ends_at = NULL,
         paused_at = v_now,
         updated_at = v_now
   WHERE user_id = v_uid
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('timer', to_jsonb(v_row), 'server_now', v_now);
END;
$$;

-- 4. Resume timer atomically, banking exact Postgres paused seconds (idempotent!)
CREATE OR REPLACE FUNCTION public.resume_study_timer()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now TIMESTAMPTZ := clock_timestamp();
  v_row public.active_study_timers%ROWTYPE;
  v_pause_delta INT;
  v_new_paused INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_row
    FROM public.active_study_timers
   WHERE user_id = v_uid
     FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('timer', NULL, 'server_now', v_now);
  END IF;

  IF v_row.is_running THEN
    RETURN jsonb_build_object('timer', to_jsonb(v_row), 'server_now', v_now);
  END IF;

  v_pause_delta := GREATEST(
    0,
    ROUND(EXTRACT(EPOCH FROM (v_now - COALESCE(v_row.paused_at, v_row.updated_at))))::INT
  );
  v_new_paused := GREATEST(0, COALESCE(v_row.paused_seconds, 0)) + v_pause_delta;

  UPDATE public.active_study_timers
     SET is_running = TRUE,
         started_at = v_now,
         ends_at = v_now + make_interval(secs => GREATEST(0, v_row.seconds_left)),
         paused_seconds = v_new_paused,
         paused_at = NULL,
         updated_at = v_now
   WHERE user_id = v_uid
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('timer', to_jsonb(v_row), 'server_now', v_now);
END;
$$;

-- 5. Extend active/ended timer (+5m / +10m) atomically using Postgres clock
CREATE OR REPLACE FUNCTION public.extend_study_timer(
  p_session_id TEXT,
  p_session_type TEXT,
  p_title TEXT,
  p_extra_seconds INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now TIMESTAMPTZ := clock_timestamp();
  v_extra INT := GREATEST(60, LEAST(7200, COALESCE(p_extra_seconds, 300)));
  v_row public.active_study_timers%ROWTYPE;
  v_prev_paused INT := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_row
    FROM public.active_study_timers
   WHERE user_id = v_uid
     FOR UPDATE;

  IF FOUND AND v_row.session_id = p_session_id THEN
    v_prev_paused := GREATEST(0, COALESCE(v_row.paused_seconds, 0));
    IF NOT v_row.is_running AND v_row.paused_at IS NOT NULL THEN
      v_prev_paused := v_prev_paused + GREATEST(0, ROUND(EXTRACT(EPOCH FROM (v_now - v_row.paused_at)))::INT);
    END IF;
  END IF;

  INSERT INTO public.active_study_timers (
    user_id,
    session_id,
    session_type,
    title,
    duration_minutes,
    total_duration_seconds,
    total_seconds,
    seconds_left,
    is_running,
    started_at,
    ends_at,
    paused_seconds,
    paused_at,
    updated_at
  )
  VALUES (
    v_uid,
    p_session_id,
    COALESCE(NULLIF(p_session_type, ''), 'task'),
    COALESCE(NULLIF(p_title, ''), 'Study Session'),
    GREATEST(1, ROUND(v_extra / 60.0)::INT),
    v_extra,
    v_extra,
    v_extra,
    TRUE,
    v_now,
    v_now + make_interval(secs => v_extra),
    v_prev_paused,
    NULL,
    v_now
  )
  ON CONFLICT (user_id) DO UPDATE SET
    session_id = EXCLUDED.session_id,
    session_type = EXCLUDED.session_type,
    title = EXCLUDED.title,
    duration_minutes = EXCLUDED.duration_minutes,
    total_duration_seconds = EXCLUDED.total_duration_seconds,
    total_seconds = EXCLUDED.total_seconds,
    seconds_left = EXCLUDED.seconds_left,
    is_running = TRUE,
    started_at = v_now,
    ends_at = v_now + make_interval(secs => v_extra),
    paused_seconds = v_prev_paused,
    paused_at = NULL,
    updated_at = v_now
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('timer', to_jsonb(v_row), 'server_now', v_now);
END;
$$;

-- Restrict execution strictly to signed-in users and service_role
REVOKE ALL ON FUNCTION public.get_study_timer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_study_timer() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.start_study_timer(TEXT, TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_study_timer(TEXT, TEXT, TEXT, INT, INT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.pause_study_timer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pause_study_timer() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.resume_study_timer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resume_study_timer() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.extend_study_timer(TEXT, TEXT, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.extend_study_timer(TEXT, TEXT, TEXT, INT) TO authenticated, service_role;
