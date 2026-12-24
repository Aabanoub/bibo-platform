import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import {
  DEFAULT_PLATFORM_DESIGN,
  invalidatePlatformDesignCache,
  loadPlatformDesignConfig,
  sanitizePlatformDesign,
} from '@/lib/platform-design';

export const dynamic = 'force-dynamic';

/** Verifies that the caller is an authenticated, verified app owner. */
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
 * GET /api/design
 * Returns the active global platform design configuration (non-secret visual settings).
 */
export async function GET() {
  try {
    const design = await loadPlatformDesignConfig();
    return NextResponse.json({ design });
  } catch (err) {
    console.error('[api/design GET] Error:', err);
    return NextResponse.json({ design: DEFAULT_PLATFORM_DESIGN });
  }
}

/**
 * PUT /api/design
 * Updates global branding, color overrides, seasonal toggles, announcement banner,
 * and `/login` copy exclusively for the platform owner.
 */
export async function PUT(request: NextRequest) {
  try {
    const { user, errorResponse } = await requireOwnerSession();
    if (errorResponse || !user) return errorResponse!;

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid design payload.' }, { status: 400 });
    }

    const clean = sanitizePlatformDesign(body);
    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { data, error } = await admin
      .from('platform_design_config')
      .upsert(
        {
          id: 'global',
          ...clean,
          updated_by: user.email || user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    invalidatePlatformDesignCache();
    return NextResponse.json({ ok: true, design: data });
  } catch (err) {
    console.error('[api/design PUT] Error:', err);
    return NextResponse.json({ error: 'Failed to update platform design.' }, { status: 500 });
  }
}

/**
 * DELETE /api/design
 * Resets global platform design back to factory Evolve defaults (owner-only).
 */
export async function DELETE() {
  try {
    const { user, errorResponse } = await requireOwnerSession();
    if (errorResponse || !user) return errorResponse!;

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { data, error } = await admin
      .from('platform_design_config')
      .upsert(
        {
          ...DEFAULT_PLATFORM_DESIGN,
          updated_by: user.email || user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    invalidatePlatformDesignCache();
    return NextResponse.json({ ok: true, design: data || DEFAULT_PLATFORM_DESIGN });
  } catch (err) {
    console.error('[api/design DELETE] Error:', err);
    return NextResponse.json({ error: 'Failed to reset platform design.' }, { status: 500 });
  }
}
