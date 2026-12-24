import { redirect } from 'next/navigation';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { compileAiTrainingPrompt, loadAiTrainingState } from '@/lib/ai-training';
import AiTrainerStudio from '@/components/AiTrainerStudio';

export const dynamic = 'force-dynamic';

/**
 * Owner-only server page gating access to the global AI Behavior Training Studio.
 * Non-owners and unauthenticated requests are redirected away on the server before
 * any trainer data or UI bundle renders.
 */
export default async function AiTrainerPage() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !isOwnerUser(user)) {
    redirect('/');
  }

  const { config, examples } = await loadAiTrainingState();
  const compiledPreview = compileAiTrainingPrompt(config, examples);

  return (
    <AiTrainerStudio
      initialConfig={config}
      initialExamples={examples}
      initialCompiledPreview={compiledPreview}
    />
  );
}
