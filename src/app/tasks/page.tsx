import TasksClient from '@/components/TasksClient';
import { createServerClient } from '@/lib/supabase-server';
import { releaseDueNewYearPlans } from '@/lib/new-year-release';
import type { Task, TaskFolder } from '@/types';

export const dynamic = 'force-dynamic';

/**
 * Server Component entry for `/tasks`: pre-fetches tasks and folders in parallel
 * before streaming HTML so the study workspace paints immediately without waiting
 * on a client-side auth + Supabase waterfall.
 */
export default async function TasksPage() {
  let initialTasks: Task[] | null = null;
  let initialFolders: TaskFolder[] | null = null;
  let initialUserId: string | null = null;

  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      initialUserId = user.id;
      await releaseDueNewYearPlans(supabase, process.env.TELEGRAM_BOT_TOKEN?.trim() || '', {
        onlyUserId: user.id,
      }).catch(() => null);
      const [tasksRes, foldersRes] = await Promise.all([
        supabase
          .from('tasks')
          .select('id, user_id, folder_id, title, description, priority, difficulty, estimated_duration, status, due_date, reminder_at, reminder_sent, completed_at, created_at, updated_at')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(1500),
        supabase
          .from('task_folders')
          .select('id, user_id, name, description, due_date, color, icon, folder_type, affinity, is_archived, created_at, updated_at')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
      ]);

      initialTasks = (tasksRes.data as Task[]) ?? [];
      initialFolders = (foldersRes.data as TaskFolder[]) ?? [];
    }
  } catch (err) {
    console.warn('[TasksPage] SSR prefetch skipped, falling back to client fetch:', err);
  }

  return (
    <TasksClient
      initialTasks={initialTasks}
      initialFolders={initialFolders}
      initialUserId={initialUserId}
    />
  );
}
