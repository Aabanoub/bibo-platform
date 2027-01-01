'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type {
  Task,
  TaskFolder,
  DailyScheduleItem,
  DayWorkloadOverview,
  TaskDifficulty,
  TaskPriority,
} from '@/types';
import {
  generateDeterministicDailyPlan,
  SchedulingPreferences,
  DEFAULT_PREFERENCES,
  timeToMinutes,
  minutesToTime,
} from '@/lib/daily-planner';
import { toLocalDateStr } from '@/lib/weekly-forecast';
import {
  adaptWhenSessionOverruns,
} from '@/lib/adaptive-scheduler';
import {
  evaluateNoiseLevel,
  playNoiseAlertSound,
  startContinuousNoiseMonitor,
  unlockNoiseAudioContext,
  type ContinuousNoiseHandle,
  type NoiseLevelEvaluation,
} from '@/lib/noise-detector';
import {
  isAndroidFocusBlockerAvailable,
  openAndroidFocusBlocker,
  syncAndroidFocusBlock,
} from '@/lib/android-focus-blocker';
import {
  isDesktopApp,
  syncDesktopFocusBlock,
  updateDesktopMiniTimer,
  listenDesktopTimerAction,
} from '@/lib/desktop-bridge';
import DesktopControlModal from '@/components/DesktopControlModal';
import {
  clearPersistedPause,
  computeTotalPausedSeconds,
  formatPausedDuration,
  loadPersistedPause,
  savePersistedPause,
  type PersistedTimerPause,
} from '@/lib/timer-pause';
import {
  isLikelyDesktopOrLaptop,
  loadEnrolledPoses,
  startPresenceMonitor,
  type PresenceMonitorHandle,
  type PresenceReading,
  type TwoZoneSignature,
} from '@/lib/presence-detector';
import CameraPoseCalibrationModal from '@/components/CameraPoseCalibrationModal';
import {
  playStudyFinishedAlarm,
  playBreakFinishedAlarm,
  playTimerPausedAlarm,
} from '@/lib/study-sound';
import { createClient } from '@/lib/supabase';
import {
  fetchServerStudyTimer,
  startServerStudyTimer,
  pauseServerStudyTimer,
  resumeServerStudyTimer,
  extendServerStudyTimer,
  saveActiveTimerToDb,
  clearActiveTimerFromDb,
  loadActiveTimerFromDb,
  computeAdjustedTimerState,
  type AdjustedTimerState,
} from '@/lib/active-timer-sync';
import { generateDailySchedulePdf } from '@/lib/daily-schedule-pdf';
import {
  logStudySessionEvent,
  updateStudyPauseReason,
  MANUAL_PAUSE_REASONS,
} from '@/lib/study-report';
import { lockScreenTimerWidget } from '@/lib/lockscreen-timer-widget';
import { computeDurationCalibration } from '@/lib/ai-intelligence';
import RecallQuizModal from '@/components/RecallQuizModal';
import {
  Sparkles,
  Calendar,
  Clock,
  Play,
  Pause,
  Plus,
  CheckCircle2,
  Circle,
  FileDown,
  Lock,
  Unlock,
  Coffee,
  AlertTriangle,
  AlertCircle,
  ArrowRight,
  RotateCcw,
  Sliders,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  ChevronDown,
  GripVertical,
  Edit2,
  X,
  Check,
  Zap,
  Info,
  Loader2,
  Mic,
  MicOff,
  Camera,
  CameraOff,
  Volume2,
  VolumeX,
  AlertOctagon,
  Radio,
  Bell,
  Globe,
  Brain,
  Shield,
} from 'lucide-react';
import { FOLDER_COLORS } from '@/lib/folder-styles';

interface DailyPlannerViewProps {
  tasks: Task[];
  folders: TaskFolder[];
  scheduleItems: DailyScheduleItem[];
  allScheduleItems?: DailyScheduleItem[];
  currentDate: string; // YYYY-MM-DD
  onDateChange: (date: string) => void;
  onSaveSchedule: (items: DailyScheduleItem[]) => Promise<void>;
  onCompleteTask: (taskId: string, completed: boolean) => Promise<void>;
  onToggleSessionComplete?: (session: DailyScheduleItem, completed: boolean) => Promise<void>;
  onCreateQuickTask?: (title: string) => Promise<void>;
  userPreferences?: Partial<SchedulingPreferences>;
  onSavePreferences?: (prefs: SchedulingPreferences) => Promise<void>;
  dailyMood?: 'great' | 'normal' | 'low';
  availableHoursToday?: number | null;
  autoStartSessionRequest?: { session: DailyScheduleItem; nonce: number } | null;
  onClearAutoStartSession?: () => void;
}

/**
 * Interactive daily study & task planner view.
 * Generates deterministic AI schedules, supports drag-and-drop/stepper reordering
 * and custom slot editing, exports PDFs, and manages cross-device synced focus
 * timers with fullscreen lockdown, ambient noise checks, and active-recall quizzes.
 */
export default function DailyPlannerView({
  tasks,
  folders,
  scheduleItems,
  allScheduleItems,
  currentDate,
  onDateChange,
  onSaveSchedule,
  onCompleteTask,
  onToggleSessionComplete,
  onCreateQuickTask,
  userPreferences,
  onSavePreferences,
  dailyMood = 'normal',
  availableHoursToday = null,
  autoStartSessionRequest = null,
  onClearAutoStartSession,
}: DailyPlannerViewProps) {
  const [preferences, setPreferences] = useState<SchedulingPreferences>({
    ...DEFAULT_PREFERENCES,
    ...userPreferences,
  });

  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [optimisticOverrides, setOptimisticOverrides] = useState<Record<string, boolean>>({});
  const [activeTimerSessionId, setActiveTimerSessionId] = useState<string | null>(null);
  const [timerSecondsLeft, setTimerSecondsLeft] = useState<number>(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerTotalDuration, setTimerTotalDuration] = useState<number>(0);
  // Supabase Client for Cross-Device Sync (declared before timer callbacks)
  const supabase = useRef(createClient()).current;
  const pauseStateRef = useRef<PersistedTimerPause>({ bankedSeconds: 0, pausedSinceMs: null });
  const pauseSessionIdRef = useRef<string | null>(null);
  const runEndsAtMsRef = useRef<number | null>(null);
  const serverClockOffsetMsRef = useRef<number>(0);
  const lastAppliedServerMsRef = useRef<number>(0);
  const timerMutationSeqRef = useRef<number>(0);
  const [displayPausedSeconds, setDisplayPausedSeconds] = useState<number>(0);
  const [pendingManualPauseEventId, setPendingManualPauseEventId] = useState<string | null>(null);
  const [selectedPauseReason, setSelectedPauseReason] = useState<string | null>(null);

  const resolveSubjectName = useCallback(
    (session: DailyScheduleItem | undefined) => {
      if (!session?.task_id) return null;
      const t = tasks.find((item) => item.id === session.task_id);
      if (!t?.folder_id) return null;
      return folders.find((f) => f.id === t.folder_id)?.name || null;
    },
    [tasks, folders]
  );

  const applyRemotePause = useCallback(
    (
      sessionId: string,
      pausedSeconds: number,
      pausedAtIso: string | null,
      isRunning: boolean,
      clockOffsetMs = serverClockOffsetMsRef.current
    ) => {
      const serverNowMs = Date.now() + (Number.isFinite(clockOffsetMs) ? clockOffsetMs : 0);
      const parsedMs = !isRunning && pausedAtIso ? new Date(pausedAtIso).getTime() : NaN;
      const next: PersistedTimerPause = {
        bankedSeconds: Math.max(0, Math.floor(pausedSeconds || 0)),
        pausedSinceMs: !isRunning
          ? Number.isFinite(parsedMs)
            ? parsedMs
            : serverNowMs
          : null,
      };
      pauseSessionIdRef.current = sessionId;
      pauseStateRef.current = next;
      savePersistedPause(sessionId, next);
      setDisplayPausedSeconds(computeTotalPausedSeconds(next, serverNowMs));
    },
    []
  );

  const applyAuthoritativeTimer = useCallback(
    (
      state: AdjustedTimerState,
      opts?: { showCompletionModal?: boolean; clearOnFinishUserId?: string | null; isRpcConfirm?: boolean }
    ): boolean => {
      if (Number.isFinite(state.serverClockOffsetMs)) {
        serverClockOffsetMsRef.current = state.serverClockOffsetMs;
      }
      const incomingMs = state.updatedAt ? new Date(state.updatedAt).getTime() : 0;
      if (Number.isFinite(incomingMs) && incomingMs > 0) {
        if (incomingMs < lastAppliedServerMsRef.current) {
          return false;
        }
        lastAppliedServerMsRef.current = incomingMs;
      }

      if (state.isFinished) {
        runEndsAtMsRef.current = null;
        if (opts?.showCompletionModal) {
          if (state.sessionType === 'break') {
            playBreakFinishedAlarm();
            setCompletedTimerModal({
              type: 'break',
              sessionTitle: state.title,
            });
          } else {
            playStudyFinishedAlarm();
            setCompletedTimerModal({
              type: 'study',
              sessionTitle: state.title,
            });
          }
        }
        setActiveTimerSessionId(null);
        setTimerRunning(false);
        lockScreenTimerWidget.stop();
        if (opts?.clearOnFinishUserId) {
          void clearActiveTimerFromDb(supabase, opts.clearOnFinishUserId);
        }
        return true;
      }

      // Convert Postgres `ends_at` into local epoch ms by subtracting serverClockOffsetMs
      // => (runEndsAtMsRef.current - Date.now()) === (ends_at - server_now) at all times!
      const effectiveOffset = Number.isFinite(state.serverClockOffsetMs)
        ? state.serverClockOffsetMs
        : serverClockOffsetMsRef.current;
      runEndsAtMsRef.current = state.isRunning
        ? state.endsAt
          ? new Date(state.endsAt).getTime() - effectiveOffset
          : Date.now() + state.secondsLeft * 1000
        : null;

      applyRemotePause(
        state.sessionId,
        state.pausedSeconds,
        state.pausedAt,
        state.isRunning,
        effectiveOffset
      );
      setActiveTimerSessionId(state.sessionId);
      setTimerTotalDuration(state.totalSeconds);
      setTimerSecondsLeft(state.secondsLeft);
      setTimerRunning(state.isRunning);
      lockScreenTimerWidget.update(state.secondsLeft, state.isRunning);

      if (state.isRunning) {
        if (!opts?.isRpcConfirm) {
          pausedByNoiseRef.current = false;
          setPausedByNoise(false);
          pausedByCameraRef.current = false;
          setPausedByCamera(false);
        }
        if (state.sessionType !== 'break') {
          setIsFreezeMinimized(false);
        }
      }
      return true;
    },
    [applyRemotePause, supabase]
  );

  const computePauseForSave = useCallback((sessionId: string, nextRunning: boolean, isNew = false) => {
    const now = Date.now() + serverClockOffsetMsRef.current;
    if (isNew) {
      const fresh: PersistedTimerPause = { bankedSeconds: 0, pausedSinceMs: null };
      pauseSessionIdRef.current = sessionId;
      pauseStateRef.current = fresh;
      savePersistedPause(sessionId, fresh);
      setDisplayPausedSeconds(0);
      return { pausedSeconds: 0, pausedAt: null as string | null };
    }
    if (!nextRunning) {
      const startMs = pauseStateRef.current.pausedSinceMs ?? now;
      const next: PersistedTimerPause = {
        bankedSeconds: pauseStateRef.current.bankedSeconds,
        pausedSinceMs: startMs,
      };
      pauseSessionIdRef.current = sessionId;
      pauseStateRef.current = next;
      savePersistedPause(sessionId, next);
      setDisplayPausedSeconds(computeTotalPausedSeconds(next, now));
      return { pausedSeconds: next.bankedSeconds, pausedAt: new Date(startMs).toISOString() };
    }
    const total = computeTotalPausedSeconds(pauseStateRef.current, now);
    const next: PersistedTimerPause = { bankedSeconds: total, pausedSinceMs: null };
    pauseSessionIdRef.current = sessionId;
    pauseStateRef.current = next;
    savePersistedPause(sessionId, next);
    setDisplayPausedSeconds(total);
    return { pausedSeconds: total, pausedAt: null as string | null };
  }, []);
  const [isFreezeMinimized, setIsFreezeMinimized] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isCompletingSession, setIsCompletingSession] = useState(false);
  const [overloadNotice, setOverloadNotice] = useState<string | null>(null);
  const [deferredList, setDeferredList] = useState<{ task: Task; reason: string }[]>([]);
  const [isNoScheduleAlertOpen, setIsNoScheduleAlertOpen] = useState(false);
  const [isNoTasksAlertOpen, setIsNoTasksAlertOpen] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const [recallTopicTitle, setRecallTopicTitle] = useState<string | null>(null);
  const [recallFolderId, setRecallFolderId] = useState<string | null>(null);

  const calibration = React.useMemo(
    () => computeDurationCalibration(allScheduleItems && allScheduleItems.length > 0 ? allScheduleItems : scheduleItems),
    [allScheduleItems, scheduleItems]
  );

  // Rearranging & Drag-Drop State
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // Time Adjustment Modal State
  const [timeEditingSession, setTimeEditingSession] = useState<DailyScheduleItem | null>(null);
  const [customStartTime, setCustomStartTime] = useState<string>('');
  const [customDuration, setCustomDuration] = useState<number>(30);
  const [isSavingTimeSlot, setIsSavingTimeSlot] = useState(false);

  // Live Continuous Noise Guard State (Green -> Red meter during active study timer)
  const [isCheckingNoise, setIsCheckingNoise] = useState(false);
  const [noiseMonitorError, setNoiseMonitorError] = useState<string | null>(null);
  const [noiseMonitorRetryNonce, setNoiseMonitorRetryNonce] = useState(0);
  const [isNoisyAlertOpen, setIsNoisyAlertOpen] = useState(false);

  // Laptop Webcam Presence Guard State (auto-pauses when user leaves frame on laptop/desktop)
  const [isLaptopDevice, setIsLaptopDevice] = useState(false);
  const [cameraPresenceEnabled, setCameraPresenceEnabled] = useState(true);
  const [pausedByCamera, setPausedByCamera] = useState(false);
  const pausedByCameraRef = useRef<boolean>(false);
  const [presenceReading, setPresenceReading] = useState<PresenceReading | null>(null);
  const [presenceError, setPresenceError] = useState<string | null>(null);
  const [cameraThreshold, setCameraThreshold] = useState(72);
  const [enrolledPoseCount, setEnrolledPoseCount] = useState(0);
  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const calibrationOpenRef = useRef(false);
  const [calibrationDismissed, setCalibrationDismissed] = useState(false);
  const [presenceRetryNonce, setPresenceRetryNonce] = useState(0);

  useEffect(() => {
    calibrationOpenRef.current = calibrationOpen;
  }, [calibrationOpen]);
  const presenceMonitorRef = useRef<PresenceMonitorHandle | null>(null);
  const presenceVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const isLaptop = isLikelyDesktopOrLaptop();
    setIsLaptopDevice(isLaptop);
    if (isLaptop) {
      setEnrolledPoseCount(loadEnrolledPoses().length);
    }
    try {
      const saved = window.localStorage.getItem('evolve_camera_presence_enabled');
      if (saved === 'false') setCameraPresenceEnabled(false);
    } catch {
      // ignore
    }
  }, []);
  const [detectedNoiseScore, setDetectedNoiseScore] = useState<number>(0);
  const [liveNoiseEval, setLiveNoiseEval] = useState<NoiseLevelEvaluation>(() =>
    evaluateNoiseLevel(0, 32)
  );
  const [pausedByNoise, setPausedByNoise] = useState(false);
  const [lastNoiseCheckStatus, setLastNoiseCheckStatus] = useState<string | null>(null);
  const [micPermissionState, setMicPermissionState] = useState<'prompt' | 'granted' | 'denied'>('prompt');

  // Completed Session Alarm & Next Step Modal State
  const [completedTimerModal, setCompletedTimerModal] = useState<{
    type: 'study' | 'break';
    sessionTitle: string;
    currentSession?: DailyScheduleItem;
    nextSession?: DailyScheduleItem;
  } | null>(null);

  // User Authentication for Cross-Device Sync
  const [userId, setUserId] = useState<string | null>(null);

  const activeTimerElapsedSecondsRef = useRef<number>(0);
  const lastNoiseCheckedSecondRef = useRef<number>(0);
  const isCheckingNoiseRef = useRef<boolean>(false);
  const pausedByNoiseRef = useRef<boolean>(false);
  const noiseMonitorRef = useRef<ContinuousNoiseHandle | null>(null);
  const timerSnapshotRef = useRef({
    userId: null as string | null,
    activeTimerSessionId: null as string | null,
    timerTotalDuration: 0,
    timerSecondsLeft: 0,
    currentDaySessions: [] as DailyScheduleItem[],
  });

  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Sync preferences if userPreferences prop changes
  useEffect(() => {
    if (userPreferences) {
      setPreferences((prev) => ({ ...prev, ...userPreferences }));
    }
  }, [userPreferences]);

  // Mount flag & clean timer on unmount
  useEffect(() => {
    setIsMounted(true);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  // ── STUDY LOCKDOWN: FREEZE ENTIRE WEBSITE SCROLLING WHILE STUDY TIMER IS ACTIVE (NEVER DURING BREAKS) ──
  useEffect(() => {
    const activeSession = scheduleItems.find((s) => s.id === activeTimerSessionId);
    const isBreak = activeSession?.session_type === 'break';
    if (activeTimerSessionId && timerRunning && !isFreezeMinimized && !isBreak) {
      const originalOverflow = document.body.style.overflow;
      const originalHtmlOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
        document.documentElement.style.overflow = originalHtmlOverflow;
      };
    }
  }, [activeTimerSessionId, timerRunning, isFreezeMinimized, scheduleItems]);

  const [androidBlockerReady, setAndroidBlockerReady] = useState(false);
  const [desktopAppReady, setDesktopAppReady] = useState(false);
  const [desktopControlsOpen, setDesktopControlsOpen] = useState(false);
  useEffect(() => {
    setAndroidBlockerReady(isAndroidFocusBlockerAvailable());
    setDesktopAppReady(isDesktopApp());
  }, []);

  // ── WALL-CLOCK PAUSED TIME TRACKER (accurate across tab switches, app backgrounding & refreshes) ──
  const prevTimerRunningRef = useRef<boolean>(false);
  const prevActiveSessionIdRef = useRef<string | null>(null);
  useEffect(() => {
    const wasRunningSameSession =
      prevTimerRunningRef.current &&
      prevActiveSessionIdRef.current !== null &&
      prevActiveSessionIdRef.current === activeTimerSessionId;
    prevTimerRunningRef.current = timerRunning;
    prevActiveSessionIdRef.current = activeTimerSessionId;

    // Play the unmistakable Pause Alarm on EVERY running -> paused transition
    // (skipping completion, natural finish at 0s, or Noise Guard, which plays its own red alarm)
    if (
      wasRunningSameSession &&
      !timerRunning &&
      activeTimerSessionId &&
      timerSecondsLeft > 0 &&
      !isCompletingSession &&
      !pausedByNoiseRef.current
    ) {
      playTimerPausedAlarm();
    }

    if (!activeTimerSessionId) {
      pauseSessionIdRef.current = null;
      pauseStateRef.current = { bankedSeconds: 0, pausedSinceMs: null };
      setDisplayPausedSeconds(0);
      return;
    }

    // Always trust the active Supabase timer row over stale localStorage when switching sessions
    // (only fall back to localStorage if this session was never synced remotely)
    if (pauseSessionIdRef.current !== activeTimerSessionId) {
      pauseSessionIdRef.current = activeTimerSessionId;
      if (!userId) {
        pauseStateRef.current = loadPersistedPause(activeTimerSessionId);
      } else {
        pauseStateRef.current = { bankedSeconds: 0, pausedSinceMs: null };
      }
    }

    const now = Date.now() + serverClockOffsetMsRef.current;
    if (!timerRunning) {
      if (!pauseStateRef.current.pausedSinceMs) {
        pauseStateRef.current = {
          bankedSeconds: pauseStateRef.current.bankedSeconds,
          pausedSinceMs: now,
        };
        savePersistedPause(activeTimerSessionId, pauseStateRef.current);
      }
    } else if (pauseStateRef.current.pausedSinceMs) {
      const total = computeTotalPausedSeconds(pauseStateRef.current, now);
      pauseStateRef.current = { bankedSeconds: total, pausedSinceMs: null };
      savePersistedPause(activeTimerSessionId, pauseStateRef.current);
    }

    const syncDisplay = () => {
      setDisplayPausedSeconds(
        computeTotalPausedSeconds(
          pauseStateRef.current,
          Date.now() + serverClockOffsetMsRef.current
        )
      );
    };
    syncDisplay();

    if (timerRunning) return;

    const interval = setInterval(syncDisplay, 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncDisplay();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeTimerSessionId, timerRunning]);

  // ── STUDY LOCKDOWN: BROADCAST FREEZE TO SIDEBAR & MOBILE BOTTOM NAV (STUDY ONLY, FREE DURING BREAKS) ──
  useEffect(() => {
    const activeSession = scheduleItems.find((s) => s.id === activeTimerSessionId);
    const isBreak = activeSession?.session_type === 'break';
    const isLockdown = Boolean(activeTimerSessionId && timerRunning && !isBreak);
    window.dispatchEvent(
      new CustomEvent('study_lockdown_change', {
        detail: { active: isLockdown },
      })
    );
    const remainingSec = isLockdown ? Math.max(60, timerSecondsLeft || timerTotalDuration || 1500) : 0;
    syncAndroidFocusBlock(
      isLockdown,
      remainingSec,
      activeSession?.title || 'Study Lockdown'
    );
    syncDesktopFocusBlock(
      isLockdown,
      remainingSec,
      activeSession?.title || 'Study Lockdown'
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTimerSessionId, timerRunning, scheduleItems]);

  // Push live timer ticks to the Windows Desktop Floating Mini Timer (no-op outside Tauri)
  useEffect(() => {
    if (!desktopAppReady) return;
    const activeSession = scheduleItems.find((s) => s.id === activeTimerSessionId);
    updateDesktopMiniTimer({
      active: Boolean(activeTimerSessionId),
      title: activeSession?.title || 'Study Session',
      secondsLeft: timerSecondsLeft,
      totalSeconds: timerTotalDuration,
      isRunning: timerRunning,
      pausedSeconds: displayPausedSeconds,
    });
  }, [
    desktopAppReady,
    activeTimerSessionId,
    scheduleItems,
    timerSecondsLeft,
    timerTotalDuration,
    timerRunning,
    displayPausedSeconds,
  ]);

  // Handle Pause / Resume clicks from the Windows Desktop Floating Mini Timer
  useEffect(() => {
    if (!desktopAppReady) return;
    return listenDesktopTimerAction((action) => {
      if (!activeTimerSessionId || isCompletingSession) return;
      const nextRunning = action === 'resume';
      const exactLeft =
        !nextRunning && runEndsAtMsRef.current
          ? Math.max(0, Math.ceil((runEndsAtMsRef.current - Date.now()) / 1000))
          : timerSecondsLeft;
      runEndsAtMsRef.current = nextRunning ? Date.now() + exactLeft * 1000 : null;
      if (!nextRunning) setTimerSecondsLeft(exactLeft);
      if (nextRunning) unlockNoiseAudioContext();
      pausedByNoiseRef.current = false;
      setPausedByNoise(false);
      pausedByCameraRef.current = false;
      setPausedByCamera(false);
      setTimerRunning(nextRunning);
      if (nextRunning) setIsFreezeMinimized(false);
      if (userId) {
        timerMutationSeqRef.current += 1;
        const rpc = nextRunning
          ? resumeServerStudyTimer(supabase)
          : pauseServerStudyTimer(supabase);
        void rpc.then((res) => {
          if (res.ok && res.state) {
            applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
          }
        });
      }
    });
  }, [
    desktopAppReady,
    activeTimerSessionId,
    isCompletingSession,
    timerSecondsLeft,
    userId,
    supabase,
    applyAuthoritativeTimer,
  ]);

  // Clean lockdown broadcast on unmount
  useEffect(() => {
    return () => {
      window.dispatchEvent(
        new CustomEvent('study_lockdown_change', {
          detail: { active: false },
        })
      );
      syncAndroidFocusBlock(false, 0);
      syncDesktopFocusBlock(false, 0);
    };
  }, []);

  // ── CROSS-DEVICE ACTIVE TIMER SYNCHRONIZATION ──
  useEffect(() => {
    /**
     * Authenticates the user and restores any running or recently completed
     * study/break timer from Supabase so progress stays synced across devices.
     */
    async function initAuthAndTimer() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;
        setUserId(user.id);

        // Load active timer + authoritative Postgres `server_now`
        const rpc = await fetchServerStudyTimer(supabase);
        if (rpc.ok) {
          serverClockOffsetMsRef.current = rpc.serverClockOffsetMs;
          if (rpc.state) {
            applyAuthoritativeTimer(rpc.state, {
              showCompletionModal: true,
              clearOnFinishUserId: user.id,
            });
          }
        } else {
          const remoteTimer = await loadActiveTimerFromDb(supabase, user.id);
          if (remoteTimer && remoteTimer.sessionId) {
            applyAuthoritativeTimer(remoteTimer, {
              showCompletionModal: true,
              clearOnFinishUserId: user.id,
            });
          }
        }
      } catch (e) {
        console.error('Failed to init cross-device timer:', e);
      }
    }

    initAuthAndTimer();
  }, [supabase, applyAuthoritativeTimer]);

  // Realtime Broadcast across other open devices
  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel(`active-timer-realtime-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'active_study_timers',
          filter: `user_id=eq.${userId}`,
        },
        (payload: any) => {
          if (payload.eventType === 'DELETE') {
            runEndsAtMsRef.current = null;
            setActiveTimerSessionId(null);
            setTimerRunning(false);
            lockScreenTimerWidget.stop();
          } else if (payload.new) {
            const adjusted = computeAdjustedTimerState(
              payload.new as any,
              null,
              serverClockOffsetMsRef.current
            );
            applyAuthoritativeTimer(adjusted, { showCompletionModal: true });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, supabase, applyAuthoritativeTimer]);

  /**
   * Maps the user's selected noise sensitivity preset to a numeric ambient
   * volume threshold percentage.
   */
  const getThresholdForSensitivity = useCallback(
    (sensitivity?: 'relaxed' | 'normal' | 'strict') => {
      switch (sensitivity) {
        case 'relaxed':
          return 46;
        case 'strict':
          return 22;
        case 'normal':
        default:
          return 32;
      }
    },
    []
  );

  // Folders lookup map
  const foldersMap = new Map(folders.map((f) => [f.id, f]));

  // Calculate Overview Stats for currentDate with instant optimistic feedback
  const currentDaySessions = React.useMemo(() => {
    const rawSessions = scheduleItems.filter((s) => s.date === currentDate);
    const seenTasks = new Set<string>();
    const seenBreaks = new Set<string>();
    const deduped: DailyScheduleItem[] = [];

    for (const s of rawSessions) {
      if (s.task_id) {
        if (seenTasks.has(s.task_id)) continue;
        seenTasks.add(s.task_id);
      } else if (s.session_type === 'break') {
        const breakKey = `${s.start_time}-${s.end_time}`;
        if (seenBreaks.has(breakKey)) continue;
        seenBreaks.add(breakKey);
      }

      let isDone = s.is_completed;
      if (optimisticOverrides[s.id] !== undefined) {
        isDone = optimisticOverrides[s.id];
      } else if (s.task_id && optimisticOverrides[s.task_id] !== undefined) {
        isDone = optimisticOverrides[s.task_id];
      }

      deduped.push({
        ...s,
        is_completed: isDone,
      });
    }

    return deduped.sort((a, b) => {
      const rawStart = timeToMinutes(preferences.startTime);
      const relA = (timeToMinutes(a.start_time) - rawStart + 1440) % 1440;
      const relB = (timeToMinutes(b.start_time) - rawStart + 1440) % 1440;
      if (relA !== relB) return relA - relB;
      return (a.sort_order ?? 0) - (b.sort_order ?? 0);
    });
  }, [scheduleItems, currentDate, optimisticOverrides, preferences.startTime]);

  const taskSessions = currentDaySessions.filter((s) => s.session_type === 'task');
  const totalTasks = taskSessions.length;
  const completedTasks = taskSessions.filter((s) => s.is_completed).length;
  const remainingTasks = totalTasks - completedTasks;
  const totalPlannedMinutes = taskSessions.reduce((sum, s) => sum + s.duration_minutes, 0);

  const rawStart = timeToMinutes(preferences.startTime);
  const rawEnd = timeToMinutes(preferences.endTime);
  const windowSpan = rawEnd <= rawStart ? rawEnd + 1440 - rawStart : rawEnd - rawStart;
  const windowMinutes = Math.max(60, windowSpan);

  const effectiveCapacityDenominator = Math.max(
    60,
    Math.min(windowMinutes, preferences.maxDailyStudyMinutes || windowMinutes)
  );
  let workloadStatus: 'light' | 'balanced' | 'heavy' | 'overloaded' = 'balanced';
  if (totalPlannedMinutes > effectiveCapacityDenominator * 0.95) {
    workloadStatus = 'overloaded';
  } else if (totalPlannedMinutes > effectiveCapacityDenominator * 0.75 || deferredList.length > 0) {
    workloadStatus = 'heavy';
  } else if (totalPlannedMinutes < effectiveCapacityDenominator * 0.4) {
    workloadStatus = 'light';
  }

  const progressPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  // ---------------------------------------------------------------------------
  // Action Handlers
  // ---------------------------------------------------------------------------

  // Generate / Regenerate AI Plan for this day
  /**
   * Runs the deterministic daily planner over current tasks and preferences,
   * updates overload/deferral notices, and persists the generated sessions.
   */
  const handleGeneratePlan = async (respectCustomOrder = false) => {
    if (isSaving) return;

    // Check if there are active tasks
    const activeTasks = tasks.filter((t) => t.status !== 'done');
    if (activeTasks.length === 0 && currentDaySessions.length === 0) {
      setIsNoTasksAlertOpen(true);
      return;
    }

    setIsSaving(true);
    try {
      const plan = generateDeterministicDailyPlan({
        tasks,
        folders,
        existingSessions: currentDaySessions,
        targetDate: currentDate,
        preferences,
        mood: dailyMood,
        availableHoursToday,
        respectCustomOrder,
      });

      setOverloadNotice(plan.overloadNotice || null);
      setDeferredList(plan.overview.deferredTasks);

      await onSaveSchedule(plan.sessions);
    } catch (err: any) {
      console.error('Failed to generate daily plan:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // Export AI planned schedule as premium luxury PDF
  /**
   * Fetches the user's profile name if signed in and generates a formatted PDF
   * of the current day's schedule, prompting if no schedule exists yet.
   */
  const handleExportPdf = async () => {
    if (currentDaySessions.length === 0) {
      setIsNoScheduleAlertOpen(true);
      return;
    }

    try {
      setIsExportingPdf(true);
      let userName = 'Evolve User';
      if (userId) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('full_name')
          .eq('id', userId)
          .maybeSingle();
        if (profile?.full_name) userName = profile.full_name;
      }

      await generateDailySchedulePdf({
        userName,
        date: currentDate,
        sessions: currentDaySessions,
        tasks,
        folders,
        preferences,
      });
    } catch (err) {
      console.error('Failed to export daily schedule PDF:', err);
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Toggle session locked state (protects from auto-rescheduling)
  /**
   * Toggles a session's `is_locked` flag so auto-rescheduling leaves its time fixed.
   */
  const handleToggleLock = async (sessionId: string) => {
    const updated = currentDaySessions.map((s) =>
      s.id === sessionId ? { ...s, is_locked: !s.is_locked } : s
    );
    await onSaveSchedule(updated);
  };

  // Toggle complete session & linked task
  /**
   * Applies an instant optimistic completion toggle for a session (and its
   * linked task), then persists the update or rolls back on failure.
   */
  const handleToggleComplete = async (session: DailyScheduleItem) => {
    const currentCompleted =
      optimisticOverrides[session.id] !== undefined
        ? optimisticOverrides[session.id]
        : (session.task_id && optimisticOverrides[session.task_id] !== undefined)
        ? optimisticOverrides[session.task_id]
        : session.is_completed;
    const nextCompleted = !currentCompleted;

    // Instant local optimistic UI (0ms visual toggle feedback)
    setOptimisticOverrides((prev) => {
      const next = { ...prev, [session.id]: nextCompleted };
      if (session.task_id) next[session.task_id] = nextCompleted;
      return next;
    });

    try {
      if (onToggleSessionComplete) {
        await onToggleSessionComplete(session, nextCompleted);
      } else {
        const updated = currentDaySessions.map((s) =>
          s.id === session.id
            ? {
                ...s,
                is_completed: nextCompleted,
                actual_duration_minutes:
                  s.actual_duration_minutes > 0
                    ? s.actual_duration_minutes
                    : s.duration_minutes,
              }
            : s
        );

        await onSaveSchedule(updated);

        if (session.task_id) {
          await onCompleteTask(session.task_id, nextCompleted);
        }
      }
    } catch (err) {
      console.error('Failed to toggle session complete:', err);
      // Rollback optimistic override on failure
      setOptimisticOverrides((prev) => {
        const next = { ...prev, [session.id]: currentCompleted };
        if (session.task_id) next[session.task_id] = currentCompleted;
        return next;
      });
    }
  };

  // Start live study session timer (with cross-device database synchronization)
  /**
   * Starts or pauses the live focus countdown timer for a session, syncing
   * wall-clock state to Supabase and updating the mobile lock-screen widget.
   */
  const handleStartTimer = (session: DailyScheduleItem) => {
    if (activeTimerSessionId === session.id && timerRunning) {
      pausedByNoiseRef.current = false;
      setPausedByNoise(false);
      setTimerRunning(false);
      if (userId) {
        timerMutationSeqRef.current += 1;
        const p = computePauseForSave(session.id, false);
        void pauseServerStudyTimer(supabase).then((res) => {
          if (res.ok && res.state) {
            applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
          } else if (!res.ok) {
            void saveActiveTimerToDb(supabase, userId, {
              sessionId: session.id,
              sessionType: session.session_type,
              title: session.title,
              durationMinutes: session.duration_minutes,
              totalSeconds: timerTotalDuration,
              secondsLeft: timerSecondsLeft,
              isRunning: false,
              pausedSeconds: p.pausedSeconds,
              pausedAt: p.pausedAt,
            });
          }
        });
        logStudySessionEvent(supabase, {
          userId,
          sessionId: session.id,
          taskTitle: session.title,
          subjectName: resolveSubjectName(session),
          eventDate: session.date || currentDate,
          eventType: 'pause',
          pauseSource: 'manual',
          plannedMinutes: session.duration_minutes,
        }).then((eventId) => {
          if (eventId) {
            setPendingManualPauseEventId(eventId);
            setSelectedPauseReason(null);
          }
        });
      }
      return;
    }

    const isBreak = session.session_type === 'break';
    if (!isBreak) {
      unlockNoiseAudioContext();
    }
    pausedByNoiseRef.current = false;
    setPausedByNoise(false);
    pausedByCameraRef.current = false;
    setPausedByCamera(false);
    // Keep breaks un-locked & non-blocking so user moves freely in and out of the app
    setIsFreezeMinimized(isBreak);
    setActiveTimerSessionId(session.id);
    clearPersistedPause(session.id);
    pauseSessionIdRef.current = session.id;
    pauseStateRef.current = { bankedSeconds: 0, pausedSinceMs: null };
    setDisplayPausedSeconds(0);
    const initialSeconds = session.duration_minutes * 60;
    setTimerTotalDuration(initialSeconds);
    setTimerSecondsLeft(initialSeconds);
    runEndsAtMsRef.current = Date.now() + initialSeconds * 1000;
    setTimerRunning(true);
    activeTimerElapsedSecondsRef.current = 0;
    lastNoiseCheckedSecondRef.current = 0;

    if (userId) {
      timerMutationSeqRef.current += 1;
      const p = computePauseForSave(session.id, true, true);
      void startServerStudyTimer(supabase, {
        sessionId: session.id,
        sessionType: session.session_type,
        title: session.title,
        durationMinutes: session.duration_minutes,
        totalSeconds: initialSeconds,
      }).then((res) => {
        if (res.ok && res.state) {
          applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
        } else if (!res.ok) {
          void saveActiveTimerToDb(supabase, userId, {
            sessionId: session.id,
            sessionType: session.session_type,
            title: session.title,
            durationMinutes: session.duration_minutes,
            totalSeconds: initialSeconds,
            secondsLeft: initialSeconds,
            isRunning: true,
            pausedSeconds: p.pausedSeconds,
            pausedAt: p.pausedAt,
          });
        }
      });
      setPendingManualPauseEventId(null);
      setSelectedPauseReason(null);
      void logStudySessionEvent(supabase, {
        userId,
        sessionId: session.id,
        taskTitle: session.title,
        subjectName: resolveSubjectName(session),
        eventDate: session.date || currentDate,
        eventType: isBreak ? 'break_start' : 'start',
        plannedMinutes: session.duration_minutes,
      });
    }

    // Launch Live Lock Screen & Notification Center Widget on Phone
    lockScreenTimerWidget.start({
      title: session.title,
      sessionType: session.session_type,
      secondsLeft: initialSeconds,
      totalSeconds: initialSeconds,
      isRunning: true,
      onPause: () => {
        setTimerRunning(false);
      },
      onResume: () => {
        setTimerRunning(true);
        setIsFreezeMinimized(false);
      },
      onComplete: () => {
        handleFinishTimer(session);
      },
    });
  };

  const handledAutoStartNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!autoStartSessionRequest) return;
    if (handledAutoStartNonceRef.current === autoStartSessionRequest.nonce) return;
    handledAutoStartNonceRef.current = autoStartSessionRequest.nonce;
    handleStartTimer(autoStartSessionRequest.session);
    onClearAutoStartSession?.();
  });

  // Finish study timer early or on time and log actual duration
  /**
   * Completes the active timer session, logs actual elapsed minutes, adapts
   * downstream unlocked sessions if the block overran, and clears remote sync.
   */
  const handleFinishTimer = useCallback(
    async (session: DailyScheduleItem) => {
      if (isCompletingSession) return;
      setIsCompletingSession(true);

      try {
        const secondsSpent = timerTotalDuration - timerSecondsLeft;
        const actualMinutes = secondsSpent >= 30 ? Math.max(1, Math.round(secondsSpent / 60)) : 0;

        setTimerRunning(false);
        lockScreenTimerWidget.stop();

        // Clear from database across all devices
        if (userId) {
          void logStudySessionEvent(supabase, {
            userId,
            sessionId: session.id,
            taskTitle: session.title,
            subjectName: resolveSubjectName(session),
            eventDate: session.date || currentDate,
            eventType: session.session_type === 'break' ? 'break_end' : 'finish',
            plannedMinutes: session.duration_minutes,
            durationSeconds: Math.max(0, secondsSpent),
          });
          setPendingManualPauseEventId(null);
          setSelectedPauseReason(null);
          await clearActiveTimerFromDb(supabase, userId);
        }

        // If session overran, adapt subsequent unlocked sessions and ensure target session is completed
        if (actualMinutes > session.duration_minutes) {
          const adapted = adaptWhenSessionOverruns(
            currentDaySessions,
            session.id,
            actualMinutes,
            preferences.endTime,
            preferences.startTime
          );
          const finalized = adapted.updatedSessions.map((s) =>
            s.id === session.id
              ? { ...s, is_completed: true, actual_duration_minutes: actualMinutes }
              : s
          );
          await onSaveSchedule(finalized);
        } else {
          const updated = currentDaySessions.map((s) =>
            s.id === session.id
              ? {
                  ...s,
                  is_completed: true,
                  actual_duration_minutes: actualMinutes,
                }
              : s
          );
          await onSaveSchedule(updated);
        }

        if (session.task_id) {
          await onCompleteTask(session.task_id, true);
        }

        // Deactivate active session after database operations finish
        clearPersistedPause(session.id);
        setActiveTimerSessionId(null);
      } catch (err) {
        console.error('Failed to complete session:', err);
      } finally {
        setIsCompletingSession(false);
      }
    },
    [
      isCompletingSession,
      timerTotalDuration,
      timerSecondsLeft,
      userId,
      supabase,
      currentDaySessions,
      preferences.endTime,
      preferences.startTime,
      onSaveSchedule,
      onCompleteTask,
    ]
  );

  // Cancel / discard an active or paused timer cleanly without marking it completed or logging fake study time
  const handleCancelTimer = useCallback(async () => {
    if (isCompletingSession) return;
    pausedByNoiseRef.current = false;
    setPausedByNoise(false);
    pausedByCameraRef.current = false;
    setPausedByCamera(false);
    setPresenceReading(null);
    setPresenceError(null);
    setIsNoisyAlertOpen(false);
    setTimerRunning(false);
    setIsFreezeMinimized(false);
    setActiveTimerSessionId(null);
    if (activeTimerSessionId) {
      clearPersistedPause(activeTimerSessionId);
    }
    pauseSessionIdRef.current = null;
    pauseStateRef.current = { bankedSeconds: 0, pausedSinceMs: null };
    setDisplayPausedSeconds(0);
    setTimerSecondsLeft(0);
    setTimerTotalDuration(0);
    lockScreenTimerWidget.stop();
    if (userId) {
      await clearActiveTimerFromDb(supabase, userId).catch(() => {});
    }
  }, [isCompletingSession, activeTimerSessionId, userId, supabase]);

  // When active timer countdown finishes naturally
  /**
   * Plays the appropriate study or break alarm sound when a timer hits zero,
   * opens the transition modal for the next block, and finalizes the session.
   */
  const handleTimerCompleted = useCallback(
    async (session: DailyScheduleItem) => {
      const isBreak = session.session_type === 'break';

      if (isBreak) {
        // Break finished alarm sound
        playBreakFinishedAlarm();
        const nextTask = currentDaySessions.find(
          (s) => !s.is_completed && s.session_type === 'task'
        );
        setCompletedTimerModal({
          type: 'break',
          sessionTitle: session.title,
          nextSession: nextTask,
        });
      } else {
        // Study finished alarm sound
        playStudyFinishedAlarm();
        const nextSession = currentDaySessions.find(
          (s) => !s.is_completed && s.id !== session.id
        );
        setCompletedTimerModal({
          type: 'study',
          sessionTitle: session.title,
          currentSession: session,
          nextSession,
        });
      }

      await handleFinishTimer(session);
    },
    [currentDaySessions, handleFinishTimer]
  );

  const handleExtendCompletedSession = useCallback(
    async (extraMinutes: number) => {
      const target =
        completedTimerModal?.currentSession ||
        currentDaySessions.find((s) => s.title === completedTimerModal?.sessionTitle);
      if (!target) {
        setCompletedTimerModal(null);
        return;
      }

      const extraSeconds = extraMinutes * 60;
      setCompletedTimerModal(null);

      // Re-open this session as unfinished locally & in Supabase so completing it again logs the full finish
      setOptimisticOverrides((prev) => {
        const next = { ...prev, [target.id]: false };
        if (target.task_id) next[target.task_id] = false;
        return next;
      });

      if (userId) {
        void logStudySessionEvent(supabase, {
          userId,
          sessionId: target.id,
          taskTitle: target.title,
          subjectName: resolveSubjectName(target),
          eventDate: target.date || currentDate,
          eventType: 'time_added',
          plannedMinutes: target.duration_minutes,
          durationSeconds: extraSeconds,
          metadata: { addedMinutes: extraMinutes },
        });
        void supabase
          .from('daily_schedule_items')
          .update({ is_completed: false })
          .eq('id', target.id)
          .eq('user_id', userId);
      }

      unlockNoiseAudioContext();
      pausedByNoiseRef.current = false;
      setPausedByNoise(false);
      pausedByCameraRef.current = false;
      setPausedByCamera(false);
      setIsFreezeMinimized(false);
      setActiveTimerSessionId(target.id);
      setTimerTotalDuration(extraSeconds);
      setTimerSecondsLeft(extraSeconds);
      runEndsAtMsRef.current = Date.now() + extraSeconds * 1000;
      setTimerRunning(true);
      activeTimerElapsedSecondsRef.current = 0;

      if (userId) {
        timerMutationSeqRef.current += 1;
        const p = computePauseForSave(target.id, true, false);
        void extendServerStudyTimer(supabase, {
          sessionId: target.id,
          sessionType: target.session_type,
          title: target.title,
          extraSeconds,
        }).then((res) => {
          if (res.ok && res.state) {
            applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
          } else if (!res.ok) {
            void saveActiveTimerToDb(supabase, userId, {
              sessionId: target.id,
              sessionType: target.session_type,
              title: target.title,
              durationMinutes: extraMinutes,
              totalSeconds: extraSeconds,
              secondsLeft: extraSeconds,
              isRunning: true,
              pausedSeconds: p.pausedSeconds,
              pausedAt: p.pausedAt,
            });
          }
        });
      }

      lockScreenTimerWidget.start({
        title: `${target.title} (+${extraMinutes}m)`,
        sessionType: target.session_type,
        secondsLeft: extraSeconds,
        totalSeconds: extraSeconds,
        isRunning: true,
        onPause: () => {
          setTimerRunning(false);
        },
        onResume: () => {
          setTimerRunning(true);
          setIsFreezeMinimized(false);
        },
        onComplete: () => {
          handleFinishTimer(target);
        },
      });
    },
    [
      completedTimerModal,
      currentDaySessions,
      userId,
      supabase,
      resolveSubjectName,
      currentDate,
      computePauseForSave,
      applyAuthoritativeTimer,
      handleFinishTimer,
    ]
  );

  // Sync snapshot refs for continuous noise monitor callbacks
  useEffect(() => {
    timerSnapshotRef.current = {
      userId,
      activeTimerSessionId,
      timerTotalDuration,
      timerSecondsLeft,
      currentDaySessions,
    };
  }, [userId, activeTimerSessionId, timerTotalDuration, timerSecondsLeft, currentDaySessions]);

  // Dynamically update live noise sensitivity threshold without restarting mic
  useEffect(() => {
    const nextThreshold = getThresholdForSensitivity(preferences.noiseSensitivity);
    noiseMonitorRef.current?.updateThreshold(nextThreshold);
  }, [preferences.noiseSensitivity, getThresholdForSensitivity]);

  // ── CONTINUOUS LIVE NOISE GUARD (GREEN -> RED METER WITH AUTO-PAUSE & AUTO-RESUME) ──
  const activeNoiseSession = currentDaySessions.find((s) => s.id === activeTimerSessionId);
  const shouldMonitorNoise = Boolean(
    activeTimerSessionId &&
      activeNoiseSession?.session_type !== 'break' &&
      preferences.noiseGuardEnabled !== false &&
      (timerRunning || pausedByNoise)
  );

  useEffect(() => {
    if (!shouldMonitorNoise) {
      noiseMonitorRef.current?.stop();
      noiseMonitorRef.current = null;
      return;
    }

    let cancelled = false;
    const threshold = getThresholdForSensitivity(preferences.noiseSensitivity);
    setIsCheckingNoise(true);
    setNoiseMonitorError(null);

    startContinuousNoiseMonitor({
      thresholdScore: threshold,
      sampleIntervalMs: 180,
      redSustainTicks: 5,
      quietSustainTicks: 6,
      initialPausedByNoise: pausedByNoiseRef.current,
      onReading: (evalResult) => {
        if (cancelled) return;
        setMicPermissionState('granted');
        setDetectedNoiseScore(evalResult.score);
        setLiveNoiseEval(evalResult);
        setLastNoiseCheckStatus(`${evalResult.label} (${evalResult.score}%)`);
      },
      onEnterRed: (evalResult, audioCtx) => {
        if (cancelled) return;
        pausedByNoiseRef.current = true;
        setPausedByNoise(true);
        setTimerRunning(false);
        setLiveNoiseEval(evalResult);
        playNoiseAlertSound(audioCtx);

        const snap = timerSnapshotRef.current;
        lockScreenTimerWidget.update(snap.timerSecondsLeft, false);
        if (snap.userId && snap.activeTimerSessionId) {
          const s = snap.currentDaySessions.find((item) => item.id === snap.activeTimerSessionId);
          if (s) {
            timerMutationSeqRef.current += 1;
            const p = computePauseForSave(s.id, false);
            void pauseServerStudyTimer(supabase).then((res) => {
              if (res.ok && res.state) {
                applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
              } else if (!res.ok) {
                void saveActiveTimerToDb(supabase, snap.userId!, {
                  sessionId: s.id,
                  sessionType: s.session_type,
                  title: s.title,
                  durationMinutes: s.duration_minutes,
                  totalSeconds: snap.timerTotalDuration,
                  secondsLeft: snap.timerSecondsLeft,
                  isRunning: false,
                  pausedSeconds: p.pausedSeconds,
                  pausedAt: p.pausedAt,
                });
              }
            });
            void logStudySessionEvent(supabase, {
              userId: snap.userId,
              sessionId: s.id,
              taskTitle: s.title,
              eventDate: s.date || currentDate,
              eventType: 'pause',
              pauseSource: 'noise_guard',
              pauseReason: `Noise Guard red zone (${Math.round(evalResult.meterPercent)}% level)`,
              plannedMinutes: s.duration_minutes,
            });
          }
        }
      },
      onExitRed: (evalResult) => {
        if (cancelled || !pausedByNoiseRef.current) return;
        pausedByNoiseRef.current = false;
        setPausedByNoise(false);
        setIsNoisyAlertOpen(false);
        setLiveNoiseEval(evalResult);
        setTimerRunning(true);
        setIsFreezeMinimized(false);

        const snap = timerSnapshotRef.current;
        lockScreenTimerWidget.update(snap.timerSecondsLeft, true);
        if (snap.userId && snap.activeTimerSessionId) {
          const s = snap.currentDaySessions.find((item) => item.id === snap.activeTimerSessionId);
          if (s) {
            timerMutationSeqRef.current += 1;
            const p = computePauseForSave(s.id, true);
            void resumeServerStudyTimer(supabase).then((res) => {
              if (res.ok && res.state) {
                applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
              } else if (!res.ok) {
                void saveActiveTimerToDb(supabase, snap.userId!, {
                  sessionId: s.id,
                  sessionType: s.session_type,
                  title: s.title,
                  durationMinutes: s.duration_minutes,
                  totalSeconds: snap.timerTotalDuration,
                  secondsLeft: snap.timerSecondsLeft,
                  isRunning: true,
                  pausedSeconds: p.pausedSeconds,
                  pausedAt: p.pausedAt,
                });
              }
            });
            void logStudySessionEvent(supabase, {
              userId: snap.userId,
              sessionId: s.id,
              taskTitle: s.title,
              eventDate: s.date || currentDate,
              eventType: 'resume',
            });
          }
        }
      },
    }).then((result) => {
      setIsCheckingNoise(false);
      if (cancelled) {
        if ('stop' in result) result.stop();
        return;
      }
      if ('error' in result) {
        if (result.error === 'permission_denied') {
          setMicPermissionState('denied');
          setLastNoiseCheckStatus('Mic blocked');
          setNoiseMonitorError('Microphone permission is blocked. Allow mic access to enable Live Noise Guard.');
        } else if (result.error === 'not_supported') {
          setNoiseMonitorError('Live microphone monitoring is unavailable in this browser/app view.');
        } else {
          setNoiseMonitorError('Could not read the microphone right now. Tap Retry to restart.');
        }
        return;
      }
      setMicPermissionState('granted');
      setNoiseMonitorError(null);
      noiseMonitorRef.current = result;
    });

    return () => {
      cancelled = true;
      noiseMonitorRef.current?.stop();
      noiseMonitorRef.current = null;
      setIsCheckingNoise(false);
    };
  }, [shouldMonitorNoise, preferences.noiseSensitivity, getThresholdForSensitivity, supabase, noiseMonitorRetryNonce]);

  // ── LAPTOP WEBCAM PRESENCE GUARD (on-device only; pauses when leaving frame, resumes on return) ──
  const shouldMonitorPresence = Boolean(
    activeTimerSessionId &&
      activeNoiseSession?.session_type !== 'break' &&
      isLaptopDevice &&
      cameraPresenceEnabled &&
      (timerRunning || pausedByCamera)
  );

  useEffect(() => {
    if (!shouldMonitorPresence) {
      presenceMonitorRef.current?.stop();
      presenceMonitorRef.current = null;
      setPresenceReading(null);
      return;
    }

    let cancelled = false;
    setPresenceError(null);

    startPresenceMonitor({
      previewVideoEl: presenceVideoRef.current,
      initialAway: pausedByCameraRef.current,
      presenceThreshold: cameraThreshold,
      onReading: (reading) => {
        if (cancelled) return;
        setPresenceReading(reading);
      },
      onEngineError: (msg) => {
        if (cancelled) return;
        setPresenceError(msg);
      },
      onLeaveFrame: (reading) => {
        if (cancelled) return;
        pausedByCameraRef.current = true;
        setPausedByCamera(true);
        setPresenceReading(reading);
        setTimerRunning(false);

        const snap = timerSnapshotRef.current;
        lockScreenTimerWidget.update(snap.timerSecondsLeft, false);
        if (snap.userId && snap.activeTimerSessionId) {
          const s = snap.currentDaySessions.find((item) => item.id === snap.activeTimerSessionId);
          if (s) {
            timerMutationSeqRef.current += 1;
            const p = computePauseForSave(s.id, false);
            void pauseServerStudyTimer(supabase).then((res) => {
              if (res.ok && res.state) {
                applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
              } else if (!res.ok) {
                void saveActiveTimerToDb(supabase, snap.userId!, {
                  sessionId: s.id,
                  sessionType: s.session_type,
                  title: s.title,
                  durationMinutes: s.duration_minutes,
                  totalSeconds: snap.timerTotalDuration,
                  secondsLeft: snap.timerSecondsLeft,
                  isRunning: false,
                  pausedSeconds: p.pausedSeconds,
                  pausedAt: p.pausedAt,
                });
              }
            });
            void logStudySessionEvent(supabase, {
              userId: snap.userId,
              sessionId: s.id,
              taskTitle: s.title,
              eventDate: s.date || currentDate,
              eventType: 'pause',
              pauseSource: 'webcam_away',
              pauseReason: 'Webcam detected user left desk frame',
              plannedMinutes: s.duration_minutes,
            });
          }
        }
      },
      onReturnFrame: (reading) => {
        if (cancelled || !pausedByCameraRef.current || pausedByNoiseRef.current) return;
        pausedByCameraRef.current = false;
        setPausedByCamera(false);
        setPresenceReading(reading);
        setTimerRunning(true);
        setIsFreezeMinimized(false);

        const snap = timerSnapshotRef.current;
        lockScreenTimerWidget.update(snap.timerSecondsLeft, true);
        if (snap.userId && snap.activeTimerSessionId) {
          const s = snap.currentDaySessions.find((item) => item.id === snap.activeTimerSessionId);
          if (s) {
            timerMutationSeqRef.current += 1;
            const p = computePauseForSave(s.id, true);
            void resumeServerStudyTimer(supabase).then((res) => {
              if (res.ok && res.state) {
                applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
              } else if (!res.ok) {
                void saveActiveTimerToDb(supabase, snap.userId!, {
                  sessionId: s.id,
                  sessionType: s.session_type,
                  title: s.title,
                  durationMinutes: s.duration_minutes,
                  totalSeconds: snap.timerTotalDuration,
                  secondsLeft: snap.timerSecondsLeft,
                  isRunning: true,
                  pausedSeconds: p.pausedSeconds,
                  pausedAt: p.pausedAt,
                });
              }
            });
            void logStudySessionEvent(supabase, {
              userId: snap.userId,
              sessionId: s.id,
              taskTitle: s.title,
              eventDate: s.date || currentDate,
              eventType: 'resume',
            });
          }
        }
      },
    }).then((res) => {
      if (cancelled) {
        if ('stop' in res) res.stop();
        return;
      }
      if ('error' in res) {
        if (res.error === 'permission_denied') {
          setPresenceError('Camera permission blocked. Allow webcam access to auto-pause when away.');
        } else if (res.error === 'not_supported') {
          setPresenceError('No webcam API available in this browser.');
        } else {
          setPresenceError('Could not access webcam right now.');
        }
        return;
      }
      setPresenceError(null);
      presenceMonitorRef.current = res;
    });

    return () => {
      cancelled = true;
      presenceMonitorRef.current?.stop();
      presenceMonitorRef.current = null;
    };
  }, [shouldMonitorPresence, supabase, presenceRetryNonce]);

  // Periodic & wake-up reconciliation so laptop and phone ALWAYS agree even if WebSocket drops or tab sleeps
  useEffect(() => {
    if (!userId) return;

    const reconcile = async () => {
      const seqBefore = timerMutationSeqRef.current;
      try {
        const rpc = await fetchServerStudyTimer(supabase);
        if (!rpc.ok) return; // Never wipe active timer on transient network blip
        if (seqBefore !== timerMutationSeqRef.current) return; // Mutation occurred mid-flight
        serverClockOffsetMsRef.current = rpc.serverClockOffsetMs;
        if (!rpc.state) {
          if (activeTimerSessionId) {
            runEndsAtMsRef.current = null;
            setActiveTimerSessionId(null);
            setTimerRunning(false);
            lockScreenTimerWidget.stop();
          }
          return;
        }
        applyAuthoritativeTimer(rpc.state);
      } catch {
        // Non-fatal network blip; next focus/interval will reconcile
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void reconcile();
      }
    };
    const onFocusOrOnline = () => {
      void reconcile();
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);

    // Gentle 12s reconciliation only while a study timer is active
    const heartbeat = activeTimerSessionId ? setInterval(reconcile, 12_000) : null;

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
      if (heartbeat) clearInterval(heartbeat);
    };
  }, [userId, supabase, activeTimerSessionId, applyAuthoritativeTimer]);

  // Wall-clock Timer Tick handler (ZERO drift even when Chrome throttles background tabs or sleeps!)
  useEffect(() => {
    if (timerRunning) {
      if (!runEndsAtMsRef.current) {
        runEndsAtMsRef.current = Date.now() + timerSecondsLeft * 1000;
      }
      const tick = () => {
        const endMs = runEndsAtMsRef.current;
        if (!endMs) return;
        const remaining = Math.max(0, Math.ceil((endMs - Date.now()) / 1000));
        activeTimerElapsedSecondsRef.current = Math.max(0, timerTotalDuration - remaining);
        setTimerSecondsLeft(remaining);
      };
      tick();
      timerRef.current = setInterval(tick, 1000);
    } else {
      runEndsAtMsRef.current = null;
      if (timerRef.current) clearInterval(timerRef.current);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerRunning, timerTotalDuration]);

  // Synchronize lock-screen timer widget & handle natural completion outside setState updater
  useEffect(() => {
    if (!timerRunning || !activeTimerSessionId) return;

    if (timerSecondsLeft > 0) {
      lockScreenTimerWidget.update(timerSecondsLeft, true);
      return;
    }

    const activeSession = currentDaySessions.find((s) => s.id === activeTimerSessionId);
    setTimerRunning(false);
    lockScreenTimerWidget.stop();
    if (activeSession && !isCompletingSession) {
      handleTimerCompleted(activeSession);
    }
  }, [
    timerRunning,
    timerSecondsLeft,
    activeTimerSessionId,
    currentDaySessions,
    isCompletingSession,
    handleTimerCompleted,
  ]);

  // Remove a session from the daily schedule (NEVER deletes the underlying task!)
  /**
   * Removes a scheduled block from the current day's timeline without deleting
   * the underlying task.
   */
  const handleRemoveSession = async (sessionId: string) => {
    const filtered = currentDaySessions.filter((s) => s.id !== sessionId);
    await onSaveSchedule(filtered);
  };

  // Move task to tomorrow
  /**
   * Moves an uncompleted session from the current day to tomorrow's schedule.
   */
  const handleMoveToTomorrow = async (session: DailyScheduleItem) => {
    const parts = currentDate.split('-').map(Number);
    const tomorrow = new Date(parts[0], parts[1] - 1, parts[2]);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = toLocalDateStr(tomorrow);

    // Remove from today, and add to tomorrow
    const remainingToday = currentDaySessions.filter((s) => s.id !== sessionIdSafe(session.id));
    const movedSession: DailyScheduleItem = {
      ...session,
      id: `sched-${session.task_id || 'custom'}-${Date.now()}`,
      date: tomorrowStr,
      is_completed: false,
      start_time: preferences.startTime,
      end_time: minutesToTime(timeToMinutes(preferences.startTime) + session.duration_minutes),
    };

    await onSaveSchedule([...remainingToday, movedSession]);
  };

  // ---------------------------------------------------------------------------
  // Rearrange Tasks Along the Day (Reordering & Drag-Drop)
  // ---------------------------------------------------------------------------

  /**
   * Reorders a session from `fromIndex` to `toIndex` and recalculates sequential
   * start and end times while respecting any locked time slots.
   */
  const handleMoveSession = async (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= currentDaySessions.length || fromIndex === toIndex) return;

    const list = [...currentDaySessions];
    const [moved] = list.splice(fromIndex, 1);
    list.splice(toIndex, 0, moved);

    // Recalculate start and end times sequentially
    const rawStart = timeToMinutes(preferences.startTime);
    let cursor = 0;
    const updated: DailyScheduleItem[] = list.map((item, idx) => {
      let startOffset = cursor;
      if (item.is_locked) {
        const itemRel = (timeToMinutes(item.start_time) - rawStart + 1440) % 1440;
        startOffset = Math.max(cursor, itemRel);
      }
      const endOffset = startOffset + item.duration_minutes;
      cursor = endOffset;
      return {
        ...item,
        start_time: minutesToTime(rawStart + startOffset),
        end_time: minutesToTime(rawStart + endOffset),
        sort_order: idx,
      };
    });

    await onSaveSchedule(updated);
  };

  /**
   * Records the index of the timeline item currently being dragged.
   */
  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  /**
   * Allows dropping onto a timeline card and highlights the target insertion index.
   */
  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  /**
   * Completes a drag-and-drop reorder by moving the dragged session to `dropIndex`.
   */
  const handleDrop = async (dropIndex: number) => {
    if (draggedIndex === null || draggedIndex === dropIndex) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }
    const fromIndex = draggedIndex;
    setDraggedIndex(null);
    setDragOverIndex(null);
    await handleMoveSession(fromIndex, dropIndex);
  };

  /**
   * Opens the time-adjustment modal prefilled with the selected session's slot.
   */
  const handleOpenTimeEdit = (session: DailyScheduleItem) => {
    setTimeEditingSession(session);
    setCustomStartTime(session.start_time);
    setCustomDuration(session.duration_minutes);
  };

  /**
   * Saves the edited start time and duration, locks the session to that slot,
   * and re-sorts the day's timeline relative to the configured day start time.
   */
  const handleSaveCustomTime = async () => {
    if (!timeEditingSession || !customStartTime || isSavingTimeSlot) return;
    setIsSavingTimeSlot(true);

    try {
      const newStartMin = timeToMinutes(customStartTime);
      const newEndMin = newStartMin + customDuration;

      const updated = currentDaySessions.map((s) => {
        if (s.id === timeEditingSession.id) {
          return {
            ...s,
            start_time: minutesToTime(newStartMin),
            end_time: minutesToTime(newEndMin),
            duration_minutes: customDuration,
            is_locked: true,
          };
        }
        return s;
      });

      // Re-sort by relative start time
      const rawStart = timeToMinutes(preferences.startTime);
      updated.sort((a, b) => {
        const relA = (timeToMinutes(a.start_time) - rawStart + 1440) % 1440;
        const relB = (timeToMinutes(b.start_time) - rawStart + 1440) % 1440;
        if (relA !== relB) return relA - relB;
        return (a.sort_order ?? 0) - (b.sort_order ?? 0);
      });
      const finalSessions = updated.map((s, idx) => ({ ...s, sort_order: idx }));

      await onSaveSchedule(finalSessions);
      setTimeEditingSession(null);
    } finally {
      setIsSavingTimeSlot(false);
    }
  };

  /**
   * Returns a session identifier unchanged for safe filter comparisons.
   */
  const sessionIdSafe = (id: string) => id;

  /**
   * Shifts `currentDate` forward or backward by `step` days.
   */
  const handleStepDay = (step: number) => {
    const parts = currentDate.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    d.setDate(d.getDate() + step);
    onDateChange(toLocalDateStr(d));
  };

  const isToday = currentDate === toLocalDateStr(new Date());
  const formattedHeaderDate = new Date(currentDate + 'T00:00:00').toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* ── TOP ACTION BAR & DATE PICKER ── */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/90 border border-slate-800 shadow-lg">
        {/* Date Selector with step buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleStepDay(-1)}
            className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
            title="Previous Day"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-blue-400" />
            <span className="font-bold text-sm sm:text-base text-white">
              {formattedHeaderDate}
            </span>
            {isToday && (
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30">
                Today
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => handleStepDay(1)}
            className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
            title="Next Day"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Schedule Action Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setIsPreferencesOpen(true)}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            title="Configure working hours & breaks"
          >
            <Sliders className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden sm:inline">Preferences</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExportingPdf}
            className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm active:scale-95"
            title="Export this day's planned schedule as a luxury PDF"
          >
            {isExportingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-400" />
            ) : (
              <FileDown className="w-3.5 h-3.5 text-purple-400" />
            )}
            <span className="hidden sm:inline">Export PDF</span>
            <span className="sm:hidden">PDF</span>
          </button>

          <button
            type="button"
            onClick={() => void handleGeneratePlan(true)}
            disabled={isSaving}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium disabled:opacity-50 disabled:pointer-events-none transition-colors flex items-center gap-1.5"
            title="Build day schedule following the exact task order you arranged"
          >
            <GripVertical className="w-3.5 h-3.5 text-emerald-400" />
            <span>My Order</span>
          </button>

          <button
            type="button"
            onClick={() => void handleGeneratePlan(false)}
            disabled={isSaving}
            className="px-4 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium disabled:opacity-50 disabled:pointer-events-none disabled:cursor-not-allowed transition-colors flex items-center gap-1.5"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Optimizing...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5 text-blue-200" />
                <span>{currentDaySessions.length > 0 ? 'Regenerate Plan' : 'Generate Daily Plan'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ── DAILY OVERVIEW KPI CARDS ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Planned Study Time */}
        <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-slate-800/90 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Planned Time</span>
            <Clock className="w-3.5 h-3.5 text-blue-400" />
          </div>
          <div className="mt-2">
            <span className="text-xl sm:text-2xl font-extrabold text-white font-mono">
              {(totalPlannedMinutes / 60).toFixed(1)}
            </span>
            <span className="text-xs text-slate-400 font-mono ml-1">hrs</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Window: {preferences.startTime} – {preferences.endTime}
          </p>
        </div>

        {/* Total Tasks vs Completed */}
        <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-slate-800/90 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Tasks Today</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="mt-2">
            <span className="text-xl sm:text-2xl font-extrabold text-white font-mono">
              {completedTasks}/{totalTasks}
            </span>
            <span className="text-xs text-slate-400 ml-1">done</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {remainingTasks} session{remainingTasks === 1 ? '' : 's'} remaining
          </p>
        </div>

        {/* Workload Status */}
        <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-slate-800/90 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Workload Health</span>
            <Zap className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <span
              className={`text-xs uppercase font-bold tracking-wider px-2 py-0.5 rounded-lg border ${
                workloadStatus === 'overloaded'
                  ? 'bg-red-500/20 text-red-300 border-red-500/30'
                  : workloadStatus === 'heavy'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                  : workloadStatus === 'light'
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/30'
                  : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
              }`}
            >
              {workloadStatus}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {workloadStatus === 'overloaded'
              ? 'Capacity capped at safe limit'
              : 'Sustainable pace'}
          </p>
        </div>

        {/* Daily Progress */}
        <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-slate-800/90 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Day Progress</span>
            <span className="text-xs font-bold text-white font-mono">{progressPercent}%</span>
          </div>
          <div className="mt-2.5 h-1.5 w-full bg-[var(--bg-elevated)] rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500 bg-emerald-500"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <p className="text-[11px] text-zinc-400 mt-1.5">
            {completedTasks === totalTasks && totalTasks > 0
              ? 'Day completed'
              : `${remainingTasks} ${remainingTasks === 1 ? 'task' : 'tasks'} left to finish`}
          </p>
        </div>
      </div>

      {/* ── AI DURATION CALIBRATION INSIGHT ── */}
      {calibration.hasSignificantBias && (
        <div className="p-3.5 rounded-2xl bg-indigo-950/30 border border-indigo-500/30 text-indigo-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2">
            <Brain className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-white">AI Pace Calibration: </span>
              <span>{calibration.headline}</span>
            </div>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 shrink-0">
            Pace: {calibration.overallBiasRatio}x ({calibration.totalSamples} blocks)
          </span>
        </div>
      )}

      {/* ── OVERLOAD & DEFERRAL BANNER ── */}
      {overloadNotice && (
        <div className="p-3.5 rounded-2xl bg-amber-950/30 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">{overloadNotice}</p>
            {deferredList.length > 0 && (
              <p className="text-[11px] text-amber-300/80">
                Deferred: {deferredList.map((d) => `"${d.task.title}"`).join(', ')}.
              </p>
            )}
          </div>
        </div>
      )}

      {isMounted &&
        createPortal(
          <CameraPoseCalibrationModal
            open={calibrationOpen}
            existingStream={presenceMonitorRef.current?.getStream() || null}
            onComplete={(poses: TwoZoneSignature[]) => {
              setEnrolledPoseCount(poses.length);
              presenceMonitorRef.current?.setEnrolledPoses(poses);
              setCalibrationOpen(false);
              setCalibrationDismissed(true);
            }}
            onClose={() => {
              setCalibrationOpen(false);
              setCalibrationDismissed(true);
            }}
          />,
          document.body
        )}

      {/* ── FULLSCREEN WEBSITE FREEZE LOCKDOWN (STUDY SESSIONS ONLY — BREAKS NEVER LOCK NAVIGATION) ── */}
      {activeTimerSessionId && (() => {
        const activeSession = currentDaySessions.find((s) => s.id === activeTimerSessionId);
        const isBreakSession = activeSession?.session_type === 'break';
        if (isBreakSession) return null;
        if (isFreezeMinimized && !timerRunning) return null;

        const progressPercent = timerTotalDuration > 0
          ? Math.min(100, Math.max(0, ((timerTotalDuration - timerSecondsLeft) / timerTotalDuration) * 100))
          : 0;

        const minutesLeft = Math.floor(timerSecondsLeft / 60);
        const secondsLeft = timerSecondsLeft % 60;
        const formattedTime = `${String(minutesLeft).padStart(2, '0')}:${String(secondsLeft).padStart(2, '0')}`;

        if (!isMounted) return null;

        return createPortal(
          <div
            data-timer-control="true"
            data-fullscreen-lock="true"
            className="fixed inset-0 top-0 left-0 w-screen h-screen z-[999999] overflow-y-auto bg-[#070b14] flex flex-col items-center justify-center p-4 sm:p-8 select-none animate-in fade-in duration-200"
            style={{ touchAction: 'manipulation' }}
          >
            {/* Ambient background glow */}
            <div
              className={`absolute -top-40 left-1/2 -translate-x-1/2 w-[700px] h-[700px] rounded-full blur-[140px] pointer-events-none opacity-40 ${
                isBreakSession
                  ? 'bg-gradient-to-br from-amber-600/30 via-yellow-600/20 to-transparent'
                  : 'bg-gradient-to-br from-blue-600/30 via-indigo-600/20 to-transparent'
              }`}
            />

            {/* Main Focus Card Container */}
            <div className="relative z-10 w-full max-w-2xl flex flex-col items-center text-center space-y-6">
              {/* Top Focus Badge */}
              <div className="flex flex-col items-center gap-2">
                <div
                  className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-black tracking-widest uppercase shadow-xl transition-all ${
                    isBreakSession
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-amber-500/10'
                      : 'bg-blue-500/20 text-blue-300 border border-blue-500/40 shadow-blue-500/10'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5 animate-pulse text-current" />
                  <span>{isBreakSession ? 'Break Lockdown Active' : 'Deep Study Lockdown Active'}</span>
                </div>

                <p className="text-xs sm:text-sm text-slate-400 max-w-md font-medium">
                  {timerRunning
                    ? 'All website pages, buttons, and navigation are frozen so you can concentrate 100% on studying.'
                    : 'Study session is paused. Click Resume to continue and lock the website again.'}
                </p>
              </div>

              {/* Session Title & Metadata */}
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-4xl md:text-5xl font-black text-white tracking-tight drop-shadow-md">
                  {activeSession?.title || 'Active Session'}
                </h1>
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-400">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-900/80 border border-slate-800">
                    Planned Duration: {activeSession?.duration_minutes || Math.round(timerTotalDuration / 60)}m
                  </span>
                  {activeSession?.start_time && (
                    <span className="px-2.5 py-1 rounded-lg bg-slate-900/80 border border-slate-800">
                      Scheduled: {activeSession.start_time} - {activeSession.end_time}
                    </span>
                  )}
                  <span className="px-2.5 py-1 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-300 flex items-center gap-1.5">
                    <Globe className="w-3 h-3 text-blue-400" />
                    <span>Cloud Synced</span>
                  </span>
                  {androidBlockerReady && !isBreakSession && (
                    <button
                      type="button"
                      onClick={() => openAndroidFocusBlocker()}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 flex items-center gap-1.5 font-semibold transition-colors"
                    >
                      <Shield className="w-3 h-3" />
                      <span>Allowed Apps</span>
                    </button>
                  )}
                  {desktopAppReady && (
                    <button
                      type="button"
                      onClick={() => setDesktopControlsOpen(true)}
                      className="px-2.5 py-1 rounded-lg bg-blue-500/15 border border-blue-500/35 text-blue-300 hover:bg-blue-500/25 flex items-center gap-1.5 font-semibold transition-colors"
                    >
                      <Shield className="w-3 h-3" />
                      <span>PC Controls</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Digital Countdown Timer Display */}
              <div
                className={`w-full max-w-lg p-6 sm:p-8 rounded-2xl border shadow-lg backdrop-blur-md transition-colors ${
                  isBreakSession
                    ? 'bg-[var(--bg-surface)] border-amber-500/30'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)]'
                }`}
              >
                {/* Big Monospace Digits */}
                <div className="text-7xl sm:text-8xl md:text-9xl font-bold font-mono tracking-tight tabular-nums text-zinc-100 select-none">
                  {formattedTime}
                </div>

                {/* Progress Bar */}
                <div className="w-full bg-[var(--bg-elevated)] rounded-full h-2 mt-6 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-1000 ease-linear ${
                      isBreakSession
                        ? 'bg-amber-500'
                        : 'bg-[var(--accent)]'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                <div className="flex flex-wrap justify-between items-center gap-2 text-xs text-slate-400 font-mono mt-2.5">
                  <span>{Math.round(progressPercent)}% elapsed</span>
                  <span>{Math.ceil(timerSecondsLeft / 60)} min remaining</span>
                </div>

                {/* Live Total Paused Time Measure (shown when paused or after any pause) */}
                {(displayPausedSeconds > 0 || !timerRunning) && (
                  <div className="mt-3 flex items-center justify-center">
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-bold tabular-nums border ${
                        !timerRunning
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300'
                      }`}
                    >
                      <Pause className="w-3 h-3 shrink-0" />
                      <span>
                        {!timerRunning ? 'Paused:' : 'Total paused:'}{' '}
                        {formatPausedDuration(displayPausedSeconds)}
                      </span>
                    </span>
                  </div>
                )}

                {/* Live Continuous Green-to-Red Noise Guard (During Study Sessions) */}
                {!isBreakSession && preferences.noiseGuardEnabled !== false && (
                  <div className="mt-5 pt-4 border-t border-slate-800/80 space-y-2.5">
                    {micPermissionState === 'denied' || noiseMonitorError ? (
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <span className="text-xs font-medium px-3 py-1 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/40 flex items-center gap-1.5">
                          <MicOff className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          <span>{noiseMonitorError || 'Mic Blocked • Noise Guard unavailable'}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            unlockNoiseAudioContext();
                            setMicPermissionState('prompt');
                            setNoiseMonitorError(null);
                            setNoiseMonitorRetryNonce((n) => n + 1);
                          }}
                          className="text-xs font-semibold px-3 py-1 rounded-xl bg-blue-600 hover:bg-blue-500 text-white transition"
                        >
                          Retry Mic
                        </button>
                      </div>
                    ) : (
                      <div
                        className={`rounded-2xl border p-3 text-left transition-colors ${
                          pausedByNoise || liveNoiseEval.isRed
                            ? 'bg-red-950/35 border-red-500/45'
                            : 'bg-slate-950/60 border-slate-800/80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs mb-2">
                          <span className="font-semibold flex items-center gap-2 text-slate-200">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                pausedByNoise || liveNoiseEval.isRed ? 'animate-ping' : ''
                              }`}
                              style={{ backgroundColor: `hsl(${liveNoiseEval.hue}, 85%, 52%)` }}
                            />
                            <Mic
                              className="w-3.5 h-3.5 shrink-0"
                              style={{ color: `hsl(${liveNoiseEval.hue}, 85%, 60%)` }}
                            />
                            <span>
                              {pausedByNoise
                                ? 'Red Noise — Timer Paused Automatically'
                                : isCheckingNoise
                                ? 'Starting Live Noise Guard...'
                                : `Live Noise Guard • ${liveNoiseEval.label}`}
                            </span>
                          </span>
                          <span
                            className="font-mono text-[11px] font-bold tabular-nums"
                            style={{ color: `hsl(${liveNoiseEval.hue}, 85%, 62%)` }}
                          >
                            {liveNoiseEval.score}% / {liveNoiseEval.threshold}%
                          </span>
                        </div>

                        {/* Gradual Green -> Yellow -> Orange -> Red Track */}
                        <div className="w-full h-2.5 rounded-full bg-gradient-to-r from-emerald-500/20 via-amber-400/20 to-red-500/25 border border-slate-800 overflow-hidden p-0.5">
                          <div
                            className="h-full rounded-full transition-all duration-150"
                            style={{
                              width: `${Math.max(5, liveNoiseEval.meterPercent)}%`,
                              backgroundColor: `hsl(${liveNoiseEval.hue}, 85%, 50%)`,
                              boxShadow: `0 0 10px hsl(${liveNoiseEval.hue}, 85%, 45%)`,
                            }}
                          />
                        </div>

                        <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1.5">
                          <span className="text-emerald-400 font-medium">Green (Quiet)</span>
                          {pausedByNoise ? (
                            <span className="text-red-300 font-semibold">
                              Resumes automatically when room exits red
                            </span>
                          ) : (
                            <span className="text-red-400 font-medium">Red (Auto-Pause)</span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Laptop Webcam Presence Guard (desktop/laptop only, 100% on-device) */}
                {!isBreakSession && isLaptopDevice && (
                  <div className="mt-4 pt-4 border-t border-slate-800/80">
                    {!cameraPresenceEnabled ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs">
                        <span className="flex items-center gap-2 text-slate-400">
                          <CameraOff className="w-3.5 h-3.5" />
                          <span>Camera Presence Guard is off</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCameraPresenceEnabled(true);
                            try {
                              window.localStorage.setItem('evolve_camera_presence_enabled', 'true');
                            } catch {
                              // ignore
                            }
                          }}
                          className="text-[11px] font-semibold text-blue-400 hover:text-blue-300"
                        >
                          Enable
                        </button>
                      </div>
                    ) : presenceError ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-950/25 px-3 py-2 text-xs">
                        <span className="flex items-center gap-2 text-rose-300">
                          <CameraOff className="w-3.5 h-3.5 shrink-0" />
                          <span>{presenceError}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPresenceError(null);
                            setPresenceRetryNonce((n) => n + 1);
                          }}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white"
                        >
                          Retry Camera
                        </button>
                      </div>
                    ) : (
                      <div
                        className={`flex items-center gap-3 rounded-2xl border p-2.5 text-left transition-colors ${
                          pausedByCamera || presenceReading?.zone === 'away'
                            ? 'bg-amber-950/35 border-amber-500/45'
                            : 'bg-slate-950/60 border-slate-800/80'
                        }`}
                      >
                        <video
                          ref={presenceVideoRef}
                          muted
                          playsInline
                          className="w-[68px] h-[51px] rounded-lg object-cover bg-slate-900 border border-slate-700 shrink-0 -scale-x-100"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                            <Camera
                              className={`w-3.5 h-3.5 shrink-0 ${
                                pausedByCamera || presenceReading?.zone === 'away'
                                  ? 'text-amber-400'
                                  : presenceReading?.zone === 'calibrating'
                                  ? 'text-blue-400'
                                  : 'text-emerald-400'
                              }`}
                            />
                            <span className="truncate">
                              {pausedByCamera
                                ? 'Paused — Waiting for You to Return'
                                : presenceReading?.zone === 'calibrating'
                                ? 'Loading MediaPipe AI...'
                                : presenceReading?.zone === 'writing'
                                ? `AI Writing • ${presenceReading.torsoMatch}%`
                                : presenceReading?.zone === 'away'
                                ? `No Person Detected! Pausing...`
                                : presenceReading
                                ? `AI Person In Frame • ${presenceReading.confidence}%`
                                : 'Starting AI Camera...'}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                            Google Pose AI • left/right &amp; writing OK • pauses when empty (~1.8s)
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            <button
                              type="button"
                              onClick={() => setCalibrationOpen(true)}
                              className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-600/20 hover:bg-blue-600/35 text-blue-200 border border-blue-500/40"
                            >
                              {enrolledPoseCount >= 2 ? `Poses (${enrolledPoseCount})` : 'Train 5 Poses'}
                            </button>
                            <button
                              type="button"
                              onClick={() => presenceMonitorRef.current?.recalibrate()}
                              className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                            >
                              Recalibrate
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setCameraThreshold((prev) => (prev === 72 ? 80 : prev === 80 ? 60 : 72))
                              }
                              className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-blue-300 border border-slate-700"
                              title="Cycle sensitivity: Normal (72%), Strict (80%), Relaxed (60%)"
                            >
                              Sens: {cameraThreshold >= 80 ? 'High' : cameraThreshold <= 60 ? 'Low' : 'Med'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCameraPresenceEnabled(false);
                                pausedByCameraRef.current = false;
                                setPausedByCamera(false);
                                try {
                                  window.localStorage.setItem('evolve_camera_presence_enabled', 'false');
                                } catch {
                                  // ignore
                                }
                              }}
                              className="text-[10px] font-medium text-slate-400 hover:text-slate-200"
                            >
                              Turn Off
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* ── THE ONLY WORKING BUTTONS: (PAUSE , COMPLETE SESSION) ── */}
              <div className="flex flex-col sm:flex-row items-center justify-center gap-4 w-full max-w-md pt-2">
                {/* Button 1: Pause / Resume Button */}
                <button
                  type="button"
                  disabled={isCompletingSession}
                  onClick={() => {
                    if (isCompletingSession) return;
                    const nextRunning = !timerRunning;
                    const exactLeft =
                      !nextRunning && runEndsAtMsRef.current
                        ? Math.max(0, Math.ceil((runEndsAtMsRef.current - Date.now()) / 1000))
                        : timerSecondsLeft;
                    runEndsAtMsRef.current = nextRunning ? Date.now() + exactLeft * 1000 : null;
                    if (!nextRunning) setTimerSecondsLeft(exactLeft);
                    if (nextRunning) {
                      unlockNoiseAudioContext();
                    }
                    // Manual click clears automatic noise/camera-pause state cleanly
                    pausedByNoiseRef.current = false;
                    setPausedByNoise(false);
                    pausedByCameraRef.current = false;
                    setPausedByCamera(false);
                    setTimerRunning(nextRunning);
                    lockScreenTimerWidget.update(exactLeft, nextRunning);
                    if (nextRunning) {
                      setIsFreezeMinimized(false);
                    }
                    if (userId && activeSession) {
                      timerMutationSeqRef.current += 1;
                      const p = computePauseForSave(activeSession.id, nextRunning);
                      const rpcPromise = nextRunning
                        ? resumeServerStudyTimer(supabase)
                        : pauseServerStudyTimer(supabase);
                      void rpcPromise.then((res) => {
                        if (res.ok && res.state) {
                          applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
                        } else if (!res.ok) {
                          void saveActiveTimerToDb(supabase, userId, {
                            sessionId: activeSession.id,
                            sessionType: activeSession.session_type,
                            title: activeSession.title,
                            durationMinutes: activeSession.duration_minutes,
                            totalSeconds: timerTotalDuration,
                            secondsLeft: exactLeft,
                            isRunning: nextRunning,
                            pausedSeconds: p.pausedSeconds,
                            pausedAt: p.pausedAt,
                          });
                        }
                      });
                      if (!nextRunning) {
                        logStudySessionEvent(supabase, {
                          userId,
                          sessionId: activeSession.id,
                          taskTitle: activeSession.title,
                          subjectName: resolveSubjectName(activeSession),
                          eventDate: activeSession.date || currentDate,
                          eventType: 'pause',
                          pauseSource: 'manual',
                          plannedMinutes: activeSession.duration_minutes,
                        }).then((eventId) => {
                          if (eventId) {
                            setPendingManualPauseEventId(eventId);
                            setSelectedPauseReason(null);
                          }
                        });
                      } else {
                        setPendingManualPauseEventId(null);
                        setSelectedPauseReason(null);
                        void logStudySessionEvent(supabase, {
                          userId,
                          sessionId: activeSession.id,
                          taskTitle: activeSession.title,
                          subjectName: resolveSubjectName(activeSession),
                          eventDate: activeSession.date || currentDate,
                          eventType: 'resume',
                        });
                      }
                    }
                  }}
                  className={`w-full sm:w-1/2 py-4 px-6 rounded-2xl font-bold text-sm sm:text-base flex items-center justify-center gap-2.5 transition-all shadow-xl ${
                    isCompletingSession
                      ? 'opacity-50 cursor-not-allowed pointer-events-none'
                      : 'active:scale-95'
                  } ${
                    timerRunning
                      ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700'
                      : 'bg-blue-600 hover:bg-blue-500 text-white shadow-blue-500/30 ring-2 ring-blue-400 animate-pulse'
                  }`}
                  title={timerRunning ? 'Pause Session' : 'Resume Session'}
                >
                  {timerRunning ? (
                    <>
                      <Pause className="w-5 h-5 fill-current" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-5 h-5 fill-current" />
                      <span>Resume</span>
                    </>
                  )}
                </button>

                {/* Button 2: Complete Session Button */}
                <button
                  type="button"
                  disabled={isCompletingSession}
                  onClick={() => {
                    if (activeSession && !isCompletingSession) handleFinishTimer(activeSession);
                  }}
                  className={`w-full sm:w-1/2 py-3.5 px-6 rounded-xl font-semibold text-sm sm:text-base flex items-center justify-center gap-2 text-white transition-colors ${
                    isCompletingSession
                      ? 'opacity-60 cursor-not-allowed pointer-events-none'
                      : ''
                  } ${
                    isBreakSession
                      ? 'bg-amber-600 hover:bg-amber-500'
                      : 'bg-emerald-600 hover:bg-emerald-500'
                  }`}
                  title={isCompletingSession ? 'Saving...' : 'Complete Session'}
                >
                  {isCompletingSession ? (
                    <Loader2 className="w-5 h-5 animate-spin stroke-[2.5]" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 stroke-[2.5]" />
                  )}
                  <span>
                    {isCompletingSession
                      ? (isBreakSession ? 'Ending Break...' : 'Completing...')
                      : (isBreakSession ? 'End Break' : 'Complete Session')}
                  </span>
                </button>
              </div>

              {/* 1-Tap Manual Pause Reason Picker (fills Parent PDF "Why" log) */}
              {!timerRunning && !isBreakSession && !pausedByNoise && !pausedByCamera && pendingManualPauseEventId && (
                <div className="w-full max-w-md rounded-xl bg-slate-900/90 border border-amber-500/30 p-3 space-y-2">
                  <p className="text-[11px] font-semibold text-amber-200 text-center">
                    {selectedPauseReason
                      ? `Logged pause reason: ${selectedPauseReason}`
                      : 'Quick reason for pausing (for your Study Report):'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {MANUAL_PAUSE_REASONS.map((reason) => {
                      const active = selectedPauseReason === reason;
                      return (
                        <button
                          key={reason}
                          type="button"
                          onClick={() => {
                            setSelectedPauseReason(reason);
                            if (userId && pendingManualPauseEventId) {
                              void updateStudyPauseReason(
                                supabase,
                                pendingManualPauseEventId,
                                userId,
                                reason
                              );
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                            active
                              ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                              : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
                          }`}
                        >
                          {reason}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* When Paused: Option to inspect schedule or discard timer without logging */}
              {!timerRunning && (
                <div className="pt-2 flex flex-wrap items-center justify-center gap-4 animate-in fade-in">
                  <button
                    type="button"
                    onClick={() => setIsFreezeMinimized(true)}
                    className="text-xs text-slate-400 hover:text-slate-200 underline decoration-slate-600 underline-offset-4 hover:decoration-slate-400 transition-colors"
                  >
                    View schedule while paused
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCancelTimer()}
                    className="text-xs text-rose-400 hover:text-rose-300 underline decoration-rose-500/40 underline-offset-4 transition-colors"
                  >
                    Cancel timer (don&apos;t log)
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        );
      })()}

      {/* ── INLINE ACTIVE TIMER BANNER (Shown for ALL Break sessions + Minimized/Paused Study) ── */}
      {activeTimerSessionId && (() => {
        const activeSession = currentDaySessions.find((s) => s.id === activeTimerSessionId);
        const isBreakSession = activeSession?.session_type === 'break';
        if (!isBreakSession && (!isFreezeMinimized || timerRunning)) return null;

        return (
          <div
            data-timer-control="true"
            className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 animate-in fade-in ${
              isBreakSession
                ? 'bg-[var(--bg-surface)] border-amber-500/35'
                : 'bg-[var(--bg-surface)] border-[var(--accent)]/40'
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`p-2.5 rounded-xl border ${
                  isBreakSession
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                    : 'bg-blue-500/20 border-blue-500/40 text-blue-300'
                }`}
              >
                {isBreakSession ? <Coffee className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${
                      isBreakSession
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        : 'bg-blue-500/20 text-blue-300'
                    }`}
                  >
                    {isBreakSession
                      ? timerRunning
                        ? 'Break Running • Free Movement'
                        : 'Break Timer (Paused)'
                      : 'Active Study Timer (Paused)'}
                  </span>
                  <span className="text-xs text-slate-300 font-medium">
                    {activeSession?.title}
                  </span>
                  <span
                    className="text-[10px] text-blue-300/90 font-medium px-2 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/20 flex items-center gap-1"
                  >
                    <Globe className="w-3 h-3 text-blue-400" />
                    <span>Cloud Synced</span>
                  </span>
                </div>
                <div className="flex items-center gap-3 mt-0.5">
                  <span className="text-2xl font-black text-white font-mono tracking-tight tabular-nums">
                    {String(Math.floor(timerSecondsLeft / 60)).padStart(2, '0')}:
                    {String(timerSecondsLeft % 60).padStart(2, '0')}
                  </span>
                  {(displayPausedSeconds > 0 || !timerRunning) && (
                    <span
                      className={`text-[11px] font-mono font-bold tabular-nums px-2 py-0.5 rounded-md border ${
                        !timerRunning
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      Paused: {formatPausedDuration(displayPausedSeconds)}
                    </span>
                  )}
                  {isBreakSession && (
                    <span className="text-[11px] text-amber-200/80">
                      Unlocked — move freely inside or outside Evolve
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {isBreakSession ? (
                <button
                  type="button"
                  disabled={isCompletingSession}
                  onClick={() => {
                    if (isCompletingSession) return;
                    const nextRunning = !timerRunning;
                    const exactLeft =
                      !nextRunning && runEndsAtMsRef.current
                        ? Math.max(0, Math.ceil((runEndsAtMsRef.current - Date.now()) / 1000))
                        : timerSecondsLeft;
                    runEndsAtMsRef.current = nextRunning ? Date.now() + exactLeft * 1000 : null;
                    if (!nextRunning) setTimerSecondsLeft(exactLeft);
                    setTimerRunning(nextRunning);
                    lockScreenTimerWidget.update(exactLeft, nextRunning);
                    if (userId && activeSession) {
                      timerMutationSeqRef.current += 1;
                      const p = computePauseForSave(activeSession.id, nextRunning);
                      const rpcPromise = nextRunning
                        ? resumeServerStudyTimer(supabase)
                        : pauseServerStudyTimer(supabase);
                      void rpcPromise.then((res) => {
                        if (res.ok && res.state) {
                          applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
                        } else if (!res.ok) {
                          void saveActiveTimerToDb(supabase, userId, {
                            sessionId: activeSession.id,
                            sessionType: activeSession.session_type,
                            title: activeSession.title,
                            durationMinutes: activeSession.duration_minutes,
                            totalSeconds: timerTotalDuration,
                            secondsLeft: exactLeft,
                            isRunning: nextRunning,
                            pausedSeconds: p.pausedSeconds,
                            pausedAt: p.pausedAt,
                          });
                        }
                      });
                      if (!nextRunning) {
                        logStudySessionEvent(supabase, {
                          userId,
                          sessionId: activeSession.id,
                          taskTitle: activeSession.title,
                          subjectName: resolveSubjectName(activeSession),
                          eventDate: activeSession.date || currentDate,
                          eventType: 'pause',
                          pauseSource: 'manual',
                          plannedMinutes: activeSession.duration_minutes,
                        }).then((eventId) => {
                          if (eventId) {
                            setPendingManualPauseEventId(eventId);
                            setSelectedPauseReason(null);
                          }
                        });
                      } else {
                        setPendingManualPauseEventId(null);
                        setSelectedPauseReason(null);
                        void logStudySessionEvent(supabase, {
                          userId,
                          sessionId: activeSession.id,
                          taskTitle: activeSession.title,
                          subjectName: resolveSubjectName(activeSession),
                          eventDate: activeSession.date || currentDate,
                          eventType: 'resume',
                        });
                      }
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-bold text-xs flex items-center gap-1.5 transition-all"
                >
                  {timerRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                  <span>{timerRunning ? 'Pause Break' : 'Resume Break'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isCompletingSession}
                  onClick={() => {
                    if (isCompletingSession) return;
                    unlockNoiseAudioContext();
                    pausedByNoiseRef.current = false;
                    setPausedByNoise(false);
                    pausedByCameraRef.current = false;
                    setPausedByCamera(false);
                    setTimerRunning(true);
                    setIsFreezeMinimized(false);
                    lockScreenTimerWidget.update(timerSecondsLeft, true);
                    if (userId && activeSession) {
                      timerMutationSeqRef.current += 1;
                      const p = computePauseForSave(activeSession.id, true);
                      void resumeServerStudyTimer(supabase).then((res) => {
                        if (res.ok && res.state) {
                          applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
                        } else if (!res.ok) {
                          void saveActiveTimerToDb(supabase, userId, {
                            sessionId: activeSession.id,
                            sessionType: activeSession.session_type,
                            title: activeSession.title,
                            durationMinutes: activeSession.duration_minutes,
                            totalSeconds: timerTotalDuration,
                            secondsLeft: timerSecondsLeft,
                            isRunning: true,
                            pausedSeconds: p.pausedSeconds,
                            pausedAt: p.pausedAt,
                          });
                        }
                      });
                      setPendingManualPauseEventId(null);
                      setSelectedPauseReason(null);
                      void logStudySessionEvent(supabase, {
                        userId,
                        sessionId: activeSession.id,
                        taskTitle: activeSession.title,
                        subjectName: resolveSubjectName(activeSession),
                        eventDate: activeSession.date || currentDate,
                        eventType: 'resume',
                      });
                    }
                  }}
                  className={`px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-blue-500/20 transition-all ${
                    isCompletingSession
                      ? 'opacity-50 cursor-not-allowed pointer-events-none'
                      : 'ring-2 ring-blue-400/50 animate-pulse'
                  }`}
                  title="Resume Study Focus Lockdown"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>Resume (Lockdown Focus)</span>
                </button>
              )}

              <button
                type="button"
                disabled={isCompletingSession}
                onClick={() => {
                  if (activeSession && !isCompletingSession) handleFinishTimer(activeSession);
                }}
                className={`px-3.5 py-2.5 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 shadow-md transition-all ${
                  isCompletingSession
                    ? 'opacity-60 cursor-not-allowed pointer-events-none'
                    : ''
                } ${
                  isBreakSession
                    ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-500/20'
                    : 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-500/20'
                }`}
              >
                {isCompletingSession ? (
                  <Loader2 className="w-4 h-4 animate-spin stroke-[2.5]" />
                ) : (
                  <Check className="w-4 h-4 stroke-[2.5]" />
                )}
                <span>
                  {isCompletingSession
                    ? (isBreakSession ? 'Ending Break...' : 'Completing...')
                    : (isBreakSession ? 'End Break' : 'Complete Session')}
                </span>
              </button>
              <button
                type="button"
                disabled={isCompletingSession}
                onClick={() => void handleCancelTimer()}
                className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-rose-300 text-xs font-semibold border border-slate-700 transition-colors"
                title="Stop timer without completing or logging minutes"
              >
                Cancel
              </button>
            </div>
          </div>
        );
      })()}

      {/* ── DAILY TIMELINE LIST ── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-blue-400" />
            <span>Timeline Schedule ({currentDaySessions.length} blocks)</span>
          </h3>
          <span className="text-[11px] text-slate-500">
            {preferences.startTime} to {preferences.endTime}
          </span>
        </div>

        {currentDaySessions.length === 0 ? (
          <div className="p-12 text-center rounded-3xl bg-slate-900/40 border border-slate-800 text-slate-500 space-y-3">
            <div className="flex h-12 w-12 mx-auto items-center justify-center rounded-2xl bg-slate-800/80 text-blue-400">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-200">No Schedule Built for this Day</h4>
              <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1">
                The AI Daily Planner will automatically analyze your pending tasks, deadlines, and working hours to generate a balanced timeline.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleGeneratePlan(false)}
                disabled={isSaving}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:pointer-events-none disabled:cursor-not-allowed text-white text-xs font-bold shadow-lg shadow-blue-500/20 transition-all flex items-center justify-center gap-2"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generating AI Daily Plan...</span>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Generate AI Daily Plan</span>
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleGeneratePlan(true)}
                disabled={isSaving}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition-all flex items-center justify-center gap-1.5"
              >
                <GripVertical className="w-3.5 h-3.5 text-emerald-400" />
                <span>Plan in My Custom Order</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {currentDaySessions.map((session, index) => {
              const isBreak = session.session_type === 'break';
              const isSessionActive = activeTimerSessionId === session.id;
              const folder = session.folder || (session.task?.folder_id ? foldersMap.get(session.task.folder_id) : undefined);
              const folderColorCfg = folder ? FOLDER_COLORS[folder.color] || FOLDER_COLORS.blue : null;

              return (
                <div
                  key={session.id || index}
                  draggable={!session.is_locked}
                  onDragStart={() => handleDragStart(index)}
                  onDragOver={(e) => handleDragOver(e, index)}
                  onDrop={() => handleDrop(index)}
                  onDragEnd={() => {
                    setDraggedIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={`group relative p-3.5 sm:p-4 rounded-2xl border transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                    draggedIndex === index
                      ? 'opacity-40 scale-[0.99] border-dashed border-blue-500'
                      : dragOverIndex === index
                      ? 'border-t-2 border-t-blue-400 bg-blue-950/20'
                      : ''
                  } ${
                    session.is_completed
                      ? 'bg-slate-950/40 border-slate-800/60 opacity-75'
                      : isBreak
                      ? 'bg-slate-900/40 border-slate-800/60 border-dashed'
                      : isSessionActive
                      ? 'bg-blue-950/20 border-blue-500/50 ring-2 ring-blue-500/20 shadow-lg'
                      : 'bg-slate-900/85 border-slate-800 hover:border-slate-700 hover:bg-slate-900 shadow-sm'
                  }`}
                >
                  {/* Left: Reorder Stepper & Drag Handle */}
                  <div className="flex sm:flex-col items-center justify-center gap-0.5 text-slate-500 shrink-0 self-start sm:self-center mr-0.5">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => handleMoveSession(index, index - 1)}
                      className="p-1 rounded hover:bg-slate-800 text-slate-500 hover:text-slate-200 disabled:opacity-20 disabled:hover:bg-transparent transition"
                      title="Move task earlier in the day"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <div
                      className="cursor-grab active:cursor-grabbing p-1 text-slate-500 hover:text-slate-300 transition"
                      title="Drag to rearrange along the day"
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </div>
                    <button
                      type="button"
                      disabled={index === currentDaySessions.length - 1}
                      onClick={() => handleMoveSession(index, index + 1)}
                      className="p-1 rounded hover:bg-slate-800 text-slate-500 hover:text-slate-200 disabled:opacity-20 disabled:hover:bg-transparent transition"
                      title="Move task later in the day"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Content & Checkbox */}
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {/* Checkbox / Break Icon */}
                    {isBreak ? (
                      <div className="mt-0.5 p-2 rounded-xl bg-slate-800 text-slate-400 border border-slate-700/60">
                        <Coffee className="w-4 h-4" />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleComplete(session)}
                        className="mt-1 transition-transform active:scale-90"
                        title={session.is_completed ? 'Mark incomplete' : 'Mark completed'}
                      >
                        {session.is_completed ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-400 fill-emerald-400/20" />
                        ) : (
                          <Circle className="w-5 h-5 text-slate-500 hover:text-blue-400" />
                        )}
                      </button>
                    )}

                    {/* Time Slot Badge & Title */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <button
                          type="button"
                          onClick={() => handleOpenTimeEdit(session)}
                          className="group/time flex items-center gap-1 font-mono text-xs font-bold text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 px-2 py-0.5 rounded-md border border-blue-500/20 transition cursor-pointer"
                          title="Click to adjust time slot or start time"
                        >
                          <Clock className="w-3 h-3 text-blue-400 group-hover/time:rotate-45 transition-transform" />
                          <span>{session.start_time} – {session.end_time}</span>
                        </button>

                        <span className="text-[10px] text-slate-400 font-medium">
                          {session.is_completed && session.actual_duration_minutes > 0
                            ? `${session.actual_duration_minutes}m actual`
                            : `${session.duration_minutes}m`}
                        </span>

                        {folder && folderColorCfg && (
                          <span
                            className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${folderColorCfg.bg} ${folderColorCfg.border} ${folderColorCfg.text}`}
                          >
                            {folder.name}
                          </span>
                        )}

                        {session.difficulty && !isBreak && (
                          <span
                            className={`text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.2 rounded-md ${
                              session.difficulty === 'hard'
                                ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                                : session.difficulty === 'easy'
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                            }`}
                          >
                            {session.difficulty}
                          </span>
                        )}

                        {session.is_locked && (
                          <span className="text-[10px] text-amber-300 flex items-center gap-0.5 bg-amber-500/10 px-1.5 py-0.2 rounded border border-amber-500/20">
                            <Lock className="w-2.5 h-2.5" /> Locked
                          </span>
                        )}
                      </div>

                      <h4
                        className={`text-sm font-semibold truncate ${
                          session.is_completed
                            ? 'line-through text-slate-500'
                            : isBreak
                            ? 'text-slate-400 italic'
                            : 'text-white'
                        }`}
                      >
                        {session.title}
                      </h4>

                      {session.notes && (
                        <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">
                          {session.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right: Actions (Timer, Lock, Move, Remove) */}
                  <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                    {!isBreak && !session.is_completed && (
                      <button
                        type="button"
                        onClick={() => handleStartTimer(session)}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all ${
                          isSessionActive && timerRunning
                            ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                            : isSessionActive
                            ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                            : 'bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30'
                        }`}
                        title="Start Study Timer"
                      >
                        {isSessionActive && timerRunning ? (
                          <>
                            <Pause className="w-3 h-3" />
                            <span>Pause</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3" />
                            <span>Start</span>
                          </>
                        )}
                      </button>
                    )}

                    {isBreak && !session.is_completed && (
                      <button
                        type="button"
                        onClick={() => handleStartTimer(session)}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all ${
                          isSessionActive && timerRunning
                            ? 'bg-amber-600 text-white shadow-md shadow-amber-500/20'
                            : isSessionActive
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30'
                        }`}
                        title="Start Break Timer"
                      >
                        {isSessionActive && timerRunning ? (
                          <>
                            <Pause className="w-3 h-3" />
                            <span>Pause Break</span>
                          </>
                        ) : (
                          <>
                            <Coffee className="w-3 h-3" />
                            <span>Start Break</span>
                          </>
                        )}
                      </button>
                    )}

                    {/* Recall Quiz chip on completed study blocks */}
                    {session.is_completed && !isBreak && (
                      <button
                        type="button"
                        onClick={() => {
                          setRecallFolderId(session.task?.folder_id || null);
                          setRecallTopicTitle(session.title);
                        }}
                        className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold flex items-center gap-1 transition"
                        title="2-Min Active Recall Quiz"
                      >
                        <Brain className="w-3 h-3" />
                        <span className="hidden sm:inline">Recall Quiz</span>
                      </button>
                    )}

                    {/* Lock toggle */}
                    <button
                      type="button"
                      onClick={() => handleToggleLock(session.id)}
                      className={`p-1.5 rounded-lg transition-colors ${
                        session.is_locked
                          ? 'text-amber-400 bg-amber-500/10'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800'
                      }`}
                      title={session.is_locked ? 'Unlock session' : 'Lock session time'}
                    >
                      {session.is_locked ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100" />
                      )}
                    </button>

                    {/* Move to tomorrow */}
                    {!session.is_completed && !isBreak && (
                      <button
                        type="button"
                        onClick={() => handleMoveToTomorrow(session)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-sky-500/10 transition-colors"
                        title="Move session to tomorrow"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {/* Remove from day */}
                    <button
                      type="button"
                      onClick={() => handleRemoveSession(session.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                      title="Remove from today's plan (keeps original task intact)"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── PREFERENCES MODAL ── */}
      {isPreferencesOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain p-5 shadow-lg space-y-4 animate-in fade-in my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-bold text-base text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-blue-400" />
                Working Hours & Study Limits
              </h3>
              <button
                onClick={() => setIsPreferencesOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Day Start Time</label>
                  <input
                    type="time"
                    value={preferences.startTime}
                    onChange={(e) => setPreferences({ ...preferences, startTime: e.target.value })}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Day End Time</label>
                  <input
                    type="time"
                    value={preferences.endTime}
                    onChange={(e) => setPreferences({ ...preferences, endTime: e.target.value })}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Preferred Break Duration: {preferences.preferredBreakDuration} mins
                </label>
                <input
                  type="range"
                  min="5"
                  max="30"
                  step="5"
                  value={preferences.preferredBreakDuration}
                  onChange={(e) =>
                    setPreferences({
                      ...preferences,
                      preferredBreakDuration: Number(e.target.value),
                    })
                  }
                  className="w-full accent-blue-500"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Max Daily Study Limit: {(preferences.maxDailyStudyMinutes / 60).toFixed(1)} hours
                </label>
                <input
                  type="range"
                  min="60"
                  max="600"
                  step="30"
                  value={preferences.maxDailyStudyMinutes}
                  onChange={(e) =>
                    setPreferences({
                      ...preferences,
                      maxDailyStudyMinutes: Number(e.target.value),
                    })
                  }
                  className="w-full accent-blue-500"
                />
              </div>

              {/* Live Continuous Study Noise Guard Setting */}
              <div className="pt-2 border-t border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-slate-200 font-semibold text-xs flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-blue-400" />
                    <span>Live Continuous Noise Guard</span>
                  </label>
                  <input
                    type="checkbox"
                    checked={preferences.noiseGuardEnabled !== false}
                    onChange={(e) =>
                      setPreferences({ ...preferences, noiseGuardEnabled: e.target.checked })
                    }
                    className="accent-blue-600 rounded cursor-pointer w-4 h-4"
                  />
                </div>
                <p className="text-[11px] text-slate-400">
                  Continuously measures room volume with a gradual green-to-red bar. Automatically pauses when noise reaches red and resumes when quiet returns.
                </p>

                {preferences.noiseGuardEnabled !== false && (
                  <div className="pt-1 flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">Sensitivity:</span>
                    {(['relaxed', 'normal', 'strict'] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setPreferences({ ...preferences, noiseSensitivity: lvl })}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-all ${
                          (preferences.noiseSensitivity || 'normal') === lvl
                            ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                            : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setIsPreferencesOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 disabled:opacity-40 disabled:pointer-events-none"
              >
                Close
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={async () => {
                  if (isSaving) return;
                  if (onSavePreferences) await onSavePreferences(preferences);
                  setIsPreferencesOpen(false);
                  await handleGeneratePlan(false);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:pointer-events-none text-white flex items-center gap-1.5"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isSaving ? 'Saving & Planning...' : 'Save & Re-Plan'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ── TIME ADJUSTMENT MODAL ── */}
      {timeEditingSession && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-sm max-h-[90dvh] overflow-y-auto overscroll-contain p-5 shadow-lg space-y-4 animate-in fade-in my-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-bold text-sm text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-400" />
                Adjust Session Time
              </h3>
              <button
                onClick={() => setTimeEditingSession(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <p className="text-slate-300 font-semibold mb-1 truncate">
                  {timeEditingSession.title}
                </p>
                <p className="text-slate-500 text-[11px]">
                  Setting a custom time will lock this session to that exact slot.
                </p>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Start Time</label>
                <input
                  type="time"
                  value={customStartTime}
                  onChange={(e) => setCustomStartTime(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Duration (Minutes)
                </label>
                <input
                  type="number"
                  min="5"
                  max="240"
                  step="5"
                  value={customDuration}
                  onChange={(e) => setCustomDuration(Math.max(5, Number(e.target.value)))}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                disabled={isSavingTimeSlot}
                onClick={() => setTimeEditingSession(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingTimeSlot}
                onClick={handleSaveCustomTime}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:pointer-events-none text-white flex items-center gap-1.5"
              >
                {isSavingTimeSlot && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isSavingTimeSlot ? 'Saving Slot...' : 'Save Time Slot'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── NO SCHEDULE ALERT POPUP MODAL ── */}
      {isNoScheduleAlertOpen && isMounted && createPortal(
        <div
          data-timer-control="true"
          className="fixed inset-0 z-[1000000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto overscroll-contain animate-in fade-in"
        >
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-lg space-y-5 text-center my-auto">
            <div className="mx-auto w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300">
              <Calendar className="w-6 h-6" strokeWidth={1.75} />
            </div>

            <div className="space-y-3">
              <p className="text-xs font-medium text-amber-300">
                AI Daily Planner
              </p>

              {/* Exact user-requested message */}
              <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <p className="text-sm sm:text-base font-semibold text-amber-200 leading-snug">
                  &ldquo;there is no schadual for today go to the (ai daily planner) first.&rdquo;
                </p>
              </div>

              <p className="text-xs text-zinc-400 max-w-sm mx-auto leading-relaxed">
                Build your daily plan with study blocks and break intervals before exporting your schedule PDF.
              </p>
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  setIsNoScheduleAlertOpen(false);
                  handleGeneratePlan(false);
                }}
                className="w-full py-2.5 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 disabled:pointer-events-none text-white font-medium text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors"
              >
                {isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin text-purple-200" />
                ) : (
                  <Sparkles className="w-4 h-4 text-purple-200" />
                )}
                <span>{isSaving ? 'Generating Schedule...' : 'Generate Plan for This Day Now'}</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => setIsNoScheduleAlertOpen(false)}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none text-slate-400 hover:text-slate-200 text-xs font-semibold transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── NO PENDING TASKS ALERT MODAL ── */}
      {isNoTasksAlertOpen && isMounted && createPortal(
        <div
          data-timer-control="true"
          className="fixed inset-0 z-[1000000] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto overscroll-contain animate-in fade-in"
        >
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-lg space-y-5 text-center my-auto">
            <div className="mx-auto w-12 h-12 rounded-xl bg-[var(--accent-soft)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--accent-text)]">
              <Sparkles className="w-6 h-6" strokeWidth={1.75} />
            </div>

            <div className="space-y-2">
              <h3 className="text-lg font-bold text-white tracking-tight">No Active Tasks to Schedule</h3>
              <p className="text-xs text-slate-300 leading-relaxed max-w-xs mx-auto">
                You don&apos;t have any pending tasks right now. Create a new task in <strong className="text-white">Tasks &amp; Folders</strong> to let the AI build your daily schedule!
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsNoTasksAlertOpen(false)}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
            >
              Got it
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* ── NOISY STUDY AREA ALERT POPUP MODAL ── */}
      {isNoisyAlertOpen && isMounted && createPortal(
        <div
          data-timer-control="true"
          className="fixed inset-0 z-[1000000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto overscroll-contain animate-in fade-in"
        >
          <div className="bg-[var(--bg-surface)] border border-amber-500/40 rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-lg space-y-5 text-center my-auto">
            <div className="mx-auto w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <VolumeX className="w-6 h-6" strokeWidth={1.75} />
            </div>

            {/* Header & Exact User Quote */}
            <div className="space-y-3">
              <p className="text-xs font-medium text-amber-300">
                Noisy Area Detected
              </p>

              {/* Exact user-requested message */}
              <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <p className="text-sm sm:text-base font-semibold text-amber-200 leading-snug">
                  “this is not a study mood don&apos;t trick your self go to better place”
                </p>
              </div>

              <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                The 10-minute noise check detected high ambient sound via your microphone.
                Your study timer has been automatically <span className="text-white font-semibold">paused</span> so your focus stats and study streak stay honest.
              </p>
            </div>

            {/* Noise Level Gauge */}
            <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 text-xs space-y-2 text-left">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400 flex items-center gap-1.5 font-medium">
                  <Mic className="w-3.5 h-3.5 text-amber-400" />
                  <span>Detected Ambient Volume</span>
                </span>
                <span className="font-mono font-bold text-amber-400">
                  {detectedNoiseScore}% (Limit: {getThresholdForSensitivity(preferences.noiseSensitivity)}%)
                </span>
              </div>
              <div className="w-full bg-slate-800 h-2.5 rounded-full overflow-hidden p-0.5">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-amber-500 to-rose-500 transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(12, detectedNoiseScore))}%` }}
                />
              </div>
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>Quiet Study Zone</span>
                <span className="text-amber-400 font-semibold">Noisy Environment</span>
              </div>
            </div>

            {/* Actions */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setIsNoisyAlertOpen(false);
                  // Reset countdown so user gets a fresh 10-minute quiet study window
                  lastNoiseCheckedSecondRef.current = activeTimerElapsedSecondsRef.current;
                  setTimerRunning(true);
                  setIsFreezeMinimized(false);
                  lockScreenTimerWidget.update(timerSecondsLeft, true);
                  if (userId && activeTimerSessionId) {
                    const s = currentDaySessions.find((item) => item.id === activeTimerSessionId);
                    if (s) {
                      timerMutationSeqRef.current += 1;
                      const p = computePauseForSave(s.id, true);
                      void resumeServerStudyTimer(supabase).then((res) => {
                        if (res.ok && res.state) {
                          applyAuthoritativeTimer(res.state, { isRpcConfirm: true });
                        } else if (!res.ok) {
                          void saveActiveTimerToDb(supabase, userId, {
                            sessionId: s.id,
                            sessionType: s.session_type,
                            title: s.title,
                            durationMinutes: s.duration_minutes,
                            totalSeconds: timerTotalDuration,
                            secondsLeft: timerSecondsLeft,
                            isRunning: true,
                            pausedSeconds: p.pausedSeconds,
                            pausedAt: p.pausedAt,
                          });
                        }
                      });
                    }
                  }
                }}
                className="w-full py-2.5 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-medium text-xs flex items-center justify-center gap-2 transition-colors"
              >
                <Play className="w-4 h-4 fill-white" />
                <span>I&apos;m in a Quiet Place (Resume Timer)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsNoisyAlertOpen(false);
                  // Remains paused!
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 text-xs font-semibold transition-colors"
              >
                Keep Timer Paused
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── TIMER FINISHED ALARM & TRANSITION MODAL ── */}
      {completedTimerModal && isMounted && createPortal(
        <div
          data-timer-control="true"
          className="fixed inset-0 z-[1000000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto overscroll-contain animate-in fade-in"
        >
          <div
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain p-6 shadow-lg space-y-5 text-center my-auto"
          >
            <div
              className={`mx-auto w-12 h-12 rounded-xl border flex items-center justify-center ${
                completedTimerModal.type === 'study'
                  ? 'bg-[var(--accent-soft)] border-[var(--border-subtle)] text-[var(--accent-text)]'
                  : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
              }`}
            >
              {completedTimerModal.type === 'study' ? (
                <Bell className="w-6 h-6" strokeWidth={1.75} />
              ) : (
                <Coffee className="w-6 h-6" strokeWidth={1.75} />
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[var(--accent-text)]">
                {completedTimerModal.type === 'study'
                  ? 'Study Timer Finished'
                  : 'Break Time Finished'}
              </p>

              <h3 className="text-lg font-semibold tracking-tight text-zinc-100">
                {completedTimerModal.type === 'study'
                  ? 'Session Complete'
                  : 'Time to Refocus'}
              </h3>

              <p className="text-xs text-slate-300 max-w-sm mx-auto leading-relaxed">
                {completedTimerModal.type === 'study'
                  ? `You successfully finished "${completedTimerModal.sessionTitle}". Take a well-deserved break to rest your mind.`
                  : 'Your break has finished. Jump back into your next scheduled study session!'}
              </p>
            </div>

            {/* Sound replay button */}
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() =>
                  completedTimerModal.type === 'study'
                    ? playStudyFinishedAlarm()
                    : playBreakFinishedAlarm()
                }
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition"
                title="Play alarm sound again"
              >
                <Volume2 className="w-3.5 h-3.5 text-blue-400" />
                <span>Replay Alarm Sound</span>
              </button>
            </div>

            {/* Action buttons */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              {completedTimerModal.type === 'study' && (
                <div className="rounded-xl bg-slate-900/80 border border-blue-500/25 p-2.5 space-y-2">
                  <p className="text-[11px] font-semibold text-blue-200">
                    Not finished yet? Add extra time (logged in your report):
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleExtendCompletedSession(5)}
                      className="py-2.5 px-3 rounded-xl bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-200 hover:text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+5 min</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExtendCompletedSession(10)}
                      className="py-2.5 px-3 rounded-xl bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-200 hover:text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+10 min</span>
                    </button>
                  </div>
                </div>
              )}

              {completedTimerModal.type === 'study' &&
                completedTimerModal.nextSession?.session_type === 'break' && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = completedTimerModal.nextSession!;
                      setCompletedTimerModal(null);
                      handleStartTimer(next);
                    }}
                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-600 to-yellow-600 hover:brightness-110 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 active:scale-[0.98] transition-all"
                  >
                    <Coffee className="w-4 h-4" />
                    <span>
                      Start Planned Break ({completedTimerModal.nextSession.duration_minutes}m)
                    </span>
                  </button>
                )}

              {completedTimerModal.type === 'break' && completedTimerModal.nextSession && (
                <button
                  type="button"
                  onClick={() => {
                    const next = completedTimerModal.nextSession!;
                    setCompletedTimerModal(null);
                    handleStartTimer(next);
                  }}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:brightness-110 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-blue-500/20 active:scale-[0.98] transition-all"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>
                    Start Next Study Session: &quot;{completedTimerModal.nextSession.title}&quot;
                  </span>
                </button>
              )}

              {completedTimerModal.type === 'study' && (
                <button
                  type="button"
                  onClick={() => {
                    const topic = completedTimerModal.sessionTitle;
                    const matched = scheduleItems.find((s) => s.title === topic);
                    setCompletedTimerModal(null);
                    setRecallFolderId(matched?.task?.folder_id || null);
                    setRecallTopicTitle(topic);
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition"
                >
                  <Brain className="w-4 h-4" />
                  <span>60-Second Active Recall Quiz</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setCompletedTimerModal(null)}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      <RecallQuizModal
        isOpen={Boolean(recallTopicTitle)}
        taskTitle={recallTopicTitle || ''}
        folderId={recallFolderId}
        onClose={() => {
          setRecallTopicTitle(null);
          setRecallFolderId(null);
        }}
        onCreateFollowUpTask={onCreateQuickTask}
      />

      {desktopAppReady && (
        <DesktopControlModal
          isOpen={desktopControlsOpen}
          onClose={() => setDesktopControlsOpen(false)}
        />
      )}
    </div>
  );
}
