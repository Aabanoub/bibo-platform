import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import {
  hydrateBroadcastTargeting,
  sanitizeBroadcastPayload,
  type PopupBroadcast,
} from '@/lib/broadcast-types';

export const dynamic = 'force-dynamic';

/**
 * Verifies the caller has an authenticated, owner-verified Supabase session.
 */
async function requireOwnerSession() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Unauthorized.' }, { status: 401 }),
    };
  }
  if (!isOwnerUser(user)) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Forbidden.' }, { status: 403 }),
    };
  }
  return { user, errorResponse: null };
}

/**
 * GET /api/broadcasts
 * Lists all saved popup broadcast campaigns for the owner studio.
 */
export async function GET() {
  try {
    const { errorResponse } = await requireOwnerSession();
    if (errorResponse) return errorResponse;

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { data, error } = await admin
      .from('popup_broadcasts')
      .select('*')
      .order('updated_at', { ascending: false });

    if (error) {
      console.error('[api/broadcasts GET] DB error:', error);
      return NextResponse.json({ error: 'Failed to load broadcasts.' }, { status: 500 });
    }
    const hydrated = ((data || []) as PopupBroadcast[]).map(hydrateBroadcastTargeting);
    return NextResponse.json({ broadcasts: hydrated });
  } catch (err) {
    console.error('[api/broadcasts GET] Error:', err);
    return NextResponse.json({ error: 'Failed to load broadcasts.' }, { status: 500 });
  }
}

/**
 * POST /api/broadcasts
 * Creates a new custom canvas popup broadcast campaign.
 */
export async function POST(request: NextRequest) {
  try {
    const { user, errorResponse } = await requireOwnerSession();
    if (errorResponse || !user) return errorResponse!;

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid broadcast payload.' }, { status: 400 });
    }

    const clean = sanitizeBroadcastPayload(body);
    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const nowIso = new Date().toISOString();

    let { data, error } = await admin
      .from('popup_broadcasts')
      .insert({
        ...clean,
        created_by: user.email || user.id,
        updated_at: nowIso,
      })
      .select('*')
      .single();

    // Backwards-compatible fallback when target_mode/target_config SQL columns haven't been migrated yet
    if (error && /target_mode|target_config|column/i.test(error.message || '')) {
      const { target_mode, target_config, background, ...rest } = clean;
      const fallbackBg = {
        ...background,
        __targeting: { target_mode, target_config },
      };
      const retry = await admin
        .from('popup_broadcasts')
        .insert({
          ...rest,
          background: fallbackBg,
          created_by: user.email || user.id,
          updated_at: nowIso,
        })
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      console.error('[api/broadcasts POST] DB error:', error);
      return NextResponse.json({ error: 'Failed to create broadcast.' }, { status: 500 });
    }

    return NextResponse.json(
      { ok: true, broadcast: hydrateBroadcastTargeting(data as PopupBroadcast) },
      { status: 201 }
    );
  } catch (err) {
    console.error('[api/broadcasts POST] Error:', err);
    return NextResponse.json({ error: 'Failed to create broadcast.' }, { status: 500 });
  }
}

/**
 * PUT /api/broadcasts
 * Updates an existing popup broadcast (layout, media, shapes, or active/paused state).
 */
export async function PUT(request: NextRequest) {
  try {
    const { errorResponse } = await requireOwnerSession();
    if (errorResponse) return errorResponse;

    const body = await request.json().catch(() => null);
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!id) {
      return NextResponse.json({ error: 'Missing broadcast ID.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin({ requireServiceRole: true });

    // Support lightweight publish/pause toggles without requiring full canvas re-send
    if (body.toggleOnly === true && typeof body.is_active === 'boolean') {
      const { data, error } = await admin
        .from('popup_broadcasts')
        .update({
          is_active: body.is_active,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        console.error('[api/broadcasts PUT toggle] DB error:', error);
        return NextResponse.json({ error: 'Failed to update broadcast status.' }, { status: 500 });
      }
      return NextResponse.json({
        ok: true,
        broadcast: hydrateBroadcastTargeting(data as PopupBroadcast),
      });
    }

    const clean = sanitizeBroadcastPayload(body);
    const nowIso = new Date().toISOString();

    let { data, error } = await admin
      .from('popup_broadcasts')
      .update({
        ...clean,
        updated_at: nowIso,
      })
      .eq('id', id)
      .select('*')
      .single();

    if (error && /target_mode|target_config|column/i.test(error.message || '')) {
      const { target_mode, target_config, background, ...rest } = clean;
      const fallbackBg = {
        ...background,
        __targeting: { target_mode, target_config },
      };
      const retry = await admin
        .from('popup_broadcasts')
        .update({
          ...rest,
          background: fallbackBg,
          updated_at: nowIso,
        })
        .eq('id', id)
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      console.error('[api/broadcasts PUT] DB error:', error);
      return NextResponse.json({ error: 'Failed to update broadcast.' }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      broadcast: hydrateBroadcastTargeting(data as PopupBroadcast),
    });
  } catch (err) {
    console.error('[api/broadcasts PUT] Error:', err);
    return NextResponse.json({ error: 'Failed to update broadcast.' }, { status: 500 });
  }
}

/**
 * DELETE /api/broadcasts?id=<uuid>
 * Deletes a broadcast campaign permanently.
 */
export async function DELETE(request: NextRequest) {
  try {
    const { errorResponse } = await requireOwnerSession();
    if (errorResponse) return errorResponse;

    const id = new URL(request.url).searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ error: 'Missing broadcast ID.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { error } = await admin.from('popup_broadcasts').delete().eq('id', id);
    if (error) {
      console.error('[api/broadcasts DELETE] DB error:', error);
      return NextResponse.json({ error: 'Failed to delete broadcast.' }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[api/broadcasts DELETE] Error:', err);
    return NextResponse.json({ error: 'Failed to delete broadcast.' }, { status: 500 });
  }
}
