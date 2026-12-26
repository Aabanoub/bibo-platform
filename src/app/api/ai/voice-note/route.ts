import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { generateStructuredJson } from '@/lib/ai-providers';
import { enforcePlatformAccessAndQuota } from '@/lib/platform-controls';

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

/**
 * Handles `POST /api/ai/voice-note` to turn a spoken transcript into structured Markdown notes and tasks.
 *
 * Authenticates the user, validates the incoming `transcript` (truncated to 6,000 chars),
 * prompts the AI for a title, up to 6 tags, formatted Markdown content, and up to 8 sanitized
 * actionable tasks (clamping duration between 15 and 120 minutes).
 *
 * Side effects:
 * - Verifies the user session via Supabase Auth.
 * - Calls `generateStructuredJson` (AI LLM).
 *
 * @param req - Next.js request with JSON body `{ transcript: string }`.
 * @returns JSON `{ title, tags, markdown_content, extracted_tasks }`, or a `400`/`401`/`500` error payload.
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
      featureKey: 'voice_notes',
      quotaBucket: 'media',
      routeLabel: '/api/ai/voice-note',
    });
    if (guardBlock) return guardBlock;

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
    console.error('[/api/ai/voice-note] Error:', err);
    return NextResponse.json({ error: 'Failed to structure voice note.' }, { status: 500 });
  }
}
