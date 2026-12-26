import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { generateStructuredJson } from '@/lib/ai-providers';
import { autoDistributeTasksToCalendar } from '@/lib/daily-planner';
import { enforcePlatformAccessAndQuota } from '@/lib/platform-controls';
import type { FolderAffinity, Task, TaskDifficulty, TaskFolder, TaskPriority } from '@/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export interface CurriculumLessonDraft {
  id: string;
  title: string;
  priority: TaskPriority;
  difficulty: TaskDifficulty;
  estimated_duration: number;
  first_2_min_step: string;
  notes: string;
  selected: boolean;
}

export interface GeneratedCurriculum {
  course_title: string;
  overview: string;
  affinity: FolderAffinity;
  color: 'blue' | 'purple' | 'emerald' | 'amber' | 'rose' | 'cyan';
  icon: 'book' | 'graduation-cap' | 'folder' | 'file-text' | 'award';
  companion_habit?: {
    name: string;
    frequency: 'daily' | 'weekly';
    icon: string;
    selected: boolean;
  } | null;
  lessons: CurriculumLessonDraft[];
}

/**
 * Handles `POST /api/ai/curriculum` to design a complete multi-module learning
 * curriculum (e.g., "Learn AI", "Calculus Mastery", "Arabic Grammar") with
 * behavioral 2-minute micro-start steps AND auto-distribute every lesson across
 * the user's real calendar schedule (`daily_schedule_items` + `due_date`s).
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

    const body = await req.json().catch(() => ({}));
    const mode = String(body?.mode || 'generate');

    if (mode === 'generate') {
      const guardBlock = await enforcePlatformAccessAndQuota({
        user,
        featureKey: 'curriculum_builder',
        quotaBucket: 'ai_tools',
        routeLabel: '/api/ai/curriculum',
      });
      if (guardBlock) return guardBlock;
    }

    if (mode === 'generate') {
      const topic = typeof body?.topic === 'string' ? body.topic.trim().slice(0, 600) : '';
      const currentLevel =
        typeof body?.currentLevel === 'string' ? body.currentLevel.trim().slice(0, 300) : 'Beginner';
      const targetWeeks = Math.min(16, Math.max(1, Number(body?.targetWeeks) || 4));
      const dailyMinutes = Math.min(240, Math.max(15, Number(body?.dailyMinutes) || 45));
      const affinity: FolderAffinity = ['love', 'neutral', 'heavy'].includes(body?.affinity)
        ? body.affinity
        : 'love';

      if (!topic) {
        return NextResponse.json(
          { error: 'Tell me what skill, course, or subject you want to learn.' },
          { status: 400 }
        );
      }

      const [{ data: foldersData }, { data: habitsData }] = await Promise.all([
        supabase
          .from('task_folders')
          .select('name, affinity, due_date')
          .eq('user_id', user.id)
          .eq('is_archived', false),
        supabase.from('habits').select('name').eq('user_id', user.id),
      ]);

      const existingFolders = ((foldersData as any[]) || [])
        .map((f) => `${f.name} (${f.affinity || 'neutral'})`)
        .slice(0, 15);
      const existingHabits = ((habitsData as any[]) || []).map((h) => h.name).slice(0, 15);

      const systemPrompt = `You are a world-class personalized AI tutor and curriculum architect inside Evolve Life OS.
Build a complete, practical step-by-step learning course tailored to this user's level, schedule (${dailyMinutes} min/day over ${targetWeeks} weeks), and existing life context.

Design rules:
1. Sequence lessons pedagogically: Module 1 Foundations -> Hands-on Practice -> Mini-Project -> Active Recall Review -> Capstone.
2. Prefix lesson titles clearly (e.g., "Lesson 1: ...", "Lesson 2: ..."). Generate 8 to 20 focused lessons sized around ${dailyMinutes} minutes each.
3. For EVERY lesson, provide a "first_2_min_step" (behavioral psychology friction-breaker: the tiny 2-minute action that removes procrastination resistance).
4. Match the user's language (Arabic, English, or bilingual).
5. Suggest 1 realistic companion habit if helpful.

Return ONLY valid JSON:
{
  "course_title": "Concise folder/course name",
  "overview": "2-sentence roadmap explaining the learning arc",
  "color": "blue" | "purple" | "emerald" | "amber" | "rose" | "cyan",
  "icon": "graduation-cap" | "book" | "award",
  "companion_habit": {
    "name": "Short habit name",
    "frequency": "daily" | "weekly",
    "icon": "🧠"
  },
  "lessons": [
    {
      "title": "Lesson 1: ...",
      "priority": "high" | "medium" | "low",
      "difficulty": "easy" | "medium" | "hard",
      "estimated_duration": 45,
      "first_2_min_step": "Open notebook and run one 5-line prompt experiment",
      "notes": "Key concepts & mini-exercise to master"
    }
  ]
}`;

      const userPrompt = `Topic I want to learn: ${topic}
Current background: ${currentLevel}
Pace: ${dailyMinutes} minutes per session over ${targetWeeks} weeks
My feeling toward this subject: ${affinity}
Existing folders: ${existingFolders.join(', ') || 'None'}
Existing habits: ${existingHabits.join(', ') || 'None'}`;

      const raw = await generateStructuredJson<any>(systemPrompt, userPrompt, {
        strategy: 'reasoning',
        temperature: 0.35,
        maxTokens: 4096,
      });

      const curriculum: GeneratedCurriculum = {
        course_title: String(raw?.course_title || topic).trim().slice(0, 80),
        overview: String(raw?.overview || '').trim().slice(0, 400),
        affinity,
        color: ['blue', 'purple', 'emerald', 'amber', 'rose', 'cyan'].includes(raw?.color)
          ? raw.color
          : 'purple',
        icon: ['book', 'graduation-cap', 'folder', 'file-text', 'award'].includes(raw?.icon)
          ? raw.icon
          : 'graduation-cap',
        companion_habit: raw?.companion_habit?.name
          ? {
              name: String(raw.companion_habit.name).trim().slice(0, 100),
              frequency: raw.companion_habit.frequency === 'weekly' ? 'weekly' : 'daily',
              icon: String(raw.companion_habit.icon || '🧠').slice(0, 4),
              selected: true,
            }
          : null,
        lessons: (Array.isArray(raw?.lessons) ? raw.lessons : [])
          .slice(0, 24)
          .map((l: any, idx: number) => ({
            id: `curr-${idx}`,
            title: String(l?.title || `Lesson ${idx + 1}`).trim().slice(0, 180),
            priority: ['low', 'medium', 'high', 'urgent'].includes(l?.priority)
              ? l.priority
              : 'medium',
            difficulty: ['easy', 'medium', 'hard'].includes(l?.difficulty)
              ? l.difficulty
              : 'medium',
            estimated_duration: Math.min(240, Math.max(15, Number(l?.estimated_duration) || dailyMinutes)),
            first_2_min_step: String(l?.first_2_min_step || '').trim().slice(0, 240),
            notes: String(l?.notes || '').trim().slice(0, 500),
            selected: true,
          })),
      };

      return NextResponse.json({ curriculum });
    }

    if (mode === 'commit') {
      const curriculum = body?.curriculum as GeneratedCurriculum | undefined;
      if (!curriculum?.course_title || !Array.isArray(curriculum.lessons)) {
        return NextResponse.json({ error: 'Valid curriculum payload is required.' }, { status: 400 });
      }

      const selectedLessons = curriculum.lessons.filter((l) => l.selected !== false && l.title.trim());
      if (selectedLessons.length === 0) {
        return NextResponse.json({ error: 'Select at least one lesson to launch.' }, { status: 400 });
      }

      const { data: folderRow, error: folderErr } = await supabase
        .from('task_folders')
        .insert({
          user_id: user.id,
          name: curriculum.course_title.slice(0, 80),
          description: curriculum.overview || null,
          color: curriculum.color || 'purple',
          icon: curriculum.icon || 'graduation-cap',
          affinity: ['love', 'neutral', 'heavy'].includes(curriculum.affinity)
            ? curriculum.affinity
            : 'love',
        })
        .select('*')
        .single();

      if (folderErr || !folderRow) {
        throw folderErr || new Error('Failed to create curriculum folder.');
      }

      const { data: insertedTasks, error: tasksErr } = await supabase
        .from('tasks')
        .insert(
          selectedLessons.map((l) => ({
            user_id: user.id,
            folder_id: folderRow.id,
            title: l.title.trim().slice(0, 180),
            description: [
              l.first_2_min_step ? `🚀 First 2 min: ${l.first_2_min_step}` : '',
              l.notes || '',
            ]
              .filter(Boolean)
              .join('\n\n') || null,
            priority: l.priority || 'medium',
            difficulty: l.difficulty || 'medium',
            estimated_duration: l.estimated_duration || 45,
            status: 'todo',
          }))
        )
        .select('*');

      if (tasksErr) throw tasksErr;

      let habitCreated = false;
      if (curriculum.companion_habit?.selected && curriculum.companion_habit.name.trim()) {
        const { data: existingHabit } = await supabase
          .from('habits')
          .select('id')
          .eq('user_id', user.id)
          .ilike('name', curriculum.companion_habit.name.trim())
          .maybeSingle();

        if (!existingHabit) {
          await supabase.from('habits').insert({
            user_id: user.id,
            name: curriculum.companion_habit.name.trim().slice(0, 100),
            frequency: curriculum.companion_habit.frequency || 'daily',
            icon: curriculum.companion_habit.icon || '🧠',
            color: curriculum.color || 'purple',
          });
          habitCreated = true;
        }
      }

      const dist = await autoDistributeTasksToCalendar({
        supabase,
        userId: user.id,
        tasks: (insertedTasks as Task[]) || [],
        folders: [folderRow as TaskFolder],
        dailyBudgetMinutes: Number(body?.dailyMinutes) || undefined,
      });

      return NextResponse.json({
        folder: folderRow,
        tasksCreated: (insertedTasks || []).length,
        sessionsScheduled: dist.sessionsCreated,
        daysUsed: dist.daysUsed,
        habitCreated,
      });
    }

    return NextResponse.json({ error: 'Unsupported mode.' }, { status: 400 });
  } catch (err: unknown) {
    console.error('[/api/ai/curriculum] Error:', err);
    return NextResponse.json(
      { error: 'Curriculum generation failed. Please try again.' },
      { status: 500 }
    );
  }
}
