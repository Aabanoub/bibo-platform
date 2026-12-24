import NotesClient from '@/components/NotesClient';
import { createServerClient } from '@/lib/supabase-server';
import type { Note } from '@/types';

export const dynamic = 'force-dynamic';

/**
 * Server Component entry for `/notes`: pre-fetches the user's notes before
 * streaming HTML so the workspace paints immediately without a client auth waterfall.
 */
export default async function NotesPage() {
  let initialNotes: Note[] | null = null;
  let initialUserId: string | null = null;

  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      initialUserId = user.id;
      const { data } = await supabase
        .from('notes')
        .select('id, user_id, title, content, tags, is_pinned, created_at, updated_at')
        .eq('user_id', user.id)
        .order('is_pinned', { ascending: false })
        .order('updated_at', { ascending: false })
        .limit(500);

      initialNotes = (data as Note[]) ?? [];
    }
  } catch (err) {
    console.warn('[NotesPage] SSR prefetch skipped, falling back to client fetch:', err);
  }

  return <NotesClient initialNotes={initialNotes} initialUserId={initialUserId} />;
}
