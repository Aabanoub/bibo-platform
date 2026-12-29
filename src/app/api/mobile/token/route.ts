import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import {
  generateMobileDeviceToken,
  hashMobileDeviceToken,
} from '@/lib/mobile-sync';

export const dynamic = 'force-dynamic';

/**
 * GET /api/mobile/token
 * Lists paired Android devices for the owner account (beta restricted to owner only).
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
      return NextResponse.json(
        { error: 'The Evolve Android app beta is currently available to the owner only.' },
        { status: 403 }
      );
    }

    const { data, error } = await supabase
      .from('mobile_device_tokens')
      .select('id, device_label, last_sync_at, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) {
      return NextResponse.json({ error: 'Could not load linked Android devices.' }, { status: 500 });
    }

    return NextResponse.json({ devices: data || [] });
  } catch (err) {
    console.error('[GET /api/mobile/token] Error:', err);
    return NextResponse.json({ error: 'Failed to load paired devices.' }, { status: 500 });
  }
}

/**
 * POST /api/mobile/token
 * Mints a one-time pairing token for Evolve's Android Home Screen Widgets &
 * Background Notifications, storing only its SHA-256 hash in Supabase.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    if (!isOwnerUser(user)) {
      return NextResponse.json(
        { error: 'The Evolve Android app beta is currently available to the owner only.' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const deviceLabel =
      typeof body?.deviceLabel === 'string' && body.deviceLabel.trim()
        ? body.deviceLabel.trim().slice(0, 60)
        : 'Android App';

    const rawToken = generateMobileDeviceToken();
    const tokenHash = hashMobileDeviceToken(rawToken);

    const { data: inserted, error } = await supabase
      .from('mobile_device_tokens')
      .insert({
        user_id: user.id,
        token_hash: tokenHash,
        device_label: deviceLabel,
      })
      .select('id, device_label, created_at')
      .single();

    if (error || !inserted) {
      return NextResponse.json({ error: 'Could not issue Android pairing token.' }, { status: 500 });
    }

    const deepLink = `evolve://link?token=${encodeURIComponent(rawToken)}`;

    return NextResponse.json(
      {
        device: inserted,
        token: rawToken,
        deepLink,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[POST /api/mobile/token] Error:', err);
    return NextResponse.json({ error: 'Failed to create Android token.' }, { status: 500 });
  }
}

/**
 * DELETE /api/mobile/token?id=<uuid>
 * Revokes an Android device pairing token immediately.
 */
export async function DELETE(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    if (!isOwnerUser(user)) {
      return NextResponse.json(
        { error: 'The Evolve Android app beta is currently available to the owner only.' },
        { status: 403 }
      );
    }

    const id = req.nextUrl.searchParams.get('id')?.trim() || '';
    if (!id) {
      return NextResponse.json({ error: 'Device `id` is required.' }, { status: 400 });
    }

    const { error } = await supabase
      .from('mobile_device_tokens')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id);

    if (error) {
      return NextResponse.json({ error: 'Failed to disconnect device.' }, { status: 500 });
    }

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    console.error('[DELETE /api/mobile/token] Error:', err);
    return NextResponse.json({ error: 'Failed to disconnect device.' }, { status: 500 });
  }
}
