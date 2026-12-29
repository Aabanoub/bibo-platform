-- ============================================================================
-- Migration: Lock down server-only SECURITY DEFINER RPC functions so neither
--            `anon` nor `authenticated` can invoke them via PostgREST RPC.
--            Supabase default privileges explicitly grant EXECUTE to `anon`
--            and `authenticated` in `public`, so revoking from PUBLIC alone
--            is insufficient.
-- ============================================================================

REVOKE ALL ON FUNCTION public.consume_user_ai_quota(uuid, date, text, integer, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_user_ai_quota(uuid, date, text, integer, integer, text) TO service_role;

REVOKE ALL ON FUNCTION public.revoke_user_sessions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_user_sessions(uuid) TO service_role;
