/**
 * Client-side device detection helpers for restricting PC-only tools
 * (such as the local PyAutoGUI Auto Sender) from mobile phones/tablets.
 */

/**
 * Returns `true` when the browser appears to be a mobile phone or tablet
 * (via User-Agent / UA-CH hints or iPadOS touch Macintosh detection).
 */
export function isMobileUserAgent(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }

  const ua = navigator.userAgent || '';
  const uaDataMobile = (navigator as Navigator & { userAgentData?: { mobile?: boolean } })
    .userAgentData?.mobile;

  return (
    uaDataMobile === true ||
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua))
  );
}

/**
 * Returns `true` only when running on a non-mobile User-Agent with a desktop
 * viewport width (`>= 1024px`, matching the app's `lg` breakpoint).
 */
export function isDesktopEnvironment(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return !isMobileUserAgent() && window.innerWidth >= 1024;
}
