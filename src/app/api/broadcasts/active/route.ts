import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import {
  doesUserMatchBroadcastTarget,
  shouldDisplayBroadcast,
  stripBroadcastPrivateTargeting,
  type BroadcastViewerContext,
  type PopupBroadcast,
} from '@/lib/broadcast-types';

export const dynamic = 'force-dynamic';

/**
 * GET /api/broadcasts/active
 * Returns active popup broadcasts eligible to display to the currently
 * authenticated user, respecting audience targeting, schedule bounds, and
 * per-user dismissal state without exposing target lists to clients.
 */
export async function GET() {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ broadcasts: [] });
    }

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const [broadcastRes, dismissalRes, profileRes] = await Promise.all([
      admin
        .from('popup_broadcasts')
        .select('*')
        .eq('is_active', true)
        .order('updated_at', { ascending: false })
        .limit(25),
      admin
        .from('popup_broadcast_dismissals')
        .select('broadcast_id, dismissed_at')
        .eq('user_id', user.id),
      admin
        .from('profiles')
        .select('telegram_chat_id')
        .eq('id', user.id)
        .maybeSingle(),
    ]);

    if (broadcastRes.error) {
      return NextResponse.json({ broadcasts: [] });
    }

    const dismissalMap = new Map<string, string>(
      ((dismissalRes.data || []) as Array<{ broadcast_id: string; dismissed_at: string }>).map(
        (d) => [d.broadcast_id, d.dismissed_at]
      )
    );

    const nowMs = Date.now();
    const viewerCtx: BroadcastViewerContext = {
      id: user.id,
      email: user.email || null,
      provider: String(user.app_metadata?.provider || 'email').toLowerCase(),
      providers: Array.isArray(user.app_metadata?.providers)
        ? (user.app_metadata.providers as string[])
        : null,
      isVerified: Boolean(
        user.email_confirmed_at ||
          (user as { confirmed_at?: string | null }).confirmed_at
      ),
      createdAt: user.created_at || null,
      lastSignInAt: user.last_sign_in_at || null,
      hasTelegram: Boolean(
        profileRes.data?.telegram_chat_id &&
          String(profileRes.data.telegram_chat_id).trim()
      ),
      nowMs,
    };

    const visible = ((broadcastRes.data || []) as PopupBroadcast[])
      .filter(
        (b) =>
          shouldDisplayBroadcast(b, dismissalMap.get(b.id), nowMs) &&
          doesUserMatchBroadcastTarget(b, viewerCtx)
      )
      .map(stripBroadcastPrivateTargeting);

    return NextResponse.json({ broadcasts: visible });
  } catch (err) {
    console.error('[api/broadcasts/active GET] Error:', err);
    return NextResponse.json({ broadcasts: [] });
  }
}

/**
 * POST /api/broadcasts/active
 * Records that the signed-in user dismissed a broadcast popup so `once` and
 * `daily` delivery policies persist cleanly across devices.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const broadcastId =
      typeof body?.broadcastId === 'string' ? body.broadcastId.trim() : '';

    if (!broadcastId) {
      return NextResponse.json({ error: 'Missing broadcastId.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { error: dismissErr } = await admin.from('popup_broadcast_dismissals').upsert(
      {
        broadcast_id: broadcastId,
        user_id: user.id,
        dismissed_at: new Date().toISOString(),
      },
      { onConflict: 'broadcast_id,user_id' }
    );

    if (dismissErr) {
      console.error('[api/broadcasts/active POST] DB error:', dismissErr);
      return NextResponse.json({ error: 'Failed to dismiss popup.' }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[api/broadcasts/active POST] Error:', err);
    return NextResponse.json({ error: 'Failed to dismiss popup.' }, { status: 500 });
  }
}
