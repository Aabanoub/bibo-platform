'use client';

import { useEffect } from 'react';

/**
 * Headless client component that registers the PWA service worker (`/sw.js`)
 * and activates waiting updates cleanly.
 */
export default function PwaRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    const registerSW = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((reg) => {
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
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
