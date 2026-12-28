import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { toLocalDateStr } from '@/lib/date-utils';
import { buildMobileSyncSummary, hashMobileDeviceToken } from '@/lib/mobile-sync';
import type { CountdownEvent, Task, TaskFolder } from '@/types';

export const dynamic = 'force-dynamic';

/**
 * Resolves the paired user ID from `Authorization: Bearer ev_mob_...`
 * and updates `last_sync_at`.
 */
async function authenticateMobileBearer(req: NextRequest) {
  const auth = req.headers.get('authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const rawToken = match?.[1]?.trim() || '';
  if (!rawToken || !rawToken.startsWith('ev_mob_')) {
    return null;
  }

  const admin = getSupabaseAdmin({ requireServiceRole: true });
  const tokenHash = hashMobileDeviceToken(rawToken);
  const { data: tokenRow, error } = await admin
    .from('mobile_device_tokens')
    .select('id, user_id')
    .eq('token_hash', tokenHash)
    .single();

  if (error || !tokenRow?.user_id) return null;

  await admin
    .from('mobile_device_tokens')
    .update({ last_sync_at: new Date().toISOString() })
    .eq('id', tokenRow.id);

  return { admin, userId: tokenRow.user_id as string };
}

/**
 * GET /api/mobile/sync
 * Returns lightweight widget & notification payload for the paired Android user.
 */
export async function GET(req: NextRequest) {
  try {
    const authCtx = await authenticateMobileBearer(req);
    if (!authCtx) {
      return NextResponse.json({ error: 'Invalid or missing mobile token.' }, { status: 401 });
    }

    const { admin, userId } = authCtx;
    const now = new Date();
    const todayStr = toLocalDateStr(now);
    const lookbackIso = new Date(now.getTime() - 24 * 3_600_000).toISOString();

    const [profileRes, foldersRes, tasksRes, countdownsRes, habitsRes, habitLogsRes, notifRes] =
      await Promise.all([
        admin.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
        admin
          .from('task_folders')
          .select('id, user_id, name, description, due_date, color, icon, folder_type, affinity, is_archived, created_at, updated_at')
          .eq('user_id', userId)
          .eq('is_archived', false),
        admin
          .from('tasks')
          .select('id, user_id, folder_id, title, description, priority, difficulty, estimated_duration, status, due_date, reminder_at, reminder_sent, completed_at, created_at, updated_at')
          .eq('user_id', userId)
          .limit(300),
        admin
          .from('countdown_events')
          .select('id, title, target_date, category')
          .eq('user_id', userId),
        admin.from('habits').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        admin
          .from('habit_logs')
          .select('habit_id, completed_at')
          .eq('user_id', userId)
          .gte('completed_at', `${todayStr}T00:00:00`),
        admin
          .from('scheduled_notifications')
          .select('id, title, message, category, action_url, scheduled_for')
          .eq('user_id', userId)
          .lte('scheduled_for', now.toISOString())
          .gte('scheduled_for', lookbackIso)
          .order('scheduled_for', { ascending: false })
          .limit(8),
      ]);

    const doneHabitIds = new Set(
      ((habitLogsRes.data as Array<{ habit_id: string }>) || []).map((l) => l.habit_id)
    );

    const payload = buildMobileSyncSummary({
      userName: profileRes.data?.full_name || 'Friend',
      folders: (foldersRes.data as TaskFolder[]) || [],
      tasks: (tasksRes.data as Task[]) || [],
      countdowns:
        (countdownsRes.data as Pick<CountdownEvent, 'id' | 'title' | 'target_date' | 'category'>[]) ||
        [],
      habitsCount: habitsRes.count || 0,
      habitsDoneTodayCount: doneHabitIds.size,
      dueNotifications: notifRes.data || [],
      now,
    });

    return NextResponse.json(payload, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    console.error('[GET /api/mobile/sync] Error:', err);
    return NextResponse.json({ error: 'Mobile sync failed.' }, { status: 500 });
  }
}

/**
 * POST /api/mobile/sync
 * Supports completing a task directly from an interactive Android Home Screen widget.
 */
export async function POST(req: NextRequest) {
  try {
    const authCtx = await authenticateMobileBearer(req);
    if (!authCtx) {
      return NextResponse.json({ error: 'Invalid or missing mobile token.' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const completeTaskId =
      typeof body?.completeTaskId === 'string' ? body.completeTaskId.trim() : '';

    if (completeTaskId) {
      const nowIso = new Date().toISOString();
      const { error } = await authCtx.admin
        .from('tasks')
        .update({ status: 'done', completed_at: nowIso, updated_at: nowIso })
        .eq('id', completeTaskId)
        .eq('user_id', authCtx.userId);

      if (error) {
        return NextResponse.json({ error: 'Could not complete task.' }, { status: 500 });
      }
      return NextResponse.json({ ok: true, completedTaskId: completeTaskId });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    console.error('[POST /api/mobile/sync] Error:', err);
    return NextResponse.json({ error: 'Mobile sync action failed.' }, { status: 500 });
  }
}
