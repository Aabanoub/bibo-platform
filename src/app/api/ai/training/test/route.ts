import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { compileAiTrainingPrompt, loadAiTrainingState } from '@/lib/ai-training';
import { getProviderKeys, runAgentWithTools } from '@/lib/ai-providers';

export const dynamic = 'force-dynamic';
export const maxDuration = 45;

/**
 * POST /api/ai/training/test
 * Runs a safe, zero-cost sandbox simulation of how Evolve AI replies to a sample
 * user message using either the owner's unsaved draft training rules or the live saved rules.
 * Strictly restricted to verified application owners.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    if (!isOwnerUser(user)) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const keys = getProviderKeys();
    if (!keys.openrouter && !keys.gemini) {
      return NextResponse.json(
        { error: 'No AI provider keys configured on the server.' },
        { status: 500 }
      );
    }

    const body = await request.json().catch(() => null);
    const testMessage =
      typeof body?.testMessage === 'string' ? body.testMessage.trim().slice(0, 1500) : '';

    if (!testMessage) {
      return NextResponse.json(
        { error: 'Enter a sample user message to test the AI behavior.' },
        { status: 400 }
      );
    }

    const savedState = await loadAiTrainingState();
    const activeConfig = body?.draftConfig || savedState.config;
    const activeExamples = Array.isArray(body?.draftExamples)
      ? body.draftExamples
      : savedState.examples;

    const compiledTraining = compileAiTrainingPrompt(activeConfig, activeExamples);
    const sandboxSystemPrompt = [
      'You are in the EVOLVE AI TRAINING SANDBOX. Respond as Evolve AI dealing directly with a real user according to the playbook below. Do not claim to mutate real database records during simulation.',
      compiledTraining,
    ].join('\n\n');

    const result = await runAgentWithTools(
      sandboxSystemPrompt,
      [{ role: 'user', content: testMessage }],
      [],
      async () => ({ success: false }),
      {
        strategy: 'speed',
        maxSteps: 1,
        temperature: 0.65,
      }
    );

    if (!result) {
      return NextResponse.json(
        { error: 'AI simulator is temporarily busy. Please try again.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      reply: result.reply,
      modelUsed: `${result.provider}/${result.model}`,
      compiledTraining,
    });
  } catch (err) {
    console.error('[api/ai/training/test POST] Error:', err);
    return NextResponse.json(
      { error: 'Simulation failed. Please try again.' },
      { status: 500 }
    );
  }
}
