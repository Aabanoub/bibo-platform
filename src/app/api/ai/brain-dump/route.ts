import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { parseBrainDump, type BrainDumpRouteItem } from '@/lib/brain-dump';
import { generatePlainText, getProviderKeys } from '@/lib/ai-providers';
import { toLocalDateStr } from '@/lib/date-utils';
import { CATEGORIES } from '@/lib/finance-constants';
import { enforcePlatformAccessAndQuota } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export interface CreatedBrainDumpRecord {
  table: 'tasks' | 'transactions' | 'notes';
  id: string;
  target: 'task' | 'finance' | 'note';
  label: string;
}

/**
 * Uses the LLM JSON extractor as a fallback only for ambiguous brain-dump clauses
 * that the zero-cost deterministic parser could not classify confidently.
 *
 * @param clauses - Remaining unclassified text clauses.
 * @param folders - Available user task folders for context.
 * @returns Additional structured route items extracted by the LLM, or `[]` if unavailable.
 */
async function extractFallbackItemsWithAi(
  clauses: string[],
  folders: Array<{ id: string; name: string }>
): Promise<BrainDumpRouteItem[]> {
  if (clauses.length === 0) return [];
  const keys = getProviderKeys();
  if (!keys.groq && !keys.cerebras && !keys.gemini && !keys.openrouter) {
    return [];
  }

  const today = toLocalDateStr();
  const folderNames = folders.map((f) => `${f.id}:${f.name}`).join(', ');
  const prompt = `
Extract concrete personal actions from these user clauses into strict JSON:
Clauses: ${JSON.stringify(clauses)}
Today: ${today}
Valid finance categories: ${CATEGORIES.join(', ')}
Folders (id:name): ${folderNames || 'none'}

Return JSON with this exact shape:
{
  "items": [
    { "target": "task", "title": "...", "priority": "low|medium|high|urgent", "dueDate": "YYYY-MM-DD or null", "folderId": "id or null" },
    { "target": "finance", "txType": "expense|income", "amount": 10, "category": "Food", "description": "...", "date": "${today}" },
    { "target": "note", "title": "...", "content": "..." }
  ]
}
If a clause is only a question or greeting, omit it.`.trim();

  try {
    const res = await generatePlainText(
      'You are a strict JSON action extractor. Output raw valid JSON only without markdown fences.',
      prompt,
      { temperature: 0.1, strategy: 'speed' }
    );
    const stripped = res.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const parsed = JSON.parse(stripped);
    if (!Array.isArray(parsed?.items)) return [];

    const valid: BrainDumpRouteItem[] = [];
    for (const raw of parsed.items.slice(0, 8)) {
      if (raw?.target === 'task' && typeof raw.title === 'string' && raw.title.trim()) {
        valid.push({
          target: 'task',
          title: raw.title.trim().slice(0, 200),
          priority: ['urgent', 'high', 'medium', 'low'].includes(raw.priority)
            ? raw.priority
            : 'medium',
          dueDate:
            typeof raw.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dueDate)
              ? raw.dueDate
              : null,
          folderId: typeof raw.folderId === 'string' ? raw.folderId : null,
          folderName: null,
        });
      } else if (raw?.target === 'finance' && Number(raw.amount) > 0) {
        valid.push({
          target: 'finance',
          txType: raw.txType === 'income' ? 'income' : 'expense',
          amount: Math.round(Number(raw.amount) * 100) / 100,
          category: typeof raw.category === 'string' ? raw.category : 'Other',
          description: String(raw.description || raw.category || 'Entry').slice(0, 120),
          date:
            typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)
              ? raw.date
              : today,
        });
      } else if (raw?.target === 'note' && typeof raw.content === 'string' && raw.content.trim()) {
        valid.push({
          target: 'note',
          title: String(raw.title || raw.content.slice(0, 50)).slice(0, 80),
          content: raw.content.trim(),
        });
      }
    }
    return valid;
  } catch {
    return [];
  }
}

/**
 * Handles `POST /api/ai/brain-dump` to simultaneously route a single spoken or
 * typed brain dump into `/tasks`, `/finance`, and `/notes`, returning created
 * record IDs so the client can offer a 1-tap Undo.
 *
 * @param req - Request with JSON `{ text: string }`.
 * @returns JSON `{ created: CreatedBrainDumpRecord[], skippedClauses: string[] }`.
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
      quotaBucket: 'ai_tools',
      routeLabel: '/api/ai/brain-dump',
    });
    if (guardBlock) return guardBlock;

    const body = await req.json().catch(() => ({}));
    const rawText = typeof body?.text === 'string' ? body.text.trim().slice(0, 4000) : '';
    if (!rawText) {
      return NextResponse.json({ error: '`text` is required.' }, { status: 400 });
    }

    const { data: foldersData } = await supabase
      .from('task_folders')
      .select('id, name')
      .eq('user_id', user.id)
      .eq('is_archived', false);
    const folders = (foldersData as Array<{ id: string; name: string }>) || [];

    const parsed = parseBrainDump(rawText, folders);
    const aiExtras =
      parsed.unmatchedClauses.length > 0
        ? await extractFallbackItemsWithAi(parsed.unmatchedClauses, folders)
        : [];
    const allItems = [...parsed.items, ...aiExtras].slice(0, 12);

    const created: CreatedBrainDumpRecord[] = [];

    for (const item of allItems) {
      if (item.target === 'task') {
        const { data } = await supabase
          .from('tasks')
          .insert({
            user_id: user.id,
            title: item.title,
            priority: item.priority,
            status: 'todo',
            due_date: item.dueDate,
            folder_id: item.folderId,
          })
          .select('id')
          .single();
        if (data?.id) {
          const suffix = [item.folderName, item.dueDate].filter(Boolean).join(' • ');
          created.push({
            table: 'tasks',
            id: data.id,
            target: 'task',
            label: suffix ? `${item.title} (${suffix})` : item.title,
          });
        }
      } else if (item.target === 'finance') {
        const { data } = await supabase
          .from('transactions')
          .insert({
            user_id: user.id,
            amount: item.amount,
            type: item.txType,
            category: item.category,
            description: item.description,
            date: item.date,
          })
          .select('id')
          .single();
        if (data?.id) {
          const sign = item.txType === 'income' ? '+' : '-';
          created.push({
            table: 'transactions',
            id: data.id,
            target: 'finance',
            label: `${sign}$${item.amount.toFixed(2)} • ${item.category} (${item.description})`,
          });
        }
      } else if (item.target === 'note') {
        const { data } = await supabase
          .from('notes')
          .insert({
            user_id: user.id,
            title: item.title,
            content: item.content,
            tags: ['brain-dump'],
          })
          .select('id')
          .single();
        if (data?.id) {
          created.push({
            table: 'notes',
            id: data.id,
            target: 'note',
            label: `${item.title}: ${item.content.slice(0, 80)}`,
          });
        }
      }
    }

    return NextResponse.json({
      created,
      unmatchedClauses: aiExtras.length > 0 ? [] : parsed.unmatchedClauses,
    });
  } catch (err: unknown) {
    console.error('[POST /api/ai/brain-dump] Error:', err);
    return NextResponse.json({ error: 'Failed to route brain dump.' }, { status: 500 });
  }
}

/**
 * Handles `DELETE /api/ai/brain-dump` to cleanly revert previously routed
 * brain-dump records for the signed-in user in one Undo operation.
 *
 * @param req - Request containing `{ items: Array<{ table, id }> }`.
 * @returns JSON `{ revertedCount: number }`.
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

    const guardBlock = await enforcePlatformAccessAndQuota({
      user,
      featureKey: 'voice_notes',
      quotaBucket: 'ai_tools',
      routeLabel: '/api/ai/brain-dump',
    });
    if (guardBlock) return guardBlock;

    const body = await req.json().catch(() => ({}));
    const items = Array.isArray(body?.items) ? body.items : [];
    const allowedTables = new Set(['tasks', 'transactions', 'notes']);

    let revertedCount = 0;
    for (const entry of items.slice(0, 20)) {
      if (!entry || !allowedTables.has(entry.table) || typeof entry.id !== 'string') continue;
      const { error } = await supabase
        .from(entry.table)
        .delete()
        .eq('id', entry.id)
        .eq('user_id', user.id);
      if (!error) revertedCount++;
    }

    return NextResponse.json({ revertedCount });
  } catch (err: unknown) {
    console.error('[DELETE /api/ai/brain-dump] Error:', err);
    return NextResponse.json({ error: 'Failed to undo brain dump.' }, { status: 500 });
  }
}
