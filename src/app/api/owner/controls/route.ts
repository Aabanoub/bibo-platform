import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { getDateStrInTimeZone } from '@/lib/date-utils';
import {
  ALL_FEATURE_KEYS,
  broadcastPlatformControlsUpdate,
  getPlatformSettings,
  recordAuditLog,
  updatePlatformSettings,
  type PlatformSettings,
} from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';

/**
 * GET /api/owner/controls
 * Returns live platform settings, recent owner audit logs, error telemetry logs,
 * user feedback inbox entries, and today's aggregate AI usage counters.
 */
export async function GET() {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    if (!isOwnerUser(user)) {
      return NextResponse.json({ error: 'Forbidden. Owner access required.' }, { status: 403 });
    }

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const todayDate = getDateStrInTimeZone('Africa/Cairo', new Date());

    const [settings, auditRes, errorsRes, feedbackRes, usageRes] = await Promise.all([
      getPlatformSettings({ bypassCache: true }),
      admin
        .from('owner_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50),
      admin
        .from('app_error_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50),
      admin
        .from('user_feedback')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50),
      admin
        .from('user_daily_ai_usage')
        .select('user_id, chat_count, tools_count, media_count')
        .eq('usage_date', todayDate),
    ]);

    const usageRows = (usageRes.error ? [] : usageRes.data || []) as Array<{
      user_id: string;
      chat_count?: number;
      tools_count?: number;
      media_count?: number;
    }>;

    let chatRequests = 0;
    let toolRequests = 0;
    let mediaRequests = 0;
    for (const r of usageRows) {
      chatRequests += Number(r.chat_count || 0);
      toolRequests += Number(r.tools_count || 0);
      mediaRequests += Number(r.media_count || 0);
    }

    return NextResponse.json({
      ok: true,
      settings,
      featureDefinitions: ALL_FEATURE_KEYS,
      auditLogs: auditRes.error ? [] : auditRes.data || [],
      errorLogs: errorsRes.error ? [] : errorsRes.data || [],
      feedback: feedbackRes.error ? [] : feedbackRes.data || [],
      todayAiUsageSummary: {
        date: todayDate,
        activeAiUsers: usageRows.length,
        chatRequests,
        toolRequests,
        mediaRequests,
        totalRequests: chatRequests + toolRequests + mediaRequests,
      },
    });
  } catch (err) {
    console.error('[api/owner/controls GET] Error:', err);
    return NextResponse.json({ error: 'Failed to load owner controls.' }, { status: 500 });
  }
}

/**
 * PATCH /api/owner/controls
 * Updates live platform settings (`platform_settings`) and appends an entry to
 * `owner_audit_logs`.
 */
export async function PATCH(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    if (!isOwnerUser(user)) {
      return NextResponse.json({ error: 'Forbidden. Owner access required.' }, { status: 403 });
    }

    const body = (await req.json().catch(() => null)) as Partial<Omit<PlatformSettings, 'id'>> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid settings payload.' }, { status: 400 });
    }

    const updatedKeys = Object.keys(body);
    const updated = await updatePlatformSettings(body, user.email || 'owner');

    await recordAuditLog({
      actorEmail: user.email || 'owner',
      action: 'update_platform_settings',
      targetType: 'platform_settings',
      targetId: 'global',
      details: {
        updatedKeys,
        maintenance_mode: updated.maintenance_mode,
        signup_mode: updated.signup_mode,
        seasonal_override: updated.seasonal_override,
      },
    });

    await broadcastPlatformControlsUpdate();

    return NextResponse.json({ ok: true, settings: updated });
  } catch (err: any) {
    console.error('[api/owner/controls PATCH] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to update platform settings.' },
      { status: 500 }
    );
  }
}
