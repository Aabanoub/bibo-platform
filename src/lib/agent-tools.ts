import type { AgentToolSpec } from '@/lib/ai-providers';
import { freeWebSearch, generateStructuredJson } from '@/lib/ai-providers';
import { searchUserNotesRag, embedAndSaveNote } from '@/lib/notes-rag';
import { calculateSmartDistribution } from '@/lib/smart-distribution';
import { autoDistributeTasksToCalendar, generateDeterministicDailyPlan } from '@/lib/daily-planner';
import { getDateStrInTimeZone } from '@/lib/date-utils';
import { computeFinanceForecast } from '@/lib/ai-intelligence';
import { invalidateUserContextCache } from '@/lib/user-context';

const READ_ONLY_TOOLS = new Set([
  'search_notes',
  'get_tasks_and_folders',
  'web_search',
  'analyze_finance',
]);

export interface ActionExecuted {
  type: string;
  success: boolean;
  message: string;
  data?: any;
}

export const AGENT_TOOLS: AgentToolSpec[] = [
  // ── Read / Research / Memory Tools ────────────────────────────────────────
  {
    name: 'search_notes',
    description:
      'Search the user notes & Second Brain knowledge base semantically using pgvector + keyword matching.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search topic, question, or concept.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_tasks_and_folders',
    description:
      'Fetch live tasks and exam/subject folders filtered by folder name or task status.',
    parameters: {
      type: 'object',
      properties: {
        folder_name: { type: 'string', description: 'Optional folder/subject name filter.' },
        status: {
          type: 'string',
          enum: ['todo', 'in_progress', 'done', 'all'],
          description: 'Filter by task status (default todo).',
        },
      },
    },
  },
  {
    name: 'get_financial_insights',
    description:
      'Fetch detailed net balance, recent transactions, daily burn rate, and safe discretionary spend pace.',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Number of recent transactions to inspect (default 15).' },
      },
    },
  },
  {
    name: 'web_research',
    description:
      'Search the live web for factual verification, definitions, current dates, formulas, or study explanations.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Concise web search query.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'remember_fact',
    description:
      'Save a durable user fact, preference, study habit, goal, or constraint into long-term memory across future chats.',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Concise statement to remember about the user.' },
        category: {
          type: 'string',
          enum: ['preference', 'goal', 'study_habit', 'fact', 'constraint'],
          description: 'Memory category.',
        },
        importance: { type: 'number', description: 'Importance 1 (low) to 5 (critical). Default 3.' },
      },
      required: ['content'],
    },
  },

  // ── Write / Autonomous Platform Action Tools ──────────────────────────────
  {
    name: 'create_transaction',
    description: 'Record a financial expense or income transaction in the user Finance ledger.',
    parameters: {
      type: 'object',
      properties: {
        amount: { type: 'number', description: 'Positive numeric amount.' },
        type: { type: 'string', enum: ['expense', 'income'] },
        category: {
          type: 'string',
          description:
            'Food, Groceries, Transport, Utilities, Housing, Entertainment, Shopping, Health, Salary, Investment, or Other.',
        },
        description: { type: 'string', description: 'Short transaction description.' },
        date: { type: 'string', description: 'Optional YYYY-MM-DD local date.' },
      },
      required: ['amount', 'type', 'category', 'description'],
    },
  },
  {
    name: 'create_task',
    description: 'Create a new task or study item in the Tasks manager.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
        difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
        estimated_duration: { type: 'number', description: 'Duration in minutes (e.g. 30, 45, 60).' },
        due_date: { type: 'string', description: 'Optional YYYY-MM-DD deadline.' },
        folder_name: { type: 'string', description: 'Optional folder/subject name.' },
        description: { type: 'string' },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'Update an existing task title, priority, status, or reschedule its due date.',
    parameters: {
      type: 'object',
      properties: {
        task_title: { type: 'string', description: 'Existing task title (or partial match).' },
        new_title: { type: 'string' },
        priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
        status: { type: 'string', enum: ['todo', 'in_progress', 'done'] },
        due_date: { type: 'string', description: 'New YYYY-MM-DD due date.' },
      },
      required: ['task_title'],
    },
  },
  {
    name: 'complete_task',
    description: 'Mark an existing open task as completed (done) and sync any planned study block.',
    parameters: {
      type: 'object',
      properties: {
        task_title: { type: 'string', description: 'Task title or partial title.' },
      },
      required: ['task_title'],
    },
  },
  {
    name: 'delete_task',
    description: 'Delete a cancelled or duplicate task by matching its title.',
    parameters: {
      type: 'object',
      properties: {
        task_title: { type: 'string' },
      },
      required: ['task_title'],
    },
  },
  {
    name: 'create_note',
    description: 'Save a structured Markdown note in Notes and index it in semantic memory.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        content: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'update_note',
    description: 'Append new content to an existing note matching note_title.',
    parameters: {
      type: 'object',
      properties: {
        note_title: { type: 'string' },
        append_content: { type: 'string' },
      },
      required: ['note_title', 'append_content'],
    },
  },
  {
    name: 'complete_habit',
    description: 'Check off a daily/weekly habit for today (auto-creates if it does not exist yet).',
    parameters: {
      type: 'object',
      properties: {
        habit_name: { type: 'string' },
      },
      required: ['habit_name'],
    },
  },
  {
    name: 'distribute_tasks',
    description:
      'Create a folder (if needed) and evenly distribute sequenced lessons/tasks across days leading up to a deadline.',
    parameters: {
      type: 'object',
      properties: {
        folder_name: { type: 'string' },
        deadline: { type: 'string', description: 'Target deadline YYYY-MM-DD.' },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
              description: { type: 'string' },
            },
            required: ['title'],
          },
        },
      },
      required: ['deadline', 'tasks'],
    },
  },
  {
    name: 'smart_distribute_folder',
    description:
      'Rebalance pending tasks inside an existing folder sequentially across days up to a deadline.',
    parameters: {
      type: 'object',
      properties: {
        folder_name: { type: 'string' },
        folder_id: { type: 'string' },
        deadline: { type: 'string', description: 'Optional YYYY-MM-DD deadline.' },
      },
    },
  },
  {
    name: 'generate_daily_plan',
    description: 'Generate an AI-optimized time-blocked study/task schedule for a given date.',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Optional YYYY-MM-DD date (defaults to today).' },
      },
    },
  },
  {
    name: 'build_learning_curriculum',
    description:
      'Generate a complete step-by-step course/curriculum for any skill or topic the user wants to learn (e.g. AI, Math, Web Dev), create its folder with behavioral 2-minute start cues, and automatically distribute every lesson onto upcoming calendar days.',
    parameters: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Skill, course, or subject to learn.' },
        daily_minutes: { type: 'number', description: 'Minutes per day (default 45).' },
        target_weeks: { type: 'number', description: 'Duration in weeks (default 4).' },
        affinity: { type: 'string', enum: ['love', 'neutral', 'heavy'] },
      },
      required: ['topic'],
    },
  },
  {
    name: 'create_countdown',
    description: 'Create an exam or milestone countdown event on the dashboard.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        target_date: { type: 'string', description: 'YYYY-MM-DD or ISO datetime.' },
        category: { type: 'string', description: 'exam, milestone, event, trip, etc.' },
        emoji: { type: 'string' },
      },
      required: ['title', 'target_date'],
    },
  },
];

/**
 * Ensures the user has a row in the `profiles` table before executing write tools
 * that depend on profile existence or foreign-key constraints.
 *
 * @param supabase - Authenticated Supabase client.
 * @param userId - Authenticated user ID.
 * @param userName - Display name fallback for the profile row.
 * @returns Promise that resolves once the profile upsert completes.
 */
async function ensureProfile(supabase: any, userId: string, userName: string) {
  await supabase.from('profiles').upsert(
    {
      id: userId,
      full_name: userName || 'User',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
}

/**
 * Executes any read tool or autonomous write action against Supabase (scoped to the authenticated owner)
 * and invalidates the user's cached context whenever a write tool runs.
 *
 * @param supabase - Authenticated Supabase client.
 * @param userId - Owner user ID.
 * @param userName - User's display name for profile initialization.
 * @param toolName - Name of the agent tool to invoke (from `AGENT_TOOLS`).
 * @param args - Parsed JSON arguments supplied by the LLM.
 * @returns Promise resolving to `{ toolResult, executedAction }`.
 */
export async function executeAgentTool(
  supabase: any,
  userId: string,
  userName: string,
  toolName: string,
  args: Record<string, any>
): Promise<{ toolResult: any; executedAction?: ActionExecuted }> {
  const result = await executeAgentToolInternal(supabase, userId, userName, toolName, args);
  if (!READ_ONLY_TOOLS.has(toolName)) {
    invalidateUserContextCache(userId);
  }
  return result;
}

/**
 * Internal dispatcher that validates arguments, queries/mutates Supabase tables,
 * and formats structured `{ toolResult, executedAction }` payloads for each supported tool.
 *
 * @param supabase - Authenticated Supabase client.
 * @param userId - Owner user ID.
 * @param userName - User's display name.
 * @param toolName - Registered tool name.
 * @param args - Tool arguments object.
 * @returns Promise resolving to `{ toolResult, executedAction }`, catching exceptions cleanly.
 */
async function executeAgentToolInternal(
  supabase: any,
  userId: string,
  userName: string,
  toolName: string,
  args: Record<string, any>
): Promise<{ toolResult: any; executedAction?: ActionExecuted }> {
  try {
    // ── READ / RESEARCH TOOLS ────────────────────────────────────────────────
    if (toolName === 'search_notes') {
      const q = String(args.query || '').trim();
      const matches = await searchUserNotesRag(supabase, userId, q, 6);
      return {
        toolResult: {
          count: matches.length,
          matches: matches.map(
            /**
             * Formats a RAG note match into a compact summary slice for the LLM context window.
             * @param m - Retrieved note match with similarity score and source.
             * @returns Truncated note summary object.
             */
            (m) => ({
              title: m.title,
              source: m.source,
              similarity: Number(m.similarity.toFixed(2)),
              content: m.content.slice(0, 800),
            })
          ),
        },
      };
    }

    if (toolName === 'get_tasks_and_folders') {
      const statusFilter = args.status || 'todo';
      const folderFilter = args.folder_name ? String(args.folder_name).trim().toLowerCase() : '';

      const [{ data: folders }, { data: tasks }] = await Promise.all([
        supabase.from('task_folders').select('id, name, due_date').eq('user_id', userId),
        supabase
          .from('tasks')
          .select('id, title, priority, status, difficulty, estimated_duration, due_date, folder_id')
          .eq('user_id', userId)
          .order('due_date', { ascending: true })
          .limit(60),
      ]);

      const folderMap = new Map<string, string>(
        (folders || []).map(
          /**
           * Maps a folder record into a `[id, name]` tuple for resolving task folder labels.
           * @param f - Raw folder row.
           * @returns Key-value pair `[f.id, f.name]`.
           */
          (f: any) => [f.id, f.name]
        )
      );

      const filtered = (tasks || []).filter(
        /**
         * Filters tasks by requested status and optional case-insensitive folder name substring.
         * @param t - Candidate task row.
         * @returns True if the task satisfies both filters.
         */
        (t: any) => {
          if (statusFilter !== 'all' && t.status !== statusFilter) return false;
          if (folderFilter) {
            const fname = (t.folder_id ? folderMap.get(t.folder_id) || '' : '').toLowerCase();
            if (!fname.includes(folderFilter)) return false;
          }
          return true;
        }
      );

      return {
        toolResult: {
          folders: (folders || []).map(
            /**
             * Shapes a folder row into `{ name, due_date }` for the tool output.
             * @param f - Folder row.
             * @returns Formatted folder summary.
             */
            (f: any) => ({
              name: f.name,
              due_date: f.due_date ? String(f.due_date).slice(0, 10) : null,
            })
          ),
          tasks: filtered.slice(0, 30).map(
            /**
             * Shapes a task row into a concise summary with resolved folder name.
             * @param t - Filtered task row.
             * @returns Formatted task summary object.
             */
            (t: any) => ({
              title: t.title,
              priority: t.priority,
              status: t.status,
              due_date: t.due_date ? String(t.due_date).slice(0, 10) : null,
              folder: t.folder_id ? folderMap.get(t.folder_id) || null : null,
            })
          ),
        },
      };
    }

    if (toolName === 'get_financial_insights') {
      const limit = Math.min(30, Math.max(1, Number(args.limit) || 15));
      const [{ data: tx }, { data: salaryPlan }] = await Promise.all([
        supabase
          .from('transactions')
          .select('amount, type, category, description, date')
          .eq('user_id', userId)
          .order('date', { ascending: false })
          .limit(200),
        supabase
          .from('salary_distribution_plans')
          .select('id, user_id, salary_amount, currency, frequency, schedule_config, allocations')
          .eq('user_id', userId)
          .maybeSingle(),
      ]);

      const rows = tx || [];
      let totalIncome = 0;
      let totalExpenses = 0;
      for (const r of rows) {
        const amt = Number(r.amount) || 0;
        if (r.type === 'income') totalIncome += amt;
        else totalExpenses += amt;
      }
      const forecast = computeFinanceForecast(rows as any, (salaryPlan as any) || null, null);
      return {
        toolResult: {
          totalIncome,
          totalExpenses,
          netBalance: totalIncome - totalExpenses,
          forecast,
          recentTransactions: rows.slice(0, limit),
        },
      };
    }

    if (toolName === 'web_research') {
      const searchRes = await freeWebSearch(String(args.query || ''));
      return { toolResult: searchRes };
    }

    if (toolName === 'remember_fact') {
      const content = String(args.content || '').trim();
      if (!content) {
        return { toolResult: { success: false, error: 'Empty memory content.' } };
      }
      const category = ['preference', 'goal', 'study_habit', 'fact', 'constraint'].includes(
        args.category
      )
        ? args.category
        : 'preference';
      const importance = Math.min(5, Math.max(1, Math.round(Number(args.importance) || 3)));

      const { data: existing } = await supabase
        .from('user_memories')
        .select('id, content')
        .eq('user_id', userId)
        .ilike('content', content)
        .limit(1);

      if (existing && existing.length > 0) {
        const action: ActionExecuted = {
          type: 'remember_fact',
          success: true,
          message: `Already remembered: "${content}"`,
        };
        return { toolResult: { success: true, alreadyExists: true }, executedAction: action };
      }

      const { error } = await supabase.from('user_memories').insert({
        user_id: userId,
        category,
        content: content.slice(0, 1000),
        importance,
      });

      if (error) {
        return { toolResult: { success: false, error: error.message } };
      }

      const action: ActionExecuted = {
        type: 'remember_fact',
        success: true,
        message: `Saved to memory: "${content}"`,
      };
      return { toolResult: { success: true, content, category }, executedAction: action };
    }

    // ── WRITE / AUTONOMOUS ACTION TOOLS ──────────────────────────────────────
    await ensureProfile(supabase, userId, userName);

    if (toolName === 'create_transaction') {
      const amount = Math.abs(parseFloat(args.amount) || 0);
      if (amount <= 0) {
        return { toolResult: { success: false, error: 'Amount must be positive.' } };
      }
      const type = args.type === 'income' ? 'income' : 'expense';
      const category = args.category || (type === 'income' ? 'Salary' : 'General');
      const description = args.description || (type === 'income' ? 'Income' : 'Expense');
      const date = args.date || getDateStrInTimeZone('Africa/Cairo');

      const { data, error } = await supabase
        .from('transactions')
        .insert({ user_id: userId, amount, type, category, description, date })
        .select()
        .single();

      if (error) {
        const fail: ActionExecuted = { type: 'create_transaction', success: false, message: error.message };
        return { toolResult: { success: false, error: error.message }, executedAction: fail };
      }

      const ok: ActionExecuted = {
        type: 'create_transaction',
        success: true,
        message: `Logged ${type === 'income' ? '+$' : '-$'}${amount.toFixed(2)} (${category}: ${description})`,
        data,
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'create_task') {
      const title = String(args.title || '').trim();
      if (!title) return { toolResult: { success: false, error: 'Task title is required.' } };
      const priority = ['urgent', 'high', 'medium', 'low'].includes(args.priority)
        ? args.priority
        : 'medium';
      const difficulty = ['easy', 'medium', 'hard'].includes(args.difficulty)
        ? args.difficulty
        : 'medium';
      const parsedDuration = Number(args.estimated_duration);
      const estimated_duration =
        Number.isFinite(parsedDuration) && parsedDuration > 0
          ? Math.round(parsedDuration)
          : 30;
      const due_date = args.due_date ? new Date(args.due_date).toISOString() : null;

      let folder_id: string | null = null;
      if (args.folder_name) {
        const rawFolder = String(args.folder_name).trim();
        const { data: fFound } = await supabase
          .from('task_folders')
          .select('id')
          .eq('user_id', userId)
          .ilike('name', `%${rawFolder}%`)
          .limit(1);
        folder_id = fFound?.[0]?.id || null;

        // Secondary fuzzy match: handles cases like "Arabic folder" -> folder "Arabic"
        if (!folder_id) {
          const strippedFolder = rawFolder
            .replace(/\b(folder|subject|course)\b|مجلد|فولدر/gi, '')
            .trim()
            .toLowerCase();
          const { data: allFolders } = await supabase
            .from('task_folders')
            .select('id, name')
            .eq('user_id', userId)
            .eq('is_archived', false);

          const candidate = ((allFolders as Array<{ id: string; name: string }>) || []).find(
            (f) => {
              const lowerName = f.name.trim().toLowerCase();
              return (
                lowerName === strippedFolder ||
                (strippedFolder.length >= 2 && lowerName.includes(strippedFolder)) ||
                (lowerName.length >= 2 && rawFolder.toLowerCase().includes(lowerName))
              );
            }
          );
          folder_id = candidate?.id || null;
        }
      }

      const { data, error } = await supabase
        .from('tasks')
        .insert({
          user_id: userId,
          folder_id,
          title,
          priority,
          difficulty,
          estimated_duration,
          status: 'todo',
          due_date,
          description: args.description || null,
        })
        .select()
        .single();

      if (error) {
        const fail: ActionExecuted = { type: 'create_task', success: false, message: error.message };
        return { toolResult: { success: false, error: error.message }, executedAction: fail };
      }

      const ok: ActionExecuted = {
        type: 'create_task',
        success: true,
        message: `Created task "${title}" [${priority.toUpperCase()}]`,
        data,
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'update_task') {
      const target = String(args.task_title || '').trim();
      if (!target) return { toolResult: { success: false, error: 'task_title is required.' } };

      const { data: matches } = await supabase
        .from('tasks')
        .select('id, title, status, priority')
        .eq('user_id', userId)
        .ilike('title', `%${target}%`)
        .order('created_at', { ascending: false })
        .limit(1);

      const task = matches?.[0];
      if (!task) {
        const fail: ActionExecuted = {
          type: 'update_task',
          success: false,
          message: `No task matching "${target}" found.`,
        };
        return { toolResult: fail, executedAction: fail };
      }

      const nowIso = new Date().toISOString();
      const patch: Record<string, any> = { updated_at: nowIso };
      if (args.new_title) patch.title = String(args.new_title).trim();
      if (['todo', 'in_progress', 'done'].includes(args.status)) {
        patch.status = args.status;
        if (args.status === 'done') patch.completed_at = nowIso;
      }
      if (['low', 'medium', 'high', 'urgent'].includes(args.priority)) {
        patch.priority = args.priority;
      }
      if (args.due_date) {
        patch.due_date = new Date(args.due_date).toISOString();
      }

      const { error } = await supabase
        .from('tasks')
        .update(patch)
        .eq('id', task.id)
        .eq('user_id', userId);

      if (error) {
        const fail: ActionExecuted = { type: 'update_task', success: false, message: error.message };
        return { toolResult: fail, executedAction: fail };
      }

      const ok: ActionExecuted = {
        type: 'update_task',
        success: true,
        message: `Updated task "${patch.title || task.title}"`,
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'complete_task') {
      const taskTitle = String(args.task_title || '').trim();
      if (!taskTitle) return { toolResult: { success: false, error: 'task_title is required.' } };

      const { data: candidates } = await supabase
        .from('tasks')
        .select('id, title')
        .eq('user_id', userId)
        .neq('status', 'done')
        .ilike('title', `%${taskTitle}%`)
        .limit(1);

      const matched = candidates?.[0];
      if (!matched) {
        const fail: ActionExecuted = {
          type: 'complete_task',
          success: false,
          message: `No open task matching "${taskTitle}" found.`,
        };
        return { toolResult: fail, executedAction: fail };
      }

      const nowIso = new Date().toISOString();
      const { error: updErr } = await supabase
        .from('tasks')
        .update({ status: 'done', completed_at: nowIso, updated_at: nowIso })
        .eq('id', matched.id)
        .eq('user_id', userId);

      if (updErr) {
        const fail: ActionExecuted = { type: 'complete_task', success: false, message: updErr.message };
        return { toolResult: fail, executedAction: fail };
      }

      await supabase
        .from('daily_schedule_items')
        .update({ is_completed: true, updated_at: nowIso })
        .eq('task_id', matched.id)
        .eq('user_id', userId);

      const ok: ActionExecuted = {
        type: 'complete_task',
        success: true,
        message: `Completed task "${matched.title}"`,
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'delete_task') {
      const taskTitle = String(args.task_title || '').trim();
      if (!taskTitle) return { toolResult: { success: false, error: 'task_title is required.' } };

      const { data: candidates } = await supabase
        .from('tasks')
        .select('id, title')
        .eq('user_id', userId)
        .ilike('title', `%${taskTitle}%`)
        .limit(1);

      const matched = candidates?.[0];
      if (!matched) {
        const fail: ActionExecuted = {
          type: 'delete_task',
          success: false,
          message: `No task matching "${taskTitle}" found.`,
        };
        return { toolResult: fail, executedAction: fail };
      }

      const { error } = await supabase
        .from('tasks')
        .delete()
        .eq('id', matched.id)
        .eq('user_id', userId);

      if (error) {
        const fail: ActionExecuted = { type: 'delete_task', success: false, message: error.message };
        return { toolResult: fail, executedAction: fail };
      }

      const ok: ActionExecuted = {
        type: 'delete_task',
        success: true,
        message: `Deleted task "${matched.title}"`,
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'create_note') {
      const title = String(args.title || '').trim() || 'Quick Note';
      const content = String(args.content || '');
      const tags = Array.isArray(args.tags) ? args.tags : [];

      const { data, error } = await supabase
        .from('notes')
        .insert({ user_id: userId, title, content, tags, is_pinned: false })
        .select()
        .single();

      if (error) {
        const fail: ActionExecuted = { type: 'create_note', success: false, message: error.message };
        return { toolResult: fail, executedAction: fail };
      }

      if (data?.id) {
        await embedAndSaveNote(supabase, userId, { id: data.id, title, content, tags }).catch(
          /**
           * Swallows embedding failures so note creation still succeeds if the embedding service is offline.
           * @returns `false` indicating background embedding did not complete.
           */
          () => false
        );
      }

      const ok: ActionExecuted = {
        type: 'create_note',
        success: true,
        message: `Saved note "${title}"`,
        data,
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'update_note') {
      const noteTitle = String(args.note_title || '').trim();
      const append = String(args.append_content || '').trim();
      if (!noteTitle || !append) {
        return { toolResult: { success: false, error: 'note_title and append_content are required.' } };
      }

      const { data: candidates } = await supabase
        .from('notes')
        .select('id, title, content, tags')
        .eq('user_id', userId)
        .ilike('title', `%${noteTitle}%`)
        .limit(1);

      const note = candidates?.[0];
      if (!note) {
        const fail: ActionExecuted = {
          type: 'update_note',
          success: false,
          message: `No note matching "${noteTitle}" found.`,
        };
        return { toolResult: fail, executedAction: fail };
      }

      const updatedContent = note.content ? `${note.content}\n\n${append}` : append;
      const { error } = await supabase
        .from('notes')
        .update({ content: updatedContent, updated_at: new Date().toISOString() })
        .eq('id', note.id)
        .eq('user_id', userId);

      if (error) {
        const fail: ActionExecuted = { type: 'update_note', success: false, message: error.message };
        return { toolResult: fail, executedAction: fail };
      }

      await embedAndSaveNote(supabase, userId, {
        id: note.id,
        title: note.title,
        content: updatedContent,
        tags: note.tags || [],
      }).catch(
        /**
         * Swallows re-embedding errors so appending to a note succeeds even without pgvector/Gemini availability.
         * @returns `false` indicating re-indexing did not complete.
         */
        () => false
      );

      const ok: ActionExecuted = {
        type: 'update_note',
        success: true,
        message: `Updated note "${note.title}"`,
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'complete_habit') {
      const habitName = String(args.habit_name || '').trim();
      if (!habitName) return { toolResult: { success: false, error: 'habit_name is required.' } };

      const { data: existingHabits } = await supabase
        .from('habits')
        .select('id, name')
        .eq('user_id', userId)
        .ilike('name', `%${habitName}%`)
        .limit(1);

      let habitId = existingHabits?.[0]?.id;
      const resolvedHabitName = existingHabits?.[0]?.name || habitName;

      if (!habitId) {
        const { data: newHabit, error: habitErr } = await supabase
          .from('habits')
          .insert({
            user_id: userId,
            name: habitName,
            frequency: 'daily',
            color: '#3B82F6',
          })
          .select()
          .single();

        if (habitErr) {
          const fail: ActionExecuted = { type: 'complete_habit', success: false, message: habitErr.message };
          return { toolResult: fail, executedAction: fail };
        }
        habitId = newHabit.id;
      }

      const todayDate = getDateStrInTimeZone('Africa/Cairo');
      const { data, error } = await supabase
        .from('habit_logs')
        .upsert(
          { user_id: userId, habit_id: habitId, completed_at: todayDate, notes: 'Logged via AI Agent' },
          { onConflict: 'habit_id,completed_at' }
        )
        .select()
        .single();

      if (error) {
        const fail: ActionExecuted = { type: 'complete_habit', success: false, message: error.message };
        return { toolResult: fail, executedAction: fail };
      }

      const ok: ActionExecuted = {
        type: 'complete_habit',
        success: true,
        message: `Marked habit "${resolvedHabitName}" as completed today!`,
        data,
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'distribute_tasks') {
      const { folder_name, deadline, tasks: rawTasks } = args;
      if (!Array.isArray(rawTasks) || rawTasks.length === 0) {
        const fail: ActionExecuted = {
          type: 'distribute_tasks',
          success: false,
          message: 'No tasks provided for smart distribution',
        };
        return { toolResult: fail, executedAction: fail };
      }

      let folderId: string | null = null;
      let folderNameStr = folder_name ? String(folder_name).trim() : '';

      if (folderNameStr) {
        const { data: existingFolders } = await supabase
          .from('task_folders')
          .select('id, name, due_date')
          .eq('user_id', userId)
          .ilike('name', folderNameStr)
          .limit(1);

        if (existingFolders && existingFolders.length > 0) {
          folderId = existingFolders[0].id;
          folderNameStr = existingFolders[0].name;
          if (!existingFolders[0].due_date && deadline) {
            await supabase
              .from('task_folders')
              .update({ due_date: new Date(deadline).toISOString() })
              .eq('id', folderId);
          }
        } else {
          const { data: newFolder } = await supabase
            .from('task_folders')
            .insert({
              user_id: userId,
              name: folderNameStr,
              due_date: deadline ? new Date(deadline).toISOString() : null,
              color: 'blue',
              icon: 'book',
            })
            .select()
            .single();
          if (newFolder) folderId = newFolder.id;
        }
      }

      const deadlineDate =
        deadline || getDateStrInTimeZone('Africa/Cairo', new Date(Date.now() + 7 * 86400000));
      const plan = calculateSmartDistribution(
        rawTasks.map(
          /**
           * Normalizes raw AI-supplied task objects with safe default title and priority before distribution.
           * @param t - Raw task input from tool arguments.
           * @returns Normalized task input ready for `calculateSmartDistribution`.
           */
          (t: any) => ({
            title: t.title?.trim() || 'Lesson',
            priority: ['urgent', 'high', 'medium', 'low'].includes(t.priority) ? t.priority : 'medium',
            description: t.description || null,
          })
        ),
        deadlineDate
      );

      const tasksToInsert = plan.schedule.map(
        /**
         * Converts a scheduled distribution item into a `tasks` table insert payload.
         * @param item - Distributed task entry with its assigned `suggestedDueDate`.
         * @returns Database insert record for `public.tasks`.
         */
        (item) => ({
          user_id: userId,
          folder_id: folderId,
          title: item.task.title,
          priority: item.task.priority || 'medium',
          status: 'todo',
          due_date: new Date(item.suggestedDueDate).toISOString(),
          description: item.task.description || null,
        })
      );

      const { data: insertedTasks, error: insertErr } = await supabase
        .from('tasks')
        .insert(tasksToInsert)
        .select();

      if (insertErr) {
        const fail: ActionExecuted = { type: 'distribute_tasks', success: false, message: insertErr.message };
        return { toolResult: fail, executedAction: fail };
      }

      await supabase.from('notifications').insert({
        user_id: userId,
        title: `✨ Smart Distributed ${insertedTasks.length} Tasks`,
        message: plan.summary,
        type: 'ai',
        action_url: '/tasks',
      });

      const ok: ActionExecuted = {
        type: 'distribute_tasks',
        success: true,
        message: `Smart distributed ${insertedTasks.length} tasks across ${plan.studyDays} days leading to ${plan.deadlineFormatted}. (~${plan.tasksPerDay} tasks/day)`,
        data: { count: insertedTasks.length, studyDays: plan.studyDays },
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'smart_distribute_folder') {
      const { folder_name, folder_id, deadline } = args;
      let folderQuery = supabase
        .from('task_folders')
        .select('id, name, due_date')
        .eq('user_id', userId);
      if (folder_id) folderQuery = folderQuery.eq('id', folder_id);
      else if (folder_name) folderQuery = folderQuery.ilike('name', `%${String(folder_name).trim()}%`);

      const { data: foldersFound } = await folderQuery.limit(1);
      const targetFolder = foldersFound?.[0];
      const targetDeadline = deadline || targetFolder?.due_date;

      if (!targetDeadline) {
        const fail: ActionExecuted = {
          type: 'smart_distribute_folder',
          success: false,
          message: 'Please specify an exam/deadline date to distribute tasks across.',
        };
        return { toolResult: fail, executedAction: fail };
      }

      const { data: folderTasks } = await supabase
        .from('tasks')
        .select('id, title, priority, difficulty, estimated_duration, status, due_date, created_at')
        .eq('user_id', userId)
        .eq('folder_id', targetFolder?.id || folder_id)
        .neq('status', 'done')
        .order('created_at', { ascending: true });

      if (!folderTasks || folderTasks.length === 0) {
        const fail: ActionExecuted = {
          type: 'smart_distribute_folder',
          success: false,
          message: 'No pending tasks found to distribute.',
        };
        return { toolResult: fail, executedAction: fail };
      }

      const plan = calculateSmartDistribution(folderTasks, targetDeadline);
      const nowIso = new Date().toISOString();
      // Batch all due-date updates concurrently to avoid N+1 sequential DB round trips
      await Promise.all(
        plan.schedule.map(
          /**
           * Persists the newly balanced due date for a single folder task.
           * @param item - Scheduled item pairing a task with its `suggestedDueDate`.
           * @returns Supabase update promise for that task row.
           */
          (item) =>
            supabase
              .from('tasks')
              .update({
                due_date: new Date(item.suggestedDueDate).toISOString(),
                updated_at: nowIso,
              })
              .eq('id', item.task.id)
        )
      );

      const ok: ActionExecuted = {
        type: 'smart_distribute_folder',
        success: true,
        message: `Balanced ${folderTasks.length} tasks in "${targetFolder?.name || 'Folder'}": ${plan.summary}`,
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'generate_daily_plan') {
      const targetDate = args?.date || getDateStrInTimeZone('Africa/Cairo');
      const [tasksRes, foldersRes, profRes] = await Promise.all([
        supabase
          .from('tasks')
          .select('id, user_id, folder_id, title, description, priority, difficulty, estimated_duration, status, due_date, created_at, updated_at')
          .eq('user_id', userId)
          .neq('status', 'done'),
        supabase
          .from('task_folders')
          .select('id, user_id, name, due_date, color, icon, affinity, is_archived')
          .eq('user_id', userId),
        supabase
          .from('profiles')
          .select('id, daily_start_time, daily_end_time, high_focus_start, high_focus_end, preferred_break_duration, max_daily_study_minutes, daily_mood, daily_mood_date, daily_hours_available')
          .eq('id', userId)
          .maybeSingle(),
      ]);

      const prof = profRes.data || {};
      const moodForDate =
        prof.daily_mood_date === targetDate ? prof.daily_mood : 'normal';
      const hoursForDate =
        prof.daily_mood_date === targetDate && prof.daily_hours_available
          ? Number(prof.daily_hours_available)
          : null;

      const plan = generateDeterministicDailyPlan({
        tasks: (tasksRes.data || []) as any[],
        folders: (foldersRes.data || []) as any[],
        existingSessions: [],
        preferences: {
          startTime: prof.daily_start_time || '08:00',
          endTime: prof.daily_end_time || '21:00',
          highFocusStart: prof.high_focus_start || '09:00',
          highFocusEnd: prof.high_focus_end || '12:00',
          preferredBreakDuration: prof.preferred_break_duration || 15,
          maxDailyStudyMinutes: prof.max_daily_study_minutes || 480,
        },
        targetDate,
        mood: moodForDate,
        availableHoursToday: hoursForDate,
      });

      await supabase
        .from('daily_schedule_items')
        .delete()
        .eq('user_id', userId)
        .eq('date', targetDate);

      if (plan.sessions.length > 0) {
        const payload = plan.sessions.map(
          /**
           * Maps a generated `DailyScheduleItem` into a `daily_schedule_items` row payload.
           * @param item - Planned task or break block.
           * @param idx - Zero-based display order index.
           * @returns Row payload for batch insertion into `daily_schedule_items`.
           */
          (item, idx) => ({
            user_id: userId,
            date: targetDate,
            task_id: item.task_id || null,
            session_type: item.session_type,
            start_time: item.start_time,
            end_time: item.end_time,
            duration_minutes: item.duration_minutes,
            title: item.title,
            difficulty: item.difficulty || 'medium',
            is_locked: false,
            is_completed: false,
            sort_order: idx,
          })
        );
        await supabase.from('daily_schedule_items').insert(payload);
      }

      const ok: ActionExecuted = {
        type: 'generate_daily_plan',
        success: true,
        message: `Daily plan generated for ${targetDate}: ${
          plan.sessions.filter(
            /**
             * Counts study sessions while excluding restorative break blocks from the summary total.
             * @param i - Scheduled session item.
             * @returns True if the item is not a `'break'`.
             */
            (i) => i.session_type !== 'break'
          ).length
        } study sessions scheduled.`,
        data: plan.overview,
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'create_countdown') {
      const title = String(args.title || '').trim();
      const target_date = args.target_date;
      if (!title || !target_date) {
        return { toolResult: { success: false, error: 'title and target_date are required.' } };
      }

      const { data, error } = await supabase
        .from('countdown_events')
        .insert({
          user_id: userId,
          title,
          target_date: new Date(target_date).toISOString(),
          category: args.category || 'event',
          emoji: args.emoji || '⏳',
          color: 'blue',
        })
        .select()
        .single();

      if (error) {
        const fail: ActionExecuted = { type: 'create_countdown', success: false, message: error.message };
        return { toolResult: fail, executedAction: fail };
      }

      const ok: ActionExecuted = {
        type: 'create_countdown',
        success: true,
        message: `Created countdown "${title}" for ${String(target_date).slice(0, 10)}`,
        data,
      };
      return { toolResult: ok, executedAction: ok };
    }

    if (toolName === 'build_learning_curriculum') {
      const topic = String(args?.topic || '').trim().slice(0, 300);
      if (!topic) {
        return { toolResult: { success: false, error: 'topic is required.' } };
      }
      const dailyMins = Math.min(180, Math.max(20, Number(args?.daily_minutes) || 45));
      const weeks = Math.min(12, Math.max(1, Number(args?.target_weeks) || 4));
      const affinity = ['love', 'neutral', 'heavy'].includes(args?.affinity) ? args.affinity : 'love';

      const parsed = await generateStructuredJson<any>(
        `Design a practical step-by-step course curriculum for "${topic}" (${dailyMins} min/day over ${weeks} weeks).
Return JSON:
{
  "course_title": "Concise course name",
  "overview": "1-2 sentence roadmap",
  "color": "purple",
  "lessons": [
    {
      "title": "Lesson 1: ...",
      "priority": "medium",
      "difficulty": "easy|medium|hard",
      "estimated_duration": ${dailyMins},
      "first_2_min_step": "Tiny 2-minute starter action",
      "notes": "Key concepts"
    }
  ]
}
Include 8-14 lessons in logical order.`,
        `Build full curriculum for: ${topic}`,
        { strategy: 'reasoning', temperature: 0.35, maxTokens: 3000 }
      );

      const { data: folderRow, error: fErr } = await supabase
        .from('task_folders')
        .insert({
          user_id: userId,
          name: String(parsed?.course_title || topic).slice(0, 80),
          description: parsed?.overview || null,
          color: 'purple',
          icon: 'graduation-cap',
          affinity,
        })
        .select('*')
        .single();

      if (fErr || !folderRow) {
        return { toolResult: { success: false, error: fErr?.message || 'Folder insert failed.' } };
      }

      const rawLessons = Array.isArray(parsed?.lessons) ? parsed.lessons.slice(0, 16) : [];
      const { data: insertedTasks } = await supabase
        .from('tasks')
        .insert(
          rawLessons.map((l: any, idx: number) => ({
            user_id: userId,
            folder_id: folderRow.id,
            title: String(l?.title || `Lesson ${idx + 1}`).slice(0, 180),
            description: [l?.first_2_min_step ? `🚀 First 2 min: ${l.first_2_min_step}` : '', l?.notes || '']
              .filter(Boolean)
              .join('\n\n') || null,
            priority: ['low', 'medium', 'high', 'urgent'].includes(l?.priority) ? l.priority : 'medium',
            difficulty: ['easy', 'medium', 'hard'].includes(l?.difficulty) ? l.difficulty : 'medium',
            estimated_duration: Math.min(180, Math.max(15, Number(l?.estimated_duration) || dailyMins)),
            status: 'todo',
          }))
        )
        .select('*');

      const dist = await autoDistributeTasksToCalendar({
        supabase,
        userId,
        tasks: (insertedTasks as any[]) || [],
        folders: [folderRow as any],
        dailyBudgetMinutes: dailyMins,
      });

      const ok: ActionExecuted = {
        type: 'build_learning_curriculum',
        success: true,
        message: `Built "${folderRow.name}" course with ${(insertedTasks || []).length} sequenced lessons and auto-scheduled them across ${dist.daysUsed} upcoming calendar days.`,
        data: { folderId: folderRow.id, lessonsCount: (insertedTasks || []).length, daysUsed: dist.daysUsed },
      };
      return { toolResult: ok, executedAction: ok };
    }

    return { toolResult: { success: false, error: `Unknown tool "${toolName}"` } };
  } catch (err: any) {
    console.error(`executeAgentTool (${toolName}) exception:`, err);
    return { toolResult: { success: false, error: err?.message || 'Tool failed' } };
  }
}
