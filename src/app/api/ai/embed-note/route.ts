import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { embedAndSaveNote } from '@/lib/notes-rag';
import { enforcePlatformAccessAndQuota } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Handles `POST /api/ai/embed-note` to generate and store vector embeddings for user notes.
 *
 * Supports two modes:
 * - Backfill mode (`backfill: true`): queries up to 20 unindexed notes (`embedding IS NULL`)
 *   for the signed-in user and embeds them in parallel batches of 4.
 * - Single-note mode (`noteId`): looks up one specific note owned by the user and saves its embedding.
 *
 * Side effects:
 * - Verifies the user session via Supabase Auth.
 * - Reads from the `notes` table and calls `embedAndSaveNote` (AI embedding API + DB update).
 *
 * @param req - Next.js request with JSON body `{ noteId?: string, backfill?: boolean }`.
 * @returns JSON response with embedding counts/status, or a `400`/`401`/`404`/`500` error payload.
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

    const guardBlock = await enforcePlatformAccessAndQuota({
      user,
      featureKey: 'ai_chat',
      quotaBucket: 'ai_tools',
      routeLabel: '/api/ai/embed-note',
    });
    if (guardBlock) return guardBlock;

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
    console.error('[/api/ai/embed-note] Error:', err);
    return NextResponse.json({ error: 'Failed to index note.' }, { status: 500 });
  }
}
