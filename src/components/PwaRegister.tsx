'use client';

import { useEffect } from 'react';

/**
 * Headless client component that registers the PWA service worker, requests
 * periodic background sync when supported, and runs a 60-second heartbeat to
 * dispatch due scheduled notifications while the app is open.
 */
export default function PwaRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    /**
     * Registers `/sw.js`, activates any waiting service worker immediately, and
     * registers periodic background sync for notification checks if permitted.
     */
    const registerSW = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then(async (reg) => {
          // If a new worker is waiting, activate it immediately
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }

          // Register Periodic Background Sync if supported (Android Chrome / Edge)
          if ('periodicSync' in reg) {
            try {
              const status = await (navigator as any).permissions.query({
                name: 'periodic-background-sync',
              });
              if (status.state === 'granted') {
                await (reg as any).periodicSync.register('evolve-notifications-check', {
                  minInterval: 60 * 1000,
                });
              }
            } catch {}
          }
        })
        .catch((err) => console.warn('PWA ServiceWorker registration error:', err));
    };

    if (document.readyState === 'complete') {
      registerSW();
      return;
    }

    window.addEventListener('load', registerSW);
    return () => {
      window.removeEventListener('load', registerSW);
    };
  }, []);

  return null;
}
