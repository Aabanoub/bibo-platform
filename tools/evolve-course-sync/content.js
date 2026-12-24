/**
 * Evolve Course Sync Content Script
 * Extracts lecture titles, video durations, and URLs cleanly from the visible DOM
 * of logged-in course pages (bassthalk.com, mr-mohamed-saeed.com, and similar LMS sites).
 */

(() => {
  const ARABIC_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };

  /** Replaces Eastern Arabic digits with ASCII digits so time regexes match universally. */
  function toAsciiDigits(text) {
    return String(text || '').replace(/[٠-٩]/g, (c) => ARABIC_DIGITS[c] || c);
  }

  /** Converts a matched duration string (`42:15`, `1:10:00`, `45 دقيقة`, `45 min`) into minutes. */
  function parseDurationMinutes(raw) {
    const t = toAsciiDigits(raw).trim().toLowerCase();
    const clock = t.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/);
    if (clock) {
      if (clock[3] !== undefined) {
        const h = Number(clock[1]);
        const m = Number(clock[2]);
        const s = Number(clock[3]);
        return Math.min(600, Math.max(5, h * 60 + m + (s >= 30 ? 1 : 0)));
      }
      const m = Number(clock[1]);
      const s = Number(clock[2]);
      return Math.min(600, Math.max(5, m + (s >= 30 ? 1 : 0)));
    }
    const minMatch = t.match(/(\d+)\s*(?:min|mins|minute|minutes|m|دقيقة|دقائق)/i);
    if (minMatch) return Math.min(600, Math.max(5, Number(minMatch[1])));
    return null;
  }

  /** Infers a friendly platform name from the active hostname. */
  function detectPlatform() {
    const h = window.location.hostname.toLowerCase();
    if (h.includes('bassthalk')) return 'Bassthalk';
    if (h.includes('mohamed-saeed')) return 'Mr. Mohamed Saeed';
    return h.replace(/^www\./, '');
  }

  /** Resolves the course/subject heading visible on the current page. */
  function detectCourseName(platform) {
    const h1 = document.querySelector('h1, [class*="course-title"], [class*="courseTitle"], h2');
    const h1Text = h1 ? h1.textContent.trim().replace(/\s+/g, ' ') : '';
    if (h1Text && h1Text.length >= 3 && h1Text.length <= 90) {
      return `${platform} — ${h1Text}`;
    }
    const docTitle = document.title.split('|')[0].split('-')[0].trim();
    return docTitle ? `${platform} — ${docTitle}` : platform;
  }

  /** Scans rendered lesson cards, curriculum rows, and links with video durations. */
  function extractLessonsFromDom() {
    const platform = detectPlatform();
    const courseName = detectCourseName(platform);
    const seen = new Set();
    const lessons = [];

    const DURATION_RE = /(?:[0-9٠-٩]{1,2}:[0-9٠-٩]{2}(?::[0-9٠-٩]{2})?|\b[0-9٠-٩]+\s*(?:min|mins|minute|minutes|دقيقة|دقائق)\b)/i;
    const candidates = document.querySelectorAll(
      'a, li, button, [class*="lesson"], [class*="lecture"], [class*="video"], [class*="episode"], [class*="item"], [class*="card"]'
    );

    for (const el of candidates) {
      const rawText = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!rawText || rawText.length < 6 || rawText.length > 260) continue;

      const durMatch = rawText.match(DURATION_RE);
      if (!durMatch) continue;

      const mins = parseDurationMinutes(durMatch[0]);
      if (!mins) continue;

      // Clean title by stripping the matched duration token and currency/junk markers
      const cleanedTitle = rawText
        .replace(durMatch[0], '')
        .replace(/\s*[•|–—-]\s*$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!cleanedTitle || cleanedTitle.length < 3 || cleanedTitle.length > 160) continue;
      if (/^(?:login|sign in|logout|home|register|0:00)$/i.test(cleanedTitle)) continue;

      const key = cleanedTitle.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const linkEl = el.tagName === 'A' ? el : el.querySelector('a[href]');
      const href = linkEl?.href || window.location.href;

      lessons.push({
        title: cleanedTitle,
        durationMinutes: mins,
        url: href,
      });
    }

    // Fallback: if currently watching a <video> player directly, capture it
    if (lessons.length === 0) {
      const video = document.querySelector('video');
      if (video && Number.isFinite(video.duration) && video.duration > 60) {
        const mins = Math.min(600, Math.max(5, Math.ceil(video.duration / 60)));
        const title = (document.querySelector('h1, h2')?.textContent || document.title || 'Lesson Video').trim();
        lessons.push({
          title: title.slice(0, 160),
          durationMinutes: mins,
          url: window.location.href,
        });
      }
    }

    return { platform, courseName, pageUrl: window.location.href, lessons };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'EVOLVE_SCAN_COURSE') {
      sendResponse(extractLessonsFromDom());
    }
    return true;
  });
})();
