// Shared Markdown & Unicode normalization utilities for Weekly Review UI and PDF export

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'code'; value: string };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'bullet'; text: string }
  | { type: 'ordered'; index: number; text: string }
  | { type: 'hr' }
  | { type: 'paragraph'; text: string };

export const ARABIC_CHAR_REGEX =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/**
 * Checks whether a string contains any Arabic script characters (standard, extended, or presentation forms).
 *
 * @param input - Text string to inspect.
 * @returns True if at least one Arabic character is present, otherwise false.
 */
export function hasArabicText(input: string): boolean {
  return Boolean(input) && ARABIC_CHAR_REGEX.test(input);
}

/**
 * Normalizes smart punctuation and typographic symbols into ASCII-safe equivalents
 * and removes emojis/surrogates that standard Helvetica PDF fonts cannot render,
 * while strictly preserving Arabic, Latin, numbers, and standard punctuation when requested.
 *
 * @param input - Raw text string to sanitize for PDF or UI rendering.
 * @param preserveUnicodeLetters - When true (default), retains Arabic and Latin-extended letters; when false, strips to printable ASCII.
 * @returns Normalized and trimmed string safe for PDF rendering.
 */
export function normalizePdfText(input: string, preserveUnicodeLetters = true): string {
  if (!input) return '';

  let s = input
    // Smart quotes & apostrophes
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
    // Dashes & non-breaking hyphens (U+2011, U+2013, U+2014, etc.)
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, '-')
    // Bullets, middle dots, ellipsis
    .replace(/[\u2022\u2023\u25E6\u2043\u2219]/g, '-')
    .replace(/\u2026/g, '...')
    // Common math/arrows
    .replace(/\u00D7/g, 'x')
    .replace(/\u00F7/g, '/')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2248/g, '~')
    // Non-breaking / narrow spaces -> standard space
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ')
    // Emoji status indicators -> clean readable ASCII badges before stripping remaining pictographs
    .replace(/[\u2705\u2714]\uFE0F?/g, '[OK]')
    .replace(/\u26A0\uFE0F?/g, '[WARN]')
    .replace(/[\u274C\u2716]\uFE0F?/g, '[NO]')
    .replace(/\uD83D\uDD25/g, '[HOT]')
    // Remove invisible variation selectors / zero-width joiners
    .replace(/[\uFE00-\uFE0F\u200D]/g, '');

  // Strip emojis & pictographic symbols
  s = s.replace(
    /([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|\uD83E[\uDC00-\uDFFF]|[\u2100-\u26FF])/g,
    ''
  );

  if (!preserveUnicodeLetters) {
    s = s.replace(/[^\x20-\x7E\n]/g, '');
  } else {
    // Keep ASCII printable chars, newlines, and Arabic + Latin-1/Extended letters
    s = s.replace(
      /[^\x20-\x7E\n\u00C0-\u024F\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g,
      ''
    );
  }

  return s.replace(/[ \t]+/g, ' ').trim();
}

/**
 * Strips inline Markdown formatting (`**bold**`, `*italic*`, `` `code` ``, `[label](url)`, `~~strike~~`)
 * down to plain readable text.
 *
 * @param text - Markdown-formatted inline text.
 * @returns Plain text string with inline Markdown markers removed.
 */
export function stripInlineMarkdown(text: string): string {
  if (!text) return '';
  return text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2')
    .replace(/(^|[^_])_([^_\n]+)_(?!_)/g, '$1$2')
    .replace(/~~([^~]+)~~/g, '$1')
    .trim();
}

/**
 * Tokenizes inline Markdown (`**bold**`, `*italic*`, `` `code` ``) into a sequence
 * of typed segments for rich UI rendering.
 *
 * @param text - Line or span of Markdown text.
 * @returns Ordered array of `InlineToken` objects covering the entire input string.
 */
export function tokenizeInlineMarkdown(text: string): InlineToken[] {
  if (!text) return [];
  const tokens: InlineToken[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push({ type: 'bold', value: raw.slice(2, -2) });
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push({ type: 'code', value: raw.slice(1, -1) });
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push({ type: 'italic', value: raw.slice(1, -1) });
    } else {
      tokens.push({ type: 'text', value: raw });
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return tokens;
}

/**
 * Splits a single Markdown pipe-delimited table row into trimmed cell strings,
 * stripping optional leading and trailing pipe characters.
 *
 * @param rowLine - Raw table row line (e.g. `| Col A | Col B |`).
 * @returns Array of trimmed cell text values.
 */
function splitTableRow(rowLine: string): string[] {
  let trimmed = rowLine.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map(
    /**
     * Trims whitespace around an individual Markdown table cell.
     * @param c - Raw cell substring.
     * @returns Trimmed cell string.
     */
    (c) => c.trim()
  );
}

/**
 * Determines whether a line of text looks like a pipe-delimited Markdown table row.
 *
 * @param line - Raw line from the Markdown document.
 * @returns True if the line starts with `|` and contains multiple pipe-separated cells.
 */
function isMarkdownTableRow(line: string): boolean {
  const t = line.trim();
  return t.startsWith('|') && t.includes('|', 1) && (t.endsWith('|') || t.split('|').length >= 3);
}

/**
 * Determines whether a line is a Markdown table header separator (e.g. `| :--- | :---: | --- |`).
 *
 * @param line - Raw line from the Markdown document.
 * @returns True if the line matches the dashed pipe divider syntax.
 */
function isMarkdownDividerRow(line: string): boolean {
  const t = line.trim();
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*$/.test(t);
}

/**
 * Parses AI Weekly Review Markdown into structured block nodes (headings, tables, bullet lists,
 * ordered lists, horizontal rules, and paragraphs) for both UI rendering and PDF export.
 *
 * @param markdown - Raw Markdown document string.
 * @returns Ordered array of parsed `MarkdownBlock` objects.
 */
export function parseReviewMarkdown(markdown: string): MarkdownBlock[] {
  if (!markdown) return [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule: ---, ***, ___
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Markdown table block
    if (isMarkdownTableRow(trimmed)) {
      const tableLines: string[] = [];
      while (i < lines.length && isMarkdownTableRow(lines[i])) {
        tableLines.push(lines[i].trim());
        i++;
      }

      if (tableLines.length >= 2 && isMarkdownDividerRow(tableLines[1])) {
        const headers = splitTableRow(tableLines[0]);
        const rows = tableLines
          .slice(2)
          .filter(
            /**
             * Excludes stray divider rows inside the table body.
             * @param l - Candidate table row string.
             * @returns True if the line is a data row rather than a divider row.
             */
            (l) => !isMarkdownDividerRow(l)
          )
          .map(splitTableRow);
        blocks.push({ type: 'table', headers, rows });
        continue;
      }

      // Single pipe-line fallback or malformed table without divider
      if (tableLines.length >= 2) {
        const headers = splitTableRow(tableLines[0]);
        const rows = tableLines
          .slice(1)
          .filter(
            /**
             * Excludes divider rows when parsing a headerless/dividerless fallback table.
             * @param l - Candidate table row string.
             * @returns True if the line is not a divider row.
             */
            (l) => !isMarkdownDividerRow(l)
          )
          .map(splitTableRow);
        if (rows.length > 0) {
          blocks.push({ type: 'table', headers, rows });
          continue;
        }
      }

      tableLines.forEach(
        /**
         * Falls back to emitting unparseable pipe lines as plain paragraphs so no text is lost.
         * @param l - Single pipe-delimited line.
         */
        (l) => blocks.push({ type: 'paragraph', text: l })
      );
      continue;
    }

    // Headings (# .. ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1].length) as 1 | 2 | 3 | 4;
      blocks.push({ type: 'heading', level, text: headingMatch[2].trim() });
      i++;
      continue;
    }

    // Unordered list (- , * , • )
    const bulletMatch = trimmed.match(/^(?:[-*]|\u2022)\s+(.+)$/);
    if (bulletMatch) {
      blocks.push({ type: 'bullet', text: bulletMatch[1].trim() });
      i++;
      continue;
    }

    // Ordered list (1. , 2) )
    const orderedMatch = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
    if (orderedMatch) {
      blocks.push({
        type: 'ordered',
        index: Number(orderedMatch[1]),
        text: orderedMatch[2].trim(),
      });
      i++;
      continue;
    }

    blocks.push({ type: 'paragraph', text: trimmed });
    i++;
  }

  return blocks;
}
