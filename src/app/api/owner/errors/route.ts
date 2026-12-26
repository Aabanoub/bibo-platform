import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { recordAuditLog } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';

/**
 * PATCH /api/owner/errors
 * Marks an application error entry as resolved/unresolved, or purges all resolved entries.
 */
export async function PATCH(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    if (!isOwnerUser(user)) {
      return NextResponse.json({ error: 'Forbidden. Owner access required.' }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    const admin = getSupabaseAdmin({ requireServiceRole: true });

    if (body?.clearResolved) {
      const { error } = await admin.from('app_error_logs').delete().eq('resolved', true);
      if (error) throw error;
      await recordAuditLog({
        actorEmail: user.email || 'owner',
        action: 'clear_resolved_errors',
        targetType: 'app_error_logs',
      });
      return NextResponse.json({ ok: true });
    }

    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    const resolved = body?.resolved !== false;
    if (!id) {
      return NextResponse.json({ error: 'Error log `id` is required.' }, { status: 400 });
    }

    const { error } = await admin
      .from('app_error_logs')
      .update({ resolved })
      .eq('id', id);

    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('[api/owner/errors PATCH] Error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to update error log.' }, { status: 500 });
  }
}
