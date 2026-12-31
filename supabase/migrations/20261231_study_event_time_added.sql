-- ============================================================================
-- Migration: Allow 'time_added' event type in study_session_events so extra
--            +5m / +10m timer extensions are tracked in Daily Study Reports.
-- ============================================================================

ALTER TABLE public.study_session_events
  DROP CONSTRAINT IF EXISTS study_session_events_event_type_check;

ALTER TABLE public.study_session_events
  ADD CONSTRAINT study_session_events_event_type_check CHECK (
    event_type IN ('start', 'pause', 'resume', 'finish', 'break_start', 'break_end', 'time_added')
  );
