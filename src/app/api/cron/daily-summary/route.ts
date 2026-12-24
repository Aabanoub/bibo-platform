import { NextRequest, NextResponse } from 'next/server';
import { generatePlainText, getProviderKeys } from '@/lib/ai-providers';
import { getDateStrInTimeZone } from '@/lib/date-utils';
import { safeSecretEqual } from '@/lib/security-utils';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import {
  buildLiveChiefOfStaffBriefing,
  dispatchDueTelegramSchedules,
  getConfiguredTelegramChatId,
  sendTelegramMarkdown,
} from '@/lib/telegram-actions';
import { releaseDueNewYearPlans } from '@/lib/new-year-release';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
/**
 * Computes the UTC ISO start/end timestamps corresponding to "today" in the `Africa/Cairo` timezone.
 *
 * Uses UTC noon on the local date to derive the exact timezone offset (handling DST if any),
 * then returns `[midnight, midnight + 24h)` in ISO-8601 format along with the `YYYY-MM-DD` label.
 *
 * @returns Object `{ startISO, endISO, dateLabel }` for querying today's records.
 */
function todayRange() {
  const now = new Date();
  const tz = 'Africa/Cairo';
  const dateLabel = getDateStrInTimeZone(tz, now);
  // Compute UTC offset of target timezone at today's UTC noon to get exact local midnight bounds
  const [y, m, d] = dateLabel.split('-').map(Number);
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const tzParts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(utcNoon);
  const tzHour = Number(tzParts.find((p) => p.type === 'hour')?.value ?? '12');
  const tzMin = Number(tzParts.find((p) => p.type === 'minute')?.value ?? '0');
  const offsetMinutes = (tzHour - 12) * 60 + tzMin;

  const startMs = Date.UTC(y, m - 1, d, 0, 0, 0) - offsetMinutes * 60_000;
  const endMs = startMs + 86_400_000;
  return {
    startISO: new Date(startMs).toISOString(),
    endISO: new Date(endMs).toISOString(),
    dateLabel,
  };
}

// ---------------------------------------------------------------------------
// GET /api/cron/daily-summary
// ---------------------------------------------------------------------------
/**
 * Handles `GET /api/cron/daily-summary` to generate AI daily briefings for all users.
 *
 * Validates the `Authorization: Bearer <CRON_SECRET>` header and AI provider keys,
 * fetches all user profiles, and processes them in concurrent batches of 5.
 *
 * Side effects:
 * - Reads `profiles`, `tasks`, `transactions`, `habit_logs`, and `notifications` in Supabase.
 * - Calls `generatePlainText` (AI LLM) per user.
 * - Upserts rows in `daily_summaries` and inserts idempotent rows into `notifications`.
 *
 * @param req - Incoming Next.js cron request with `Authorization` header.
 * @returns JSON summary of processed users and per-user statuses, or an error response.
 */
export async function GET(req: NextRequest) {
  try {
    // ---- Verify cron secret ----
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret) {
      return NextResponse.json(
        { error: 'CRON_SECRET is not configured.' },
        { status: 500 },
      );
    }

    const authHeader = req.headers.get('authorization');
    if (!safeSecretEqual(`Bearer ${cronSecret}`, authHeader)) {
      return NextResponse.json(
        { error: 'Unauthorized.' },
        { status: 401 },
      );
    }

    // ---- Validate AI keys ----
    const keys = getProviderKeys();
    if (!keys.groq && !keys.cerebras && !keys.gemini && !keys.openrouter) {
      return NextResponse.json(
        { error: 'No AI API key configured.' },
        { status: 500 },
      );
    }

    const supabase = getSupabaseAdmin({ requireServiceRole: true });
    const modeParam = req.nextUrl.searchParams.get('mode');
    const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();

    // Fast path for 5-minute GitHub Actions / external scheduler hitting per-user Telegram schedules
    // AND releasing any queued New Year 2027 blueprints once midnight Jan 1 arrives in user's timezone
    if (modeParam === 'telegram_schedules') {
      const [dispatchRes, nyRes] = await Promise.all([
        tgToken ? dispatchDueTelegramSchedules(supabase, tgToken) : Promise.resolve({ checked: 0, sent: 0 }),
        releaseDueNewYearPlans(supabase, tgToken || ''),
      ]);
      return NextResponse.json({
        mode: 'telegram_schedules',
        ...dispatchRes,
        newYearReleased: nyRes,
      });
    }

    const { startISO, endISO, dateLabel } = todayRange();

    // ---- Fetch all users ----
    const { data: profiles, error: profilesError } = await supabase
      .from('profiles')
      .select('id, full_name');

    if (profilesError) {
      console.error('[daily-summary] profiles error:', profilesError);
      return NextResponse.json(
        { error: 'Failed to fetch profiles.' },
        { status: 500 },
      );
    }

    if (!profiles || profiles.length === 0) {
      return NextResponse.json({ message: 'No users found.', summaries: 0 });
    }

    // ---- Process users concurrently in bounded batches ----
    const results: { userId: string; status: string }[] = [];
    /**
     * Generates and stores a single user's daily summary briefing and notification.
     *
     * Queries today's completed tasks, financial transactions, and completed habits in parallel,
     * asks the AI to write a 3-5 paragraph briefing, upserts it into `daily_summaries`,
     * and creates a daily notification if one does not already exist for today.
     *
     * @param profile - User profile record containing `id` and optional `full_name`.
     * @returns Status object `{ userId, status }` (`'success'`, `'empty_response'`, `'save_error'`, or `'error'`).
     */
    const processUserSummary = async (profile: any): Promise<{ userId: string; status: string }> => {
      try {
        const userId = profile.id;
        const name = profile.full_name || 'Abanoub';

        // -- Fetch tasks, transactions, and habit completions in parallel --
        const [{ data: tasks }, { data: transactions }, { data: habits }] = await Promise.all([
          supabase
            .from('tasks')
            .select('title, updated_at')
            .eq('user_id', userId)
            .eq('status', 'done')
            .gte('updated_at', startISO)
            .lt('updated_at', endISO),
          supabase
            .from('transactions')
            .select('description, amount, type, category')
            .eq('user_id', userId)
            .gte('created_at', startISO)
            .lt('created_at', endISO),
          supabase
            .from('habit_logs')
            .select('habit_id, completed_at, habits(name)')
            .eq('user_id', userId)
            .eq('completed_at', dateLabel),
        ]);

        // -- Build prompt --
        const taskList =
          tasks && tasks.length > 0
            ? tasks.map((t) => `- ${t.title}`).join('\n')
            : 'No tasks completed today.';

        const txList =
          transactions && transactions.length > 0
            ? transactions
              .map(
                (t) =>
                  `- ${t.description ?? 'Transaction'}: ${t.type === 'expense' ? '-' : '+'}$${Math.abs(t.amount).toFixed(2)} (${t.category ?? 'uncategorized'})`,
              )
              .join('\n')
            : 'No transactions recorded today.';

        const habitList =
          habits && habits.length > 0
            ? habits
              .map(
                /**
                 * Formats a habit log entry into a bullet line using its joined habit name.
                 *
                 * @param h - Habit log row joined with `habits(name)`.
                 * @returns Markdown list item string for the prompt.
                 */
                (h) => {
                  const habitName =
                    (h as Record<string, unknown>).habits &&
                      typeof (h as Record<string, unknown>).habits === 'object'
                      ? ((h as Record<string, unknown>).habits as { name: string }).name
                      : `Habit ${h.habit_id}`;
                  return `- ${habitName}`;
                }
              )
              .join('\n')
            : 'No habits completed today.';

        const prompt = `
You are a personal AI assistant. Generate a friendly, concise daily summary/briefing for ${name} for ${dateLabel}.

Here is their data for today:

## Tasks Completed
${taskList}

## Financial Transactions
${txList}

## Habits Completed
${habitList}

Write a professional and motivational daily briefing (3-5 paragraphs). Include:
1. A greeting
2. Summary of accomplishments (tasks + habits)
3. Financial overview if there were transactions
4. When relevant, include a structured Markdown summary table (e.g. | Activity / Item | Category / Time | Status |)
5. An encouraging or actionable closing remark

Keep it warm, structured, and concise.
`.trim();

        let summary = '';
        try {
          const genRes = await generatePlainText('', prompt, {
            temperature: 0.7,
            strategy: 'reasoning',
          });
          summary = genRes.text;
        } catch {
          summary = '';
        }

        if (!summary) {
          return { userId, status: 'empty_response' };
        }

        // -- Save summary --
        const { error: saveError } = await supabase
          .from('daily_summaries')
          .upsert(
            {
              user_id: userId,
              date: dateLabel,
              summary,
              tasks_completed: tasks?.length ?? 0,
              transactions_count: transactions?.length ?? 0,
              habits_completed: habits?.length ?? 0,
              created_at: new Date().toISOString(),
            },
            { onConflict: 'user_id,date' },
          );

        if (saveError) {
          console.error(
            `[daily-summary] save error for user ${userId}:`,
            saveError,
          );
          return { userId, status: 'save_error' };
        }

        // -- Create notification (idempotent per user + day) --
        const summaryEventId = `daily_summary_${dateLabel}`;
        const { data: existingNotif } = await supabase
          .from('notifications')
          .select('id')
          .eq('user_id', userId)
          .eq('event_id', summaryEventId)
          .maybeSingle();

        const notifError = existingNotif
          ? null
          : (
              await supabase.from('notifications').insert({
                user_id: userId,
                title: `📋 Your Daily Summary for ${dateLabel}`,
                message: `You completed ${tasks?.length ?? 0} task(s) and ${habits?.length ?? 0} habit(s) today. Tap to read your full briefing.`,
                action_url: '/dashboard',
                event_id: summaryEventId,
                is_read: false,
                created_at: new Date().toISOString(),
              })
            ).error;

        if (notifError) {
          console.error(
            `[daily-summary] notification error for user ${userId}:`,
            notifError,
          );
        }

        return { userId, status: 'success' };
      } catch (userErr) {
        console.error(
          `[daily-summary] error for user ${profile.id}:`,
          userErr,
        );
        return { userId: profile.id, status: 'error' };
      }
    };

    const BATCH_SIZE = 5;
    for (let i = 0; i < profiles.length; i += BATCH_SIZE) {
      const batch = profiles.slice(i, i + BATCH_SIZE);
      const batchResults = await Promise.all(batch.map((p) => processUserSummary(p)));
      results.push(...batchResults);
    }

    const succeeded = results.filter((r) => r.status === 'success').length;

    // Optional Morning / Evening Telegram Chief of Staff + per-user scheduled Telegram messages + New Year midnight vault
    let telegramDispatched = false;
    let customSchedulesSent = 0;
    try {
      await releaseDueNewYearPlans(supabase, tgToken || '');
    } catch (nyErr) {
      console.warn('[daily-summary] New Year release warning:', nyErr);
    }
    if (tgToken) {
      try {
        const schedRes = await dispatchDueTelegramSchedules(supabase, tgToken);
        customSchedulesSent = schedRes.sent;
      } catch (schedErr) {
        console.warn('[daily-summary] Custom Telegram schedules warning:', schedErr);
      }
    }
    const tgChatId = getConfiguredTelegramChatId();
    if (tgToken && tgChatId && profiles.length > 0 && customSchedulesSent === 0) {
      try {
        const modeParam = req.nextUrl.searchParams.get('mode');
        const cairoHour = Number(
          new Intl.DateTimeFormat('en-US', {
            timeZone: 'Africa/Cairo',
            hour: 'numeric',
            hour12: false,
          }).format(new Date())
        );
        const mode: 'morning' | 'evening' =
          modeParam === 'morning' || modeParam === 'evening'
            ? modeParam
            : cairoHour >= 16
            ? 'evening'
            : 'morning';
        const ownerId = process.env.TELEGRAM_OWNER_USER_ID?.trim() || profiles[0].id;
        const ownerProfile = profiles.find((p: any) => p.id === ownerId) || profiles[0];
        const digest = await buildLiveChiefOfStaffBriefing(
          supabase,
          ownerId,
          mode,
          ownerProfile?.full_name || 'Boss'
        );
        telegramDispatched = await sendTelegramMarkdown(tgToken, tgChatId, digest);
      } catch (tgErr) {
        console.warn('[daily-summary] Telegram broadcast warning:', tgErr);
      }
    }

    return NextResponse.json({
      message: `Daily summaries generated for ${succeeded}/${profiles.length} users.`,
      date: dateLabel,
      telegramDispatched,
      customSchedulesSent,
      results,
    });
  } catch (err: unknown) {
    console.error('[daily-summary] Fatal error:', err);
    const message = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
