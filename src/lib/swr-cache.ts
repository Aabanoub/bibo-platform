'use client';

interface CacheEnvelope<T> {
  value: T;
  timestamp: number;
}

const memoryCache = new Map<string, CacheEnvelope<unknown>>();

/**
 * Reads a cached value by `key` from memory first, then `sessionStorage` if within `maxAgeMs`.
 * Returns `null` when missing or expired so callers fall back to fresh network fetching.
 */
export function getSwrCache<T>(key: string, maxAgeMs = 120_000): T | null {
  const now = Date.now();
  const mem = memoryCache.get(key) as CacheEnvelope<T> | undefined;
  if (mem && now - mem.timestamp <= maxAgeMs) {
    return mem.value;
  }

  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`evolve_swr_${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.timestamp !== 'number') return null;
    if (now - parsed.timestamp > maxAgeMs) {
      sessionStorage.removeItem(`evolve_swr_${key}`);
      return null;
    }
    memoryCache.set(key, parsed);
    return parsed.value;
  } catch {
    return null;
  }
}

/** Stores a timestamped snapshot in both in-memory cache and `sessionStorage` for fast route hydration. */
export function setSwrCache<T>(key: string, value: T): void {
  const entry: CacheEnvelope<T> = { value, timestamp: Date.now() };
  memoryCache.set(key, entry);
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(`evolve_swr_${key}`, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

/** Removes all in-memory and `sessionStorage` cache entries whose keys start with `prefix`. */
export function invalidateSwrCache(prefix: string): void {
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) memoryCache.delete(key);
  }
  if (typeof window === 'undefined') return;
  try {
    const fullPrefix = `evolve_swr_${prefix}`;
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {}
}
