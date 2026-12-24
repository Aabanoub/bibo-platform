import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildNewYearKickoffTelegramMessages,
  commitNewYearBlueprint,
  isNewYearStartedInTimezone,
  type QueuedNewYearPlanRecord,
} from '@/lib/new-year';
import { getConfiguredTelegramChatId, sendTelegramMarkdown } from '@/lib/telegram-client';

export interface ReleaseNewYearPlansSummary {
  checked: number;
  launched: number;
  telegramSent: number;
}

/**
 * Checks all queued New Year Transformation blueprints whose target year
 * has reached midnight `00:00:00` in the user's configured timezone.
 *
 * Uses an atomic `status: 'queued' -> 'launching'` claim so concurrent triggers
 * (e.g., 5-min cron + browser reload right at 00:00) never create duplicate
 * tasks/habits or send duplicate Telegram kickoff messages.
 */
export async function releaseDueNewYearPlans(
  supabase: SupabaseClient,
  botToken: string = process.env.TELEGRAM_BOT_TOKEN?.trim() || '',
  options: { onlyUserId?: string } = {}
): Promise<ReleaseNewYearPlansSummary> {
  let query = supabase
    .from('new_year_queued_plans')
    .select('*')
    .eq('status', 'queued');

  if (options.onlyUserId) {
    query = query.eq('user_id', options.onlyUserId);
  }

  const { data: rows, error } = await query;
  if (error || !rows || rows.length === 0) {
    return { checked: 0, launched: 0, telegramSent: 0 };
  }

  const now = new Date();
  let launched = 0;
  let telegramSentCount = 0;

  for (const row of rows as QueuedNewYearPlanRecord[]) {
    const targetYear = row.target_year || 2027;
    const tz = row.timezone || 'Africa/Cairo';
    if (!isNewYearStartedInTimezone(now, targetYear, tz)) {
      continue;
    }

    // Atomic lock: ensure only ONE caller launches this queued blueprint
    const nowIso = new Date().toISOString();
    const { data: claimed, error: claimErr } = await supabase
      .from('new_year_queued_plans')
      .update({ status: 'launching', updated_at: nowIso })
      .eq('id', row.id)
      .eq('status', 'queued')
      .select('*')
      .maybeSingle();

    if (claimErr || !claimed) {
      continue;
    }

    try {
      const result = await commitNewYearBlueprint(supabase, row.user_id, row.blueprint, {
        saveNote: row.save_note !== false,
      });

      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name, telegram_chat_id')
        .eq('id', row.user_id)
        .maybeSingle();

      const targetChatId = profile?.telegram_chat_id || getConfiguredTelegramChatId();
      const userName = profile?.full_name || 'Friend';

      let tgOk = false;
      if (botToken && targetChatId) {
        const chunks = buildNewYearKickoffTelegramMessages(userName, row.blueprint, targetYear);
        tgOk = true;
        for (const chunk of chunks) {
          const ok = await sendTelegramMarkdown(botToken, targetChatId, chunk);
          if (!ok) tgOk = false;
        }
        if (tgOk) telegramSentCount++;
      }

      // Create an idempotent celebratory in-app notification too
      await supabase
        .from('notifications')
        .insert({
          user_id: row.user_id,
          title: `🎆 Happy New Year ${targetYear}! Your Plan Is Live`,
          message: `Unlocked ${result.foldersCreated} folder(s), ${result.tasksCreated} tasks, and ${result.habitsCreated} habits for ${targetYear}.`,
          type: 'ai',
          action_url: '/tasks',
          event_id: `new_year_launch_${targetYear}_${row.id}`,
          is_read: false,
          created_at: nowIso,
        })
        .select('id')
        .maybeSingle();

      await supabase
        .from('new_year_queued_plans')
        .update({
          status: 'launched',
          launched_at: new Date().toISOString(),
          telegram_sent: tgOk,
          commit_summary: result,
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id);

      launched++;
    } catch (err) {
      console.error('[new-year-release] Failed to release queued blueprint:', err);
      // Roll back lock to 'queued' so the next cron/visit can retry cleanly
      await supabase
        .from('new_year_queued_plans')
        .update({ status: 'queued', updated_at: new Date().toISOString() })
        .eq('id', row.id)
        .eq('status', 'launching');
    }
  }

  return { checked: rows.length, launched, telegramSent: telegramSentCount };
}
