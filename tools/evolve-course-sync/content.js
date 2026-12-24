/**
 * Evolve Course Sync Content Script (v1.1)
 * Multi-layer extractor for Bassthalk, Mr. Mohamed Saeed, and Egyptian/modern LMS sites:
 *  1. __NEXT_DATA__ / Inertia [data-page] / embedded JSON lesson arrays (often holds exact durations!)
 *  2. Visible DOM lesson cards & rows containing timestamps (MM:SS, HH:MM:SS, Arabic/English units)
 *  3. Active lesson <video> / player heading on single-video watch pages
 *  4. Curriculum links / Arabic & English lesson headings even when duration is hidden (est. 30m)
 */

(() => {
  const ARABIC_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };

  /** Converts Eastern Arabic digits to ASCII digits. */
  function toAsciiDigits(text) {
    return String(text || '').replace(/[٠-٩]/g, (c) => ARABIC_DIGITS[c] || c);
  }

  /** Parses duration text or raw numeric seconds/minutes into clamped whole minutes. */
  function parseDurationMinutes(raw, fallback = null) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      // Heuristic: values >= 120 in JSON fields named duration are very commonly seconds
      const mins = raw > 300 ? Math.ceil(raw / 60) : Math.round(raw);
      return Math.min(600, Math.max(5, mins));
    }
    if (!raw || typeof raw !== 'string') return fallback;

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

    let total = 0;
    let matched = false;
    const hr = t.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours|ساعة|ساعات|س)\b/i);
    if (hr) {
      total += Math.round(Number(hr[1]) * 60);
      matched = true;
    }
    const min = t.match(/(\d+)\s*(?:min|mins|minute|minutes|m|دقيقة|دقائق|د)\b/i);
    if (min) {
      total += Number(min[1]);
      matched = true;
    }
    if (matched && total > 0) return Math.min(600, Math.max(5, total));
    return fallback;
  }

  /** Infers friendly platform label from hostname. */
  function detectPlatform() {
    const h = window.location.hostname.toLowerCase();
    if (h.includes('bassthalk')) return 'Bassthalk';
    if (h.includes('mohamed-saeed')) return 'Mr. Mohamed Saeed';
    return h.replace(/^www\./, '');
  }

  /** Resolves visible course title on the current page. */
  function detectCourseName(platform) {
    const h1 = document.querySelector('h1, [class*="course-title"], [class*="courseTitle"], h2');
    const h1Text = h1 ? h1.textContent.trim().replace(/\s+/g, ' ') : '';
    if (h1Text && h1Text.length >= 3 && h1Text.length <= 90) {
      return `${platform} — ${h1Text}`;
    }
    const docTitle = document.title.split('|')[0].split('-')[0].trim();
    return docTitle ? `${platform} — ${docTitle}` : platform;
  }

  /** Layer 1: Walks Next.js __NEXT_DATA__ or Inertia [data-page] JSON for lesson arrays. */
  function extractFromEmbeddedJson() {
    const found = [];
    const seen = new Set();

    const walk = (node, depth = 0) => {
      if (!node || depth > 8 || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item, depth + 1);
        return;
      }

      const rawTitle = node.title || node.name || node.lesson_name || node.lecture_name || node.video_title;
      const rawUrl = node.url || node.video_url || node.slug || node.link;
      const rawDur =
        node.duration_minutes ??
        node.durationMinutes ??
        node.duration ??
        node.length ??
        node.video_duration ??
        node.time;

      if (typeof rawTitle === 'string' && rawTitle.trim().length >= 3 && rawDur !== undefined && rawDur !== null) {
        const title = rawTitle.trim().replace(/\s+/g, ' ').slice(0, 160);
        const mins = parseDurationMinutes(rawDur, null);
        if (mins && !seen.has(title.toLowerCase())) {
          seen.add(title.toLowerCase());
          found.push({
            title,
            durationMinutes: mins,
            url: typeof rawUrl === 'string' && rawUrl.startsWith('http') ? rawUrl : window.location.href,
          });
        }
      }

      for (const val of Object.values(node)) {
        if (val && typeof val === 'object') walk(val, depth + 1);
      }
    };

    try {
      const nextDataEl = document.getElementById('__NEXT_DATA__');
      if (nextDataEl?.textContent) {
        walk(JSON.parse(nextDataEl.textContent));
      }
      const inertiaEl = document.querySelector('[data-page]');
      const dataPageAttr = inertiaEl?.getAttribute('data-page');
      if (dataPageAttr) {
        walk(JSON.parse(dataPageAttr));
      }
    } catch {
      // Ignore malformed embedded page JSON
    }

    return found;
  }

  /** Layer 2–4: Extracts visible curriculum cards, timestamps, active video, or lesson links. */
  function extractLessonsFromDom() {
    const platform = detectPlatform();
    const courseName = detectCourseName(platform);

    // Layer 1: Embedded structured curriculum JSON (Next.js / Inertia / Laravel props)
    const jsonLessons = extractFromEmbeddedJson();
    if (jsonLessons.length > 0) {
      return { platform, courseName, pageUrl: window.location.href, lessons: jsonLessons };
    }

    const seen = new Set();
    const lessonsWithDurations = [];
    const lessonsFallback = [];

    const DURATION_RE = /(?:[0-9٠-٩]{1,2}:[0-9٠-٩]{2}(?::[0-9٠-٩]{2})?|\b[0-9٠-٩]+\s*(?:min|mins|minute|minutes|ساعة|ساعات|دقيقة|دقائق|د)\b)/i;
    const LESSON_CUE_RE = /(?:lesson|lecture|video|episode|part|unit|chapter|session|revision|homework|h\.w|محاضرة|حصة|الحصة|درس|الدرس|فيديو|شرح|مراجعة|واجب|حل|الجزء|الباب|الفصل|الوحدة)/i;
    const IGNORE_RE = /^(?:login|sign in|sign up|register|logout|home|contact|about|privacy|terms|0:00|الرئيسية|تسجيل الدخول|انشاء حساب|تواصل معنا)$/i;

    const candidates = document.querySelectorAll(
      'a, li, button, tr, [role="button"], [class*="lesson"], [class*="lecture"], [class*="video"], [class*="episode"], [class*="curriculum"], [class*="chapter"], [class*="content"], [class*="item"], [class*="card"]'
    );

    for (const el of candidates) {
      const rawText = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!rawText || rawText.length < 4 || rawText.length > 260) continue;

      const linkEl = el.tagName === 'A' ? el : el.querySelector('a[href]');
      const href = linkEl?.getAttribute('href') || '';
      const fullUrl = linkEl?.href || window.location.href;
      const attrDur = el.getAttribute('data-duration') || el.querySelector('[data-duration]')?.getAttribute('data-duration');
      const durMatch = rawText.match(DURATION_RE);
      const mins = durMatch
        ? parseDurationMinutes(durMatch[0], null)
        : attrDur
        ? parseDurationMinutes(attrDur, null)
        : null;

      let cleanedTitle = durMatch ? rawText.replace(durMatch[0], '') : rawText;
      cleanedTitle = cleanedTitle
        .replace(/\s*[•|–—-]\s*$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!cleanedTitle || cleanedTitle.length < 4 || cleanedTitle.length > 160) continue;
      if (IGNORE_RE.test(cleanedTitle)) continue;

      // Skip navigation bar links cleanly
      if (el.closest('nav, header, footer')) continue;

      const key = cleanedTitle.toLowerCase();
      if (seen.has(key)) continue;

      if (mins) {
        seen.add(key);
        lessonsWithDurations.push({ title: cleanedTitle, durationMinutes: mins, url: fullUrl });
        continue;
      }

      // Layer 4: Lesson links/cards without printed durations
      const looksLikeLessonUrl = /\/(lesson|lecture|video|watch|episode|player|session|content|study)\b/i.test(href);
      if (LESSON_CUE_RE.test(cleanedTitle) || looksLikeLessonUrl) {
        // Avoid grabbing huge container parent text that repeats child titles
        if (el.querySelectorAll('a, li').length > 2) continue;
        seen.add(key);
        lessonsFallback.push({ title: cleanedTitle, durationMinutes: 30, url: fullUrl });
      }
    }

    if (lessonsWithDurations.length > 0) {
      return { platform, courseName, pageUrl: window.location.href, lessons: lessonsWithDurations };
    }

    // Layer 3: Active <video> / embedded player on the current lesson watch page
    const video = document.querySelector('video');
    const iframe = document.querySelector('iframe[src*="youtube"], iframe[src*="bunny"], iframe[src*="vimeo"], iframe[src*="vdo"]');
    if (video || iframe) {
      const mins =
        video && Number.isFinite(video.duration) && video.duration > 60
          ? Math.min(600, Math.max(5, Math.ceil(video.duration / 60)))
          : 30;
      const heading = (document.querySelector('h1, h2, [class*="lesson-title"], [class*="title"]')?.textContent || document.title || 'Lesson Video')
        .replace(/\s+/g, ' ')
        .trim();
      return {
        platform,
        courseName,
        pageUrl: window.location.href,
        lessons: [{ title: heading.slice(0, 160), durationMinutes: mins, url: window.location.href }],
      };
    }

    return {
      platform,
      courseName,
      pageUrl: window.location.href,
      lessons: lessonsFallback.slice(0, 60),
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'EVOLVE_SCAN_COURSE') {
      sendResponse(extractLessonsFromDom());
    }
    return true;
  });
})();
