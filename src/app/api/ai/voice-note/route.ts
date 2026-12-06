import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { generateStructuredJson } from '@/lib/ai-providers';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

interface VoiceNoteResult {
  title: string;
  tags: string[];
  markdown_content: string;
  extracted_tasks: {
    title: string;
    priority: 'low' | 'medium' | 'high' | 'urgent';
    estimated_duration: number;
  }[];
}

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
    const transcript = typeof body?.transcript === 'string' ? body.transcript.trim() : '';
    if (!transcript) {
      return NextResponse.json({ error: 'Transcript is required.' }, { status: 400 });
    }

    const result = await generateStructuredJson<VoiceNoteResult>(
      `You transform spoken voice transcripts into clean, structured Markdown notes and actionable tasks.
Return JSON:
{
  "title": "Concise descriptive note title",
  "tags": ["tag1", "tag2"],
  "markdown_content": "## Key Takeaways\\n- ...\\n\\n## Details\\n...",
  "extracted_tasks": [{"title": "Concrete action item", "priority": "medium", "estimated_duration": 30}]
}
Keep extracted_tasks empty [] if there are no clear action items. Support English and Arabic accurately.`,
      `Transcript:\n${transcript.slice(0, 6000)}`
    );

    return NextResponse.json({
      title: result.title?.trim() || 'Voice Note',
      tags: Array.isArray(result.tags) ? result.tags.slice(0, 6) : ['voice'],
      markdown_content: result.markdown_content || transcript,
      extracted_tasks: Array.isArray(result.extracted_tasks)
        ? result.extracted_tasks.slice(0, 8).map((t) => ({
            title: String(t.title || '').trim(),
            priority: ['urgent', 'high', 'medium', 'low'].includes(t.priority) ? t.priority : 'medium',
            estimated_duration: Math.max(15, Math.min(120, Number(t.estimated_duration) || 30)),
          })).filter((t) => t.title)
        : [],
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to structure voice note.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
