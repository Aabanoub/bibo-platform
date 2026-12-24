import type { SupabaseClient } from '@supabase/supabase-js';
import {
  deduplicateNewLessons,
  fetchYouTubeLatestVideos,
  parseDurationToMinutes,
  type IncomingCourseLesson,
  type WatchedYouTubeFeed,
} from '@/lib/course-sync';
import {
  getConfiguredTelegramChatId,
  sendTelegramMarkdown,
} from '@/lib/telegram-client';

export interface CourseSyncSummary {
  folderId: string | null;
  folderName: string;
  addedCount: number;
  skippedCount: number;
  totalMinutesAdded: number;
  addedLessons: IncomingCourseLesson[];
}

/**
 * Syncs newly uploaded teacher course videos into the user's `/tasks` folder,
 * skipping any lessons whose title already exists, assigning exact video
 * durations (`estimated_duration`), and sending a Telegram alert when configured.
 *
 * @param supabase - Privileged or user-scoped Supabase client.
 * @param userId - Target owner user UUID.
 * @param input - Course metadata (`folderName`, `platform`, `lessons`).
 * @returns Detailed {@link CourseSyncSummary}.
 */
export async function syncCourseLessonsForUser(
  supabase: SupabaseClient,
  userId: string,
  input: {
    folderName: string;
    platform?: string;
    lessons: IncomingCourseLesson[];
    notifyTelegram?: boolean;
  }
): Promise<CourseSyncSummary> {
  const folderName = String(input.folderName || input.platform || 'Course Videos')
    .trim()
    .slice(0, 80);

  const normalizedIncoming: IncomingCourseLesson[] = (input.lessons || [])
    .filter((l) => l && typeof l.title === 'string' && l.title.trim())
    .slice(0, 80)
    .map((l) => ({
      title: l.title.trim().slice(0, 200),
      durationMinutes: parseDurationToMinutes(l.durationMinutes, 30),
      url: l.url ? String(l.url).trim().slice(0, 500) : null,
    }));

  // 1. Find or create subject folder
  const { data: existingFolders } = await supabase
    .from('task_folders')
    .select('id, name')
    .eq('user_id', userId)
    .eq('is_archived', false);

  const matchedFolder = ((existingFolders as Array<{ id: string; name: string }>) || []).find(
    (f) => f.name.trim().toLowerCase() === folderName.toLowerCase()
  );

  let folderId = matchedFolder?.id || null;
  if (!folderId) {
    const { data: createdFolder } = await supabase
      .from('task_folders')
      .insert({
        user_id: userId,
        name: folderName,
        description: input.platform ? `Synced from ${input.platform}` : 'Synced course videos',
        color: 'blue',
        icon: 'book',
      })
      .select('id')
      .single();
    folderId = createdFolder?.id || null;
  }

  // 2. Deduplicate against existing user tasks cleanly
  const { data: existingTasks } = await supabase
    .from('tasks')
    .select('title')
    .eq('user_id', userId);

  const existingTitles = ((existingTasks as Array<{ title: string }>) || []).map((t) => t.title);
  const freshLessons = deduplicateNewLessons(normalizedIncoming, existingTitles);
  const skippedCount = normalizedIncoming.length - freshLessons.length;

  let totalMinutesAdded = 0;
  if (freshLessons.length > 0) {
    totalMinutesAdded = freshLessons.reduce((acc, item) => acc + item.durationMinutes, 0);
    await supabase.from('tasks').insert(
      freshLessons.map((lesson) => ({
        user_id: userId,
        folder_id: folderId,
        title: lesson.title,
        description: [
          input.platform ? `Source: ${input.platform}` : null,
          lesson.url ? `Link: ${lesson.url}` : null,
        ]
          .filter(Boolean)
          .join(' · ') || null,
        priority: 'high',
        difficulty: lesson.durationMinutes >= 50 ? 'hard' : 'medium',
        estimated_duration: lesson.durationMinutes,
        status: 'todo',
      }))
    );

    // 3. Notify Telegram when new teacher videos arrive
    if (input.notifyTelegram !== false) {
      const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
      const tgChatId = getConfiguredTelegramChatId();
      if (tgToken && tgChatId) {
        const preview = freshLessons
          .slice(0, 6)
          .map(
            (l) =>
              `• ${l.title.replace(/[*_`[\]]/g, '')} _(${l.durationMinutes}m)_`
          )
          .join('\n');
        await sendTelegramMarkdown(
          tgToken,
          tgChatId,
          `🎬 *New Videos Synced → ${folderName.replace(/[*_`[\]]/g, '')}*\n\n${preview}\n\n✅ Added *${freshLessons.length}* new task(s) · Total *${totalMinutesAdded} min*`
        );
      }
    }
  }

  return {
    folderId,
    folderName,
    addedCount: freshLessons.length,
    skippedCount,
    totalMinutesAdded,
    addedLessons: freshLessons,
  };
}

/**
 * Checks every YouTube RSS feed stored in a user's `watched_youtube_feeds` metadata
 * and syncs any newly uploaded videos + durations into `/tasks`.
 *
 * @param supabase - Admin or user Supabase client.
 * @param userId - Target user UUID.
 * @param feeds - List of {@link WatchedYouTubeFeed} entries.
 * @returns Per-feed sync summaries and total newly added lesson count.
 */
export async function checkWatchedYouTubeFeedsForUser(
  supabase: SupabaseClient,
  userId: string,
  feeds: WatchedYouTubeFeed[]
): Promise<{ totalAdded: number; summaries: CourseSyncSummary[] }> {
  const summaries: CourseSyncSummary[] = [];
  let totalAdded = 0;

  for (const feed of feeds.slice(0, 12)) {
    try {
      const videos = await fetchYouTubeLatestVideos(feed.feedUrl, 8);
      if (videos.length === 0) continue;
      const res = await syncCourseLessonsForUser(supabase, userId, {
        folderName: feed.folderName || 'YouTube Lessons',
        platform: 'YouTube',
        lessons: videos,
        notifyTelegram: true,
      });
      totalAdded += res.addedCount;
      summaries.push(res);
    } catch (err) {
      console.warn(`[YouTube Watcher] Feed check failed (${feed.folderName}):`, err);
    }
  }

  return { totalAdded, summaries };
}
