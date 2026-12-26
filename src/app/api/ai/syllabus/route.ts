import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { generateStructuredJson } from '@/lib/ai-providers';
import { calculateSmartDistribution } from '@/lib/smart-distribution';
import { getDateStrInTimeZone } from '@/lib/date-utils';
import { enforcePlatformAccessAndQuota } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

interface ExtractedSyllabus {
  folder_name: string;
  color?: 'blue' | 'purple' | 'emerald' | 'amber' | 'rose' | 'cyan';
  lessons: {
    title: string;
    priority?: 'low' | 'medium' | 'high' | 'urgent';
    difficulty?: 'easy' | 'medium' | 'hard';
    estimated_duration?: number;
  }[];
}

/**
 * Handles `POST /api/ai/syllabus` to convert raw syllabus text into a scheduled study plan.
 *
 * Authenticates the user, sends the syllabus text (truncated to 8,000 chars) to the AI
 * to extract an ordered list of up to 25 lessons with difficulty/priority/duration, and
 * distributes those lessons across dates up to the target deadline (`Africa/Cairo` timezone).
 *
 * Side effects:
 * - Checks user authentication via Supabase Auth.
 * - Calls `generateStructuredJson` (AI LLM) to parse the syllabus structure.
 *
 * @param req - Next.js request with `{ rawText: string, folderName?: string, deadline?: string }`.
 * @returns JSON containing `folder_name`, `color`, `deadline`, and the computed `distribution`, or an error status.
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
      featureKey: 'syllabus_import',
      quotaBucket: 'ai_tools',
      routeLabel: '/api/ai/syllabus',
    });
    if (guardBlock) return guardBlock;

    const body = await req.json().catch(() => ({}));
    const rawText = typeof body?.rawText === 'string' ? body.rawText.trim() : '';
    const customFolderName = typeof body?.folderName === 'string' ? body.folderName.trim() : '';
    const deadlineInput = typeof body?.deadline === 'string' ? body.deadline.trim() : '';

    if (!rawText) {
      return NextResponse.json({ error: 'Syllabus text is required.' }, { status: 400 });
    }

    const aiParsed = await generateStructuredJson<ExtractedSyllabus>(
      `You convert messy syllabus text, lecture lists, or study outlines into sequenced lessons for Evolve.
Return JSON:
{
  "folder_name": "Subject name",
  "color": "blue" | "purple" | "emerald" | "amber" | "rose" | "cyan",
  "lessons": [
    {
      "title": "Lesson 1: ...",
      "priority": "high" | "medium" | "low" | "urgent",
      "difficulty": "easy" | "medium" | "hard",
      "estimated_duration": 30 | 45 | 60 | 90
    }
  ]
}
Keep lessons in strict natural ascending numerical order (Lesson 1, Lesson 2...). Max 25 lessons.`,
      rawText.slice(0, 8000)
    );

    const { data: profile } = await supabase
      .from('profiles')
      .select('telegram_timezone')
      .eq('id', user.id)
      .maybeSingle();
    const tz = profile?.telegram_timezone || 'Africa/Cairo';

    const folderName = customFolderName || aiParsed.folder_name || 'Course Study Plan';
    const deadline =
      deadlineInput ||
      getDateStrInTimeZone(tz, new Date(Date.now() + 14 * 86400000));

    const lessons = (aiParsed.lessons || [])
      .filter((l) => l?.title && String(l.title).trim().length > 0)
      .slice(0, 25)
      .map((l) => ({
        title: String(l.title).trim(),
        priority: (['urgent', 'high', 'medium', 'low'].includes(l.priority || '')
          ? l.priority
          : 'medium') as 'urgent' | 'high' | 'medium' | 'low',
        difficulty: (['easy', 'medium', 'hard'].includes(l.difficulty || '')
          ? l.difficulty
          : 'medium') as 'easy' | 'medium' | 'hard',
        estimated_duration: Math.max(15, Math.min(120, Number(l.estimated_duration) || 45)),
      }));

    const startDate = getDateStrInTimeZone(tz);
    const distribution = calculateSmartDistribution(lessons, deadline, startDate);

    return NextResponse.json({
      folder_name: folderName,
      color: aiParsed.color || 'blue',
      deadline,
      distribution,
    });
  } catch (err: unknown) {
    console.error('[/api/ai/syllabus] Error:', err);
    return NextResponse.json({ error: 'Failed to parse syllabus.' }, { status: 500 });
  }
}
