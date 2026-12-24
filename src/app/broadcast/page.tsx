import { redirect } from 'next/navigation';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import BroadcastStudio from '@/components/BroadcastStudio';
import type { PopupBroadcast } from '@/lib/broadcast-types';

export const dynamic = 'force-dynamic';

/**
 * Owner-only server page gating access to the Word-style Global Popup Broadcast Studio.
 */
export default async function BroadcastPage() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !isOwnerUser(user)) {
    redirect('/');
  }

  const admin = getSupabaseAdmin({ requireServiceRole: true });
  const { data } = await admin
    .from('popup_broadcasts')
    .select('*')
    .order('updated_at', { ascending: false });

  return (
    <BroadcastStudio initialBroadcasts={(data || []) as PopupBroadcast[]} />
  );
}
