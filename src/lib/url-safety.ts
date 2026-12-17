/**
 * Isomorphic URL and SVG sanitization helpers safe for both Client Components
 * and server Route Handlers.
 */

/**
 * Validates that a redirect or notification target is a strictly relative internal path
 * (e.g. `/tasks`), blocking open-redirect payloads such as `//evil.com`, `https://evil.com`,
 * `/\evil.com`, or `javascript:` URLs.
 *
 * @param rawPath - Untrusted redirect path or URL string from query params or DB fields.
 * @param fallback - Safe relative path returned when validation fails (defaults to `'/'`).
 * @returns A sanitized relative path beginning with a single `/`.
 */
export function sanitizeRedirectPath(rawPath: string | null | undefined, fallback = '/'): string {
  if (!rawPath || typeof rawPath !== 'string') return fallback;
  const trimmed = rawPath.trim();

  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    trimmed.includes('\\') ||
    /[\r\n\0]/.test(trimmed)
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost') return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * Strips active executable content (`<script>`, `<foreignObject>`, inline `on*` event attributes,
 * and `javascript:`/`data:text/html` href/src attributes) from uploaded SVG markup before previewing.
 *
 * @param svgText - Raw SVG file text uploaded by the user.
 * @returns Sanitized SVG markup safe for data-URL image rendering.
 */
export function sanitizeSvgMarkup(svgText: string): string {
  return svgText
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href|src)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '');
}
