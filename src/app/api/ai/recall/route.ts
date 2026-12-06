import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { generateStructuredJson } from '@/lib/ai-providers';
import { searchUserNotesRag } from '@/lib/notes-rag';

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
    const mode = body?.mode === 'grade' ? 'grade' : 'generate';
    const taskTitle = typeof body?.taskTitle === 'string' ? body.taskTitle.trim() : '';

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

    const questions = Array.isArray(body?.questions) ? body.questions : [];
    const answers = Array.isArray(body?.answers) ? body.answers : [];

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
        .map((q: any, idx: number) => `Q${idx + 1}: ${q.question}\nStudent Answer: ${answers[idx] || '(skipped)'}`)
        .join('\n\n')}`
    );

    return NextResponse.json(grading);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Recall quiz failed.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
