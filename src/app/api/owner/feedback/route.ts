import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { recordAuditLog } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';

/**
 * PATCH /api/owner/feedback
 * Updates feedback status (`new` | `reviewed` | `resolved` | `dismissed`) and owner notes.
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
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    const status = body?.status;
    const ownerNote = typeof body?.ownerNote === 'string' ? body.ownerNote.trim().slice(0, 600) : '';

    if (!id || !['new', 'reviewed', 'resolved', 'dismissed'].includes(status)) {
      return NextResponse.json({ error: 'Valid feedback `id` and `status` are required.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { error } = await admin
      .from('user_feedback')
      .update({
        status,
        owner_note: ownerNote,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (error) throw error;

    await recordAuditLog({
      actorEmail: user.email || 'owner',
      action: 'triage_feedback',
      targetType: 'feedback',
      targetId: id,
      details: { status },
    });

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('[api/owner/feedback PATCH] Error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to update feedback.' }, { status: 500 });
  }
}
