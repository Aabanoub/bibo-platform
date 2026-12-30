import { createHash, randomBytes } from 'crypto';
import type { CountdownEvent, Task, TaskFolder } from '@/types';
import { computeExamSurvivalState, getExamDaysLeft } from '@/lib/exam-survival';
import { getSameDayCountdowns } from '@/lib/countdown-utils';
import {
  isTaskOverdue,
  calculateTaskScore,
  computeFolderDurationSummary,
  formatEstimatedMinutes,
} from '@/lib/task-utils';
import { toLocalDateStr } from '@/lib/date-utils';

export const ANDROID_APP_PACKAGE = 'com.evolve.lifeos';
export const LATEST_APK_VERSION_CODE = 14;
export const LATEST_APK_VERSION_NAME = '3.9.0';
export const APK_DOWNLOAD_URL =
  'https://github.com/Aabanoub/bibo-platform/releases/download/latest-apk/Evolve-Android.apk';
export const APK_RELEASES_PAGE_URL =
  'https://github.com/Aabanoub/bibo-platform/releases/tag/latest-apk';

export interface MobileExamSummary {
  title: string;
  targetDate: string;
  daysLeft: number;
  hoursLeft: number;
  remainingTasks: number;
  completedTasks: number;
  remainingMinutes: number;
  remainingTimeLabel: string;
  folderId: string | null;
}

export interface MobileTaskSummary {
  id: string;
  title: string;
  priority: string;
  dueDate: string | null;
  isOverdue: boolean;
  folderName: string | null;
  estimatedMinutes: number;
}

export interface MobileHabitSummary {
  id: string;
  name: string;
  frequency: string;
  completedToday: boolean;
}

export interface MobileFinanceSummary {
  monthIncome: number;
  monthExpense: number;
  netBalance: number;
  transactionCount: number;
  monthLabel: string;
}

export interface MobileNotificationItem {
  id: string;
  title: string;
  message: string;
  category: string;
  actionUrl: string;
  scheduledFor: string;
}

export interface MobileSyncPayload {
  user: {
    name: string;
  };
  primaryExam: MobileExamSummary | null;
  todayTasks: MobileTaskSummary[];
  habits: MobileHabitSummary[];
  finance: MobileFinanceSummary;
  stats: {
    openTasks: number;
    overdueTasks: number;
    completedToday: number;
    habitsDoneToday: number;
    habitsTotalToday: number;
  };
  pendingNotifications: MobileNotificationItem[];
  appVersion: {
    webBuildId: string;
    latestApkVersionCode: number;
    latestApkVersionName: string;
    apkDownloadUrl: string;
    releasesPageUrl: string;
  };
  syncedAt: string;
}

/**
 * Generates a cryptographically strong pairing token prefixed with `ev_mob_`
 * for Android home-screen widgets and background notification workers.
 */
export function generateMobileDeviceToken(): string {
  return `ev_mob_${randomBytes(24).toString('base64url')}`;
}

/**
 * Computes the SHA-256 hex digest stored in `public.mobile_device_tokens.token_hash`.
 */
export function hashMobileDeviceToken(rawToken: string): string {
  return createHash('sha256').update(rawToken.trim()).digest('hex');
}

/**
 * Aggregates live user study state into the compact JSON payload consumed by
 * Android Home Screen Widgets (`ExamCountdownWidget`, `TodayTasksWidget`) and
 * background notification checks (`EvolveSyncWorker`), reusing web domain logic.
 */
export function buildMobileSyncSummary(input: {
  userName: string;
  folders: TaskFolder[];
  tasks: Task[];
  countdowns: Pick<CountdownEvent, 'id' | 'title' | 'target_date' | 'category'>[];
  habitsCount: number;
  habitsDoneTodayCount: number;
  habits?: MobileHabitSummary[];
  finance?: Partial<MobileFinanceSummary>;
  dueNotifications?: Array<{
    id: string;
    title: string;
    message: string;
    category: string;
    action_url?: string | null;
    scheduled_for: string;
  }>;
  now?: Date;
  webBuildId?: string;
}): MobileSyncPayload {
  const now = input.now ?? new Date();
  const todayStr = toLocalDateStr(now);
  const foldersMap = new Map(input.folders.map((f) => [f.id, f]));

  const survival = computeExamSurvivalState({
    folders: input.folders,
    tasks: input.tasks,
    countdowns: input.countdowns,
    now,
    dismissed: false,
  });

  // Resolve next active exam either from urgent survival state or nearest future exam countdown/folder
  let primaryExam: MobileExamSummary | null = null;
  if (survival.primaryExam) {
    const f = survival.primaryExam.folder;
    const targetIso = f.due_date || '';
    const hoursLeft = targetIso
      ? Math.max(0, Math.round((new Date(targetIso).getTime() - now.getTime()) / 3_600_000))
      : survival.primaryExam.daysLeft * 24;
    const folderTasks = input.tasks.filter((t) => t.folder_id === f.id);
    const durSummary = computeFolderDurationSummary(folderTasks);
    primaryExam = {
      title: f.name,
      targetDate: targetIso,
      daysLeft: survival.primaryExam.daysLeft,
      hoursLeft,
      remainingTasks: survival.primaryExam.remainingTasks.length,
      completedTasks: survival.primaryExam.completedCount,
      remainingMinutes: durSummary.remainingMinutes,
      remainingTimeLabel: formatEstimatedMinutes(durSummary.remainingMinutes),
      folderId: f.id,
    };
  } else {
    const futureExams = input.countdowns
      .filter(
        (c) =>
          (c.category === 'exam' || /\bexam\b|\bامتحان\b/i.test(c.title)) &&
          new Date(c.target_date).getTime() > now.getTime()
      )
      .sort((a, b) => new Date(a.target_date).getTime() - new Date(b.target_date).getTime());

    if (futureExams.length > 0) {
      const nextEx = futureExams[0];
      const sameDayPeers = getSameDayCountdowns(futureExams, nextEx);
      const extraCount = Math.max(0, sameDayPeers.length - 1);
      const combinedTitle =
        extraCount > 0 ? `${nextEx.title} (+${extraCount} same day)` : nextEx.title;
      const diffMs = new Date(nextEx.target_date).getTime() - now.getTime();
      primaryExam = {
        title: combinedTitle,
        targetDate: nextEx.target_date,
        daysLeft: Math.max(0, getExamDaysLeft(nextEx.target_date, now)),
        hoursLeft: Math.max(1, Math.round(diffMs / 3_600_000)),
        remainingTasks: 0,
        completedTasks: 0,
        remainingMinutes: 0,
        remainingTimeLabel: '0m',
        folderId: null,
      };
    }
  }

  // Flag same-day exams even when survival.primaryExam is active so Home Widget never hides the 2nd exam
  if (primaryExam && primaryExam.targetDate && !primaryExam.title.includes('same day)')) {
    const futureExams = input.countdowns.filter(
      (c) =>
        (c.category === 'exam' || /\bexam\b|\bامتحان\b/i.test(c.title)) &&
        new Date(c.target_date).getTime() > now.getTime()
    );
    const sameDayPeers = getSameDayCountdowns(futureExams, {
      id: '__primary__',
      title: primaryExam.title,
      category: 'exam',
      target_date: primaryExam.targetDate,
    });
    if (sameDayPeers.length >= 2) {
      primaryExam = {
        ...primaryExam,
        title: `${primaryExam.title} (+${sameDayPeers.length - 1} same day)`,
      };
    }
  }

  const openTasksList = input.tasks.filter((t) => t.status !== 'done');
  const overdueTasks = openTasksList.filter((t) =>
    isTaskOverdue(t, t.folder_id ? foldersMap.get(t.folder_id) : undefined, now)
  ).length;

  const completedToday = input.tasks.filter(
    (t) => t.status === 'done' && (t.completed_at || t.updated_at || '').slice(0, 10) === todayStr
  ).length;

  const topTasks = [...openTasksList]
    .sort((a, b) => {
      const fa = a.folder_id ? foldersMap.get(a.folder_id) : undefined;
      const fb = b.folder_id ? foldersMap.get(b.folder_id) : undefined;
      return calculateTaskScore(b, fb, now) - calculateTaskScore(a, fa, now);
    })
    .slice(0, 5)
    .map((t) => {
      const folder = t.folder_id ? foldersMap.get(t.folder_id) : undefined;
      return {
        id: t.id,
        title: t.title,
        priority: t.priority,
        dueDate: t.due_date ? t.due_date.slice(0, 10) : folder?.due_date?.slice(0, 10) || null,
        isOverdue: isTaskOverdue(t, folder, now),
        folderName: folder?.name || null,
        estimatedMinutes:
          typeof t.estimated_duration === 'number' && t.estimated_duration > 0
            ? Math.round(t.estimated_duration)
            : 30,
      };
    });

  // Synthesize due task reminders & urgent exam alerts alongside scheduled_notifications
  const notifications: MobileNotificationItem[] = (input.dueNotifications || []).map((n) => ({
    id: `sched:${n.id}`,
    title: n.title,
    message: n.message,
    category: n.category || 'reminder',
    actionUrl: n.action_url || '/',
    scheduledFor: n.scheduled_for,
  }));

  for (const t of openTasksList) {
    if (!t.reminder_at) continue;
    const remMs = new Date(t.reminder_at).getTime();
    if (!Number.isFinite(remMs)) continue;
    // Notify within [reminder_at .. reminder_at + 12h] when overdue/due now
    const ageMs = now.getTime() - remMs;
    if (ageMs >= 0 && ageMs <= 12 * 3_600_000) {
      notifications.push({
        id: `task_rem:${t.id}:${t.reminder_at}`,
        title: `Task Reminder: ${t.title}`,
        message: `Priority ${t.priority.toUpperCase()} — tap to open Tasks`,
        category: 'task',
        actionUrl: '/tasks',
        scheduledFor: t.reminder_at,
      });
    }
  }

  if (primaryExam && primaryExam.hoursLeft > 0 && primaryExam.hoursLeft <= 24) {
    notifications.push({
      id: `exam_24h:${primaryExam.title}:${primaryExam.targetDate.slice(0, 10)}`,
      title: `Exam Soon: ${primaryExam.title}`,
      message: `${primaryExam.hoursLeft}h remaining${
        primaryExam.remainingTasks > 0
          ? ` · ${primaryExam.remainingTasks} lesson${primaryExam.remainingTasks === 1 ? '' : 's'} left`
          : ''
      }`,
      category: 'countdown',
      actionUrl: '/tasks',
      scheduledFor: primaryExam.targetDate || now.toISOString(),
    });
  }

  const monthLabel = now.toLocaleString('en-US', { month: 'short', year: 'numeric' });
  const monthIncome = Number(input.finance?.monthIncome || 0);
  const monthExpense = Number(input.finance?.monthExpense || 0);
  const finance: MobileFinanceSummary = {
    monthIncome,
    monthExpense,
    netBalance:
      typeof input.finance?.netBalance === 'number'
        ? input.finance.netBalance
        : monthIncome - monthExpense,
    transactionCount: Number(input.finance?.transactionCount || 0),
    monthLabel: input.finance?.monthLabel || monthLabel,
  };

  return {
    user: {
      name: input.userName || 'Friend',
    },
    primaryExam,
    todayTasks: topTasks,
    habits: (input.habits || []).slice(0, 4),
    finance,
    stats: {
      openTasks: openTasksList.length,
      overdueTasks,
      completedToday,
      habitsDoneToday: input.habitsDoneTodayCount,
      habitsTotalToday: input.habitsCount,
    },
    pendingNotifications: notifications.slice(0, 10),
    appVersion: {
      webBuildId:
        input.webBuildId ||
        process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 8) ||
        'live-web',
      latestApkVersionCode: LATEST_APK_VERSION_CODE,
      latestApkVersionName: LATEST_APK_VERSION_NAME,
      apkDownloadUrl: APK_DOWNLOAD_URL,
      releasesPageUrl: APK_RELEASES_PAGE_URL,
    },
    syncedAt: now.toISOString(),
  };
}
