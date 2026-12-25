import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { loadOwnerMetrics } from '@/lib/owner-metrics';

export const dynamic = 'force-dynamic';

/**
 * GET /api/owner/metrics
 * Returns privacy-safe owner-only platform user metrics, aggregate module counts,
 * broadcast engagement totals, and verified account metadata.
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
        { error: 'Forbidden. Owner access required.' },
        { status: 403 }
      );
    }

    const metrics = await loadOwnerMetrics();
    return NextResponse.json({ ok: true, metrics });
  } catch (err) {
    console.error('[api/owner/metrics GET] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load owner metrics.' },
      { status: 500 }
    );
  }
}
