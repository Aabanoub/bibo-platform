import { getLocalDayOffsetStr, toLocalDateStr } from '@/lib/date-utils';
import { parseTelegramCommand, inferTelegramCategory } from '@/lib/telegram-chief';
import type { TaskPriority } from '@/types';

export type BrainDumpTarget = 'task' | 'finance' | 'note';

export interface BrainDumpTaskItem {
  target: 'task';
  title: string;
  priority: TaskPriority;
  dueDate: string | null;
  folderId: string | null;
  folderName: string | null;
}

export interface BrainDumpFinanceItem {
  target: 'finance';
  txType: 'expense' | 'income';
  amount: number;
  category: string;
  description: string;
  date: string;
}

export interface BrainDumpNoteItem {
  target: 'note';
  title: string;
  content: string;
}

export type BrainDumpRouteItem =
  | BrainDumpTaskItem
  | BrainDumpFinanceItem
  | BrainDumpNoteItem;

export interface BrainDumpParseResult {
  items: BrainDumpRouteItem[];
  unmatchedClauses: string[];
}

/**
 * Splits a multi-clause spoken or typed brain-dump paragraph into candidate
 * action clauses using punctuation and conjunction boundaries.
 *
 * @param text - Raw natural-language brain dump string.
 * @returns Trimmed non-empty clause strings.
 */
export function splitBrainDumpClauses(text: string): string[] {
  return text
    .replace(/\r?\n+/g, ' ; ')
    .replace(/\.\s+/g, ' ; ')
    .replace(/,\s*(?:and\s+)?(?=(?:spent|spend|paid|pay|log|earned|earn|income|received|remind\s+me|add|create|save\s+note|note\s+that|write\s+note|don'?t\s+forget|i\s+need\s+to|study|revise|buy|finish)\b)/gi, ' ; ')
    .replace(/\s+\band\b\s+(?=(?:spent|spend|paid|pay|log|earned|earn|income|received|remind\s+me|add|create|save\s+note|note\s+that|write\s+note|don'?t\s+forget|i\s+need\s+to|study|revise|buy|finish)\b)/gi, ' ; ')
    .split(/\s*;\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Matches relative date words (`today`, `tomorrow`, `urgent`) and optional
 * subject folder names inside a task clause.
 *
 * @param clause - Normalized clause text.
 * @param folders - Optional user task folders for automatic subject linking.
 * @param now - Optional reference date for relative date calculation.
 * @returns Extracted deadline, priority, cleaned title, and matched folder metadata.
 */
function extractTaskMetadata(
  clause: string,
  folders: Array<{ id: string; name: string }>,
  now: Date
): {
  cleanedTitle: string;
  dueDate: string | null;
  priority: TaskPriority;
  folderId: string | null;
  folderName: string | null;
} {
  let text = clause.trim();
  let dueDate: string | null = null;
  let priority: TaskPriority = 'medium';

  if (/\btomorrow\b/i.test(text)) {
    dueDate = getLocalDayOffsetStr(1, now);
    text = text.replace(/\b(?:by\s+|for\s+|on\s+)?tomorrow\b/gi, '');
  } else if (/\btoday\b|\btonight\b/i.test(text)) {
    dueDate = toLocalDateStr(now);
    text = text.replace(/\b(?:by\s+|for\s+|on\s+)?(?:today|tonight)\b/gi, '');
  }

  if (/\b(?:urgent|asap|immediately|critical)\b/i.test(text)) {
    priority = 'urgent';
    text = text.replace(/\b(?:urgent|asap|immediately|critical)\b/gi, '');
  } else if (/\b(?:important|exam|quiz|midterm|final)\b/i.test(text)) {
    priority = 'high';
  }

  // Match an existing folder name substring cleanly
  let folderId: string | null = null;
  let folderName: string | null = null;
  const lower = text.toLowerCase();
  for (const f of folders) {
    if (f.name && f.name.length >= 3 && lower.includes(f.name.toLowerCase())) {
      folderId = f.id;
      folderName = f.name;
      break;
    }
  }

  const cleanedTitle = text
    .replace(/^(?:please\s+)?(?:remind\s+me\s+to|don'?t\s+forget\s+to|i\s+need\s+to|need\s+to|add\s+(?:a\s+)?task\s+(?:to\s+)?|create\s+(?:a\s+)?task\s+(?:to\s+)?|todo[:\s]+)\s*/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,.\s]+|[,.\s]+$/g, '')
    .trim();

  return {
    cleanedTitle: cleanedTitle.slice(0, 200),
    dueDate,
    priority,
    folderId,
    folderName,
  };
}

/**
 * Deterministically parses a freeform spoken or typed brain-dump string into
 * structured multi-target routing actions across `/tasks`, `/finance`, and `/notes`.
 *
 * @param rawText - Messy voice transcript or typed brain-dump sentence.
 * @param folders - Optional user task folders for automatic subject folder tagging.
 * @param now - Optional reference date (defaults to `new Date()`).
 * @returns Parsed destination items plus any ambiguous clauses needing AI fallback.
 */
export function parseBrainDump(
  rawText: string,
  folders: Array<{ id: string; name: string }> = [],
  now: Date = new Date()
): BrainDumpParseResult {
  const clauses = splitBrainDumpClauses(rawText);
  const items: BrainDumpRouteItem[] = [];
  const unmatchedClauses: string[] = [];
  const todayStr = toLocalDateStr(now);

  for (const clause of clauses) {
    // 1. Check Finance phrase first (reuses Telegram fast-path + inline "$amount item")
    const tg = parseTelegramCommand(clause);
    if (tg.kind === 'log_transaction') {
      items.push({
        target: 'finance',
        txType: tg.txType,
        amount: tg.amount,
        category: tg.category,
        description: tg.description,
        date: todayStr,
      });
      continue;
    }

    const inlineSpend = clause.match(
      /^(?:i\s+)?(?:bought|grabbed|spent|paid|logged)\s+(?:a\s+|an\s+|for\s+)?\$?(\d+(?:\.\d{1,2})?)\$?(?:\s+(?:on|for)\s+|\s+)?(.+)?$/i
    );
    if (inlineSpend) {
      const amount = Number(inlineSpend[1]);
      const rest = (inlineSpend[2] || '').trim();
      if (Number.isFinite(amount) && amount > 0 && amount <= 10_000_000) {
        const category = inferTelegramCategory(rest, 'expense');
        items.push({
          target: 'finance',
          txType: 'expense',
          amount: Math.round(amount * 100) / 100,
          category,
          description: (rest || category).slice(0, 120),
          date: todayStr,
        });
        continue;
      }
    }

    // 2. Check Note phrase ("save note that ...", "note: ...", "write down ...")
    const noteMatch = clause.match(
      /^(?:save\s+(?:a\s+)?note(?:\s+that)?|note\s+that|note:|take\s+(?:a\s+)?note(?:\s+that)?|write\s+(?:down|a\s+note)(?:\s+that)?|remember\s+that)\s+(.+)$/i
    );
    if (noteMatch) {
      const content = noteMatch[1].trim();
      if (content) {
        const words = content.split(/\s+/).slice(0, 6).join(' ');
        const title = words.length < content.length ? `${words}...` : words;
        items.push({
          target: 'note',
          title: title.slice(0, 80),
          content,
        });
        continue;
      }
    }

    // 3. Check Task / Reminder phrase
    if (
      /^(?:remind\s+me|don'?t\s+forget|i\s+need\s+to|need\s+to|add\s+(?:a\s+)?task|create\s+(?:a\s+)?task|todo|study|revise|finish|complete|buy|call|email|submit|prepare)\b/i.test(
        clause
      )
    ) {
      const meta = extractTaskMetadata(clause, folders, now);
      if (meta.cleanedTitle) {
        items.push({
          target: 'task',
          title: meta.cleanedTitle,
          priority: meta.priority,
          dueDate: meta.dueDate,
          folderId: meta.folderId,
          folderName: meta.folderName,
        });
        continue;
      }
    }

    unmatchedClauses.push(clause);
  }

  return { items, unmatchedClauses };
}
