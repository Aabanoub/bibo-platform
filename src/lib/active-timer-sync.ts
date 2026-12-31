// ============================================================================
// Cross-Device Active Study Timer Synchronization Service
// Synchronizes active timer state across phones, tablets, and desktops using
// Supabase database persistence, wall-clock time delta adjustment, and Realtime broadcast.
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
  /** Server/writer ISO timestamp used to reject stale out-of-order Realtime packets */
  updatedAt: string | null;
}

/**
 * Calculates current seconds left and synchronized pause state based on
 * elapsed real-world wall-clock time.
 */
export function computeAdjustedTimerState(
  saved: ActiveStudyTimerState
): AdjustedTimerState {
  const nowMs = Date.now();
  const pausedSeconds = Math.max(0, Math.floor(Number(saved.paused_seconds) || 0));
  const updatedAt = saved.updated_at || saved.started_at || null;
  const safeTotal = Math.max(1, Math.floor(Number(saved.total_seconds) || 0));
  const rawLeft = Math.max(0, Math.min(safeTotal, Math.floor(Number(saved.seconds_left) || 0)));

  if (!saved.is_running) {
    // Clamp paused_at safely so a corrupt/future timestamp cannot jump paused time wildly
    let pausedAt = saved.paused_at || updatedAt || null;
    if (pausedAt) {
      const pMs = new Date(pausedAt).getTime();
      if (!Number.isFinite(pMs) || pMs > nowMs + 60_000) {
        pausedAt = updatedAt || new Date(nowMs).toISOString();
      }
    }
    return {
      sessionId: saved.session_id,
      sessionType: saved.session_type || 'task',
      title: saved.title,
      durationMinutes: saved.duration_minutes || Math.round(safeTotal / 60),
      totalSeconds: safeTotal,
      secondsLeft: rawLeft,
      isRunning: false,
      isFinished: rawLeft <= 0,
      pausedSeconds,
      pausedAt,
      updatedAt,
    };
  }

  // Timer was running: compute seconds elapsed since started_at timestamp
  const startedAtMs = saved.started_at ? new Date(saved.started_at).getTime() : NaN;
  if (!Number.isFinite(startedAtMs)) {
    return {
      sessionId: saved.session_id,
      sessionType: saved.session_type || 'task',
      title: saved.title,
      durationMinutes: saved.duration_minutes || Math.round(safeTotal / 60),
      totalSeconds: safeTotal,
      secondsLeft: rawLeft,
      isRunning: false,
      isFinished: rawLeft <= 0,
      pausedSeconds,
      pausedAt: saved.paused_at || updatedAt || null,
      updatedAt,
    };
  }
  const elapsedSec = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const adjustedLeft = Math.max(0, rawLeft - elapsedSec);

  return {
    sessionId: saved.session_id,
    sessionType: saved.session_type || 'task',
    title: saved.title,
    durationMinutes: saved.duration_minutes || Math.round(safeTotal / 60),
    totalSeconds: safeTotal,
    secondsLeft: adjustedLeft,
    isRunning: adjustedLeft > 0,
    isFinished: adjustedLeft <= 0,
    pausedSeconds,
    pausedAt: null,
    updatedAt,
  };
}

/**
 * Saves or updates the active study timer (including cross-device paused time)
 * in Supabase for real-time sync across phone, tablet, and laptop.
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
  const nowIso = new Date().toISOString();
  const safePausedSeconds = Math.max(0, Math.floor(Number(state.pausedSeconds) || 0));
  const safePausedAt = state.isRunning ? null : state.pausedAt || nowIso;
  const safeTotal = Math.max(1, Math.floor(Number(state.totalSeconds) || 0));
  const safeLeft = Math.max(0, Math.min(safeTotal, Math.floor(Number(state.secondsLeft) || 0)));

  const payload: ActiveStudyTimerState = {
    session_id: state.sessionId,
    session_type: state.sessionType,
    title: state.title,
    duration_minutes: state.durationMinutes,
    total_seconds: safeTotal,
    seconds_left: safeLeft,
    is_running: state.isRunning,
    started_at: nowIso,
    updated_at: nowIso,
    paused_seconds: safePausedSeconds,
    paused_at: safePausedAt,
  };

  try {
    // 1. Primary write to dedicated active_study_timers table
    const { error: tableErr } = await supabase.from('active_study_timers').upsert({
      user_id: userId,
      ...payload,
      total_duration_seconds: state.totalSeconds,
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
 * Loads the active study timer from Supabase
 */
export async function loadActiveTimerFromDb(
  supabase: SupabaseClient,
  userId: string
): Promise<AdjustedTimerState | null> {
  try {
    // 1. Check active_study_timers table
    const { data: tableData, error: tableErr } = await supabase
      .from('active_study_timers')
      .select('session_id, session_type, title, duration_minutes, total_seconds, total_duration_seconds, seconds_left, is_running, started_at, updated_at, paused_seconds, paused_at')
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

    // 2. Check profiles.active_study_timer fallback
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
