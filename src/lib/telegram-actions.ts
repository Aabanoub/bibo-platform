import type { SupabaseClient } from '@supabase/supabase-js';
import type { Task, TaskFolder, TelegramScheduleSections } from '@/types';
import { getDateStrInTimeZone } from '@/lib/date-utils';
import { fetchDashboardSummary } from '@/lib/dashboard-stats';
import { computeExamSurvivalState } from '@/lib/exam-survival';
import { calculateTaskScore } from '@/lib/task-utils';
import { calculateDopamineEconomy } from '@/lib/dopamine-economy';
import { getWeeklyReviewWindow } from '@/lib/review-stats';
import { parseBrainDump } from '@/lib/brain-dump';
import { executeAgentTool } from '@/lib/agent-tools';
import {
  analyzeImageWithGeminiVision,
  parseNewYearPlanPdfWithGemini,
  transcribeAudioSmart,
  type VisionAnalysisMode,
} from '@/lib/ai-media-server';
import { generateStructuredJson } from '@/lib/ai-providers';
import {
  buildNewYearKickoffTelegramMessages,
  computeWrapped2026Stats,
  getNewYearCountdown,
  normalizeNewYearBlueprint,
  queueOrCommitNewYearBlueprint,
  type NewYearPlanBlueprint,
} from '@/lib/new-year';
import { normalizeExamTableResult } from '@/lib/exam-table';
import { resolveUserTelegramChatId } from '@/lib/telegram-notify';
import { isOwnerEmail } from '@/lib/admin-auth';
import {
  answerTelegramCallbackQuery,
  getConfiguredTelegramChatId,
  isTelegramChatAllowed,
  sendTelegramMarkdown,
  type TelegramInlineButton,
  type TelegramReplyMarkup,
} from '@/lib/telegram-client';
export {
  answerTelegramCallbackQuery,
  getConfiguredTelegramChatId,
  isTelegramChatAllowed,
  sendTelegramMarkdown,
  type TelegramInlineButton,
  type TelegramReplyMarkup,
};
import {
  formatChiefOfStaffBriefing,
  parseTelegramCommand,
} from '@/lib/telegram-chief';

export interface TelegramRichResponse {
  text: string;
  replyMarkup?: TelegramReplyMarkup;
}

export const DEFAULT_HOME_KEYBOARD: TelegramReplyMarkup = {
  inline_keyboard: [
    [
      { text: '🎯 Tasks', callback_data: 'cmd:/tasks' },
      { text: '🔥 Habits', callback_data: 'cmd:/habits' },
      { text: '💰 Balance', callback_data: 'cmd:/balance' },
    ],
    [
      { text: '🧪 XP & Budget', callback_data: 'cmd:/dopamine' },
      { text: '🚨 Exams', callback_data: 'cmd:/exams' },
      { text: '📅 Plan', callback_data: 'cmd:/plan' },
    ],
  ],
};

/** Builds the rich Evolve Telegram feature & quick-start guide message. */
export function buildTelegramWelcomeGuide(senderName: string, chatId?: string | number): string {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://bibo-platform.vercel.app').replace(
    /\/+$/,
    ''
  );
  return [
    `👋 *Welcome to Evolve Life OS, ${cleanMd(senderName)}!*`,
    ...(chatId !== undefined ? [`🆔 *Your Chat ID:* \`${chatId}\``] : []),
    '',
    '*All Modules Connected:*',
    '• `/status` or `/briefing` — Executive dashboard overview',
    '• `/tasks` · `add <title>` · `done 1` — Tasks & tap buttons',
    '• `/habits` · `habit <name>` — Track & tap daily habits',
    '• `/balance` · `spent 45 food` · `earned 500` — Finance',
    '• `/exams` — Exam Survival countdowns & critical lessons',
    '• `/dopamine` — 7-day XP, tier & guilt-free treat budget',
    '• `/plan` — Today AI study blocks',
    '• `/notes [search]` · `note <text>` — Second Brain notes',
    '• `/newyear` — 2027 Countdown & Midnight Vault',
    '• `/dump <text>` — Route Task + Expense + Note at once',
    '• `remind 30m <text>` — Schedule a Telegram alert',
    '',
    '🎤 *Voice Notes (English & العربية mixed):*',
    '_"Add Arabic video مراجعة نحو 70 min and spent 45 food"_',
    '📸 *Photos & PDFs:* Snap receipts, exam tables, syllabi, or 2027 Year Plan PDFs!',
    `📖 Full Web Feature Tour: ${siteUrl}/guide`,
  ].join('\n');
}

/** Strips Telegram Markdown special characters so dynamic user strings never break formatting. */
function cleanMd(raw: string): string {
  return String(raw || '').replace(/[*_`[\]]/g, '');
}

/** Downloads a Telegram-hosted file (voice note or photo) via Bot API `getFile`. */
async function downloadTelegramFile(
  token: string,
  fileId: string
): Promise<{ buffer: Buffer; filePath: string }> {
  const metaRes = await fetch(
    `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`
  );
  if (!metaRes.ok) {
    throw new Error(`Telegram getFile failed (${metaRes.status})`);
  }
  const metaJson = await metaRes.json();
  const filePath = metaJson?.result?.file_path;
  if (!filePath) {
    throw new Error('Telegram file_path missing from getFile response.');
  }

  const dlRes = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`);
  if (!dlRes.ok) {
    throw new Error(`Telegram file download failed (${dlRes.status})`);
  }
  const arrayBuf = await dlRes.arrayBuffer();
  return { buffer: Buffer.from(arrayBuf), filePath };
}

/**
 * Resolves the platform owner's verified Supabase `user_id` strictly via
 * `TELEGRAM_OWNER_USER_ID` or verified owner email match (never guessing an
 * arbitrary first row from `profiles`).
 */
export async function resolveTelegramOwnerUserId(
  supabase: SupabaseClient
): Promise<string | null> {
  const configured = process.env.TELEGRAM_OWNER_USER_ID?.trim();
  if (configured) return configured;

  try {
    for (let page = 1; page <= 5; page += 1) {
      const { data, error } = await supabase.auth.admin.listUsers({
        page,
        perPage: 200,
      });
      if (error || !data?.users?.length) break;
      const match = data.users.find((u) => {
        if (!isOwnerEmail(u.email)) return false;
        const provider = String(u.app_metadata?.provider || '').toLowerCase();
        return Boolean(u.email_confirmed_at || u.confirmed_at || provider === 'google');
      });
      if (match?.id) return match.id;
      if (data.users.length < 200) break;
    }
  } catch {
    // Admin user listing unavailable under anon client
  }

  return null;
}

/**
 * Resolves the Evolve user linked to an incoming Telegram `chatId`:
 * - Owner's private `TELEGRAM_DEFAULT_CHAT_ID` strictly maps to the verified owner user.
 * - Otherwise checks `profiles.telegram_chat_id` so each user controls only their own account.
 */
export async function resolveTelegramUserIdForChat(
  supabase: SupabaseClient,
  chatId: string | number
): Promise<string | null> {
  const strChat = String(chatId).trim();
  if (!strChat) return null;

  const ownerDefaultChat = getConfiguredTelegramChatId() || '';
  if (ownerDefaultChat && strChat === ownerDefaultChat) {
    return resolveTelegramOwnerUserId(supabase);
  }

  const { data: linked } = await supabase
    .from('profiles')
    .select('id')
    .eq('telegram_chat_id', strChat)
    .limit(1)
    .maybeSingle();

  if (linked?.id) return linked.id;

  if (isTelegramChatAllowed(chatId)) {
    return resolveTelegramOwnerUserId(supabase);
  }
  return null;
}

/** Loads open tasks ordered identically to the Smart Priority list along with countdowns. */
async function loadPrioritizedOpenTasks(
  supabase: SupabaseClient,
  userId: string
): Promise<{
  openTasks: Task[];
  folders: TaskFolder[];
  countdowns: Array<{ title: string; target_date: string; category: 'exam' | 'event' | 'goal' | 'deadline' | 'launch' | 'travel' | 'birthday' | 'other' }>;
}> {
  const [{ data: tasks }, { data: folders }, { data: countdowns }] = await Promise.all([
    supabase
      .from('tasks')
      .select(
        'id, user_id, folder_id, title, description, priority, status, due_date, reminder_at, reminder_sent, difficulty, estimated_duration, completed_at, created_at, updated_at'
      )
      .eq('user_id', userId)
      .neq('status', 'done'),
    supabase
      .from('task_folders')
      .select(
        'id, user_id, name, description, due_date, color, icon, is_archived, created_at, updated_at'
      )
      .eq('user_id', userId)
      .eq('is_archived', false),
    supabase
      .from('countdown_events')
      .select('title, target_date, category')
      .eq('user_id', userId),
  ]);

  const folderList = (folders as TaskFolder[]) || [];
  const folderMap = new Map(folderList.map((f) => [f.id, f]));
  const sorted = [...((tasks as Task[]) || [])].sort((a, b) => {
    const scoreA = calculateTaskScore(a, a.folder_id ? folderMap.get(a.folder_id) : undefined);
    const scoreB = calculateTaskScore(b, b.folder_id ? folderMap.get(b.folder_id) : undefined);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  return { openTasks: sorted, folders: folderList, countdowns: (countdowns as any[]) || [] };
}

/**
 * Builds the live Morning or Evening Chief of Staff digest for a given user.
 */
export async function buildLiveChiefOfStaffBriefing(
  supabase: SupabaseClient,
  userId: string,
  mode: 'morning' | 'evening',
  userName?: string
): Promise<string> {
  const todayLabel = getDateStrInTimeZone('Africa/Cairo');
  const [summary, { openTasks, folders, countdowns }, profileRes] = await Promise.all([
    fetchDashboardSummary(supabase, userId),
    loadPrioritizedOpenTasks(supabase, userId),
    userName
      ? Promise.resolve({ data: null })
      : supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
  ]);

  const survival = computeExamSurvivalState({ folders, tasks: openTasks, countdowns });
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
 * Builds a customizable Telegram scheduled message containing strictly the sections
 * enabled by the user (`tasks`, `schedule`, `habits`, `finance`, `exams`, `ai_tip`),
 * ready for live preview, inline editing, or scheduled automated delivery.
 */
export async function buildCustomTelegramMessage(
  supabase: SupabaseClient,
  userId: string,
  userName: string,
  sections: TelegramScheduleSections,
  timeZone: string = 'Africa/Cairo'
): Promise<string> {
  const todayLabel = getDateStrInTimeZone(timeZone);
  const [summary, { openTasks, folders }, scheduleRes] = await Promise.all([
    fetchDashboardSummary(supabase, userId),
    loadPrioritizedOpenTasks(supabase, userId),
    sections.schedule
      ? supabase
          .from('daily_schedule_items')
          .select('title, start_time, end_time, session_type, is_completed')
          .eq('user_id', userId)
          .eq('date', todayLabel)
          .order('sort_order', { ascending: true })
      : Promise.resolve({ data: [] }),
  ]);

  const lines: string[] = [`👋 *Hi ${cleanMd(userName)} — Update for ${todayLabel}*`];

  if (sections.tasks) {
    lines.push('', `🎯 *Top Tasks (${openTasks.length} open):*`);
    if (openTasks.length === 0) {
      lines.push('• All tasks cleared! Great work.');
    } else {
      for (const t of openTasks.slice(0, 5)) {
        lines.push(`• ${cleanMd(t.title)} _(${t.priority.toUpperCase()})_`);
      }
    }
  }

  if (sections.schedule) {
    const blocks = ((scheduleRes as any)?.data || []).filter(
      (s: any) => s.session_type !== 'break' && !s.is_completed
    );
    lines.push('', `📅 *Today's Study / Focus Blocks:*`);
    if (blocks.length === 0) {
      lines.push('• No sessions locked yet — open Tasks to generate today’s plan.');
    } else {
      for (const b of blocks.slice(0, 5)) {
        lines.push(`• \`${b.start_time}–${b.end_time}\` ${cleanMd(b.title)}`);
      }
    }
  }

  if (sections.habits) {
    lines.push(
      '',
      `🔥 *Habits:* ${summary.habitsCompletedToday}/${summary.totalHabits} completed today`
    );
  }

  if (sections.finance) {
    const sign = summary.netBalance >= 0 ? '' : '-';
    lines.push(
      '',
      `💰 *Finance:* Balance *${sign}$${Math.abs(summary.netBalance).toFixed(2)}* · Today *$${summary.todaySpending.toFixed(2)}*`
    );
  }

  if (sections.exams) {
    const { countdowns } = await loadPrioritizedOpenTasks(supabase, userId);
    const survival = computeExamSurvivalState({ folders, tasks: openTasks, countdowns });
    if (survival.primaryExam) {
      lines.push(
        '',
        `⏳ *Nearest Exam/Deadline:* ${cleanMd(survival.primaryExam.folder.name)} in *${survival.primaryExam.daysLeft}d*`
      );
    }
  }

  if (sections.ai_tip) {
    lines.push(
      '',
      `💡 *Focus Note:* Start with a 2-minute step on your top priority — momentum beats perfection.`
    );
  }

  return lines.join('\n');
}

/**
 * Evaluates all active per-user `telegram_schedules` rows against their configured
 * timezone and `send_time` (within a 14-minute delivery window for 5-min crons),
 * dispatches either custom edited message text or fresh auto-rendered content,
 * and records `last_sent_date` so each schedule sends at most once per day.
 */
export async function dispatchDueTelegramSchedules(
  supabase: SupabaseClient,
  botToken: string
): Promise<{ checked: number; sent: number }> {
  const { data: schedules, error } = await supabase
    .from('telegram_schedules')
    .select('*')
    .eq('is_active', true);

  if (error || !schedules || schedules.length === 0) {
    return { checked: 0, sent: 0 };
  }

  const userIds = Array.from(new Set(schedules.map((s: any) => s.user_id)));
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, full_name, telegram_chat_id, telegram_timezone')
    .in('id', userIds);

  const profileMap = new Map<string, any>(
    ((profiles as any[]) || []).map((p) => [p.id, p])
  );
  const now = new Date();
  let sentCount = 0;

  for (const sched of schedules as any[]) {
    const profile = profileMap.get(sched.user_id);
    const targetChatId = await resolveUserTelegramChatId({
      supabase,
      userId: sched.user_id,
      prefetchedChatId: profile?.telegram_chat_id,
    });
    if (!targetChatId) continue;

    const tz = sched.timezone || profile?.telegram_timezone || 'Africa/Cairo';
    let localDate = '';
    let localMinutes = 0;
    let weekday = '';

    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        weekday: 'short',
        hour12: false,
      }).formatToParts(now);
      const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';
      localDate = `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
      const h = Number(getPart('hour')) % 24;
      const m = Number(getPart('minute'));
      localMinutes = h * 60 + m;
      weekday = getPart('weekday');
    } catch {
      continue;
    }

    if (sched.last_sent_date === localDate) continue;

    if (sched.days_mode === 'once' && sched.target_date && sched.target_date !== localDate) {
      continue;
    }
    const usesFriSatWeekend = /^(Africa\/Cairo|Asia\/Riyadh|Asia\/Dubai|Asia\/Kuwait|Asia\/Qatar|Asia\/Bahrain|Asia\/Amman|Asia\/Baghdad)/i.test(tz);
    const isWeekend = usesFriSatWeekend
      ? weekday === 'Fri' || weekday === 'Sat'
      : weekday === 'Sat' || weekday === 'Sun';
    if (sched.days_mode === 'weekdays' && isWeekend) continue;
    if (sched.days_mode === 'weekends' && !isWeekend) continue;

    const [sh, sm] = String(sched.send_time || '08:00')
      .split(':')
      .map(Number);
    const targetMinutes = (sh || 0) * 60 + (sm || 0);
    // Allow up to 360-minute (6-hour) catch-up window so heavily throttled GitHub Actions queues still deliver same-day briefings
    if (localMinutes < targetMinutes || localMinutes > targetMinutes + 360) {
      continue;
    }

    // If created today AFTER its target send time had already passed by >14 minutes, wait until tomorrow
    if (sched.created_at) {
      try {
        const createdDt = new Date(sched.created_at);
        const createdParts = new Intl.DateTimeFormat('en-CA', {
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).formatToParts(createdDt);
        const gp = (type: string) => createdParts.find((p) => p.type === type)?.value || '';
        const createdLocalDate = `${gp('year')}-${gp('month')}-${gp('day')}`;
        const createdLocalMinutes = (Number(gp('hour')) % 24) * 60 + Number(gp('minute'));
        if (createdLocalDate === localDate && createdLocalMinutes > targetMinutes + 14) {
          continue;
        }
      } catch {
        // Non-fatal
      }
    }

    // Atomically claim today's send slot before calling Telegram so concurrent crons or stale reads can never double-send
    const { data: claimedRow, error: claimErr } = await supabase
      .from('telegram_schedules')
      .update({
        last_sent_date: localDate,
        updated_at: new Date().toISOString(),
      })
      .eq('id', sched.id)
      .or(`last_sent_date.is.null,last_sent_date.neq.${localDate}`)
      .select('id')
      .maybeSingle();

    if (claimErr || !claimedRow) {
      continue;
    }

    const sections: TelegramScheduleSections = {
      tasks: true,
      habits: true,
      schedule: true,
      finance: true,
      exams: true,
      ai_tip: true,
      ...(sched.include_sections || {}),
    };

    const outgoingText =
      sched.message_mode === 'custom' && sched.custom_message?.trim()
        ? sched.custom_message.trim()
        : await buildCustomTelegramMessage(
            supabase,
            sched.user_id,
            profile?.full_name || 'Friend',
            sections,
            tz
          );

    const ok = await sendTelegramMarkdown(botToken, targetChatId, outgoingText);
    if (ok) {
      sentCount++;
      if (sched.days_mode === 'once') {
        await supabase
          .from('telegram_schedules')
          .update({
            is_active: false,
            updated_at: new Date().toISOString(),
          })
          .eq('id', sched.id);
      }
    } else {
      // Roll back claim so transient Telegram errors can retry cleanly
      await supabase
        .from('telegram_schedules')
        .update({
          last_sent_date: sched.last_sent_date ?? null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', sched.id);
    }
  }

  return { checked: schedules.length, sent: sentCount };
}

/** Inserts parsed brain-dump items directly into Supabase and formats summary + undo buttons. */
async function executeTelegramBrainDump(
  supabase: SupabaseClient,
  userId: string,
  text: string
): Promise<TelegramRichResponse> {
  const { data: foldersData } = await supabase
    .from('task_folders')
    .select('id, name')
    .eq('user_id', userId)
    .eq('is_archived', false);

  const parsed = parseBrainDump(text, (foldersData as Array<{ id: string; name: string }>) || []);
  if (parsed.items.length === 0) {
    return {
      text: '⚠️ Could not detect tasks, expenses, or notes in that brain dump. Try: `spent 45 coffee, remind me to revise Ch.4 tomorrow, save note formula X`',
    };
  }

  const lines: string[] = [];
  const undoButtons: TelegramInlineButton[] = [];

  for (const item of parsed.items.slice(0, 8)) {
    if (item.target === 'task') {
      const { data } = await supabase
        .from('tasks')
        .insert({
          user_id: userId,
          title: item.title,
          priority: item.priority,
          status: 'todo',
          due_date: item.dueDate,
          folder_id: item.folderId,
        })
        .select('id')
        .single();
      if (data?.id) {
        lines.push(`🎯 *Task:* ${cleanMd(item.title)}${item.dueDate ? ` (${item.dueDate})` : ''}`);
        undoButtons.push({ text: '🗑 Undo Task', callback_data: `undo:tasks:${data.id}` });
      }
    } else if (item.target === 'finance') {
      const { data } = await supabase
        .from('transactions')
        .insert({
          user_id: userId,
          amount: item.amount,
          type: item.txType,
          category: item.category,
          description: item.description,
          date: item.date,
        })
        .select('id')
        .single();
      if (data?.id) {
        const sign = item.txType === 'income' ? '+' : '-';
        lines.push(`💰 *Finance:* ${sign}$${item.amount.toFixed(2)} (${cleanMd(item.category)})`);
        undoButtons.push({ text: '🗑 Undo Tx', callback_data: `undo:transactions:${data.id}` });
      }
    } else if (item.target === 'note') {
      const { data } = await supabase
        .from('notes')
        .insert({
          user_id: userId,
          title: item.title,
          content: item.content,
          tags: ['telegram', 'brain-dump'],
        })
        .select('id')
        .single();
      if (data?.id) {
        lines.push(`📝 *Note:* ${cleanMd(item.title)}`);
        undoButtons.push({ text: '🗑 Undo Note', callback_data: `undo:notes:${data.id}` });
      }
    }
  }

  return {
    text: `⚡ *Routed ${lines.length} item${lines.length === 1 ? '' : 's'} into Evolve:*\n\n${lines.join('\n')}`,
    replyMarkup:
      undoButtons.length > 0 ? { inline_keyboard: [undoButtons.slice(0, 3)] } : undefined,
  };
}

/**
 * Executes a deterministic fast-path Telegram command across ALL Evolve modules
 * (`tasks`, `habits`, `finance`, `notes`, `exams`, `dopamine`, `planner`, `reminders`).
 * Returns `null` when the message should be escalated to the full AI Assistant.
 */
export async function handleFastTelegramCommand(
  supabase: SupabaseClient,
  userId: string,
  rawText: string,
  senderName: string,
  chatId?: string | number
): Promise<TelegramRichResponse | null> {
  const trimmed = rawText.trim();
  if (/^\/(?:newyear|2027|wrapped)(?:@\w+)?$/i.test(trimmed)) {
    const [countdown, stats, vaultRes] = await Promise.all([
      Promise.resolve(getNewYearCountdown()),
      computeWrapped2026Stats(supabase, userId),
      supabase
        .from('new_year_queued_plans')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('status', 'queued'),
    ]);
    const queuedCount = vaultRes.count ?? 0;
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://bibo-platform.vercel.app').replace(
      /\/+$/,
      ''
    );

    return {
      text: [
        countdown.isPostNewYear
          ? `🎆 *Happy New Year ${countdown.targetYear}, ${cleanMd(senderName)}!*`
          : `🎆 *Countdown to ${countdown.targetYear}: ${countdown.days}d ${countdown.hours}h ${countdown.minutes}m*`,
        '',
        ...(queuedCount > 0 && !countdown.isPostNewYear
          ? [
              `🔒 *2027 Midnight Vault:* ${queuedCount} plan(s) waiting safely — nothing enters 2026 until 00:00 on Jan 1, ${countdown.targetYear}!`,
              '',
            ]
          : []),
        '📊 *Your 2026 Wrapped Snapshot:*',
        `• Tasks completed: *${stats.tasksCompleted}*`,
        `• Habit check-ins: *${stats.habitCheckins}* across *${stats.totalHabits}* habits`,
        `• Deep focus: *${stats.focusMinutes} min* (${stats.studySessions} sessions)`,
        `• Notes written: *${stats.notesWritten}*`,
        '',
        `📄 *Tip:* Send any *2027 Year Plan PDF* here and I will lock it in for 00:00 Jan 1 (never cluttering 2026!) — or co-think with AI at ${siteUrl}/new-year`,
      ].join('\n'),
      replyMarkup: {
        inline_keyboard: [
          [
            { text: '🎯 Tasks', callback_data: 'cmd:/tasks' },
            { text: '🔥 Habits', callback_data: 'cmd:/habits' },
          ],
        ],
      },
    };
  }

  const cmd = parseTelegramCommand(rawText);

  if (cmd.kind === 'start' || cmd.kind === 'help') {
    return {
      text: buildTelegramWelcomeGuide(senderName, chatId),
      replyMarkup: DEFAULT_HOME_KEYBOARD,
    };
  }

  if (cmd.kind === 'balance') {
    const s = await fetchDashboardSummary(supabase, userId);
    const sign = s.netBalance >= 0 ? '' : '-';
    return {
      text: [
        '💰 *Financial Snapshot*',
        `• Net Balance: *${sign}$${Math.abs(s.netBalance).toFixed(2)}*`,
        `• Spent Today: *$${s.todaySpending.toFixed(2)}*`,
        `• Spent This Month: *$${s.monthlySpending.toFixed(2)}*`,
        `• Total Income: *$${s.totalIncome.toFixed(2)}*`,
        '',
        '_Tip: Send a photo of any receipt or type_ `spent 45 food`.',
      ].join('\n'),
      replyMarkup: {
        inline_keyboard: [[{ text: '🧪 XP Treat Budget', callback_data: 'cmd:/dopamine' }, { text: '📊 Status', callback_data: 'cmd:/status' }]],
      },
    };
  }

  if (cmd.kind === 'tasks') {
    const { openTasks } = await loadPrioritizedOpenTasks(supabase, userId);
    if (openTasks.length === 0) {
      return {
        text: '🎉 Zero open tasks right now! Reply `add <title>` to capture a new one.',
        replyMarkup: DEFAULT_HOME_KEYBOARD,
      };
    }
    const top = openTasks.slice(0, 6);
    const list = top
      .map((t, i) => `${i + 1}. ${cleanMd(t.title)} _(${t.priority})_`)
      .join('\n');
    const actionRow: TelegramInlineButton[] = top.slice(0, 4).map((t, i) => ({
      text: `✅ #${i + 1}`,
      callback_data: `done_id:${t.id}`,
    }));
    return {
      text: `🎯 *Top Open Tasks (${openTasks.length} total):*\n\n${list}\n\n_Tap a button below or reply_ \`done 1\`.`,
      replyMarkup: {
        inline_keyboard: [
          actionRow,
          [{ text: '📅 Today Plan', callback_data: 'cmd:/plan' }, { text: '🚨 Exams', callback_data: 'cmd:/exams' }],
        ],
      },
    };
  }

  if (cmd.kind === 'habits') {
    const todayStr = getDateStrInTimeZone('Africa/Cairo');
    const [{ data: habits }, { data: todayLogs }] = await Promise.all([
      supabase
        .from('habits')
        .select('id, name, icon')
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
      supabase
        .from('habit_logs')
        .select('habit_id')
        .eq('user_id', userId)
        .eq('completed_at', todayStr),
    ]);

    const allHabits = (habits as Array<{ id: string; name: string; icon?: string | null }>) || [];
    if (allHabits.length === 0) {
      return {
        text: '🌱 No habits yet. Reply `habit Drink Water` to start and log your first habit!',
        replyMarkup: DEFAULT_HOME_KEYBOARD,
      };
    }

    const doneSet = new Set(((todayLogs as Array<{ habit_id: string }>) || []).map((l) => l.habit_id));
    const lines = allHabits.map((h) => {
      const done = doneSet.has(h.id);
      return `${done ? '✅' : '⬜'} ${h.icon || '🎯'} ${cleanMd(h.name)}`;
    });

    const toggleButtons: TelegramInlineButton[][] = [];
    const pending = allHabits.filter((h) => !doneSet.has(h.id)).slice(0, 6);
    for (let i = 0; i < pending.length; i += 2) {
      toggleButtons.push(
        pending.slice(i, i + 2).map((h) => ({
          text: `✅ ${h.name.slice(0, 18)}`,
          callback_data: `habit_id:${h.id}`,
        }))
      );
    }
    toggleButtons.push([{ text: '📊 Status', callback_data: 'cmd:/status' }]);

    return {
      text: `🔥 *Habits Today (${doneSet.size}/${allHabits.length}):*\n\n${lines.join('\n')}`,
      replyMarkup: { inline_keyboard: toggleButtons },
    };
  }

  if (cmd.kind === 'exams') {
    const { openTasks, folders, countdowns } = await loadPrioritizedOpenTasks(supabase, userId);
    const survival = computeExamSurvivalState({ folders, tasks: openTasks, countdowns });
    if (survival.urgentExams.length === 0) {
      return {
        text: '😌 No exams within the next 5 days! All clear on the Exam Survival radar.',
        replyMarkup: DEFAULT_HOME_KEYBOARD,
      };
    }

    const lines = survival.urgentExams.slice(0, 4).map((e) => {
      const when = e.daysLeft === 0 ? 'TODAY' : e.daysLeft === 1 ? 'TOMORROW' : `${e.daysLeft}d left`;
      return `• *${cleanMd(e.folder.name)}* (${when}) — ${e.remainingTasks.length} remaining`;
    });

    if (survival.criticalLessons.length > 0) {
      lines.push('', '🎯 *Critical Next Lessons:*');
      survival.criticalLessons.forEach((l, i) => lines.push(`${i + 1}. ${cleanMd(l.title)}`));
    }

    return {
      text: `🚨 *Exam Survival Radar:*\n\n${lines.join('\n')}`,
      replyMarkup: {
        inline_keyboard: [[{ text: '🎯 Open Tasks', callback_data: 'cmd:/tasks' }, { text: '📅 Today Plan', callback_data: 'cmd:/plan' }]],
      },
    };
  }

  if (cmd.kind === 'dopamine') {
    const win = getWeeklyReviewWindow();
    const [{ data: tasks }, { data: schedule }, { data: logs }, { data: txs }] = await Promise.all([
      supabase
        .from('tasks')
        .select('status, priority, completed_at, updated_at')
        .eq('user_id', userId)
        .eq('status', 'done')
        .gte('updated_at', win.weekStartIso),
      supabase
        .from('daily_schedule_items')
        .select('is_completed, session_type, date, actual_duration_minutes, duration_minutes')
        .eq('user_id', userId)
        .eq('is_completed', true)
        .gte('date', win.startDateStr)
        .lte('date', win.endDateStr),
      supabase
        .from('habit_logs')
        .select('completed_at')
        .eq('user_id', userId)
        .gte('completed_at', win.startDateStr)
        .lte('completed_at', win.endDateStr),
      supabase
        .from('transactions')
        .select('type, category, amount, date')
        .eq('user_id', userId)
        .gte('date', win.startDateStr)
        .lte('date', win.endDateStr),
    ]);

    const summary = calculateDopamineEconomy({
      tasks: (tasks as any[]) || [],
      scheduleItems: (schedule as any[]) || [],
      habitLogs: (logs as any[]) || [],
      transactions: (txs as any[]) || [],
    });

    return {
      text: [
        `🧪 *Dopamine Economy (7-Day Score)*`,
        `🏆 *Tier:* ${summary.tier.name} (*${summary.totalXp} XP*)`,
        `🎁 *Remaining Fun Budget:* *$${summary.remainingFunAmount.toFixed(2)}* _(Earned $${summary.unlockedAmount.toFixed(2)} − Spent $${summary.spentFunAmount.toFixed(2)})_`,
        '',
        `• Tasks Done: ${summary.tasksCompletedCount} (+${summary.tasksXp} XP)`,
        `• Deep Focus: ${summary.focusMinutes}m (+${summary.focusXp} XP)`,
        `• Habits Kept: ${summary.habitCheckinsCount} (+${summary.habitsXp} XP)`,
      ].join('\n'),
      replyMarkup: DEFAULT_HOME_KEYBOARD,
    };
  }

  if (cmd.kind === 'plan') {
    const todayStr = getDateStrInTimeZone('Africa/Cairo');
    if (cmd.generate) {
      const { toolResult } = await executeAgentTool(
        supabase,
        userId,
        senderName,
        'generate_daily_plan',
        { date: todayStr }
      );
      if (!toolResult?.success) {
        return { text: `⚠️ ${toolResult?.message || 'Could not generate today plan.'}` };
      }
    }

    const { data: blocks } = await supabase
      .from('daily_schedule_items')
      .select('start_time, end_time, title, session_type, is_completed')
      .eq('user_id', userId)
      .eq('date', todayStr)
      .order('start_time', { ascending: true });

    const list = (blocks as any[]) || [];
    if (list.length === 0) {
      return {
        text: `📅 *No study blocks planned yet for ${todayStr}.*`,
        replyMarkup: {
          inline_keyboard: [[{ text: '⚡ Auto-Generate Today Plan', callback_data: 'gen_plan' }]],
        },
      };
    }

    const lines = list.slice(0, 10).map((b) => {
      const icon = b.is_completed ? '✅' : b.session_type === 'break' ? '☕' : '📘';
      return `${icon} \`${b.start_time}-${b.end_time}\` ${cleanMd(b.title)}`;
    });

    return {
      text: `📅 *Schedule for ${todayStr}:*\n\n${lines.join('\n')}`,
      replyMarkup: {
        inline_keyboard: [
          [
            { text: '⚡ Re-Plan Day', callback_data: 'gen_plan' },
            { text: '🎯 Tasks', callback_data: 'cmd:/tasks' },
          ],
        ],
      },
    };
  }

  if (cmd.kind === 'notes_list') {
    let query = supabase
      .from('notes')
      .select('id, title, content, updated_at')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(6);

    if (cmd.query) {
      query = supabase
        .from('notes')
        .select('id, title, content, updated_at')
        .eq('user_id', userId)
        .or(`title.ilike.%${cmd.query}%,content.ilike.%${cmd.query}%`)
        .order('updated_at', { ascending: false })
        .limit(5);
    }

    const { data: notes } = await query;
    const rows = (notes as Array<{ id: string; title: string; content?: string }>) || [];
    if (rows.length === 0) {
      return {
        text: cmd.query
          ? `🔍 No notes found matching "${cleanMd(cmd.query)}".`
          : '📝 No notes saved yet. Reply `note <text>` to create one!',
      };
    }

    const lines = rows.map(
      (n) => `• *${cleanMd(n.title)}* — _${cleanMd((n.content || '').slice(0, 70)).replace(/\n/g, ' ')}_`
    );
    return {
      text: `📝 *${cmd.query ? `Notes matching "${cleanMd(cmd.query)}"` : 'Recent Notes'}:*\n\n${lines.join('\n')}`,
      replyMarkup: DEFAULT_HOME_KEYBOARD,
    };
  }

  if (cmd.kind === 'save_note') {
    const { data, error } = await supabase
      .from('notes')
      .insert({
        user_id: userId,
        title: cmd.title,
        content: cmd.content,
        tags: ['telegram'],
      })
      .select('id')
      .single();
    if (error) return { text: `⚠️ Could not save note: ${error.message}` };
    return {
      text: `📝 *Saved Note:* ${cleanMd(cmd.title)}\n_${cleanMd(cmd.content.slice(0, 140))}_`,
      replyMarkup: data?.id
        ? { inline_keyboard: [[{ text: '🗑 Undo Note', callback_data: `undo:notes:${data.id}` }]] }
        : undefined,
    };
  }

  if (cmd.kind === 'check_habit') {
    const { toolResult } = await executeAgentTool(supabase, userId, senderName, 'complete_habit', {
      habit_name: cmd.habitName,
    });
    if (!toolResult?.success) {
      return { text: `⚠️ ${toolResult?.error || 'Could not log habit.'}` };
    }
    return {
      text: `✅ *${cleanMd(toolResult.message || `Logged ${cmd.habitName}`)}*`,
      replyMarkup: { inline_keyboard: [[{ text: '🔥 View Habits', callback_data: 'cmd:/habits' }]] },
    };
  }

  if (cmd.kind === 'brain_dump') {
    return executeTelegramBrainDump(supabase, userId, cmd.text);
  }

  if (cmd.kind === 'remind') {
    const fireAt = new Date(Date.now() + cmd.delayMinutes * 60_000).toISOString();
    const key = `tg_reminder_${userId}_${Date.now()}`;
    const { error } = await supabase.from('scheduled_notifications').insert({
      user_id: userId,
      idempotency_key: key,
      title: `⏰ Reminder: ${cmd.message}`,
      message: `Scheduled via Telegram`,
      category: 'ai',
      action_url: '/tasks',
      scheduled_for: fireAt,
      status: 'pending',
    });
    if (error) return { text: `⚠️ Could not schedule reminder: ${error.message}` };
    return {
      text: `⏰ *Reminder Set!* In ${cmd.delayMinutes} minute(s) I'll alert you:\n_${cleanMd(cmd.message)}_`,
    };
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
    const text = await buildLiveChiefOfStaffBriefing(supabase, userId, mode, senderName);
    return { text, replyMarkup: DEFAULT_HOME_KEYBOARD };
  }

  if (cmd.kind === 'log_transaction') {
    const dateStr = getDateStrInTimeZone('Africa/Cairo');
    const { data, error } = await supabase
      .from('transactions')
      .insert({
        user_id: userId,
        amount: cmd.amount,
        type: cmd.txType,
        category: cmd.category,
        description: cmd.description,
        date: dateStr,
      })
      .select('id')
      .single();
    if (error) {
      return { text: `⚠️ Could not log transaction: ${error.message}` };
    }
    const verb = cmd.txType === 'income' ? 'Logged Income' : 'Logged Expense';
    return {
      text: `✅ *${verb}:* $${cmd.amount.toFixed(2)} under *${cmd.category}*\n_${cleanMd(cmd.description)}_ (${dateStr})`,
      replyMarkup: data?.id
        ? {
            inline_keyboard: [
              [
                { text: '🗑 Undo', callback_data: `undo:transactions:${data.id}` },
                { text: '💰 Balance', callback_data: 'cmd:/balance' },
              ],
            ],
          }
        : undefined,
    };
  }

  if (cmd.kind === 'add_task') {
    const { data, error } = await supabase
      .from('tasks')
      .insert({
        user_id: userId,
        title: cmd.title,
        priority: 'medium',
        status: 'todo',
      })
      .select('id')
      .single();
    if (error) {
      return { text: `⚠️ Could not add task: ${error.message}` };
    }
    return {
      text: `✅ *Added task:* ${cleanMd(cmd.title)}`,
      replyMarkup: data?.id
        ? {
            inline_keyboard: [
              [
                { text: '🗑 Undo', callback_data: `undo:tasks:${data.id}` },
                { text: '🎯 Tasks', callback_data: 'cmd:/tasks' },
              ],
            ],
          }
        : undefined,
    };
  }

  if (cmd.kind === 'complete_task') {
    const { openTasks } = await loadPrioritizedOpenTasks(supabase, userId);
    if (openTasks.length === 0) {
      return { text: '✅ You already have no open tasks left!' };
    }

    let target: Task | undefined;
    if (cmd.indexNumber !== null) {
      target = openTasks[cmd.indexNumber - 1];
    } else {
      const needle = cmd.selector.toLowerCase();
      target = openTasks.find((t) => t.title.toLowerCase().includes(needle));
    }

    if (!target) {
      return {
        text: `⚠️ Could not find open task matching "${cleanMd(cmd.selector)}". Send \`/tasks\` to see numbered items.`,
      };
    }

    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from('tasks')
      .update({ status: 'done', completed_at: nowIso, updated_at: nowIso })
      .eq('id', target.id)
      .eq('user_id', userId);

    if (error) {
      return { text: `⚠️ Could not complete task: ${error.message}` };
    }
    return {
      text: `✅ *Completed:* ${cleanMd(target.title)}`,
      replyMarkup: { inline_keyboard: [[{ text: '🎯 Remaining Tasks', callback_data: 'cmd:/tasks' }]] },
    };
  }

  return null;
}

/** Handles interactive inline keyboard button taps (`callback_query`) in Telegram. */
export async function handleTelegramCallbackQuery(
  token: string,
  supabase: SupabaseClient,
  userId: string,
  callbackQuery: any,
  senderName: string
): Promise<void> {
  const cbId = String(callbackQuery.id || '');
  const data = String(callbackQuery.data || '');
  const chatId = callbackQuery.message?.chat?.id;
  if (!chatId || !data) {
    if (cbId) await answerTelegramCallbackQuery(token, cbId);
    return;
  }

  if (data.startsWith('cmd:')) {
    const commandText = data.slice(4);
    await answerTelegramCallbackQuery(token, cbId);
    const resp = await handleFastTelegramCommand(supabase, userId, commandText, senderName, chatId);
    if (resp) {
      await sendTelegramMarkdown(token, chatId, resp.text, resp.replyMarkup);
    }
    return;
  }

  if (data.startsWith('done_id:')) {
    const taskId = data.slice(8);
    const nowIso = new Date().toISOString();
    const { data: taskRow } = await supabase
      .from('tasks')
      .update({ status: 'done', completed_at: nowIso, updated_at: nowIso })
      .eq('id', taskId)
      .eq('user_id', userId)
      .select('title')
      .maybeSingle();

    await answerTelegramCallbackQuery(
      token,
      cbId,
      taskRow ? `Completed: ${taskRow.title}` : 'Task updated'
    );
    const nextTasks = await handleFastTelegramCommand(supabase, userId, '/tasks', senderName, chatId);
    if (nextTasks) {
      await sendTelegramMarkdown(
        token,
        chatId,
        `✅ *Completed:* ${cleanMd(taskRow?.title || 'Task')}\n\n${nextTasks.text}`,
        nextTasks.replyMarkup
      );
    }
    return;
  }

  if (data.startsWith('habit_id:')) {
    const habitId = data.slice(9);
    const todayStr = getDateStrInTimeZone('Africa/Cairo');
    const { error } = await supabase.from('habit_logs').insert({
      habit_id: habitId,
      user_id: userId,
      completed_at: todayStr,
    });
    await answerTelegramCallbackQuery(token, cbId, error ? 'Already logged' : 'Habit checked!');
    const habitsResp = await handleFastTelegramCommand(supabase, userId, '/habits', senderName, chatId);
    if (habitsResp) {
      await sendTelegramMarkdown(token, chatId, habitsResp.text, habitsResp.replyMarkup);
    }
    return;
  }

  if (data === 'gen_plan') {
    await answerTelegramCallbackQuery(token, cbId, 'Generating AI study plan...');
    const planResp = await handleFastTelegramCommand(supabase, userId, '/genplan', senderName, chatId);
    if (planResp) {
      await sendTelegramMarkdown(token, chatId, planResp.text, planResp.replyMarkup);
    }
    return;
  }

  if (data.startsWith('undo:')) {
    const [, table, recordId] = data.split(':');
    const allowed = new Set(['tasks', 'transactions', 'notes']);
    if (allowed.has(table) && recordId) {
      const { error } = await supabase
        .from(table)
        .delete()
        .eq('id', recordId)
        .eq('user_id', userId);
      await answerTelegramCallbackQuery(token, cbId, error ? 'Undo failed' : 'Undone & deleted!');
      if (!error) {
        await sendTelegramMarkdown(token, chatId, `🗑 *Undone:* Removed ${table} entry.`);
      }
      return;
    }
  }

  await answerTelegramCallbackQuery(token, cbId);
}

/**
 * Transcribes an incoming Telegram Voice/Audio note using the smart bilingual audio
 * pipeline (Gemini Native Audio primary + Groq Whisper v3 & code-switching repair fallback)
 * with active task folder hints, then routes to fast commands, brain dump, or full AI.
 */
export async function handleTelegramVoiceMessage(
  token: string,
  supabase: SupabaseClient,
  userId: string,
  fileId: string,
  senderName: string,
  chatId: string | number
): Promise<{ handled: boolean; transcript: string }> {
  const [{ buffer, filePath }, { data: foldersData }] = await Promise.all([
    downloadTelegramFile(token, fileId),
    supabase
      .from('task_folders')
      .select('id, name')
      .eq('user_id', userId)
      .eq('is_archived', false),
  ]);

  const folderList = (foldersData as Array<{ id: string; name: string }>) || [];
  const folderNames = folderList.map((f) => f.name);

  const rawExt = (filePath.split('.').pop() || 'ogg').toLowerCase();
  // Telegram voice messages arrive as `.oga` (Ogg Opus container), which audio engines expect as `.ogg`
  const ext = rawExt === 'oga' ? 'ogg' : rawExt;
  const mime =
    ext === 'mp3'
      ? 'audio/mpeg'
      : ext === 'm4a' || ext === 'mp4'
      ? 'audio/mp4'
      : ext === 'wav'
      ? 'audio/wav'
      : ext === 'webm'
      ? 'audio/webm'
      : 'audio/ogg';
  const blob = new Blob([new Uint8Array(buffer)], { type: mime });
  const transcript = await transcribeAudioSmart(blob, `voice.${ext}`, { folderNames });

  if (!transcript) {
    await sendTelegramMarkdown(token, chatId, '🎤 Could not hear clear speech in that voice note.');
    return { handled: true, transcript: '' };
  }

  await sendTelegramMarkdown(token, chatId, `🎤 *Heard:* _"${cleanMd(transcript)}"_`);

  const fastResp = await handleFastTelegramCommand(supabase, userId, transcript, senderName, chatId);
  if (fastResp) {
    await sendTelegramMarkdown(token, chatId, fastResp.text, fastResp.replyMarkup);
    return { handled: true, transcript };
  }

  // Check if transcript looks like a multi-part brain dump (2+ structured routes)
  const brainDump = parseBrainDump(transcript, folderList);
  if (brainDump.items.length >= 2) {
    const bdResp = await executeTelegramBrainDump(supabase, userId, transcript);
    await sendTelegramMarkdown(token, chatId, bdResp.text, bdResp.replyMarkup);
    return { handled: true, transcript };
  }

  return { handled: false, transcript };
}

/**
 * Analyzes an incoming Telegram photo (automatically detecting Exam Tables,
 * Receipts, Notes/Documents, or Syllabi — or forced via caption keywords) using
 * Gemini Vision and saves structured items directly into Supabase.
 */
export async function handleTelegramPhotoMessage(
  token: string,
  supabase: SupabaseClient,
  userId: string,
  fileId: string,
  caption: string,
  chatId: string | number
): Promise<void> {
  const lowerCap = caption.toLowerCase();
  const requestedMode: VisionAnalysisMode = /(?:exam|exams|timetable|table|schedule|جدول|امتحان|امتحانات)/i.test(
    lowerCap
  )
    ? 'exam_table'
    : /\b(syllabus|course|lessons|curriculum|video|videos|lecture|lectures)\b|منهج|فيديو|فيديوهات|حصة|حصص|كورس/i.test(
        lowerCap
      )
    ? 'syllabus'
    : /\b(note|notes|doc|document|page|whiteboard|summary|scan)\b|ملخص|ورقة/i.test(lowerCap)
    ? 'document'
    : /\b(receipt|bill|invoice)\b|فاتورة|وصل/i.test(lowerCap)
    ? 'receipt'
    : 'auto';

  const { buffer, filePath } = await downloadTelegramFile(token, fileId);
  const ext = (filePath.split('.').pop() || 'jpg').toLowerCase();
  const mimeType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  const data = await analyzeImageWithGeminiVision(buffer.toString('base64'), mimeType, requestedMode);

  const resolvedMode: Exclude<VisionAnalysisMode, 'auto'> =
    requestedMode !== 'auto'
      ? requestedMode
      : data?.detected_type === 'exam_table' || Array.isArray(data?.exams)
      ? 'exam_table'
      : data?.detected_type === 'syllabus' || Array.isArray(data?.lessons)
      ? 'syllabus'
      : data?.detected_type === 'receipt' || Number(data?.amount) > 0
      ? 'receipt'
      : 'document';

  if (resolvedMode === 'exam_table') {
    const parsed = normalizeExamTableResult(data);
    if (parsed.exams.length === 0) {
      await sendTelegramMarkdown(
        token,
        chatId,
        '📸 Detected an exam schedule, but no clear subject + date rows could be read. Try taking a closer horizontal photo of the table!'
      );
      return;
    }

    const { data: existingFolders } = await supabase
      .from('task_folders')
      .select('id, name')
      .eq('user_id', userId)
      .eq('is_archived', false);

    const existingMap = new Map<string, string>(
      ((existingFolders as Array<{ id: string; name: string }>) || []).map((f) => [
        f.name.trim().toLowerCase(),
        f.id,
      ])
    );

    const formattedRows: string[] = [];

    for (const exam of parsed.exams) {
      const folderKey = exam.subject.trim().toLowerCase();
      let folderId = existingMap.get(folderKey) || null;

      if (folderId) {
        await supabase
          .from('task_folders')
          .update({ due_date: exam.date, updated_at: new Date().toISOString() })
          .eq('id', folderId)
          .eq('user_id', userId);
      } else {
        const { data: createdFolder } = await supabase
          .from('task_folders')
          .insert({
            user_id: userId,
            name: exam.subject,
            description: exam.location ? `Exam Location: ${exam.location}` : null,
            due_date: exam.date,
            color: exam.daysLeft <= 5 ? 'rose' : 'amber',
            icon: 'graduation-cap',
          })
          .select('id')
          .single();
        if (createdFolder?.id) {
          folderId = createdFolder.id;
          existingMap.set(folderKey, createdFolder.id);
        }
      }

      const taskDesc = [
        `Time: ${exam.startTime} (${exam.durationMinutes}m)`,
        exam.location ? `Location: ${exam.location}` : null,
        exam.notes || null,
      ]
        .filter(Boolean)
        .join(' · ');

      await Promise.all([
        supabase.from('tasks').insert({
          user_id: userId,
          folder_id: folderId,
          title: `Exam: ${exam.subject} (${exam.startTime})`,
          description: taskDesc || null,
          priority: exam.daysLeft >= 0 && exam.daysLeft <= 5 ? 'urgent' : 'high',
          difficulty: 'hard',
          estimated_duration: exam.durationMinutes,
          due_date: exam.date,
          status: 'todo',
        }),
        supabase.from('countdown_events').insert({
          user_id: userId,
          title: `${exam.subject} Exam`,
          target_date: exam.targetIso,
          category: 'exam',
          emoji: '🎓',
          color: exam.daysLeft <= 5 ? 'rose' : 'amber',
        }),
      ]);

      const countdownTag =
        exam.daysLeft < 0
          ? 'Past'
          : exam.daysLeft === 0
          ? 'TODAY'
          : exam.daysLeft === 1
          ? 'TOMORROW'
          : `${exam.daysLeft}d left`;
      const locTag = exam.location ? ` · 📍 ${cleanMd(exam.location)}` : '';
      formattedRows.push(
        `• *${cleanMd(exam.subject)}*\n  📅 \`${exam.date}\` ⏰ \`${exam.startTime}\` _(${countdownTag})_${locTag}`
      );
    }

    await sendTelegramMarkdown(
      token,
      chatId,
      `🎓 *${cleanMd(parsed.tableTitle)} — ${parsed.exams.length} Exam${parsed.exams.length === 1 ? '' : 's'} Synced!*\n\n${formattedRows.join('\n')}\n\n✅ _Created subject folders, exam tasks & dashboard countdowns._`,
      {
        inline_keyboard: [
          [
            { text: '🚨 Exam Radar', callback_data: 'cmd:/exams' },
            { text: '🎯 Open Tasks', callback_data: 'cmd:/tasks' },
          ],
        ],
      }
    );
    return;
  }

  if (resolvedMode === 'receipt') {
    const amount = Math.abs(Number(data?.amount) || 0);
    if (amount <= 0) {
      await sendTelegramMarkdown(
        token,
        chatId,
        '📸 Could not detect a valid total amount on that receipt. Try adding a clear photo or caption `note` to save it as a note!'
      );
      return;
    }
    const todayStr = getDateStrInTimeZone('Africa/Cairo');
    const safeDate =
      typeof data?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)
        ? data.date
        : todayStr;
    const vendorDesc = [data?.vendor, data?.description].filter(Boolean).join(' — ') || 'Receipt';
    const category = typeof data?.category === 'string' ? data.category : 'Other';

    const { data: inserted } = await supabase
      .from('transactions')
      .insert({
        user_id: userId,
        amount,
        type: 'expense',
        category,
        description: vendorDesc.slice(0, 120),
        date: safeDate,
      })
      .select('id')
      .single();

    await sendTelegramMarkdown(
      token,
      chatId,
      `🧾 *Receipt Scanned & Logged!*\n• *Amount:* -$${amount.toFixed(2)}\n• *Category:* ${cleanMd(category)}\n• *Details:* ${cleanMd(vendorDesc)}\n• *Date:* ${safeDate}`,
      inserted?.id
        ? {
            inline_keyboard: [
              [
                { text: '🗑 Undo Receipt', callback_data: `undo:transactions:${inserted.id}` },
                { text: '💰 Balance', callback_data: 'cmd:/balance' },
              ],
            ],
          }
        : undefined
    );
    return;
  }

  if (resolvedMode === 'document') {
    const title = String(data?.title || 'Scanned Telegram Note').slice(0, 100);
    const content = [data?.summary, data?.markdown_content].filter(Boolean).join('\n\n') || 'Scanned image note.';
    const tags = Array.isArray(data?.tags) ? data.tags.slice(0, 5) : ['telegram-scan'];

    const { data: inserted } = await supabase
      .from('notes')
      .insert({
        user_id: userId,
        title,
        content,
        tags,
      })
      .select('id')
      .single();

    await sendTelegramMarkdown(
      token,
      chatId,
      `📄 *Document Scanned to Notes!*\n*${cleanMd(title)}*\n\n_${cleanMd(String(data?.summary || '').slice(0, 220))}_`,
      inserted?.id
        ? { inline_keyboard: [[{ text: '🗑 Undo Note', callback_data: `undo:notes:${inserted.id}` }]] }
        : undefined
    );
    return;
  }

  // Syllabus photo mode
  const lessons = Array.isArray(data?.lessons) ? data.lessons.slice(0, 25) : [];
  if (lessons.length === 0) {
    await sendTelegramMarkdown(token, chatId, '📸 Could not extract structured lessons from that syllabus photo.');
    return;
  }

  const folderName = String(data?.folder_name || 'Scanned Course').slice(0, 80);
  const { data: folderRow } = await supabase
    .from('task_folders')
    .insert({
      user_id: userId,
      name: folderName,
      due_date: typeof data?.deadline === 'string' ? data.deadline : null,
      color: 'purple',
      icon: 'book',
    })
    .select('id')
    .single();

  if (folderRow?.id) {
    await supabase.from('tasks').insert(
      lessons.map((l: any) => ({
        user_id: userId,
        folder_id: folderRow.id,
        title: String(l.title || 'Lesson').slice(0, 180),
        priority: l.priority || 'medium',
        difficulty: l.difficulty || 'medium',
        estimated_duration: Number(l.estimated_duration) || 30,
        status: 'todo',
      }))
    );
  }

  await sendTelegramMarkdown(
    token,
    chatId,
    `🎓 *Syllabus Imported!*\nCreated folder *${cleanMd(folderName)}* with *${lessons.length} lessons*!`,
    { inline_keyboard: [[{ text: '🎯 View Tasks', callback_data: 'cmd:/tasks' }]] }
  );
}

/**
 * Handles an incoming Telegram Document upload (`.pdf`, `.md`, or `.txt` Year Plan
 * created by an external AI agent or user), extracts folders, tasks, and recurring
 * habits via Gemini Native PDF/text parsing, commits them into Supabase, and sends
 * an interactive confirmation summary back to Telegram.
 */
export async function handleTelegramDocumentMessage(
  token: string,
  supabase: SupabaseClient,
  userId: string,
  fileId: string,
  fileName: string,
  mimeType: string,
  fileSize: number,
  caption: string,
  chatId: string | number
): Promise<void> {
  const lowerName = (fileName || 'plan.pdf').toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();
  const isPdf = lowerMime === 'application/pdf' || lowerName.endsWith('.pdf');
  const isText =
    lowerMime.startsWith('text/') ||
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.md') ||
    lowerName.endsWith('.markdown');

  if (!isPdf && !isText) {
    await sendTelegramMarkdown(
      token,
      chatId,
      `📄 Unsupported file \`${cleanMd(fileName)}\`. Send a *.pdf*, *.md*, or *.txt* Year Plan document to import it into your 2027 Tasks & Habits.`
    );
    return;
  }

  if (fileSize > 15 * 1024 * 1024) {
    await sendTelegramMarkdown(
      token,
      chatId,
      '⚠️ That file exceeds the 15 MB PDF import limit. Try exporting a lighter PDF or splitting it.'
    );
    return;
  }

  await sendTelegramMarkdown(
    token,
    chatId,
    `📄 *Reading* _${cleanMd(fileName)}_ *and building your 2027 Tasks & Habits...*`
  );

  const { buffer } = await downloadTelegramFile(token, fileId);
  let blueprint: NewYearPlanBlueprint;

  if (isPdf) {
    blueprint = await parseNewYearPlanPdfWithGemini(buffer.toString('base64'), caption);
  } else {
    const rawText = buffer.toString('utf-8').slice(0, 16_000);
    const parsed = await generateStructuredJson<any>(
      `Convert this Year Plan text into JSON with:
{
  "vision_title": "string",
  "mantra": "string",
  "ai_coach_note": "string",
  "identity_shifts": ["string"],
  "folders": [{ "name": "string", "color": "blue|purple|emerald|amber|rose|cyan", "icon": "book|graduation-cap|folder|file-text|award", "description": "string", "due_date": "YYYY-MM-DD|null", "tasks": [{ "title": "string", "priority": "low|medium|high|urgent", "difficulty": "easy|medium|hard", "estimated_duration": 30, "due_date": "YYYY-MM-DD|null", "description": "string|null" }] }],
  "habits": [{ "name": "string", "frequency": "daily|weekly", "color": "emerald|blue|purple|amber|rose|cyan", "icon": "🔥", "description": "string|null" }]
}
Preserve Arabic/English text accurately.`,
      `${rawText}${caption ? `\n\nCaption notes: ${caption}` : ''}`,
      { strategy: 'reasoning', maxTokens: 4096 }
    );
    blueprint = normalizeNewYearBlueprint(parsed);
  }

  const totalTasks = blueprint.folders.reduce((acc, f) => acc + f.tasks.length, 0);
  if (totalTasks === 0 && blueprint.habits.length === 0) {
    await sendTelegramMarkdown(
      token,
      chatId,
      '📄 Read the PDF, but could not detect clear actionable tasks or habits inside it. Try adding a short caption describing what to extract!'
    );
    return;
  }

  const outcome = await queueOrCommitNewYearBlueprint(supabase, userId, blueprint, {
    saveNote: true,
    targetYear: 2027,
  });

  if (outcome.status === 'queued') {
    const folderCount = blueprint.folders.filter((f) => f.selected !== false).length;
    const habitCount = blueprint.habits.filter((h) => h.selected !== false).length;
    const folderNamesPreview = blueprint.folders
      .filter((f) => f.selected !== false)
      .slice(0, 5)
      .map((f) => `• 📁 ${cleanMd(f.name)} (${f.tasks.length} tasks)`)
      .join('\n');

    await sendTelegramMarkdown(
      token,
      chatId,
      [
        `🔒 *Locked in Your 2027 Midnight Vault: ${cleanMd(blueprint.vision_title)}*`,
        `_${cleanMd(blueprint.mantra)}_`,
        '',
        `⏳ Nothing was added to your 2026 Tasks or Habits yet!`,
        `At *00:00 on January 1, 2027* (${outcome.timezone}), Evolve will unlock *${folderCount} folder(s)*, *${totalTasks} task(s)*, and *${habitCount} habit(s)* automatically — and message you the complete kickoff list right here.`,
        ...(folderNamesPreview ? ['', '*Queued Folders:*', folderNamesPreview] : []),
      ].join('\n')
    );
    return;
  }

  const kickoffChunks = buildNewYearKickoffTelegramMessages('Friend', blueprint, 2027);
  for (let i = 0; i < kickoffChunks.length; i++) {
    await sendTelegramMarkdown(
      token,
      chatId,
      kickoffChunks[i],
      i === kickoffChunks.length - 1
        ? {
            inline_keyboard: [
              [
                { text: '🎯 Tasks', callback_data: 'cmd:/tasks' },
                { text: '🔥 Habits', callback_data: 'cmd:/habits' },
              ],
              ...(outcome.result?.noteId
                ? [[{ text: '🗑 Undo Saved Note', callback_data: `undo:notes:${outcome.result.noteId}` }]]
                : []),
            ],
          }
        : undefined
    );
  }
}
