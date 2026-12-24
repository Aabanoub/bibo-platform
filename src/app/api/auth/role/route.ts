import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/auth/role
 * Returns `{ isOwner: boolean }` for the current authenticated user without
 * disclosing configured admin email addresses.
 */
export async function GET() {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    return NextResponse.json({
      isOwner: Boolean(user && isOwnerUser(user)),
    });
  } catch {
    return NextResponse.json({ isOwner: false });
  }
}
