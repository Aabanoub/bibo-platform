import type { SupabaseClient } from '@supabase/supabase-js';
import { getDateStrInTimeZone } from '@/lib/date-utils';
import { searchUserNotesRag, type RagNoteMatch } from '@/lib/notes-rag';
import {
  computeDurationCalibration,
  computeFinanceForecast,
  type DurationCalibrationSummary,
  type FinanceForecastInsights,
} from '@/lib/ai-intelligence';

export interface UserPlatformData {
  totalIncome: number;
  totalExpenses: number;
  netBalance: number;
  recentTransactions: {
    amount: number;
    type: 'income' | 'expense';
    category?: string | null;
    description?: string | null;
    date: string;
  }[];
  tasks: {
    title: string;
    priority: string;
    status: string;
    due_date?: string | null;
  }[];
  habits: {
    name: string;
    frequency: string;
    completedToday?: boolean;
  }[];
  notes: {
    title: string;
    tags?: string[];
    is_pinned?: boolean;
    snippet?: string;
  }[];
  ragNotes?: RagNoteMatch[];
  calibration?: DurationCalibrationSummary;
  financeForecast?: FinanceForecastInsights;
  folders?: {
    name: string;
    due_date?: string | null;
  }[];
  memories?: {
    id?: string;
    category: string;
    content: string;
    importance: number;
  }[];
}

const CONTEXT_CACHE_TTL_MS = 20_000;
const baseContextCache = new Map<
  string,
  { data: Omit<UserPlatformData, 'ragNotes'>; expiresAt: number }
>();

/**
 * Invalidate cached user platform context after AI tool or user mutations.
 */
export function invalidateUserContextCache(userId: string): void {
  baseContextCache.delete(userId);
}

/**
 * Fetch the user's real-time platform data (Finance, Tasks, Habits, Notes + Semantic RAG, Folders, Schedule Calibration)
 * to give the AI assistant full awareness of their digital cockpit.
 * Base snapshot is cached briefly per userId (20s TTL) while semantic RAG remains fresh per query.
 */
export async function fetchUserPlatformData(
  supabase: SupabaseClient,
  userId: string,
  userQuery?: string
): Promise<UserPlatformData> {
  const today = getDateStrInTimeZone('Africa/Cairo');

  try {
    const cached = baseContextCache.get(userId);
    if (cached && cached.expiresAt > Date.now()) {
      const ragMatches = userQuery
        ? await searchUserNotesRag(supabase, userId, userQuery, 4)
        : undefined;
      return {
        ...cached.data,
        ragNotes: ragMatches,
      };
    }

    const [
      txRes,
      tasksRes,
      habitsRes,
      habitLogsRes,
      notesRes,
      foldersRes,
      scheduleRes,
      salaryPlanRes,
      memoriesRes,
      ragMatches,
    ] =
      await Promise.all([
        supabase
          .from('transactions')
          .select('amount, type, category, description, date')
          .eq('user_id', userId)
          .order('date', { ascending: false })
          .limit(200),
        supabase
          .from('tasks')
          .select('title, priority, status, due_date')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(40),
        supabase.from('habits').select('id, name, frequency').eq('user_id', userId),
        supabase
          .from('habit_logs')
          .select('habit_id')
          .eq('user_id', userId)
          .eq('completed_at', today),
        supabase
          .from('notes')
          .select('title, tags, is_pinned, content')
          .eq('user_id', userId)
          .order('updated_at', { ascending: false })
          .limit(10),
        supabase
          .from('task_folders')
          .select('name, due_date')
          .eq('user_id', userId)
          .order('due_date', { ascending: true }),
        supabase
          .from('daily_schedule_items')
          .select('session_type, duration_minutes, actual_duration_minutes, difficulty, is_completed')
          .eq('user_id', userId)
          .eq('is_completed', true)
          .limit(80),
        supabase
          .from('salary_distribution_plans')
          .select('id, user_id, salary_amount, currency, frequency, schedule_config, allocations')
          .eq('user_id', userId)
          .maybeSingle(),
        supabase
          .from('user_memories')
          .select('id, category, content, importance')
          .eq('user_id', userId)
          .order('importance', { ascending: false })
          .order('updated_at', { ascending: false })
          .limit(12)
          .then(
            (r) => r,
            () => ({ data: [] })
          ),
        userQuery ? searchUserNotesRag(supabase, userId, userQuery, 4) : Promise.resolve([]),
      ]);

    const rawTx = txRes.data ?? [];
    const transactions = rawTx.map((t: any) => ({
      amount: Number(t.amount) || 0,
      type: (t.type as 'income' | 'expense') || 'expense',
      category: t.category,
      description: t.description,
      date: t.date || today,
    }));

    const tasks = (tasksRes.data ?? []).map((t: any) => ({
      title: t.title || 'Untitled task',
      priority: t.priority || 'medium',
      status: t.status || 'todo',
      due_date: t.due_date,
    }));

    const habits = habitsRes.data ?? [];
    const completedHabitIds = new Set((habitLogsRes.data ?? []).map((l: any) => l.habit_id));
    const notes = (notesRes.data ?? []).map((n: any) => ({
      title: n.title || 'Untitled Note',
      tags: n.tags ?? [],
      is_pinned: n.is_pinned ?? false,
      snippet: n.content ? String(n.content).slice(0, 150) : '',
    }));

    const folders = (foldersRes?.data ?? []).map((f: any) => ({
      name: f.name || 'Untitled Folder',
      due_date: f.due_date,
    }));

    const memories = (memoriesRes?.data ?? []).map((m: any) => ({
      id: m.id,
      category: m.category || 'preference',
      content: m.content,
      importance: Number(m.importance) || 3,
    }));

    let totalIncome = 0;
    let totalExpenses = 0;

    for (const t of transactions) {
      if (t.type === 'income') totalIncome += t.amount;
      else if (t.type === 'expense') totalExpenses += t.amount;
    }

    const netBalance = totalIncome - totalExpenses;
    const calibration = computeDurationCalibration((scheduleRes?.data || []) as any);
    const financeForecast = computeFinanceForecast(rawTx as any, (salaryPlanRes?.data as any) || null, null);

    const baseData: Omit<UserPlatformData, 'ragNotes'> = {
      totalIncome,
      totalExpenses,
      netBalance,
      recentTransactions: transactions.slice(0, 15),
      tasks,
      habits: habits.map((h: any) => ({
        name: h.name,
        frequency: h.frequency,
        completedToday: completedHabitIds.has(h.id),
      })),
      notes,
      calibration,
      financeForecast,
      folders,
      memories,
    };

    baseContextCache.set(userId, {
      data: baseData,
      expiresAt: Date.now() + CONTEXT_CACHE_TTL_MS,
    });

    return {
      ...baseData,
      ragNotes: ragMatches,
    };
  } catch (err) {
    console.warn('fetchUserPlatformData warning:', err);
    return {
      totalIncome: 0,
      totalExpenses: 0,
      netBalance: 0,
      recentTransactions: [],
      tasks: [],
      habits: [],
      notes: [],
      folders: [],
      memories: [],
    };
  }
}

/**
 * Formats the platform data into an assertive prompt segment injected into the AI's instructions.
 */
export function formatContextPrompt(
  data: UserPlatformData,
  userName?: string,
  options: { compact?: boolean } = {}
): string {
  const { compact = false } = options;
  const currencyFmt = (n: number) =>
    `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const hasTransactions = data.recentTransactions.length > 0;
  const txSlice = compact ? data.recentTransactions.slice(0, 6) : data.recentTransactions;

  const txList = hasTransactions
    ? txSlice
        .map(
          (t) =>
            `- [${t.date}] ${t.type.toUpperCase()}: ${currencyFmt(t.amount)} (${t.category || 'General'}) - ${
              t.description || 'No description'
            }`
        )
        .join('\n')
    : 'No transactions recorded yet in the Finance tab.';

  const pendingTasks = data.tasks.filter((t) => t.status !== 'done');
  const completedTasks = data.tasks.filter((t) => t.status === 'done');
  const pendingSlice = compact ? pendingTasks.slice(0, 12) : pendingTasks;

  const pendingList = pendingSlice.length
    ? pendingSlice
        .map((t) => `- [Priority: ${t.priority.toUpperCase()}] "${t.title}" (Status: ${t.status})`)
        .join('\n')
    : 'No pending tasks right now.';

  const habitList = data.habits.length
    ? data.habits
        .map(
          (h) =>
            `- "${h.name}" (${h.frequency}): ${h.completedToday ? '✅ Done today' : '⬜ Not completed yet today'}`
        )
        .join('\n')
    : 'No habits configured yet.';

  const notesList = data.notes.length
    ? data.notes
        .map(
          (n) =>
            `- "${n.title}" ${n.is_pinned ? '📌' : ''} [Tags: ${(n.tags || []).join(', ') || 'none'}]`
        )
        .join('\n')
    : 'No notes created yet.';

  const ragSection =
    data.ragNotes && data.ragNotes.length > 0
      ? `\n🔎 SEMANTIC NOTE SEARCH HITS (Full Relevant Excerpts from User's Second Brain):\n${data.ragNotes
          .map(
            (n) =>
              `- ### "${n.title}" (${n.source}, score ${n.similarity.toFixed(2)})\n  ${n.content.replace(
                /\n+/g,
                '\n  '
              )}`
          )
          .join('\n')}\n`
      : '';

  const calibrationSection =
    data.calibration && data.calibration.totalSamples >= 2
      ? `\n⏱️ STUDY DURATION CALIBRATION:\n- ${data.calibration.headline}\n- Overall pace multiplier: ${data.calibration.overallBiasRatio}x across ${data.calibration.totalSamples} completed sessions.`
      : '';

  const forecastSection =
    data.financeForecast && data.financeForecast.monthlyExpenses > 0
      ? `\n📈 CFO MONTHLY FORECAST:\n- ${data.financeForecast.cfoHeadline}\n- Burn rate: ${currencyFmt(
          data.financeForecast.dailyBurnRate
        )}/day | Projected Month Spend: ${currencyFmt(
          data.financeForecast.projectedMonthExpenses
        )}${
          data.financeForecast.topCategory
            ? ` | Top Category: ${data.financeForecast.topCategory.name} (${data.financeForecast.topCategory.sharePct}%)`
            : ''
        }`
      : '';

  const folderList = (data.folders || []).length
    ? (data.folders || [])
        .map((f) => {
          const dueFmt = f.due_date
            ? new Date(f.due_date).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })
            : 'No exam date set';
          return `- 📁 Folder / Subject: "${f.name}" (Exam / Due Date: ${dueFmt})`;
        })
        .join('\n')
    : 'No exam / subject folders created yet.';

  const memorySection =
    data.memories && data.memories.length > 0
      ? `\n🧠 PERSISTENT LONG-TERM USER MEMORIES:\n${data.memories
          .map((m) => `- [${m.category.toUpperCase()}] ${m.content}`)
          .join('\n')}\n`
      : '';

  return `
================================================================================
CRITICAL CONTEXT FOR ${userName || 'User'}:
Today is ${new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })}.
${memorySection}
You have direct read/write tools connected to ${userName || 'the user'}'s live Evolve database. Live snapshot below:

📁 EXAM & SUBJECT FOLDERS (From Platform's Folders Database):
${folderList}

💰 LIVE FINANCIAL DATA (From Platform's Finance Database):
- Total Recorded Income: ${currencyFmt(data.totalIncome)}
- Total Recorded Expenses: ${currencyFmt(data.totalExpenses)}
- CURRENT NET BALANCE: ${currencyFmt(data.netBalance)}
- Number of Transactions: ${data.recentTransactions.length}
- Recent Transactions:
${txList}
${forecastSection}

📋 LIVE TASKS (From Platform's Tasks Database):
- Pending Tasks (${pendingTasks.length}):
${pendingList}
- Total Completed Tasks: ${completedTasks.length}
${calibrationSection}

🏃 LIVE HABITS (From Platform's Habits Database):
${habitList}

📝 LIVE NOTES (Recent Titles):
${notesList}
${ragSection}
STRICT INSTRUCTIONS FOR EVERY USER QUESTION:
1. IF THE USER ASKS ABOUT MONEY, BALANCE, EXPENSES, OR FORECASTS:
   ${
     hasTransactions
       ? `- State their exact Net Balance: **${currencyFmt(data.netBalance)}** (Total Income: ${currencyFmt(
           data.totalIncome
         )}, Total Expenses: ${currencyFmt(data.totalExpenses)}). Include CFO cashflow forecast when helpful.`
       : `- State clearly: **"Your current recorded net balance in the platform is $0.00 because you haven't added any transactions to the Finance tab yet. To start tracking your balance, go to the Finance page in the sidebar and click '+ Add Transaction' to record your income or expenses. Once you add them, I will automatically calculate and track your live balance here!"**`
   }
   - NEVER ask the user to upload spreadsheets or bank statements.
2. IF THE USER ASKS ABOUT PAST NOTES, STUDY CONCEPTS, TASKS, OR HABITS:
   - Ground your answers directly in the Semantic Note Search Hits and live Tasks/Habits above.
================================================================================
`;
}
