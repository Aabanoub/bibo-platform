import type { SupabaseClient } from '@supabase/supabase-js';
import type { Task, TaskFolder } from '@/types';
import { getDateStrInTimeZone } from '@/lib/date-utils';
import { fetchDashboardSummary } from '@/lib/dashboard-stats';
import { computeExamSurvivalState } from '@/lib/exam-survival';
import { calculateTaskScore } from '@/lib/task-utils';
import {
  formatChiefOfStaffBriefing,
  parseTelegramCommand,
} from '@/lib/telegram-chief';

/**
 * Resolves the target Telegram chat ID from environment variables
 * (`TELEGRAM_DEFAULT_CHAT_ID` or the first entry in `TELEGRAM_ALLOWED_CHAT_IDS`).
 *
 * @returns Chat ID string or `null` when none is configured.
 */
export function getConfiguredTelegramChatId(): string | null {
  const direct = process.env.TELEGRAM_DEFAULT_CHAT_ID?.trim();
  if (direct) return direct;
  const allowlist = process.env.TELEGRAM_ALLOWED_CHAT_IDS?.trim();
  if (!allowlist) return null;
  const first = allowlist
    .split(',')
    .map((s) => s.trim())
    .find(Boolean);
  return first || null;
}

/**
 * Checks whether an incoming Telegram `chatId` is permitted when
 * `TELEGRAM_ALLOWED_CHAT_IDS` is configured.
 *
 * @param chatId - Incoming Telegram chat identifier.
 * @returns `true` if unrestricted or explicitly present in `TELEGRAM_ALLOWED_CHAT_IDS`.
 */
export function isTelegramChatAllowed(chatId: string | number): boolean {
  const allowlist = process.env.TELEGRAM_ALLOWED_CHAT_IDS?.trim();
  if (!allowlist) return true;
  const allowed = allowlist
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return allowed.includes(String(chatId));
}

/**
 * Sends a Markdown-formatted message via the Telegram Bot API.
 *
 * @param token - Telegram Bot token.
 * @param chatId - Target Telegram chat ID.
 * @param text - Message content formatted with Telegram Markdown.
 * @returns `true` when Telegram accepted the delivery request.
 */
export async function sendTelegramMarkdown(
  token: string,
  chatId: number | string,
  text: string
): Promise<boolean> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
      }),
    });
    return res.ok;
  } catch (err) {
    console.error('[Telegram] Send failure:', err);
    return false;
  }
}

/**
 * Resolves the platform owner's Supabase `user_id` for personal single-user
 * Telegram webhook automations.
 *
 * @param supabase - Admin Supabase client.
 * @returns Resolved UUID or `null` if no profile exists.
 */
export async function resolveTelegramOwnerUserId(
  supabase: SupabaseClient
): Promise<string | null> {
  const configured = process.env.TELEGRAM_OWNER_USER_ID?.trim();
  if (configured) return configured;

  const { data } = await supabase
    .from('profiles')
    .select('id')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  return data?.id || null;
}

/**
 * Loads open tasks ordered identically to the Smart Priority list so numbered
 * Telegram replies (`done 1`, `done 2`) map deterministically to `/tasks` / `/status`.
 *
 * @param supabase - Privileged or session Supabase client.
 * @param userId - Owner user UUID.
 * @returns Ordered open task records and active folders.
 */
async function loadPrioritizedOpenTasks(
  supabase: SupabaseClient,
  userId: string
): Promise<{ openTasks: Task[]; folders: TaskFolder[] }> {
  const [{ data: tasks }, { data: folders }] = await Promise.all([
    supabase
      .from('tasks')
      .select('id, user_id, folder_id, title, description, priority, status, due_date, reminder_at, reminder_sent, difficulty, estimated_duration, completed_at, created_at, updated_at')
      .eq('user_id', userId)
      .neq('status', 'done'),
    supabase
      .from('task_folders')
      .select('id, user_id, name, description, due_date, color, icon, is_archived, created_at, updated_at')
      .eq('user_id', userId)
      .eq('is_archived', false),
  ]);

  const folderList = (folders as TaskFolder[]) || [];
  const folderMap = new Map(folderList.map((f) => [f.id, f]));
  const sorted = [...((tasks as Task[]) || [])].sort((a, b) => {
    const scoreA = calculateTaskScore(a, a.folder_id ? folderMap.get(a.folder_id) : undefined);
    const scoreB = calculateTaskScore(b, b.folder_id ? folderMap.get(b.folder_id) : undefined);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  return { openTasks: sorted, folders: folderList };
}

/**
 * Builds the live Morning or Evening Chief of Staff digest for a given user
 * by combining `fetchDashboardSummary`, prioritized open tasks, and Exam Survival status.
 *
 * @param supabase - Authenticated Supabase client.
 * @param userId - Target user UUID.
 * @param mode - `'morning'` or `'evening'` framing.
 * @param userName - Optional display name override.
 * @returns Formatted Telegram Markdown string.
 */
export async function buildLiveChiefOfStaffBriefing(
  supabase: SupabaseClient,
  userId: string,
  mode: 'morning' | 'evening',
  userName?: string
): Promise<string> {
  const todayLabel = getDateStrInTimeZone('Africa/Cairo');
  const [summary, { openTasks, folders }, profileRes] = await Promise.all([
    fetchDashboardSummary(supabase, userId),
    loadPrioritizedOpenTasks(supabase, userId),
    userName
      ? Promise.resolve({ data: null })
      : supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
  ]);

  const survival = computeExamSurvivalState({ folders, tasks: openTasks });
  const resolvedName = userName || (profileRes as any)?.data?.full_name || 'Boss';

  return formatChiefOfStaffBriefing({
    mode,
    userName: resolvedName,
    dateLabel: todayLabel,
    netBalance: summary.netBalance,
    todaySpending: summary.todaySpending,
    openTasks,
    completedTodayCount: summary.completedToday,
    habitsCompletedCount: summary.habitsCompletedToday,
    totalHabitsCount: summary.totalHabits,
    primaryExam: survival.primaryExam
      ? { name: survival.primaryExam.folder.name, daysLeft: survival.primaryExam.daysLeft }
      : null,
  });
}

/**
 * Executes a deterministic fast-path Telegram command against the user's Supabase
 * database (`spent`, `earned`, `done`, `add`, `/status`, `/tasks`, `/balance`, `/briefing`).
 * Returns `null` when the message should be escalated to the LLM chat endpoint.
 *
 * @param supabase - Privileged Supabase admin client.
 * @param userId - Target owner user UUID.
 * @param rawText - Incoming Telegram text message.
 * @param senderName - Display name fallback.
 * @returns Markdown reply string if handled deterministically, or `null` for AI chat.
 */
export async function handleFastTelegramCommand(
  supabase: SupabaseClient,
  userId: string,
  rawText: string,
  senderName: string,
  chatId?: string | number
): Promise<string | null> {
  const cmd = parseTelegramCommand(rawText);

  if (cmd.kind === 'start' || cmd.kind === 'help') {
    return [
      `👋 *Evolve Chief of Staff* (${senderName})`,
      ...(chatId !== undefined ? [`🆔 *Your Chat ID:* \`${chatId}\``] : []),
      '',
      '*Instant 2-Way Commands:*',
      '• `/status` or `status` — Live balance, habits, exam countdown & top tasks',
      '• `/tasks` — Numbered priority task list',
      '• `/balance` — Net balance, income, today & monthly spend',
      '• `/briefing` — Full Morning/Evening executive digest',
      '• `spent 45 food` or `earned 500 freelance` — Log a transaction',
      '• `done 1` or `done Task Name` — Complete an open task',
      '• `add Study chapter 4` — Add a new task',
      '',
      'Or ask any open question and I will reply with full context!',
    ].join('\n');
  }

  if (cmd.kind === 'balance') {
    const s = await fetchDashboardSummary(supabase, userId);
    const sign = s.netBalance >= 0 ? '' : '-';
    return [
      '💰 *Financial Snapshot*',
      `• Net Balance: *${sign}$${Math.abs(s.netBalance).toFixed(2)}*`,
      `• Spent Today: *$${s.todaySpending.toFixed(2)}*`,
      `• Spent This Month: *$${s.monthlySpending.toFixed(2)}*`,
      `• Total Income: *$${s.totalIncome.toFixed(2)}*`,
    ].join('\n');
  }

  if (cmd.kind === 'tasks') {
    const { openTasks } = await loadPrioritizedOpenTasks(supabase, userId);
    if (openTasks.length === 0) {
      return '🎉 Zero open tasks right now! Reply `add <title>` to capture a new one.';
    }
    const list = openTasks
      .slice(0, 8)
      .map((t, i) => `${i + 1}. ${t.title.replace(/[*_`[\]]/g, '')} _(${t.priority})_`)
      .join('\n');
    return `🎯 *Top Open Tasks:*\n\n${list}\n\n_Reply_ \`done 1\` _to check one off._`;
  }

  if (cmd.kind === 'status' || cmd.kind === 'briefing') {
    const hourCairo = Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'Africa/Cairo',
        hour: 'numeric',
        hour12: false,
      }).format(new Date())
    );
    const mode =
      cmd.kind === 'briefing' && cmd.mode
        ? cmd.mode
        : hourCairo >= 16
        ? 'evening'
        : 'morning';
    return buildLiveChiefOfStaffBriefing(supabase, userId, mode, senderName);
  }

  if (cmd.kind === 'log_transaction') {
    const dateStr = getDateStrInTimeZone('Africa/Cairo');
    const { error } = await supabase.from('transactions').insert({
      user_id: userId,
      amount: cmd.amount,
      type: cmd.txType,
      category: cmd.category,
      description: cmd.description,
      date: dateStr,
    });
    if (error) {
      return `⚠️ Could not log transaction: ${error.message}`;
    }
    const verb = cmd.txType === 'income' ? 'Logged Income' : 'Logged Expense';
    return `✅ *${verb}:* $${cmd.amount.toFixed(2)} under *${cmd.category}*\n_${cmd.description}_ (${dateStr})`;
  }

  if (cmd.kind === 'add_task') {
    const { error } = await supabase.from('tasks').insert({
      user_id: userId,
      title: cmd.title,
      priority: 'medium',
      status: 'todo',
    });
    if (error) {
      return `⚠️ Could not add task: ${error.message}`;
    }
    return `✅ *Added task:* ${cmd.title.replace(/[*_`[\]]/g, '')}`;
  }

  if (cmd.kind === 'complete_task') {
    const { openTasks } = await loadPrioritizedOpenTasks(supabase, userId);
    if (openTasks.length === 0) {
      return '✅ You already have no open tasks left!';
    }

    let target: Task | undefined;
    if (cmd.indexNumber !== null) {
      target = openTasks[cmd.indexNumber - 1];
    } else {
      const needle = cmd.selector.toLowerCase();
      target = openTasks.find((t) => t.title.toLowerCase().includes(needle));
    }

    if (!target) {
      return `⚠️ Could not find open task matching "${cmd.selector}". Send \`/tasks\` to see numbered items.`;
    }

    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from('tasks')
      .update({ status: 'done', completed_at: nowIso, updated_at: nowIso })
      .eq('id', target.id)
      .eq('user_id', userId);

    if (error) {
      return `⚠️ Could not complete task: ${error.message}`;
    }
    return `✅ *Completed:* ${target.title.replace(/[*_`[\]]/g, '')}`;
  }

  return null;
}
