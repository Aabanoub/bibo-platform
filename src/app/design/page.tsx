import { redirect } from 'next/navigation';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { loadPlatformDesignConfig } from '@/lib/platform-design';
import DesignStudio from '@/components/DesignStudio';

export const dynamic = 'force-dynamic';

/**
 * Owner-only Server Component gating access to the global Platform Design Studio.
 */
export default async function DesignStudioPage() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !isOwnerUser(user)) {
    redirect('/');
  }

  const initialDesign = await loadPlatformDesignConfig();
  return <DesignStudio initialDesign={initialDesign} />;
}
