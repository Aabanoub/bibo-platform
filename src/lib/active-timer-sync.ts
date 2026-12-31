// ============================================================================
// Cross-Device Active Study Timer Synchronization Service
// Server-authoritative architecture: Postgres `clock_timestamp()` is the single
// source of truth. Devices call atomic SECURITY INVOKER RPCs and render
// `ends_at - (Date.now() + serverClockOffsetMs)` so drift between phone and
// laptop is mathematically zero even with skewed device clocks.
// ============================================================================

import { SupabaseClient } from '@supabase/supabase-js';
import type { ActiveStudyTimerState, ScheduleSessionType } from '@/types';

export interface AdjustedTimerState {
  sessionId: string;
  sessionType: ScheduleSessionType;
  title: string;
  durationMinutes: number;
  totalSeconds: number;
  secondsLeft: number;
  isRunning: boolean;
  isFinished: boolean;
  /** Total banked seconds spent paused in earlier pauses for this session */
  pausedSeconds: number;
  /** ISO timestamp when the current pause started (null while running) */
  pausedAt: string | null;
  /** Authoritative Postgres end timestamp while running (null while paused) */
  endsAt: string | null;
  /** Offset (server_now - local Date.now()) in ms to cancel device clock skew */
  serverClockOffsetMs: number;
  /** Server/writer ISO timestamp used to reject stale out-of-order packets */
  updatedAt: string | null;
}

export type ServerTimerRpcResult =
  | {
      ok: true;
      state: AdjustedTimerState | null;
      serverClockOffsetMs: number;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Calculates current seconds left and synchronized pause state using the
 * authoritative Postgres clock (`ends_at` + `server_now`) when available.
 */
export function computeAdjustedTimerState(
  saved: ActiveStudyTimerState,
  serverNowIso?: string | null,
  knownClockOffsetMs = 0
): AdjustedTimerState {
  const localNowMs = Date.now();
  const parsedServerNow = serverNowIso ? new Date(serverNowIso).getTime() : NaN;
  const serverClockOffsetMs = Number.isFinite(parsedServerNow)
    ? parsedServerNow - localNowMs
    : Number.isFinite(knownClockOffsetMs)
      ? knownClockOffsetMs
      : 0;
  const effectiveNowMs = Number.isFinite(parsedServerNow)
    ? parsedServerNow
    : localNowMs + serverClockOffsetMs;

  const pausedSeconds = Math.max(0, Math.floor(Number(saved.paused_seconds) || 0));
  const updatedAt = saved.updated_at || saved.started_at || null;
  const rawTotal =
    Number(saved.total_seconds) ||
    Number((saved as unknown as { total_duration_seconds?: number }).total_duration_seconds) ||
    0;
  const safeTotal = Math.max(1, Math.floor(rawTotal));
  const rawLeft = Math.max(0, Math.min(safeTotal, Math.floor(Number(saved.seconds_left) || 0)));

  if (!saved.is_running) {
    // Clamp paused_at safely so a corrupt/future timestamp cannot jump paused time wildly
    let pausedAt = saved.paused_at || updatedAt || null;
    if (pausedAt) {
      const pMs = new Date(pausedAt).getTime();
      if (!Number.isFinite(pMs) || pMs > effectiveNowMs + 60_000) {
        pausedAt = updatedAt || new Date(effectiveNowMs).toISOString();
      }
    }
    return {
      sessionId: saved.session_id,
      sessionType: saved.session_type || 'task',
      title: saved.title,
      durationMinutes: saved.duration_minutes || Math.max(1, Math.round(safeTotal / 60)),
      totalSeconds: safeTotal,
      secondsLeft: rawLeft,
      isRunning: false,
      isFinished: rawLeft <= 0,
      pausedSeconds,
      pausedAt,
      endsAt: null,
      serverClockOffsetMs,
      updatedAt,
    };
  }

  // Preferred path: server-authoritative `ends_at` vs calibrated Postgres clock
  const endsAtMs = saved.ends_at ? new Date(saved.ends_at).getTime() : NaN;
  if (Number.isFinite(endsAtMs)) {
    const adjustedLeft = Math.max(
      0,
      Math.min(safeTotal, Math.ceil((endsAtMs - effectiveNowMs) / 1000))
    );
    return {
      sessionId: saved.session_id,
      sessionType: saved.session_type || 'task',
      title: saved.title,
      durationMinutes: saved.duration_minutes || Math.max(1, Math.round(safeTotal / 60)),
      totalSeconds: safeTotal,
      secondsLeft: adjustedLeft,
      isRunning: adjustedLeft > 0,
      isFinished: adjustedLeft <= 0,
      pausedSeconds,
      pausedAt: null,
      endsAt: saved.ends_at || null,
      serverClockOffsetMs,
      updatedAt,
    };
  }

  // Legacy fallback (rows without `ends_at`): compute elapsed since started_at
  const startedAtMs = saved.started_at ? new Date(saved.started_at).getTime() : NaN;
  if (!Number.isFinite(startedAtMs)) {
    return {
      sessionId: saved.session_id,
      sessionType: saved.session_type || 'task',
      title: saved.title,
      durationMinutes: saved.duration_minutes || Math.max(1, Math.round(safeTotal / 60)),
      totalSeconds: safeTotal,
      secondsLeft: rawLeft,
      isRunning: false,
      isFinished: rawLeft <= 0,
      pausedSeconds,
      pausedAt: saved.paused_at || updatedAt || null,
      endsAt: null,
      serverClockOffsetMs,
      updatedAt,
    };
  }

  const elapsedSec = Math.max(0, Math.floor((effectiveNowMs - startedAtMs) / 1000));
  const adjustedLeft = Math.max(0, rawLeft - elapsedSec);

  return {
    sessionId: saved.session_id,
    sessionType: saved.session_type || 'task',
    title: saved.title,
    durationMinutes: saved.duration_minutes || Math.max(1, Math.round(safeTotal / 60)),
    totalSeconds: safeTotal,
    secondsLeft: adjustedLeft,
    isRunning: adjustedLeft > 0,
    isFinished: adjustedLeft <= 0,
    pausedSeconds,
    pausedAt: null,
    endsAt: null,
    serverClockOffsetMs,
    updatedAt,
  };
}

function parseRpcTimerPayload(data: unknown): {
  state: AdjustedTimerState | null;
  serverClockOffsetMs: number;
} {
  const localNowMs = Date.now();
  const payload = data as { timer?: ActiveStudyTimerState | null; server_now?: string | null } | null;
  const serverNowIso = payload?.server_now ?? null;
  const parsedServerNow = serverNowIso ? new Date(serverNowIso).getTime() : NaN;
  const serverClockOffsetMs = Number.isFinite(parsedServerNow)
    ? parsedServerNow - localNowMs
    : 0;

  if (!payload?.timer?.session_id) {
    return { state: null, serverClockOffsetMs };
  }

  return {
    state: computeAdjustedTimerState(payload.timer, serverNowIso),
    serverClockOffsetMs,
  };
}

/**
 * Fetches the active study timer + authoritative Postgres `server_now`.
 */
export async function fetchServerStudyTimer(
  supabase: SupabaseClient
): Promise<ServerTimerRpcResult> {
  try {
    const { data, error } = await supabase.rpc('get_study_timer');
    if (error) {
      return { ok: false, error: error.message };
    }
    const parsed = parseRpcTimerPayload(data);
    return { ok: true, ...parsed };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'RPC error' };
  }
}

/**
 * Starts a fresh study/break timer using Postgres's clock as the single source of truth.
 */
export async function startServerStudyTimer(
  supabase: SupabaseClient,
  params: {
    sessionId: string;
    sessionType: ScheduleSessionType;
    title: string;
    durationMinutes: number;
    totalSeconds: number;
  }
): Promise<ServerTimerRpcResult> {
  try {
    const { data, error } = await supabase.rpc('start_study_timer', {
      p_session_id: params.sessionId,
      p_session_type: params.sessionType,
      p_title: params.title,
      p_duration_minutes: Math.max(1, Math.round(params.durationMinutes)),
      p_total_seconds: Math.max(1, Math.floor(params.totalSeconds)),
    });
    if (error) {
      return { ok: false, error: error.message };
    }
    const parsed = parseRpcTimerPayload(data);
    return { ok: true, ...parsed };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'RPC error' };
  }
}

/**
 * Atomically pauses the active study timer using Postgres's clock (idempotent).
 */
export async function pauseServerStudyTimer(
  supabase: SupabaseClient
): Promise<ServerTimerRpcResult> {
  try {
    const { data, error } = await supabase.rpc('pause_study_timer');
    if (error) {
      return { ok: false, error: error.message };
    }
    const parsed = parseRpcTimerPayload(data);
    return { ok: true, ...parsed };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'RPC error' };
  }
}

/**
 * Atomically resumes the active study timer and banks exact Postgres paused seconds (idempotent).
 */
export async function resumeServerStudyTimer(
  supabase: SupabaseClient
): Promise<ServerTimerRpcResult> {
  try {
    const { data, error } = await supabase.rpc('resume_study_timer');
    if (error) {
      return { ok: false, error: error.message };
    }
    const parsed = parseRpcTimerPayload(data);
    return { ok: true, ...parsed };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'RPC error' };
  }
}

/**
 * Atomically extends a study timer (+5m / +10m) using Postgres's clock.
 */
export async function extendServerStudyTimer(
  supabase: SupabaseClient,
  params: {
    sessionId: string;
    sessionType: ScheduleSessionType;
    title: string;
    extraSeconds: number;
  }
): Promise<ServerTimerRpcResult> {
  try {
    const { data, error } = await supabase.rpc('extend_study_timer', {
      p_session_id: params.sessionId,
      p_session_type: params.sessionType,
      p_title: params.title,
      p_extra_seconds: Math.max(60, Math.floor(params.extraSeconds)),
    });
    if (error) {
      return { ok: false, error: error.message };
    }
    const parsed = parseRpcTimerPayload(data);
    return { ok: true, ...parsed };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'RPC error' };
  }
}

/**
 * Saves or updates the active study timer (legacy fallback when RPC is unavailable).
 */
export async function saveActiveTimerToDb(
  supabase: SupabaseClient,
  userId: string,
  state: {
    sessionId: string;
    sessionType: ScheduleSessionType;
    title: string;
    durationMinutes: number;
    totalSeconds: number;
    secondsLeft: number;
    isRunning: boolean;
    pausedSeconds?: number;
    pausedAt?: string | null;
  }
): Promise<void> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const safePausedSeconds = Math.max(0, Math.floor(Number(state.pausedSeconds) || 0));
  const safePausedAt = state.isRunning ? null : state.pausedAt || nowIso;
  const safeTotal = Math.max(1, Math.floor(Number(state.totalSeconds) || 0));
  const safeLeft = Math.max(0, Math.min(safeTotal, Math.floor(Number(state.secondsLeft) || 0)));
  const endsAtIso = state.isRunning ? new Date(nowMs + safeLeft * 1000).toISOString() : null;

  const payload: ActiveStudyTimerState = {
    session_id: state.sessionId,
    session_type: state.sessionType,
    title: state.title,
    duration_minutes: state.durationMinutes,
    total_seconds: safeTotal,
    seconds_left: safeLeft,
    is_running: state.isRunning,
    started_at: nowIso,
    ends_at: endsAtIso,
    updated_at: nowIso,
    paused_seconds: safePausedSeconds,
    paused_at: safePausedAt,
  };

  try {
    // 1. Primary write to dedicated active_study_timers table
    const { error: tableErr } = await supabase.from('active_study_timers').upsert({
      user_id: userId,
      ...payload,
      total_duration_seconds: safeTotal,
    });

    if (tableErr) {
      console.warn('active_study_timers table write notice:', tableErr.message);
    }

    // 2. Fallback/caching write to profiles.active_study_timer
    await supabase
      .from('profiles')
      .update({
        active_study_timer: payload,
        updated_at: nowIso,
      })
      .eq('id', userId);
  } catch (err) {
    console.error('Error saving active timer to DB:', err);
  }
}

/**
 * Clears the active study timer from Supabase when session completes or is cancelled
 */
export async function clearActiveTimerFromDb(
  supabase: SupabaseClient,
  userId: string
): Promise<void> {
  try {
    await Promise.allSettled([
      supabase.from('active_study_timers').delete().eq('user_id', userId),
      supabase
        .from('profiles')
        .update({
          active_study_timer: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userId),
    ]);
  } catch (err) {
    console.error('Error clearing active timer from DB:', err);
  }
}

/**
 * Loads the active study timer from Supabase (prefers server-authoritative RPC).
 */
export async function loadActiveTimerFromDb(
  supabase: SupabaseClient,
  userId: string
): Promise<AdjustedTimerState | null> {
  try {
    // 1. Preferred: atomic RPC returning timer + authoritative Postgres `server_now`
    const rpc = await fetchServerStudyTimer(supabase);
    if (rpc.ok) {
      return rpc.state;
    }

    // 2. Fallback: direct active_study_timers table read
    const { data: tableData, error: tableErr } = await supabase
      .from('active_study_timers')
      .select('session_id, session_type, title, duration_minutes, total_seconds, total_duration_seconds, seconds_left, is_running, started_at, ends_at, updated_at, paused_seconds, paused_at')
      .eq('user_id', userId)
      .maybeSingle();

    if (!tableErr && tableData && tableData.session_id) {
      const normalizedTotal =
        Number(tableData.total_seconds) || Number(tableData.total_duration_seconds) || 0;
      const normalized: ActiveStudyTimerState = {
        ...(tableData as ActiveStudyTimerState),
        total_seconds: normalizedTotal,
        duration_minutes:
          Number(tableData.duration_minutes) || Math.max(1, Math.round(normalizedTotal / 60)),
      };
      return computeAdjustedTimerState(normalized);
    }

    // 3. Fallback: profiles.active_study_timer
    const { data: profileData } = await supabase
      .from('profiles')
      .select('active_study_timer')
      .eq('id', userId)
      .maybeSingle();

    if (profileData?.active_study_timer?.session_id) {
      return computeAdjustedTimerState(
        profileData.active_study_timer as ActiveStudyTimerState
      );
    }
  } catch (err) {
    console.error('Error loading active timer from DB:', err);
  }

  return null;
}
