import { CATEGORIES } from '@/lib/finance-constants';

/** Recognized fast-path commands from Telegram messages. */
export type TelegramCommand =
  | { kind: 'start' }
  | { kind: 'help' }
  | { kind: 'status' }
  | { kind: 'tasks' }
  | { kind: 'balance' }
  | { kind: 'briefing'; mode?: 'morning' | 'evening' }
  | {
      kind: 'log_transaction';
      txType: 'expense' | 'income';
      amount: number;
      category: string;
      description: string;
    }
  | { kind: 'complete_task'; selector: string; indexNumber: number | null }
  | { kind: 'add_task'; title: string }
  | { kind: 'chat'; prompt: string };

const CATEGORY_ALIASES: Record<string, (typeof CATEGORIES)[number]> = {
  food: 'Food',
  lunch: 'Food',
  dinner: 'Food',
  breakfast: 'Food',
  coffee: 'Food',
  snack: 'Food',
  groceries: 'Food',
  uber: 'Transport',
  taxi: 'Transport',
  bus: 'Transport',
  metro: 'Transport',
  fuel: 'Transport',
  gas: 'Transport',
  transport: 'Transport',
  shop: 'Shopping',
  shopping: 'Shopping',
  clothes: 'Shopping',
  amazon: 'Shopping',
  fun: 'Entertainment',
  movie: 'Entertainment',
  game: 'Entertainment',
  entertainment: 'Entertainment',
  outing: 'Entertainment',
  bill: 'Bills',
  bills: 'Bills',
  electric: 'Bills',
  electricity: 'Bills',
  internet: 'Bills',
  wifi: 'Bills',
  rent: 'Bills',
  phone: 'Bills',
  health: 'Health',
  doctor: 'Health',
  pharmacy: 'Health',
  medicine: 'Health',
  gym: 'Health',
  study: 'Education',
  book: 'Education',
  books: 'Education',
  course: 'Education',
  education: 'Education',
  salary: 'Salary',
  paycheck: 'Salary',
  bonus: 'Salary',
  freelance: 'Freelance',
  client: 'Freelance',
  invest: 'Investment',
  investment: 'Investment',
  dividend: 'Investment',
};

/**
 * Infers an Evolve transaction category from freeform keyword tokens.
 *
 * @param note - User-provided category or description text.
 * @param txType - `'expense'` or `'income'` transaction direction.
 * @returns Matching category label from {@link CATEGORIES}.
 */
export function inferTelegramCategory(note: string, txType: 'expense' | 'income'): string {
  const words = note
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  for (const w of words) {
    const alias = CATEGORY_ALIASES[w];
    if (alias) return alias;
    const direct = CATEGORIES.find((c) => c.toLowerCase() === w);
    if (direct) return direct;
  }

  return txType === 'income' ? 'Salary' : 'Other';
}

/**
 * Deterministically parses structured quick-reply commands from Telegram text
 * (e.g. `spent 45 food`, `earned 500 freelance`, `done 1`, `add Call advisor`,
 * `/status`, `/tasks`, `/balance`, `/briefing`), falling back to `'chat'` for
 * open-ended AI questions.
 *
 * @param rawText - Incoming Telegram message string.
 * @returns Parsed {@link TelegramCommand} discriminated union.
 */
export function parseTelegramCommand(rawText: string): TelegramCommand {
  const text = (rawText || '').trim();
  if (!text) return { kind: 'help' };

  const lower = text.toLowerCase();

  if (lower === '/start') return { kind: 'start' };
  if (lower === '/help' || lower === 'help') return { kind: 'help' };
  if (lower === '/status' || lower === 'status') return { kind: 'status' };
  if (lower === '/tasks' || lower === 'tasks') return { kind: 'tasks' };
  if (lower === '/balance' || lower === 'balance') return { kind: 'balance' };
  if (lower === '/briefing' || lower === 'briefing') return { kind: 'briefing' };
  if (lower === '/morning' || lower === 'morning') return { kind: 'briefing', mode: 'morning' };
  if (lower === '/evening' || lower === 'evening') return { kind: 'briefing', mode: 'evening' };

  // Expense/income quick log: "spent 45 food", "log a $1 food expense", "earned 1500 freelance"
  const txMatch = text.match(
    /^(?:spent|spend|paid|pay|expense|log|earned|earn|income|received)\s+(?:a|an|my|the)?\s*\$?(\d+(?:\.\d{1,2})?)\$?(?:\s+(?:on|for)\s+|\s+)?(.*)?$/i
  );
  if (txMatch) {
    const verb = text.split(/\s+/)[0].toLowerCase();
    const rawRest = (txMatch[2] || '').trim();
    const isIncomeCue =
      verb === 'earned' ||
      verb === 'earn' ||
      verb === 'income' ||
      verb === 'received' ||
      /\b(income|salary|earned)\b/i.test(rawRest);
    const txType: 'expense' | 'income' = isIncomeCue ? 'income' : 'expense';
    const amount = Number(txMatch[1]);
    const cleanedDesc = rawRest
      .replace(/\b(expense|income|today|now)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (Number.isFinite(amount) && amount > 0 && amount <= 10_000_000) {
      const category = inferTelegramCategory(rawRest, txType);
      const description = cleanedDesc || category;
      return {
        kind: 'log_transaction',
        txType,
        amount: Math.round(amount * 100) / 100,
        category,
        description: description.slice(0, 120),
      };
    }
  }

  // Task completion quick log: "done 1" or "done Organic Chemistry"
  const doneMatch = text.match(/^(?:done|complete|finished|finish|check)\s+(.+)$/i);
  if (doneMatch) {
    const selector = doneMatch[1].trim();
    const numMatch = selector.match(/^#?(\d+)$/);
    return {
      kind: 'complete_task',
      selector,
      indexNumber: numMatch ? Number(numMatch[1]) : null,
    };
  }

  // Quick task creation: "add Revise chapter 3" or "task Buy charger"
  const addMatch = text.match(/^(?:add|task|todo)\s+(.+)$/i);
  if (addMatch) {
    const title = addMatch[1].trim().slice(0, 200);
    if (title) {
      return { kind: 'add_task', title };
    }
  }

  return { kind: 'chat', prompt: text };
}

/** Input data required to compose a Morning or Evening Telegram Chief of Staff digest. */
export interface ChiefOfStaffBriefingInput {
  mode: 'morning' | 'evening';
  userName: string;
  dateLabel: string;
  netBalance: number;
  todaySpending: number;
  openTasks: Array<{ title: string; priority?: string }>;
  completedTodayCount: number;
  habitsCompletedCount: number;
  totalHabitsCount: number;
  primaryExam?: { name: string; daysLeft: number } | null;
}

/**
 * Formats a concise, Markdown-safe Telegram executive briefing tailored for either
 * Morning Kickoff (numbered priority tasks ready for `done 1` replies + exam alert)
 * or Evening Wrap-Up (accomplishments, spending total, and habit score).
 *
 * @param input - Snapshot metrics for the user's day.
 * @returns Telegram Markdown message body.
 */
export function formatChiefOfStaffBriefing(input: ChiefOfStaffBriefingInput): string {
  const safeName = (input.userName || 'Friend').replace(/[*_`[\]]/g, '');
  const isMorning = input.mode === 'morning';
  const header = isMorning
    ? `☀️ *Morning Chief of Staff — ${safeName}* (${input.dateLabel})`
    : `🌙 *Evening Chief of Staff — ${safeName}* (${input.dateLabel})`;

  const lines: string[] = [header, ''];

  if (input.primaryExam) {
    const when =
      input.primaryExam.daysLeft === 0
        ? 'TODAY'
        : input.primaryExam.daysLeft === 1
        ? 'TOMORROW'
        : `in ${input.primaryExam.daysLeft}d`;
    const examSafe = input.primaryExam.name.replace(/[*_`[\]]/g, '');
    lines.push(`🚨 *Exam Survival:* ${examSafe} (${when})`);
  }

  const balSign = input.netBalance >= 0 ? '' : '-';
  lines.push(
    `💰 *Balance:* ${balSign}$${Math.abs(input.netBalance).toFixed(2)} · *Spent Today:* $${input.todaySpending.toFixed(2)}`
  );
  lines.push(
    `🔥 *Habits Today:* ${input.habitsCompletedCount}/${input.totalHabitsCount} · *Tasks Done Today:* ${input.completedTodayCount}`
  );

  lines.push('');
  if (input.openTasks.length > 0) {
    lines.push(isMorning ? '🎯 *Top Priorities:*' : '📌 *Rolling to Tomorrow:*');
    input.openTasks.slice(0, 5).forEach((t, idx) => {
      const cleanTitle = t.title.replace(/[*_`[\]]/g, '');
      lines.push(`${idx + 1}. ${cleanTitle}`);
    });
  } else {
    lines.push('✅ *All open tasks cleared!*');
  }

  lines.push('');
  lines.push('💬 _Quick replies:_ `done 1` · `spent 45 food` · `add Study ch.2` · `/status`');

  return lines.join('\n');
}
