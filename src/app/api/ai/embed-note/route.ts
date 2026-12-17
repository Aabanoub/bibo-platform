import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { embedAndSaveNote } from '@/lib/notes-rag';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const noteId = typeof body?.noteId === 'string' ? body.noteId : null;
    const backfill = Boolean(body?.backfill);

    if (backfill) {
      const { data: unindexed } = await supabase
        .from('notes')
        .select('id, title, content, tags')
        .eq('user_id', user.id)
        .is('embedding', null)
        .limit(20);

      const pendingNotes = unindexed || [];
      let embeddedCount = 0;
      const BATCH_SIZE = 4;
      for (let i = 0; i < pendingNotes.length; i += BATCH_SIZE) {
        const chunk = pendingNotes.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
          chunk.map((note) => embedAndSaveNote(supabase, user.id, note).catch(() => false))
        );
        embeddedCount += batchResults.filter(Boolean).length;
      }

      return NextResponse.json({
        success: true,
        embeddedCount,
        scanned: pendingNotes.length,
      });
    }

    if (!noteId) {
      return NextResponse.json({ error: '`noteId` or `backfill: true` is required.' }, { status: 400 });
    }

    const { data: note } = await supabase
      .from('notes')
      .select('id, title, content, tags')
      .eq('id', noteId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!note) {
      return NextResponse.json({ error: 'Note not found.' }, { status: 404 });
    }

    const embedded = await embedAndSaveNote(supabase, user.id, note);
    return NextResponse.json({ success: true, embedded, noteId });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
