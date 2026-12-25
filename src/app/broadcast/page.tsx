import { redirect } from 'next/navigation';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { loadOwnerMetrics, type OwnerUserDirectoryEntry } from '@/lib/owner-metrics';
import BroadcastStudio from '@/components/BroadcastStudio';
import { hydrateBroadcastTargeting, type PopupBroadcast } from '@/lib/broadcast-types';

export const dynamic = 'force-dynamic';

/**
 * Owner-only server page gating access to the Word-style Global & Targeted
 * Popup Broadcast Studio, preloading campaigns and the user directory.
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
  const [{ data }, ownerMetrics] = await Promise.all([
    admin
      .from('popup_broadcasts')
      .select('*')
      .order('updated_at', { ascending: false }),
    loadOwnerMetrics().catch(() => null),
  ]);

  const hydratedBroadcasts = ((data || []) as PopupBroadcast[]).map(
    hydrateBroadcastTargeting
  );
  const availableUsers: OwnerUserDirectoryEntry[] = ownerMetrics?.usersDirectory || [];

  return (
    <BroadcastStudio
      initialBroadcasts={hydratedBroadcasts}
      availableUsers={availableUsers}
    />
  );
}
