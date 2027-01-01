/**
 * Optional bridge helpers for the Evolve Windows Desktop App (Tauri v2).
 * Safely no-ops in regular desktop/mobile browsers and inside the Android APK.
 */

export interface DesktopConfig {
  blockedApps: string[];
  allowedApps: string[];
  blockWebsitesDuringFocus: boolean;
  blockedWebsites: string[];
  resetShieldEnabled: boolean;
  closeToTray: boolean;
  showMiniOnFocus: boolean;
  notificationsEnabled: boolean;
}

export interface DesktopFocusStatus {
  active: boolean;
  label: string;
  endsAtUnix: number | null;
  blockedCount: number;
  lastBlockedApp: string | null;
  hostsStatus: string;
}

export interface DesktopStatusResponse {
  version: string;
  focus: DesktopFocusStatus;
  config: DesktopConfig;
  autostartEnabled: boolean;
  miniVisible: boolean;
  isWindows: boolean;
  configPath: string;
}

export interface MiniTimerPayload {
  active: boolean;
  title: string;
  secondsLeft: number;
  totalSeconds: number;
  isRunning: boolean;
  pausedSeconds: number;
}

interface TauriGlobal {
  core?: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event?: {
    listen: <T = unknown>(
      event: string,
      handler: (event: { payload: T }) => void
    ) => Promise<() => void>;
  };
}

function getTauri(): TauriGlobal | null {
  if (typeof window === 'undefined') return null;
  const g = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
  return g && typeof g.core?.invoke === 'function' ? g : null;
}

export function isDesktopApp(): boolean {
  return getTauri() !== null;
}

export async function getDesktopStatus(): Promise<DesktopStatusResponse | null> {
  const t = getTauri();
  if (!t?.core) return null;
  try {
    return await t.core.invoke<DesktopStatusResponse>('get_desktop_status');
  } catch {
    return null;
  }
}

export async function saveDesktopConfig(
  config: DesktopConfig
): Promise<DesktopStatusResponse | null> {
  const t = getTauri();
  if (!t?.core) return null;
  return await t.core.invoke<DesktopStatusResponse>('save_desktop_config', { config });
}

export function syncDesktopFocusBlock(
  active: boolean,
  durationSeconds: number,
  label?: string
): void {
  const t = getTauri();
  if (!t?.core) return;
  if (active && durationSeconds > 0) {
    void t.core
      .invoke('start_focus_block', {
        durationSeconds: Math.round(durationSeconds),
        label: label || 'Study Lockdown',
      })
      .catch(() => {});
  } else {
    void t.core.invoke('stop_focus_block').catch(() => {});
  }
}

export function updateDesktopMiniTimer(payload: MiniTimerPayload): void {
  const t = getTauri();
  if (!t?.core) return;
  void t.core.invoke('update_mini_timer', { payload }).catch(() => {});
}

export async function setDesktopMiniTimerVisible(visible: boolean): Promise<boolean> {
  const t = getTauri();
  if (!t?.core) return false;
  try {
    return await t.core.invoke<boolean>('set_mini_timer_visible', { visible });
  } catch {
    return false;
  }
}

export async function setDesktopAutostart(enabled: boolean): Promise<boolean> {
  const t = getTauri();
  if (!t?.core) return false;
  return await t.core.invoke<boolean>('set_autostart', { enabled });
}

export async function listDesktopRunningApps(): Promise<string[]> {
  const t = getTauri();
  if (!t?.core) return [];
  try {
    return await t.core.invoke<string[]>('list_running_apps');
  } catch {
    return [];
  }
}

export function listenDesktopTimerAction(
  handler: (action: 'pause' | 'resume') => void
): () => void {
  const t = getTauri();
  if (!t?.event?.listen) return () => {};
  let unlisten: (() => void) | null = null;
  let cancelled = false;
  void t.event
    .listen<string>('evolve://timer-action', (event) => {
      if (event.payload === 'pause' || event.payload === 'resume') {
        handler(event.payload);
      }
    })
    .then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    })
    .catch(() => {});
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

export function notifyDesktop(title: string, body: string): void {
  const t = getTauri();
  if (!t?.core) return;
  void t.core.invoke('notify_desktop', { title, body }).catch(() => {});
}
