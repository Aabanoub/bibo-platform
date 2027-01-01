import { describe, expect, it, vi } from 'vitest';
import {
  isDesktopApp,
  syncDesktopFocusBlock,
  updateDesktopMiniTimer,
  listenDesktopTimerAction,
  getDesktopStatus,
} from '@/lib/desktop-bridge';

describe('desktop-bridge', () => {
  it('safely no-ops in regular browser environments without __TAURI__', async () => {
    expect(isDesktopApp()).toBe(false);
    expect(() => syncDesktopFocusBlock(true, 1500, 'Math')).not.toThrow();
    expect(() =>
      updateDesktopMiniTimer({
        active: true,
        title: 'Math',
        secondsLeft: 1200,
        totalSeconds: 1500,
        isRunning: true,
        pausedSeconds: 0,
      })
    ).not.toThrow();
    expect(await getDesktopStatus()).toBeNull();
    const unlisten = listenDesktopTimerAction(() => {});
    expect(() => unlisten()).not.toThrow();
  });

  it('invokes Tauri core commands when __TAURI__ is injected', async () => {
    const invoke = vi.fn().mockResolvedValue({ ok: true });
    (globalThis as unknown as { window?: unknown }).window = {
      __TAURI__: {
        core: { invoke },
        event: { listen: vi.fn().mockResolvedValue(() => {}) },
      },
    };

    try {
      expect(isDesktopApp()).toBe(true);
      syncDesktopFocusBlock(true, 900, 'Physics');
      expect(invoke).toHaveBeenCalledWith('start_focus_block', {
        durationSeconds: 900,
        label: 'Physics',
      });

      syncDesktopFocusBlock(false, 0);
      expect(invoke).toHaveBeenCalledWith('stop_focus_block');
    } finally {
      delete (globalThis as unknown as { window?: unknown }).window;
    }
  });
});
