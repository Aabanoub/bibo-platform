'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { createClient } from '@/lib/supabase';
import { Task } from '@/types';
import {
  playStudyFinishedAlarm,
  playBreakFinishedAlarm,
  playTimerPausedAlarm,
} from '@/lib/study-sound';
import { recordPomodoroFocusMinutes } from '@/lib/dopamine-economy';
import {
  isAndroidFocusBlockerAvailable,
  openAndroidFocusBlocker,
  syncAndroidFocusBlock,
} from '@/lib/android-focus-blocker';
import {
  Timer,
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  CheckCircle2,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Sparkles,
  Flame,
  Award,
  Settings2,
  Minus,
  Plus,
  X,
  Check,
  Shield,
  RotateCcw as ResetIcon,
} from 'lucide-react';

// ---------------------------------------------------------------------------
// Types & Default Pomodoro Durations
// ---------------------------------------------------------------------------

type Mode = 'focus' | 'shortBreak' | 'longBreak';

interface Durations {
  focus: number;      // seconds
  shortBreak: number; // seconds
  longBreak: number;  // seconds
}

const DEFAULT_DURATIONS: Durations = {
  focus: 25 * 60,
  shortBreak: 5 * 60,
  longBreak: 15 * 60,
};

// ---------------------------------------------------------------------------
// Web Audio API Synthesizer (Chime & Ambient Noise Generator)
// ---------------------------------------------------------------------------

/**
 * Synthesizes session chimes and continuous procedural ambient noise (pink-noise
 * rain or white noise) using the browser Web Audio API without external audio files.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseNode: AudioNode | null = null;
  private gainNode: GainNode | null = null;

  /**
   * Lazily initializes the `AudioContext` and resumes it if browser autoplay
   * policies left it suspended.
   */
  private initCtx() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  /**
   * Plays a gentle sine-wave harmonic chime (`C5` -> `G5`) with an exponential
   * gain decay envelope.
   */
  playChime() {
    try {
      this.initCtx();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      // Harmonic chord: C5 (523.25) -> G5 (783.99)
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.3);

      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.3, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + 1.2);
    } catch (e) {
      console.warn('Could not play chime:', e);
    }
  }

  /**
   * Generates a 2-second looping audio buffer of Paul Kellet's pink-noise
   * approximation (`'rain'`) or flat `'white'` noise at low ambient gain.
   */
  startAmbient(type: 'rain' | 'white' = 'rain') {
    try {
      this.initCtx();
      if (!this.ctx) return;
      this.stopAmbient();

      const bufferSize = this.ctx.sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);

      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        if (type === 'rain') {
          // Pink noise filter approximation
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04;
          b6 = white * 0.115926;
        } else {
          data[i] = white * 0.03;
        }
      }

      const noiseSource = this.ctx.createBufferSource();
      noiseSource.buffer = buffer;
      noiseSource.loop = true;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.05, this.ctx.currentTime);

      noiseSource.connect(gain);
      gain.connect(this.ctx.destination);

      noiseSource.start();
      this.noiseNode = noiseSource;
      this.gainNode = gain;
    } catch (e) {
      console.warn('Could not start ambient sound:', e);
    }
  }

  /**
   * Stops and disconnects any active ambient noise buffer and gain node.
   */
  stopAmbient() {
    try {
      if (this.noiseNode) {
        (this.noiseNode as any).stop?.();
        this.noiseNode.disconnect();
        this.noiseNode = null;
      }
      if (this.gainNode) {
        this.gainNode.disconnect();
        this.gainNode = null;
      }
    } catch (e) {
      console.warn('Could not stop ambient sound:', e);
    }
  }
}

// ---------------------------------------------------------------------------
// Focus Mode Page
// ---------------------------------------------------------------------------

/**
 * Pomodoro deep-work timer page featuring customizable focus/break durations,
 * procedural rain ambient audio, fullscreen mode, and live-synced active tasks.
 */
export default function FocusPage() {
  const supabase = createClient();
  const soundEngineRef = useRef<SoundEngine | null>(null);

  // Custom durations state
  const [durations, setDurations] = useState<Durations>(DEFAULT_DURATIONS);
  const [mode, setMode] = useState<Mode>('focus');
  const [timeLeft, setTimeLeft] = useState(DEFAULT_DURATIONS.focus);
  const [isRunning, setIsRunning] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [completedSessions, setCompletedSessions] = useState(0);

  // Settings modal state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tempFocusMins, setTempFocusMins] = useState(25);
  const [tempShortBreakMins, setTempShortBreakMins] = useState(5);
  const [tempLongBreakMins, setTempLongBreakMins] = useState(15);

  // Tasks integration
  const [tasks, setTasks] = useState<
    Pick<Task, 'id' | 'title' | 'priority' | 'difficulty' | 'estimated_duration' | 'status'>[]
  >([]);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');

  // Load custom durations from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('bibo_focus_durations');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.focus && parsed.shortBreak && parsed.longBreak) {
          const loaded: Durations = {
            focus: Math.max(60, Number(parsed.focus) || 25 * 60),
            shortBreak: Math.max(60, Number(parsed.shortBreak) || 5 * 60),
            longBreak: Math.max(60, Number(parsed.longBreak) || 15 * 60),
          };
          setDurations(loaded);
          setTimeLeft(loaded.focus);
          setTempFocusMins(Math.round(loaded.focus / 60));
          setTempShortBreakMins(Math.round(loaded.shortBreak / 60));
          setTempLongBreakMins(Math.round(loaded.longBreak / 60));
        }
      }
    } catch (e) {
      console.warn('Could not load custom focus durations:', e);
    }
  }, []);

  useEffect(() => {
    soundEngineRef.current = new SoundEngine();
    return () => {
      soundEngineRef.current?.stopAmbient();
    };
  }, []);

  // -------------------------------------------------------------------------
  // Task Loading & Realtime Synchronization
  // -------------------------------------------------------------------------

  /**
   * Loads all unfinished tasks (`status !== 'done'`) ordered by priority and
   * defaults `selectedTaskId` to the highest-priority task if none is chosen.
   */
  const loadTasks = useCallback(async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const { data } = await supabase
        .from('tasks')
        .select('id, title, priority, difficulty, estimated_duration, status')
        .eq('user_id', user.id)
        .neq('status', 'done')
        .order('priority', { ascending: false });

      if (data) {
        setTasks(data);
        if (data.length > 0) {
          setSelectedTaskId((prev) => prev || data[0].id);
        }
      }
    } finally {
      setTasksLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  // Realtime subscription for live tasks during focus
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;

    /**
     * Subscribes to `postgres_changes` on the user's `tasks` table so tasks
     * added or completed in other tabs stay synchronized in the selector.
     */
    async function setupRealtime() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      channel = supabase
        .channel(`focus-tasks-live-${user.id}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'tasks', filter: `user_id=eq.${user.id}` },
          () => loadTasks()
        )
        .subscribe();
    }

    setupRealtime();

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [supabase, loadTasks]);

  // Tab visibility re-sync
  useEffect(() => {
    /**
     * Reloads active tasks when the user switches back to this browser tab.
     */
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        loadTasks();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [loadTasks]);

  /**
   * Stops the active timer, plays the appropriate completion alarm, increments
   * `completedSessions` after focus blocks, and transitions to the next mode
   * (every 4th focus session schedules a `longBreak`).
   */
  const handleSessionComplete = useCallback(() => {
    setIsRunning(false);

    if (mode === 'focus') {
      playStudyFinishedAlarm();
      recordPomodoroFocusMinutes(Math.max(1, Math.round(durations.focus / 60)));
      setCompletedSessions((prevCount) => {
        const nextCount = prevCount + 1;
        const nextMode = nextCount % 4 === 0 ? 'longBreak' : 'shortBreak';
        setMode(nextMode);
        setTimeLeft(durations[nextMode]);
        return nextCount;
      });
    } else {
      playBreakFinishedAlarm();
      setMode('focus');
      setTimeLeft(durations.focus);
    }
  }, [mode, durations]);

  // Play Pause Alarm whenever the Pomodoro Focus timer is paused mid-session
  const prevPomodoroRunningRef = useRef(false);
  useEffect(() => {
    const wasRunning = prevPomodoroRunningRef.current;
    prevPomodoroRunningRef.current = isRunning;
    if (wasRunning && !isRunning && timeLeft > 0) {
      playTimerPausedAlarm();
    }
  }, [isRunning, timeLeft]);

  // Handle Timer ticking
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;

    if (isRunning && timeLeft > 0) {
      interval = setInterval(() => {
        setTimeLeft((prev) => prev - 1);
      }, 1000);
    } else if (isRunning && timeLeft === 0) {
      // Completed session!
      handleSessionComplete();
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isRunning, timeLeft, handleSessionComplete]);

  // Handle ambient sound toggle
  // Sync active Focus timer state with the native Android Focus App Blocker (no-op in browsers)
  const [androidBlockerReady, setAndroidBlockerReady] = useState(false);
  useEffect(() => {
    setAndroidBlockerReady(isAndroidFocusBlockerAvailable());
  }, []);
  const focusTaskTitle = tasks.find((t) => t.id === selectedTaskId)?.title || 'Deep Focus';
  useEffect(() => {
    const active = isRunning && mode === 'focus' && timeLeft > 0;
    syncAndroidFocusBlock(active, active ? timeLeft : 0, focusTaskTitle);
    // Intentionally exclude `timeLeft` so the Android service isn't restarted every second.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning, mode, focusTaskTitle]);

  useEffect(() => {
    return () => {
      syncAndroidFocusBlock(false, 0);
    };
  }, []);
  useEffect(() => {
    if (soundEnabled && isRunning && mode === 'focus') {
      soundEngineRef.current?.startAmbient('rain');
    } else {
      soundEngineRef.current?.stopAmbient();
    }
  }, [soundEnabled, isRunning, mode]);

  // -------------------------------------------------------------------------
  // Timer Controls, Duration Settings & Task Completion
  // -------------------------------------------------------------------------

  /**
   * Pauses the timer and switches directly to the chosen Pomodoro `Mode`,
   * resetting `timeLeft` to that mode's configured duration.
   */
  const switchMode = (newMode: Mode) => {
    setMode(newMode);
    setIsRunning(false);
    setTimeLeft(durations[newMode]);
  };

  /**
   * Toggles the countdown timer between running and paused states.
   */
  const toggleTimer = () => {
    setIsRunning((prev) => !prev);
  };

  /**
   * Pauses the countdown and resets `timeLeft` to the active mode's duration.
   */
  const resetTimer = () => {
    setIsRunning(false);
    setTimeLeft(durations[mode]);
  };

  /**
   * Skips the current Pomodoro phase cleanly WITHOUT completing it: never plays
   * a finished-session alarm, never increments `completedSessions` streak, and
   * never logs uncompleted focus minutes to Dopamine XP.
   */
  const skipTimer = () => {
    setIsRunning(false);
    const nextMode: Mode = mode === 'focus' ? 'shortBreak' : 'focus';
    setMode(nextMode);
    setTimeLeft(durations[nextMode]);
  };

  /**
   * Syncs temporary modal inputs with current durations (in minutes) and opens
   * the duration customization modal.
   */
  const openSettings = () => {
    setTempFocusMins(Math.round(durations.focus / 60));
    setTempShortBreakMins(Math.round(durations.shortBreak / 60));
    setTempLongBreakMins(Math.round(durations.longBreak / 60));
    setSettingsOpen(true);
  };

  /**
   * Clamps custom minute inputs, saves the updated `Durations` to state and
   * `localStorage`, updates `timeLeft` if paused, and closes the modal.
   */
  const saveSettings = () => {
    const focusSec = Math.max(1, Math.min(180, Number(tempFocusMins) || 25)) * 60;
    const shortSec = Math.max(1, Math.min(60, Number(tempShortBreakMins) || 5)) * 60;
    const longSec = Math.max(1, Math.min(90, Number(tempLongBreakMins) || 15)) * 60;

    const newDurations: Durations = {
      focus: focusSec,
      shortBreak: shortSec,
      longBreak: longSec,
    };

    setDurations(newDurations);
    try {
      localStorage.setItem('bibo_focus_durations', JSON.stringify(newDurations));
    } catch {}

    if (!isRunning) {
      setTimeLeft(newDurations[mode]);
    }
    setSettingsOpen(false);
  };

  const applyQuickPreset = (focusMins: number, shortMins: number, longMins: number) => {
    const newDurations: Durations = {
      focus: focusMins * 60,
      shortBreak: shortMins * 60,
      longBreak: longMins * 60,
    };
    setDurations(newDurations);
    setTempFocusMins(focusMins);
    setTempShortBreakMins(shortMins);
    setTempLongBreakMins(longMins);
    try {
      localStorage.setItem('bibo_focus_durations', JSON.stringify(newDurations));
    } catch {}
    setIsRunning(false);
    setTimeLeft(newDurations[mode]);
  };

  /**
   * Resets the settings modal inputs back to standard 25/5/15 Pomodoro lengths.
   */
  const resetToDefaultDurations = () => {
    setTempFocusMins(25);
    setTempShortBreakMins(5);
    setTempLongBreakMins(15);
  };

  /**
   * Marks the currently selected task as `'done'` in Supabase and removes it
   * from the local active task dropdown.
   */
  const markTaskDone = async () => {
    if (!selectedTaskId) return;

    await supabase
      .from('tasks')
      .update({ status: 'done', updated_at: new Date().toISOString() })
      .eq('id', selectedTaskId);

    setTasks((prev) => prev.filter((t) => t.id !== selectedTaskId));
    setSelectedTaskId(tasks.find((t) => t.id !== selectedTaskId)?.id || '');
  };

  /**
   * Toggles document-level browser fullscreen mode and updates `isFullscreen`.
   */
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  // Format MM:SS
  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const timeFormatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  // Progress percentage
  const totalDuration = durations[mode];
  const progressPercent = ((totalDuration - timeLeft) / totalDuration) * 100;

  const currentTask = tasks.find((t) => t.id === selectedTaskId);

  return (
    <div
      className={`w-full max-w-6xl mx-auto pb-4 flex flex-col text-zinc-100 transition-colors ${
        mode === 'focus'
          ? 'selection:bg-blue-600'
          : 'selection:bg-emerald-600'
      }`}
    >
      {/* Top Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-4 mb-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-rose-500 text-white shadow-lg shadow-amber-500/20">
            <Flame size={20} />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight">Focus Mode</h1>
            <p className="text-xs text-zinc-400">Deep Work Pomodoro &amp; Ambient Sound</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {androidBlockerReady && (
            <button
              type="button"
              onClick={() => openAndroidFocusBlocker()}
              className="flex items-center gap-1.5 rounded-xl border border-blue-500/40 bg-blue-500/15 px-3 py-2 text-xs font-medium text-blue-300 hover:bg-blue-500/25 transition active:scale-95"
              title="Choose which apps stay open (all others locked) during Focus Mode"
            >
              <Shield size={15} />
              <span>Allowed Apps</span>
            </button>
          )}

          {/* Custom Durations Button */}
          <button
            type="button"
            onClick={openSettings}
            className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition active:scale-95"
            title="Adjust focus and break durations"
          >
            <Settings2 size={15} className="text-amber-400" />
            <span>Customize</span>
          </button>

          {/* Ambient Sound Toggle */}
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
              soundEnabled
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
            }`}
            title="Toggle calming rain sound during focus"
          >
            {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
            <span className="hidden sm:inline">Rain Sound</span>
          </button>

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Toggle Fullscreen"
            className="rounded-xl border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white transition"
            title="Toggle Fullscreen"
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </header>

      {/* Responsive 12-Col Bento Focus Studio */}
      <main className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left/Primary Stage: Hero Timer */}
        <section className="lg:col-span-7 relative overflow-hidden rounded-3xl border border-zinc-800/90 bg-zinc-900/70 p-5 sm:p-8 flex flex-col items-center justify-between text-center gap-6 shadow-xl">
          <div
            className={`pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-56 w-80 rounded-full blur-3xl opacity-20 ${
              mode === 'focus' ? 'bg-blue-600' : 'bg-emerald-500'
            }`}
          />

          {/* Mode Switcher Tabs */}
          <div className="relative z-10 w-full max-w-md flex rounded-2xl border border-zinc-800 bg-zinc-950/80 p-1 backdrop-blur-sm">
            {(
              [
                { id: 'focus', label: `Focus (${Math.round(durations.focus / 60)}m)` },
                { id: 'shortBreak', label: `Short (${Math.round(durations.shortBreak / 60)}m)` },
                { id: 'longBreak', label: `Long (${Math.round(durations.longBreak / 60)}m)` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchMode(tab.id)}
                className={`flex-1 rounded-xl py-2 px-2 text-xs font-semibold transition ${
                  mode === tab.id
                    ? tab.id === 'focus'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'bg-emerald-600 text-white shadow-md'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Adaptive Circular Countdown Ring */}
          <div className="relative z-10 mx-auto flex h-60 w-60 sm:h-72 sm:w-72 items-center justify-center">
            <svg className="h-full w-full -rotate-90 transform" viewBox="0 0 100 100">
              <circle
                cx="50"
                cy="50"
                r="42"
                className="stroke-zinc-800"
                strokeWidth="5"
                fill="none"
              />
              <circle
                cx="50"
                cy="50"
                r="42"
                className={`transition-all duration-1000 ease-linear ${
                  mode === 'focus' ? 'stroke-blue-500' : 'stroke-emerald-500'
                }`}
                strokeWidth="5"
                strokeDasharray="264"
                strokeDashoffset={264 - (264 * progressPercent) / 100}
                strokeLinecap="round"
                fill="none"
              />
            </svg>

            <div className="absolute flex flex-col items-center justify-center">
              <span className="font-mono text-4xl sm:text-5xl font-bold tracking-tight text-white tabular-nums">
                {timeFormatted}
              </span>
              <span className="mt-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
                {isRunning ? (mode === 'focus' ? 'In Deep Work' : 'Relaxing') : 'Paused'}
              </span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="relative z-10 flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={resetTimer}
              aria-label="Reset timer"
              className="flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-400 hover:bg-zinc-800 hover:text-white transition active:scale-95"
              title="Reset Timer"
            >
              <ResetIcon size={18} />
            </button>

            <button
              type="button"
              onClick={toggleTimer}
              className={`flex h-14 sm:h-16 w-32 items-center justify-center gap-2 rounded-2xl text-base font-bold shadow-xl transition active:scale-95 ${
                isRunning
                  ? 'bg-zinc-800 text-white hover:bg-zinc-700'
                  : mode === 'focus'
                  ? 'bg-blue-600 text-white hover:bg-blue-500 shadow-blue-500/20'
                  : 'bg-emerald-600 text-white hover:bg-emerald-500 shadow-emerald-500/20'
              }`}
            >
              {isRunning ? (
                <>
                  <Pause size={20} />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play size={20} className="fill-current" />
                  <span>Start</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={skipTimer}
              aria-label="Skip session"
              className="flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-400 hover:bg-zinc-800 hover:text-white transition active:scale-95"
              title="Skip Session"
            >
              <SkipForward size={18} />
            </button>
          </div>
        </section>

        {/* Right Companion Bento Column */}
        <aside className="lg:col-span-5 flex flex-col gap-4 justify-between">
          {/* Linked Task Card */}
          <div className="rounded-3xl border border-zinc-800/90 bg-zinc-900/70 p-5 text-left space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                <Timer size={14} className="text-blue-400" />
                Active Focus Goal
              </span>
              {currentTask && (
                <button
                  type="button"
                  onClick={markTaskDone}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition"
                >
                  <CheckCircle2 size={13} />
                  <span>Mark Done</span>
                </button>
              )}
            </div>

            {tasksLoading ? (
              <div className="space-y-2 py-1 animate-pulse">
                <div className="h-9 rounded-xl bg-zinc-800/80" />
                <div className="h-9 rounded-2xl bg-zinc-800/40" />
              </div>
            ) : tasks.length > 0 ? (
              <>
                <select
                  aria-label="Linked focus task"
                  value={selectedTaskId}
                  onChange={(e) => setSelectedTaskId(e.target.value)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-xs text-zinc-100 outline-none focus:border-blue-500"
                >
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      [{t.priority.toUpperCase()}] {t.title}
                    </option>
                  ))}
                </select>
                {currentTask && (
                  <div className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-200 truncate">
                      {currentTask.title}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-300 border border-blue-500/30 font-semibold shrink-0 uppercase">
                      {currentTask.priority}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-zinc-500 py-2">
                No active tasks pending. Pick any duration and start a deep focus sprint!
              </p>
            )}
          </div>

          {/* Quick Timer Presets */}
          <div className="rounded-3xl border border-zinc-800/90 bg-zinc-900/70 p-5 space-y-3 text-left">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles size={14} className="text-amber-400" />
                One-Tap Sprint Presets
              </span>
              <span className="text-[11px] text-zinc-500 font-mono">Focus / Short / Long</span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Sprint', focus: 15, short: 3, long: 10 },
                { label: 'Classic', focus: 25, short: 5, long: 15 },
                { label: 'Deep 50', focus: 50, short: 10, long: 20 },
              ].map((preset) => {
                const isSelected = Math.round(durations.focus / 60) === preset.focus;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyQuickPreset(preset.focus, preset.short, preset.long)}
                    className={`p-2.5 rounded-xl border text-center transition ${
                      isSelected
                        ? 'bg-blue-600/20 border-blue-500/50 text-white'
                        : 'bg-zinc-950/60 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
                    }`}
                  >
                    <p className="text-xs font-bold">{preset.label}</p>
                    <p className="text-[11px] text-zinc-400 font-mono mt-0.5">
                      {preset.focus}/{preset.short}/{preset.long}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Session Momentum Card */}
          <div className="rounded-3xl border border-zinc-800/90 bg-gradient-to-br from-zinc-900/90 to-amber-950/20 p-5 text-left space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-300 flex items-center gap-2">
                <Award size={16} className="text-amber-400" />
                Today&apos;s Focus Momentum
              </span>
              <span className="text-xs font-bold text-amber-300 tabular-nums">
                {completedSessions} {completedSessions === 1 ? 'session' : 'sessions'}
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              <strong className="text-white">
                {completedSessions * Math.round(durations.focus / 60)} mins
              </strong>{' '}
              logged in this session streak
            </p>
            <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-rose-400 transition-all duration-500"
                style={{ width: `${Math.min(100, completedSessions * 25)}%` }}
              />
            </div>
          </div>
        </aside>
      </main>

      {/* Customize Timer Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm overflow-y-auto overscroll-contain animate-fade-in">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-lg space-y-5 text-left animate-scale-in my-auto">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/20 text-amber-400">
                  <Settings2 size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Timer Durations</h3>
                  <p className="text-xs text-zinc-400">Adjust focus and break lengths in minutes</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* 1. Focus Time */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-200">Deep Focus Duration:</span>
                <span className="font-bold text-blue-400 text-sm">{tempFocusMins} min</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTempFocusMins((v) => Math.max(1, v - 5))}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 transition active:scale-95"
                >
                  <Minus size={14} />
                </button>
                <input
                  type="number"
                  min="1"
                  max="180"
                  value={tempFocusMins}
                  onChange={(e) => setTempFocusMins(Math.max(1, Math.min(180, parseInt(e.target.value) || 1)))}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-center text-sm font-bold text-white outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setTempFocusMins((v) => Math.min(180, v + 5))}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 transition active:scale-95"
                >
                  <Plus size={14} />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[15, 20, 25, 45, 50, 60, 90].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTempFocusMins(m)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                      tempFocusMins === m
                        ? 'bg-blue-600 text-white font-bold'
                        : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Short Break */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-200">Short Break Duration:</span>
                <span className="font-bold text-emerald-400 text-sm">{tempShortBreakMins} min</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTempShortBreakMins((v) => Math.max(1, v - 1))}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 transition active:scale-95"
                >
                  <Minus size={14} />
                </button>
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={tempShortBreakMins}
                  onChange={(e) => setTempShortBreakMins(Math.max(1, Math.min(60, parseInt(e.target.value) || 1)))}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-center text-sm font-bold text-white outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setTempShortBreakMins((v) => Math.min(60, v + 1))}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 transition active:scale-95"
                >
                  <Plus size={14} />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[3, 5, 7, 10, 15].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTempShortBreakMins(m)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                      tempShortBreakMins === m
                        ? 'bg-emerald-600 text-white font-bold'
                        : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Long Break */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-200">Long Break Duration (every 4 sessions):</span>
                <span className="font-bold text-teal-400 text-sm">{tempLongBreakMins} min</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTempLongBreakMins((v) => Math.max(1, v - 5))}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 transition active:scale-95"
                >
                  <Minus size={14} />
                </button>
                <input
                  type="number"
                  min="1"
                  max="90"
                  value={tempLongBreakMins}
                  onChange={(e) => setTempLongBreakMins(Math.max(1, Math.min(90, parseInt(e.target.value) || 1)))}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-center text-sm font-bold text-white outline-none focus:border-teal-500"
                />
                <button
                  type="button"
                  onClick={() => setTempLongBreakMins((v) => Math.min(90, v + 5))}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 transition active:scale-95"
                >
                  <Plus size={14} />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[10, 15, 20, 25, 30].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTempLongBreakMins(m)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                      tempLongBreakMins === m
                        ? 'bg-teal-600 text-white font-bold'
                        : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-between pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={resetToDefaultDurations}
                className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition"
              >
                <ResetIcon size={13} />
                <span>Defaults (25/5/15)</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-700 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveSettings}
                  className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-blue-500/20 hover:bg-blue-500 transition active:scale-95"
                >
                  <Check size={14} />
                  <span>Save & Apply</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
