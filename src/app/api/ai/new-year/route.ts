import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { generatePlainText, generateStructuredJson } from '@/lib/ai-providers';
import { parseNewYearPlanPdfWithGemini } from '@/lib/ai-media-server';
import {
  computeWrapped2026Stats,
  isNewYearStartedInTimezone,
  normalizeNewYearBlueprint,
  queueOrCommitNewYearBlueprint,
  type NewYearPlanBlueprint,
} from '@/lib/new-year';
import { releaseDueNewYearPlans } from '@/lib/new-year-release';
import { enforcePlatformAccessAndQuota } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Handles `GET /api/ai/new-year` to release any queued plans whose New Year
 * midnight has arrived and return the signed-in user's queued 2027 Vault plans.
 */
export async function GET() {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
    const releaseSummary = await releaseDueNewYearPlans(supabase, botToken, {
      onlyUserId: user.id,
    });

    const [{ data: profile }, { data: queuedPlans }] = await Promise.all([
      supabase
        .from('profiles')
        .select('telegram_timezone')
        .eq('id', user.id)
        .maybeSingle(),
      supabase
        .from('new_year_queued_plans')
        .select('*')
        .eq('user_id', user.id)
        .eq('status', 'queued')
        .order('created_at', { ascending: false }),
    ]);

    const timezone = profile?.telegram_timezone || 'Africa/Cairo';
    const newYearStarted = isNewYearStartedInTimezone(new Date(), 2027, timezone);

    return NextResponse.json({
      queuedPlans: queuedPlans || [],
      timezone,
      newYearStarted,
      justReleasedCount: releaseSummary.launched,
    });
  } catch (err: unknown) {
    console.error('[/api/ai/new-year GET] Error:', err);
    return NextResponse.json(
      { error: 'Could not fetch 2027 vault.' },
      { status: 500 }
    );
  }
}

/**
 * Handles `DELETE /api/ai/new-year?id=...` so the user can remove/cancel a
 * queued 2027 plan before midnight Jan 1.
 */
export async function DELETE(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    const id = req.nextUrl.searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Plan id is required.' }, { status: 400 });
    }

    const { error } = await supabase
      .from('new_year_queued_plans')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id)
      .eq('status', 'queued');

    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    console.error('[/api/ai/new-year DELETE] Error:', err);
    return NextResponse.json(
      { error: 'Could not delete queued plan.' },
      { status: 500 }
    );
  }
}

/**
 * Handles `POST /api/ai/new-year` for all 2027 New Year Experience workflows:
 * - `'wrapped'`: Computes real 2026 stats and generates an AI Year-in-Review reflection.
 * - `'co_think'`: Collaboratively thinks with the user to design or iteratively refine a
 *   structured 2027 Blueprint (`task_folders`, `tasks`, and `habits`).
 * - `'import_pdf'` (`multipart/form-data`): Extracts a 2027 Blueprint from an uploaded
 *   external AI `.pdf`, `.txt`, or `.md` plan file.
 * - `'commit'`: Saves the reviewed/customized Blueprint into Supabase (`task_folders`,
 *   `tasks`, `habits`, and a pinned `notes` blueprint).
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
      featureKey: 'new_year_vault',
      quotaBucket: 'ai_tools',
      routeLabel: '/api/ai/new-year',
    });
    if (guardBlock) return guardBlock;

    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File | Blob | null;
      const instructions = String(formData.get('instructions') || '').trim();

      if (!file) {
        return NextResponse.json({ error: 'Please select a PDF or plan document to upload.' }, { status: 400 });
      }
      if (file.size > 4 * 1024 * 1024) {
        return NextResponse.json(
          {
            error:
              'Plan file exceeds the 4 MB web upload limit. Export a lighter PDF or paste/send larger PDFs directly to @bibo_platform1522_bot on Telegram (up to 15 MB).',
          },
          { status: 413 }
        );
      }

      const fileName = ((file as File).name || '').toLowerCase();
      const mime = (file.type || '').toLowerCase();
      const isPdf = mime === 'application/pdf' || fileName.endsWith('.pdf');
      const isText =
        mime.startsWith('text/') ||
        fileName.endsWith('.txt') ||
        fileName.endsWith('.md') ||
        fileName.endsWith('.markdown');

      if (!isPdf && !isText) {
        return NextResponse.json(
          { error: 'Unsupported file format. Upload a .pdf, .md, or .txt Year Plan file.' },
          { status: 400 }
        );
      }

      let blueprint: NewYearPlanBlueprint;
      if (isPdf) {
        const buffer = Buffer.from(await file.arrayBuffer());
        blueprint = await parseNewYearPlanPdfWithGemini(
          buffer.toString('base64'),
          instructions
        );
      } else {
        if (file.size > 2 * 1024 * 1024) {
          return NextResponse.json({ error: 'Text plan exceeds 2 MB limit.' }, { status: 413 });
        }
        const rawText = (await file.text()).slice(0, 16_000);
        const parsed = await generateStructuredJson<any>(
          `Convert this personal/AI-generated 2027 Year Plan into clean JSON with:
{
  "vision_title": "string",
  "mantra": "string",
  "ai_coach_note": "string",
  "identity_shifts": ["string"],
  "folders": [{ "name": "string", "color": "blue|purple|emerald|amber|rose|cyan", "icon": "book|graduation-cap|folder|file-text|award", "description": "string", "due_date": "YYYY-MM-DD|null", "tasks": [{ "title": "string", "priority": "low|medium|high|urgent", "difficulty": "easy|medium|hard", "estimated_duration": 30, "due_date": "YYYY-MM-DD|null", "description": "string|null" }] }],
  "habits": [{ "name": "string", "frequency": "daily|weekly", "color": "emerald|blue|purple|amber|rose|cyan", "icon": "🔥", "description": "string|null" }]
}
Preserve Arabic/English text accurately.`,
          `${rawText}${instructions ? `\n\nExtra instructions: ${instructions}` : ''}`,
          { strategy: 'reasoning', maxTokens: 4096 }
        );
        blueprint = normalizeNewYearBlueprint(parsed);
      }

      return NextResponse.json({ blueprint });
    }

    // -----------------------------------------------------------------------
    // JSON Modes: 'wrapped' | 'co_think' | 'commit'
    // -----------------------------------------------------------------------
    const body = await req.json().catch(() => ({}));
    const mode = String(body?.mode || '');

    if (mode === 'wrapped') {
      const stats = await computeWrapped2026Stats(supabase, user.id);
      const userName =
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        user.email?.split('@')[0] ||
        'Achiever';

      const { text: reflection } = await generatePlainText(
        `You are an energizing, perceptive personal mentor inside Evolve Life OS.
Write a short, inspiring 2026 -> 2027 transition reflection (max 130 words, warm & honest, no clichés). Highlight concrete momentum from their stats and give 1 sharp principle for entering 2027.`,
        `User: ${userName}
2026 Stats:
- Completed Tasks: ${stats.tasksCompleted} (Open backlog: ${stats.openTasks})
- Habit Check-ins: ${stats.habitCheckins} across ${stats.totalHabits} habits
- Deep Focus: ${stats.focusMinutes} min across ${stats.studySessions} sessions
- Notes Written: ${stats.notesWritten}
- Net Saved: $${stats.netSaved} (Income $${stats.totalIncome}, Expenses $${stats.totalExpenses})`,
        { strategy: 'speed', temperature: 0.65, maxTokens: 320 }
      );

      return NextResponse.json({ stats, reflection });
    }

    if (mode === 'co_think') {
      const pillars: string[] = Array.isArray(body?.pillars)
        ? body.pillars.map((p: any) => String(p)).slice(0, 10)
        : [];
      const goalsText = typeof body?.goalsText === 'string' ? body.goalsText.trim().slice(0, 4000) : '';
      const challengesText =
        typeof body?.challengesText === 'string' ? body.challengesText.trim().slice(0, 1500) : '';
      const dailyMinutesBudget = Number(body?.dailyMinutesBudget) || 60;
      const refinementPrompt =
        typeof body?.refinementPrompt === 'string'
          ? body.refinementPrompt.trim().slice(0, 1500)
          : '';
      const previousBlueprint = body?.previousBlueprint || null;

      if (!goalsText && pillars.length === 0 && !refinementPrompt) {
        return NextResponse.json(
          { error: 'Share at least one goal, pillar, or idea for 2027.' },
          { status: 400 }
        );
      }

      const [stats, foldersRes, habitsRes] = await Promise.all([
        computeWrapped2026Stats(supabase, user.id),
        supabase
          .from('task_folders')
          .select('name')
          .eq('user_id', user.id)
          .eq('is_archived', false),
        supabase.from('habits').select('name').eq('user_id', user.id),
      ]);

      const existingFolders = ((foldersRes.data as Array<{ name: string }>) || [])
        .map((f) => f.name)
        .slice(0, 20);
      const existingHabits = ((habitsRes.data as Array<{ name: string }>) || [])
        .map((h) => h.name)
        .slice(0, 20);

      const systemPrompt = `You are a world-class personal transformation architect inside Evolve Life OS.
Think WITH the user to design or refine a concrete, realistic, inspiring 2027 Transformation Blueprint.

Analyze what they want to become, spot overload risks against their daily time budget (${dailyMinutesBudget} min/day), and turn abstract wishes into:
1. "ai_coach_note": Thoughtful 2-4 sentence coaching commentary (why you structured the plan this way + what trap to avoid).
2. "identity_shifts": 2-4 crisp identity shifts (e.g., "From cramming late -> consistent 45-min daily builder").
3. "folders": 2-6 focused 2027 Goal Folders, each with 3-7 concrete Q1/annual tasks (with realistic estimated_duration in minutes, priority, difficulty, and optional 2027 due_date YYYY-MM-DD).
4. "habits": 3-8 sustainable daily or weekly habits matched to their lifestyle (avoid duplicating their existing habits unless upgrading them).

Language rule: If the user writes in Arabic or mixed Arabic + English, respond in matching natural style while preserving clean titles.
Return ONLY valid JSON matching:
{
  "vision_title": "string",
  "mantra": "string",
  "ai_coach_note": "string",
  "identity_shifts": ["string"],
  "folders": [{ "name": "string", "color": "blue|purple|emerald|amber|rose|cyan", "icon": "book|graduation-cap|folder|file-text|award", "description": "string", "due_date": "YYYY-MM-DD|null", "tasks": [{ "title": "string", "priority": "low|medium|high|urgent", "difficulty": "easy|medium|hard", "estimated_duration": 30, "due_date": "YYYY-MM-DD|null", "description": "string|null" }] }],
  "habits": [{ "name": "string", "frequency": "daily|weekly", "color": "emerald|blue|purple|amber|rose|cyan", "icon": "🔥", "description": "string|null" }]
}`;

      const userPrompt = previousBlueprint && refinementPrompt
        ? `Refine the existing 2027 Blueprint below according to the user's feedback.

USER REFINEMENT REQUEST:
${refinementPrompt}

EXISTING BLUEPRINT JSON:
${JSON.stringify(previousBlueprint).slice(0, 8000)}`
        : `Design my 2027 Blueprint!

Selected Focus Pillars: ${pillars.join(', ') || 'General Growth'}
What I want to achieve / change in 2027:
${goalsText || 'Build strong momentum across my selected pillars.'}
Biggest obstacles in 2026: ${challengesText || 'Staying consistent week after week'}
Daily time budget for new goals: ~${dailyMinutesBudget} minutes/day

My 2026 Context:
- Completed ${stats.tasksCompleted} tasks, logged ${stats.habitCheckins} habit check-ins, ${stats.focusMinutes} focus mins
- Existing Task Folders: ${existingFolders.join(', ') || 'None'}
- Existing Habits: ${existingHabits.join(', ') || 'None'}`;

      const rawJson = await generateStructuredJson<any>(systemPrompt, userPrompt, {
        strategy: 'reasoning',
        temperature: 0.4,
        maxTokens: 4096,
      });

      const blueprint = normalizeNewYearBlueprint(rawJson);
      return NextResponse.json({ blueprint });
    }

    if (mode === 'commit') {
      if (!body?.blueprint) {
        return NextResponse.json({ error: 'Blueprint payload is required.' }, { status: 400 });
      }
      const outcome = await queueOrCommitNewYearBlueprint(supabase, user.id, body.blueprint, {
        saveNote: body?.saveNote !== false,
        targetYear: 2027,
        existingQueuedId: typeof body?.queuedId === 'string' ? body.queuedId : null,
      });
      return NextResponse.json(outcome);
    }

    return NextResponse.json({ error: 'Unsupported New Year AI mode.' }, { status: 400 });
  } catch (err: unknown) {
    console.error('[/api/ai/new-year] Error:', err);
    return NextResponse.json(
      { error: 'Failed to process New Year request.' },
      { status: 500 }
    );
  }
}
