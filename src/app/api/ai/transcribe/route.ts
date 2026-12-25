import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { transcribeAudioSmart } from '@/lib/ai-media-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Handles `POST /api/ai/transcribe` to transcribe an uploaded audio clip using Groq Whisper.
 *
 * @param req - Next.js multipart form request containing a `file` audio Blob.
 * @returns JSON `{ text: string }` on success, or a `400`/`401`/`413`/`500` error response.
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

    const formData = await req.formData();
    const file = formData.get('file') as Blob | null;

    if (!file) {
      return NextResponse.json({ error: 'No audio file provided.' }, { status: 400 });
    }
    if (file.size > 4 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Audio clip exceeds the 4 MB direct upload limit.' },
        { status: 413 }
      );
    }

    const { data: foldersData } = await supabase
      .from('task_folders')
      .select('name')
      .eq('user_id', user.id)
      .eq('is_archived', false);

    const folderNames = ((foldersData as Array<{ name: string }>) || []).map((f) => f.name);
    const filename = (file as any).name || 'recording.webm';
    const text = await transcribeAudioSmart(file, filename, { folderNames });

    return NextResponse.json({ text });
  } catch (err: unknown) {
    console.error('[/api/ai/transcribe] Fatal Error:', err);
    const message = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
