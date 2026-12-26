import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import {
  compileAiTrainingPrompt,
  invalidateAiTrainingCache,
  loadAiTrainingState,
  type AiTrainingConfig,
  type EmojiLevel,
  type LanguageStyle,
  type TonePreset,
  type TrainingRule,
} from '@/lib/ai-training';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

const VALID_TONES: readonly TonePreset[] = [
  'warm-coach',
  'sharp-exec',
  'playful-buddy',
  'calm-mentor',
];
const VALID_EMOJI_LEVELS: readonly EmojiLevel[] = ['none', 'subtle', 'expressive'];
const VALID_LANGUAGES: readonly LanguageStyle[] = [
  'match_user_bilingual',
  'english_primary',
  'arabic_primary',
];
const VALID_RULE_CATEGORIES = new Set([
  'tone',
  'psychology',
  'productivity',
  'boundaries',
  'language',
]);

/**
 * Authenticates the caller via Supabase cookies and verifies owner privileges.
 */
async function requireOwnerSession() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Unauthorized.' }, { status: 401 }),
    };
  }

  if (!isOwnerUser(user)) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Forbidden. Owner access required.' },
        { status: 403 }
      ),
    };
  }

  return { user, errorResponse: null };
}

/**
 * Clamps numeric slider values (`warmth`, `directness`, `humor`) within 1..5.
 */
function clampScale(value: unknown, fallback = 3): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(5, Math.max(1, Math.round(n)));
}

/**
 * GET /api/ai/training
 * Returns the global AI behavior config, example dialogues, and compiled prompt preview
 * exclusively for verified app owners.
 */
export async function GET() {
  try {
    const { errorResponse } = await requireOwnerSession();
    if (errorResponse) return errorResponse;

    const { config, examples } = await loadAiTrainingState();
    return NextResponse.json({
      config,
      examples,
      compiledPreview: compileAiTrainingPrompt(config, examples),
    });
  } catch (err) {
    console.error('[api/ai/training GET] Error:', err);
    return NextResponse.json(
      { error: 'Failed to load AI training studio configuration.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/ai/training
 * Updates the global AI personality, tone sliders, active rules, guardrails, and
 * custom playbook, then clears the in-memory prompt cache immediately.
 */
export async function PUT(request: NextRequest) {
  try {
    const { user, errorResponse } = await requireOwnerSession();
    if (errorResponse || !user) return errorResponse!;

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid training payload.' }, { status: 400 });
    }

    const identity_prompt =
      typeof body.identity_prompt === 'string'
        ? body.identity_prompt.trim().slice(0, 2000)
        : '';

    const tone_preset: TonePreset = VALID_TONES.includes(body.tone_preset)
      ? body.tone_preset
      : 'warm-coach';

    const emoji_level: EmojiLevel = VALID_EMOJI_LEVELS.includes(body.emoji_level)
      ? body.emoji_level
      : 'subtle';

    const language_style: LanguageStyle = VALID_LANGUAGES.includes(body.language_style)
      ? body.language_style
      : 'match_user_bilingual';

    const rules: TrainingRule[] = Array.isArray(body.rules)
      ? body.rules
          .slice(0, 25)
          .map((item: any, idx: number): TrainingRule => ({
            id:
              typeof item?.id === 'string' && item.id.trim()
                ? item.id.trim().slice(0, 64)
                : `rule-${Date.now()}-${idx}`,
            title:
              typeof item?.title === 'string'
                ? item.title.trim().slice(0, 80)
                : 'Rule',
            instruction:
              typeof item?.instruction === 'string'
                ? item.instruction.trim().slice(0, 500)
                : '',
            category: VALID_RULE_CATEGORIES.has(item?.category)
              ? item.category
              : 'tone',
            enabled: Boolean(item?.enabled ?? true),
          }))
          .filter((r: TrainingRule) => r.instruction.length > 0)
      : [];

    const never_do: string[] = Array.isArray(body.never_do)
      ? body.never_do
          .map((entry: unknown) =>
            typeof entry === 'string' ? entry.trim().slice(0, 300) : ''
          )
          .filter(Boolean)
          .slice(0, 20)
      : [];

    const custom_playbook =
      typeof body.custom_playbook === 'string'
        ? body.custom_playbook.trim().slice(0, 4000)
        : '';

    const payload: Partial<AiTrainingConfig> = {
      id: 'global',
      identity_prompt,
      tone_preset,
      warmth: clampScale(body.warmth, 4),
      directness: clampScale(body.directness, 4),
      humor: clampScale(body.humor, 3),
      emoji_level,
      language_style,
      rules,
      never_do,
      custom_playbook,
      updated_by: user.email || user.id,
      updated_at: new Date().toISOString(),
    };

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { data, error } = await admin
      .from('ai_training_config')
      .upsert(payload, { onConflict: 'id' })
      .select('*')
      .single();

    if (error) {
      console.error('[api/ai/training PUT] DB error:', error);
      return NextResponse.json({ error: 'Failed to save AI training rules.' }, { status: 500 });
    }

    invalidateAiTrainingCache();
    const { examples } = await loadAiTrainingState();

    return NextResponse.json({
      ok: true,
      config: data,
      compiledPreview: compileAiTrainingPrompt(data as AiTrainingConfig, examples),
    });
  } catch (err) {
    console.error('[api/ai/training PUT] Error:', err);
    return NextResponse.json(
      { error: 'Failed to save AI training rules.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/ai/training
 * Adds or updates a few-shot example conversation pair (`title`, `category`,
 * `user_message`, `ideal_reply`) and refreshes the active training cache.
 */
export async function POST(request: NextRequest) {
  try {
    const { errorResponse } = await requireOwnerSession();
    if (errorResponse) return errorResponse;

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid example payload.' }, { status: 400 });
    }

    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 100) : '';
    const category =
      typeof body.category === 'string' && body.category.trim()
        ? body.category.trim().slice(0, 40)
        : 'general';
    const user_message =
      typeof body.user_message === 'string' ? body.user_message.trim().slice(0, 1000) : '';
    const ideal_reply =
      typeof body.ideal_reply === 'string' ? body.ideal_reply.trim().slice(0, 1500) : '';
    const is_active = body.is_active !== false;

    if (!title || !user_message || !ideal_reply) {
      return NextResponse.json(
        { error: 'Title, sample user message, and ideal AI reply are all required.' },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const nowIso = new Date().toISOString();

    let saved;
    if (typeof body.id === 'string' && body.id.trim() && !body.id.startsWith('default-')) {
      const { data, error } = await admin
        .from('ai_training_examples')
        .update({
          title,
          category,
          user_message,
          ideal_reply,
          is_active,
          updated_at: nowIso,
        })
        .eq('id', body.id.trim())
        .select('*')
        .single();
      if (error) {
        console.error('[api/ai/training POST update] DB error:', error);
        return NextResponse.json({ error: 'Failed to update training example.' }, { status: 500 });
      }
      saved = data;
    } else {
      const { data, error } = await admin
        .from('ai_training_examples')
        .insert({
          title,
          category,
          user_message,
          ideal_reply,
          is_active,
          updated_at: nowIso,
        })
        .select('*')
        .single();
      if (error) {
        console.error('[api/ai/training POST insert] DB error:', error);
        return NextResponse.json({ error: 'Failed to save training example.' }, { status: 500 });
      }
      saved = data;
    }

    invalidateAiTrainingCache();
    const state = await loadAiTrainingState();

    return NextResponse.json({
      ok: true,
      example: saved,
      examples: state.examples,
      compiledPreview: compileAiTrainingPrompt(state.config, state.examples),
    });
  } catch (err) {
    console.error('[api/ai/training POST] Error:', err);
    return NextResponse.json(
      { error: 'Failed to save training example.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/ai/training?id=<uuid>
 * Removes an example conversation pair by ID and clears the training cache.
 */
export async function DELETE(request: NextRequest) {
  try {
    const { errorResponse } = await requireOwnerSession();
    if (errorResponse) return errorResponse;

    const id = new URL(request.url).searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ error: 'Missing example ID.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { error } = await admin.from('ai_training_examples').delete().eq('id', id);
    if (error) {
      console.error('[api/ai/training DELETE] DB error:', error);
      return NextResponse.json({ error: 'Failed to delete training example.' }, { status: 500 });
    }

    invalidateAiTrainingCache();
    const state = await loadAiTrainingState();

    return NextResponse.json({
      ok: true,
      examples: state.examples,
      compiledPreview: compileAiTrainingPrompt(state.config, state.examples),
    });
  } catch (err) {
    console.error('[api/ai/training DELETE] Error:', err);
    return NextResponse.json(
      { error: 'Failed to delete training example.' },
      { status: 500 }
    );
  }
}
