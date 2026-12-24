import crypto from 'crypto';
import { safeSecretEqual } from '@/lib/security-utils';

export interface IncomingCourseLesson {
  title: string;
  durationMinutes: number;
  url?: string | null;
}

export interface WatchedYouTubeFeed {
  id: string;
  url: string;
  feedUrl: string;
  folderName: string;
  addedAt: string;
}

const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

/**
 * Converts Eastern Arabic/Hindu digits (`٠-٩`) inside a string to ASCII `0-9`.
 *
 * @param input - Text that may contain Arabic numerals.
 * @returns String with normalized ASCII digits.
 */
export function normalizeArabicDigits(input: string): string {
  return String(input || '').replace(/[٠-٩]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch);
}

/**
 * Parses video duration text (`"42:15"`, `"1:10:05"`, `"45 min"`, `"٤٥ دقيقة"`, `"1h 20m"`)
 * into whole minutes (minimum `5`, capped cleanly at `600`, defaulting to `30` when unparseable).
 *
 * @param raw - Duration text or numeric minutes value.
 * @param fallbackMinutes - Default minutes when duration cannot be parsed (`30`).
 * @returns Normalized duration in whole minutes.
 */
export function parseDurationToMinutes(raw: unknown, fallbackMinutes = 30): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.min(600, Math.max(5, Math.round(raw)));
  }
  if (typeof raw !== 'string' || !raw.trim()) return fallbackMinutes;

  const text = normalizeArabicDigits(raw).trim().toLowerCase();

  // HH:MM:SS or MM:SS timestamp format (e.g. 1:10:20 or 42:15)
  const colonParts = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (colonParts) {
    if (colonParts[3] !== undefined) {
      const h = Number(colonParts[1]);
      const m = Number(colonParts[2]);
      const s = Number(colonParts[3]);
      const mins = h * 60 + m + (s >= 30 ? 1 : 0);
      return Math.min(600, Math.max(5, mins));
    }
    const m = Number(colonParts[1]);
    const s = Number(colonParts[2]);
    const mins = m + (s >= 30 ? 1 : 0);
    return Math.min(600, Math.max(5, mins));
  }

  // Natural hours + minutes ("1h 20m", "2 hrs", "ساعة و 20 دقيقة")
  let totalMins = 0;
  let matchedUnit = false;
  const hourMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours|ساعة|ساعات)/i);
  if (hourMatch) {
    totalMins += Math.round(Number(hourMatch[1]) * 60);
    matchedUnit = true;
  }
  const minMatch = text.match(/(\d+)\s*(?:m|min|mins|minute|minutes|دقيقة|دقائق|د)/i);
  if (minMatch) {
    totalMins += Number(minMatch[1]);
    matchedUnit = true;
  }
  if (matchedUnit && totalMins > 0) {
    return Math.min(600, Math.max(5, totalMins));
  }

  // Embedded timestamp inside longer label (e.g. "Lesson 3 (42:10)")
  const embeddedClock = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (embeddedClock) {
    return parseDurationToMinutes(embeddedClock[0], fallbackMinutes);
  }

  return fallbackMinutes;
}

/**
 * Normalizes a lesson title for idempotent duplicate checks across repeated
 * Chrome Extension / YouTube sync runs.
 *
 * @param title - Raw lesson title string.
 * @returns Lowercase alphanumeric + Arabic comparison key.
 */
export function normalizeLessonKey(title: string): string {
  return normalizeArabicDigits(title)
    .toLowerCase()
    .replace(/[\s\-_:–—|.,/\\()[\]{}]+/g, ' ')
    .trim();
}

/**
 * Filters `incoming` lessons down to strictly unique items not already present
 * in `existingTitles`, preserving natural input order.
 *
 * @param incoming - Newly scraped or fetched course lessons.
 * @param existingTitles - Existing task titles inside the user's workspace/folder.
 * @returns Array of genuinely new lessons to insert into `/tasks`.
 */
export function deduplicateNewLessons(
  incoming: IncomingCourseLesson[],
  existingTitles: string[]
): IncomingCourseLesson[] {
  const seen = new Set(existingTitles.map((t) => normalizeLessonKey(t)).filter(Boolean));
  const fresh: IncomingCourseLesson[] = [];

  for (const item of incoming) {
    const cleanTitle = String(item.title || '').trim().slice(0, 200);
    const key = normalizeLessonKey(cleanTitle);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    fresh.push({
      title: cleanTitle,
      durationMinutes: parseDurationToMinutes(item.durationMinutes, 30),
      url: item.url ? String(item.url).trim().slice(0, 500) : null,
    });
  }

  return fresh;
}

/**
 * Derives a signed per-user bearer token for the Chrome Extension (`evolve-course-sync`)
 * without storing extra database tables or tokens.
 *
 * @param userId - Authenticated Supabase user UUID.
 * @returns Compact `<userId>.<hmac>` token string.
 */
export function createUserCourseSyncToken(userId: string): string {
  const secret =
    process.env.CRON_SECRET?.trim() ||
    process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    'dev-evolve-sync-secret';
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`course_sync:${userId}`)
    .digest('hex')
    .slice(0, 32);
  return `${userId}.${sig}`;
}

/**
 * Verifies a Chrome Extension Bearer token in constant time and extracts the
 * authenticated `userId` when valid.
 *
 * @param token - Raw bearer token supplied in the `Authorization` header.
 * @returns Verified `userId`, or `null` if invalid or tampered.
 */
export function verifyUserCourseSyncToken(token: string | null | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0) return null;

  const userId = trimmed.slice(0, dotIdx);
  if (!/^[0-9a-f-]{16,64}$/i.test(userId)) return null;

  const expected = createUserCourseSyncToken(userId);
  return safeSecretEqual(expected, trimmed) ? userId : null;
}

/**
 * Resolves a YouTube channel, playlist, handle (`@name`), or XML URL into its
 * official public Atom RSS URL (`https://www.youtube.com/feeds/videos.xml?...`).
 *
 * @param inputUrl - YouTube URL supplied by the user.
 * @returns Direct YouTube XML RSS URL, or `null` if not a recognized YouTube URL.
 */
export function resolveYouTubeRssUrl(inputUrl: string): string | null {
  const raw = (inputUrl || '').trim();
  if (!raw) return null;

  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('youtube.com') && !host.includes('youtu.be')) {
      return null;
    }

    if (parsed.pathname.startsWith('/feeds/videos.xml')) {
      return parsed.toString();
    }

    const playlistId = parsed.searchParams.get('list');
    if (playlistId && /^[A-Za-z0-9_-]{8,64}$/.test(playlistId)) {
      return `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`;
    }

    const channelMatch = parsed.pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]+)/);
    if (channelMatch) {
      return `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelMatch[1])}`;
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Resolves any YouTube `@handle` or channel page URL to its Atom RSS URL by
 * reading the public `channelId` / RSS `<link>` tag on YouTube when needed.
 *
 * @param inputUrl - Any YouTube channel, `@handle`, or playlist URL.
 * @returns Direct XML RSS URL or `null`.
 */
export async function resolveYouTubeRssUrlAsync(inputUrl: string): Promise<string | null> {
  const direct = resolveYouTubeRssUrl(inputUrl);
  if (direct) return direct;

  try {
    const parsed = new URL(inputUrl.trim());
    if (!parsed.hostname.toLowerCase().includes('youtube.com')) return null;

    const res = await fetch(parsed.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; EvolveBot/1.0)' },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const rssMatch = html.match(
      /https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=(UC[A-Za-z0-9_-]+)/
    );
    if (rssMatch) return rssMatch[0];

    const idMatch = html.match(/"channelId":"(UC[A-Za-z0-9_-]+)"/);
    if (idMatch) {
      return `https://www.youtube.com/feeds/videos.xml?channel_id=${idMatch[1]}`;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Parses YouTube Atom RSS XML entries and enriches recent videos with actual
 * duration in minutes by checking public YouTube watch metadata when available.
 *
 * @param feedUrl - Direct `https://www.youtube.com/feeds/videos.xml?...` URL.
 * @param limit - Maximum recent entries to inspect (default `8`).
 * @returns Array of latest {@link IncomingCourseLesson} items.
 */
export async function fetchYouTubeLatestVideos(
  feedUrl: string,
  limit = 8
): Promise<IncomingCourseLesson[]> {
  const res = await fetch(feedUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; EvolveBot/1.0)' },
  });
  if (!res.ok) {
    throw new Error(`YouTube RSS fetch failed (${res.status})`);
  }
  const xml = await res.text();

  const entries: Array<{ title: string; url: string; videoId: string | null }> = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(xml)) !== null && entries.length < limit) {
    const block = match[1];
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
    const linkMatch = block.match(/<link[^>]*href="([^"]+)"/);
    const vidMatch = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/);
    const rawTitle = (titleMatch?.[1] || '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .trim();

    if (rawTitle) {
      entries.push({
        title: rawTitle,
        url: linkMatch?.[1] || (vidMatch?.[1] ? `https://www.youtube.com/watch?v=${vidMatch[1]}` : ''),
        videoId: vidMatch?.[1] || null,
      });
    }
  }

  // Fetch durations in parallel (best-effort from public YouTube watch metadata)
  const enriched = await Promise.all(
    entries.map(async (entry): Promise<IncomingCourseLesson> => {
      let durationMinutes = 30;
      if (entry.url) {
        try {
          const watchRes = await fetch(entry.url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; EvolveBot/1.0)' },
          });
          if (watchRes.ok) {
            const html = await watchRes.text();
            const lenMatch = html.match(/"lengthSeconds":"(\d+)"/);
            if (lenMatch) {
              const secs = Number(lenMatch[1]);
              if (Number.isFinite(secs) && secs > 0) {
                durationMinutes = Math.min(600, Math.max(5, Math.ceil(secs / 60)));
              }
            }
          }
        } catch {
          // Keep 30m default if watch page timeout occurs
        }
      }
      return {
        title: entry.title,
        durationMinutes,
        url: entry.url || null,
      };
    })
  );

  return enriched;
}
