import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { generateStructuredJson } from '@/lib/ai-providers';
import { searchUserNotesRag } from '@/lib/notes-rag';
import { enforcePlatformAccessAndQuota } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

interface GeneratedQuiz {
  topic: string;
  questions: {
    question: string;
    hint: string;
    key_concept: string;
  }[];
}

interface GradedQuiz {
  score_pct: number;
  strengths: string;
  gaps: string;
  follow_up_task_title: string | null;
}

/**
 * Handles `POST /api/ai/recall` for active-recall quizzing based on a completed study task.
 *
 * Operates in two modes:
 * - `generate` (default): fetches up to 3 relevant user notes via RAG and asks the AI to
 *   generate 3 conceptual recall questions with hints and key concepts.
 * - `grade`: grades the student's submitted answers against the task and notes context,
 *   returning a score, strengths, gaps, and an optional follow-up review task title.
 *
 * Side effects:
 * - Verifies the user session via Supabase Auth.
 * - Queries user notes (`searchUserNotesRag`) and calls `generateStructuredJson` (AI LLM).
 *
 * @param req - Next.js request with `{ taskTitle, mode?: 'generate' | 'grade', questions?, answers? }`.
 * @returns JSON quiz payload (`topic`, `questions`, `usedNotesCount`), grading result, or error status.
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
      featureKey: 'curriculum_builder',
      quotaBucket: 'ai_tools',
      routeLabel: '/api/ai/recall',
    });
    if (guardBlock) return guardBlock;

    const body = await req.json().catch(() => ({}));
    const mode = body?.mode === 'grade' ? 'grade' : 'generate';
    const rawTitle = typeof body?.taskTitle === 'string' ? body.taskTitle.trim() : '';
    const taskTitle = rawTitle.slice(0, 500);

    if (!taskTitle) {
      return NextResponse.json({ error: '`taskTitle` is required.' }, { status: 400 });
    }

    // Pull relevant user notes via pgvector + keyword RAG for grounded recall questions
    const ragNotes = await searchUserNotesRag(supabase, user.id, taskTitle, 3);
    const notesContext =
      ragNotes.length > 0
        ? ragNotes.map((n) => `Note "${n.title}":\n${n.content}`).join('\n\n')
        : 'No matching notes found; test foundational concepts of this topic.';

    if (mode === 'generate') {
      const quiz = await generateStructuredJson<GeneratedQuiz>(
        `You are an active-recall tutor. Generate 3 sharp conceptual recall questions (not trivial yes/no) for a student who just finished studying a task.
Return JSON:
{
  "topic": "Short topic label",
  "questions": [
    {"question": "...", "hint": "...", "key_concept": "..."}
  ]
}`,
        `Completed Task: "${taskTitle}"\n\nRelevant User Notes:\n${notesContext}`
      );

      return NextResponse.json({
        topic: quiz.topic || taskTitle,
        questions: (quiz.questions || []).slice(0, 3),
        usedNotesCount: ragNotes.length,
      });
    }

    const questions = Array.isArray(body?.questions) ? body.questions.slice(0, 5) : [];
    const answers = Array.isArray(body?.answers) ? body.answers.slice(0, 5) : [];

    const grading = await generateStructuredJson<GradedQuiz>(
      `You are an encouraging study coach grading an active-recall check.
Return JSON:
{
  "score_pct": 0..100,
  "strengths": "1-2 sentences on what the student recalled accurately",
  "gaps": "1-2 sentences on anything missed or worth sharpening (or 'None — solid recall!')",
  "follow_up_task_title": "Optional crisp review task title ONLY if score_pct < 70, else null"
}`,
      `Topic: "${taskTitle}"\nNotes Context:\n${notesContext}\n\nQ&A:\n${questions
        .map(
          (q: any, idx: number) =>
            `Q${idx + 1}: ${String(q?.question || '').slice(0, 500)}\nStudent Answer: ${String(
              answers[idx] || '(skipped)'
            ).slice(0, 2000)}`
        )
        .join('\n\n')}`
    );

    return NextResponse.json(grading);
  } catch (err: unknown) {
    console.error('[/api/ai/recall] Error:', err);
    return NextResponse.json({ error: 'Recall quiz failed. Please try again.' }, { status: 500 });
  }
}
