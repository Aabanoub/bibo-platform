import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { generateStructuredJson } from '@/lib/ai-providers';
import { selectRelevantCurriculumContext } from '@/lib/curriculum-helpers';
import { searchUserNotesRag } from '@/lib/notes-rag';
import { enforcePlatformAccessAndQuota } from '@/lib/platform-controls';
import type { CurriculumMaterial } from '@/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

interface GeneratedQuiz {
  topic: string;
  questions: {
    question: string;
    hint: string;
    key_concept: string;
    source_label?: string;
  }[];
}

interface GradedQuiz {
  score_pct: number;
  strengths: string;
  gaps: string;
  follow_up_task_title: string | null;
}

/**
 * Resolves the target subject folder ID & name when the client does not supply `folderId`
 * directly (e.g. launching recall from a Daily Planner session or task title).
 */
async function resolveSubjectFolder(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  userId: string,
  taskTitle: string,
  explicitFolderId: string | null
): Promise<{ id: string; name: string } | null> {
  if (explicitFolderId) {
    const { data } = await supabase
      .from('task_folders')
      .select('id, name')
      .eq('id', explicitFolderId)
      .eq('user_id', userId)
      .single();
    if (data) return data;
  }

  // Try matching exact task title -> parent folder
  const { data: matchingTasks } = await supabase
    .from('tasks')
    .select('folder_id')
    .eq('user_id', userId)
    .ilike('title', taskTitle)
    .not('folder_id', 'is', null)
    .limit(1);

  const candidateFolderId = matchingTasks?.[0]?.folder_id as string | undefined;
  if (candidateFolderId) {
    const { data: folderRow } = await supabase
      .from('task_folders')
      .select('id, name')
      .eq('id', candidateFolderId)
      .eq('user_id', userId)
      .single();
    if (folderRow) return folderRow;
  }

  // Try matching folder name prefix inside the topic title
  const { data: allFolders } = await supabase
    .from('task_folders')
    .select('id, name')
    .eq('user_id', userId)
    .eq('is_archived', false);

  const lowerTitle = taskTitle.toLowerCase();
  const matchedFolder = ((allFolders as Array<{ id: string; name: string }>) || []).find((f) => {
    const fname = f.name.trim().toLowerCase();
    return fname.length >= 2 && (lowerTitle === fname || lowerTitle.includes(fname));
  });

  return matchedFolder || null;
}

/**
 * Handles `POST /api/ai/recall` for active-recall quizzing grounded in the student's
 * uploaded curriculum files (`curriculum_materials`), subject lesson tasks, and notes.
 *
 * Operates in two modes:
 * - `generate` (default): fetches uploaded curriculum materials for the subject folder,
 *   plus matching user notes via RAG and folder lesson titles, and asks the AI to
 *   generate 3 specific recall questions directly referencing those materials.
 * - `grade`: grades the student's submitted answers against the same grounded curriculum
 *   and notes context, returning score, strengths, gaps, and an optional follow-up task.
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
    const explicitFolderId =
      typeof body?.folderId === 'string' && body.folderId.trim() ? body.folderId.trim() : null;
    const preferredMaterialId =
      typeof body?.materialId === 'string' && body.materialId.trim()
        ? body.materialId.trim()
        : null;

    if (!taskTitle) {
      return NextResponse.json({ error: '`taskTitle` is required.' }, { status: 400 });
    }

    const resolvedFolder = await resolveSubjectFolder(supabase, user.id, taskTitle, explicitFolderId);

    const ragQuery = resolvedFolder ? `${resolvedFolder.name} ${taskTitle}` : taskTitle;

    const [curriculumRes, folderTasksRes, ragNotes] = await Promise.all([
      resolvedFolder
        ? supabase
            .from('curriculum_materials')
            .select('id, title, file_name, file_type, topics, extracted_text, created_at')
            .eq('user_id', user.id)
            .eq('folder_id', resolvedFolder.id)
            .order('created_at', { ascending: false })
            .limit(20)
        : supabase
            .from('curriculum_materials')
            .select('id, title, file_name, file_type, topics, extracted_text, created_at')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(12),
      resolvedFolder
        ? supabase
            .from('tasks')
            .select('title, description, status')
            .eq('user_id', user.id)
            .eq('folder_id', resolvedFolder.id)
            .limit(30)
        : Promise.resolve({ data: [] }),
      searchUserNotesRag(supabase, user.id, ragQuery, 3),
    ]);

    const curriculumRows =
      (curriculumRes.data as Pick<
        CurriculumMaterial,
        'id' | 'title' | 'file_name' | 'file_type' | 'topics' | 'extracted_text'
      >[]) || [];

    const selectedCurriculum = selectRelevantCurriculumContext(curriculumRows, ragQuery, {
      preferredMaterialId,
      maxChars: 11_000,
    });

    const folderLessons = ((folderTasksRes.data as Array<{
      title: string;
      description?: string | null;
      status: string;
    }>) || [])
      .map((t) => `- ${t.title}${t.description ? ` (${t.description.slice(0, 120)})` : ''}`)
      .join('\n');

    const notesContext =
      ragNotes.length > 0
        ? ragNotes.map((n) => `Note "${n.title}":\n${n.content}`).join('\n\n')
        : '';

    const hasCurriculum = selectedCurriculum.usedMaterials.length > 0;
    const contextSections: string[] = [];

    if (resolvedFolder) {
      contextSections.push(`Subject Folder: "${resolvedFolder.name}"`);
    }
    if (hasCurriculum) {
      contextSections.push(`Uploaded Curriculum Materials:\n${selectedCurriculum.contextText}`);
    }
    if (folderLessons) {
      contextSections.push(`Subject Syllabus Lessons:\n${folderLessons}`);
    }
    if (notesContext) {
      contextSections.push(`Student Notes:\n${notesContext}`);
    }

    const fullStudyContext =
      contextSections.length > 0
        ? contextSections.join('\n\n')
        : 'No curriculum files or matching notes uploaded yet; test core conceptual mastery of this topic.';

    if (mode === 'generate') {
      const groundingRule = hasCurriculum
        ? 'CRITICAL: Base EVERY question directly on concrete facts, definitions, formulas, vocabulary, rules, or examples from the Uploaded Curriculum Materials below. Include the matching file title in "source_label". Match the study material language where natural.'
        : 'Generate 3 sharp conceptual recall questions tailored to the target topic and any visible syllabus/notes.';

      const quiz = await generateStructuredJson<GeneratedQuiz>(
        `You are an active-recall tutor. Generate 3 sharp conceptual recall questions (not trivial yes/no) for a student preparing for an exam or reviewing a completed lesson.
${groundingRule}
Return JSON:
{
  "topic": "Short topic label",
  "questions": [
    {"question": "...", "hint": "...", "key_concept": "...", "source_label": "File or note title"}
  ]
}`,
        `Target Topic / Lesson: "${taskTitle}"\n\n${fullStudyContext}`,
        { strategy: hasCurriculum ? 'long-context' : 'reasoning', temperature: 0.25 }
      );

      return NextResponse.json({
        topic: quiz.topic || taskTitle,
        questions: (quiz.questions || []).slice(0, 3),
        usedNotesCount: ragNotes.length,
        usedCurriculumCount: selectedCurriculum.usedMaterials.length,
        usedCurriculumTitles: selectedCurriculum.usedMaterials.map((m) => m.title),
        resolvedFolderId: resolvedFolder?.id ?? null,
        resolvedFolderName: resolvedFolder?.name ?? null,
        availableMaterials: curriculumRows.map((m) => ({
          id: m.id,
          title: m.title,
          file_name: m.file_name,
          file_type: m.file_type,
        })),
      });
    }

    const questions = Array.isArray(body?.questions) ? body.questions.slice(0, 5) : [];
    const answers = Array.isArray(body?.answers) ? body.answers.slice(0, 5) : [];

    const grading = await generateStructuredJson<GradedQuiz>(
      `You are an encouraging study coach grading an active-recall check against the student's uploaded curriculum materials and notes.
Return JSON:
{
  "score_pct": 0..100,
  "strengths": "1-2 sentences on what the student recalled accurately",
  "gaps": "1-2 sentences on anything missed or worth sharpening based on the curriculum (or 'None — solid recall!')",
  "follow_up_task_title": "Optional crisp review task title ONLY if score_pct < 70, else null"
}`,
      `Topic: "${taskTitle}"\n\n${fullStudyContext}\n\nQ&A:\n${questions
        .map(
          (q: any, idx: number) =>
            `Q${idx + 1}: ${String(q?.question || '').slice(0, 500)}\nStudent Answer: ${String(
              answers[idx] || '(skipped)'
            ).slice(0, 2000)}`
        )
        .join('\n\n')}`,
      { strategy: hasCurriculum ? 'long-context' : 'reasoning', temperature: 0.2 }
    );

    return NextResponse.json(grading);
  } catch (err: unknown) {
    console.error('[/api/ai/recall] Error:', err);
    return NextResponse.json({ error: 'Recall quiz failed. Please try again.' }, { status: 500 });
  }
}
