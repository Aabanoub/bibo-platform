/**
 * Optional bridge helpers for the Evolve Android APK Focus App Blocker.
 * Safely no-ops in regular desktop/mobile browsers.
 */

interface EvolveFocusBridge {
  openFocusBlocker?: () => void;
  startFocusBlock?: (durationSeconds: number, label?: string) => void;
  stopFocusBlock?: () => void;
  isFocusBlockerReady?: () => boolean;
}

function getBridge(): EvolveFocusBridge | null {
  if (typeof window === 'undefined') return null;
  return ((window as unknown as { EvolveAndroid?: EvolveFocusBridge }).EvolveAndroid) || null;
}

export function isAndroidFocusBlockerAvailable(): boolean {
  const b = getBridge();
  return Boolean(b && typeof b.openFocusBlocker === 'function');
}

export function openAndroidFocusBlocker(): void {
  getBridge()?.openFocusBlocker?.();
}

export function syncAndroidFocusBlock(
  active: boolean,
  durationSeconds: number,
  label?: string
): void {
  const b = getBridge();
  if (!b) return;
  if (active && durationSeconds > 0) {
    b.startFocusBlock?.(Math.round(durationSeconds), label || 'Deep Focus');
  } else {
    b.stopFocusBlock?.();
  }
}
