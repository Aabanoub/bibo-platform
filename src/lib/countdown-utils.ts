import type { CountdownEvent, Task, TaskFolder } from '@/types';

export interface CountdownPartition {
  expired: CountdownEvent[];
  upcoming: CountdownEvent[];
}

export type ExamMoodReflection = 'well' | 'mixed' | 'tough';

export interface PendingCountdownTransition {
  expiredIds: string[];
  finishedTitle: string;
  finishedCategory: CountdownEvent['category'];
  extraFinishedCount: number;
  nextEventId: string | null;
  nextTitle: string | null;
  nextTargetDate: string | null;
  nextCategory: CountdownEvent['category'] | null;
  clearedTotal: number;
  remainingTotal: number;
  createdAt: string;
}

export interface FolderWorkloadMatch {
  folderId: string;
  folderName: string;
  pendingCount: number;
  totalMinutes: number;
}

/**
 * Splits countdown events into expired (`target_date <= nowMs`) and remaining
 * upcoming (`target_date > nowMs`) events, sorting upcoming chronologically.
 */
export function splitExpiredAndUpcomingCountdowns(
  events: CountdownEvent[],
  nowMs: number = Date.now()
): CountdownPartition {
  const expired: CountdownEvent[] = [];
  const upcoming: CountdownEvent[] = [];

  for (const ev of events) {
    const targetMs = new Date(ev.target_date).getTime();
    if (Number.isFinite(targetMs) && targetMs <= nowMs) {
      expired.push(ev);
    } else {
      upcoming.push(ev);
    }
  }

  upcoming.sort((a, b) => {
    const aMs = new Date(a.target_date).getTime();
    const bMs = new Date(b.target_date).getTime();
    if (!Number.isFinite(aMs) && !Number.isFinite(bMs)) return 0;
    if (!Number.isFinite(aMs)) return 1;
    if (!Number.isFinite(bMs)) return -1;
    return aMs - bMs;
  });

  return { expired, upcoming };
}

/**
 * Picks which upcoming countdown event should be displayed next:
 * preserves `preferredId` if still upcoming; otherwise selects a pinned upcoming
 * event or falls back to the soonest chronological countdown (`upcoming[0]`).
 */
export function pickNextActiveCountdownId(
  upcoming: CountdownEvent[],
  preferredId?: string | null
): string | null {
  if (upcoming.length === 0) return null;
  if (preferredId && upcoming.some((ev) => ev.id === preferredId)) {
    return preferredId;
  }
  const pinned = upcoming.find((ev) => ev.is_pinned);
  return pinned ? pinned.id : upcoming[0].id;
}

/**
 * Estimates realistic waking study hours remaining before a countdown target
 * (scaling multi-day spans by 16 waking hours per 24-hour day).
 */
export function computeWakingHoursRemaining(diffMs: number): number {
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 0;
  const rawHours = diffMs / 3_600_000;
  if (rawHours <= 16) {
    return Math.max(1, Math.round(rawHours));
  }
  return Math.max(1, Math.round(rawHours * (16 / 24)));
}

/** Returns a `YYYY-MM-DD` local calendar day key for a timestamp/ISO string. */
export function getLocalDayKey(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Formats an event's local clock time (e.g. `"8:30 AM"`), returning `""` when
 * the timestamp is invalid.
 */
export function formatCountdownClockTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Returns all countdown events sharing the exact same local calendar day as
 * `activeEvent` (sorted chronologically by timestamp), so back-to-back or
 * same-day exams are always displayed together and never missed.
 */
export function getSameDayCountdowns<T extends { id: string; target_date: string }>(
  events: T[],
  activeEvent: T | null | undefined
): T[] {
  if (!activeEvent) return [];
  const activeKey = getLocalDayKey(activeEvent.target_date);
  if (!activeKey) return [activeEvent];

  const matching = events.filter((ev) => getLocalDayKey(ev.target_date) === activeKey);
  matching.sort((a, b) => new Date(a.target_date).getTime() - new Date(b.target_date).getTime());
  return matching;
}

/**
 * Formats remaining duration up to a target ISO date into a concise label
 * (e.g. `"2d 18h left"`, `"9h 20m left"`, or `"45m left"`).
 */
export function formatShortDurationSummary(
  targetIso: string | null | undefined,
  nowMs: number = Date.now()
): string {
  if (!targetIso) return '';
  const targetMs = new Date(targetIso).getTime();
  if (!Number.isFinite(targetMs)) return '';
  const diff = Math.max(0, targetMs - nowMs);
  if (diff === 0) return 'Due now';

  const totalMinutes = Math.floor(diff / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h left` : `${days}d left`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m left` : `${hours}h left`;
  }
  return `${Math.max(1, minutes)}m left`;
}

/**
 * Returns stage-aware study urgency guidance based on time remaining.
 */
export function getCountdownUrgencyGuidance(
  diffMs: number,
  category?: CountdownEvent['category'] | null
): { label: string; cue: string; tone: 'urgent' | 'soon' | 'steady' } {
  const hoursLeft = Math.max(0, diffMs / 3_600_000);
  const isExam = category === 'exam';

  if (hoursLeft <= 24) {
    return {
      label: 'Final Sprint',
      cue: isExam
        ? 'Focus on high-yield summaries, past papers, and solid sleep tonight.'
        : 'Lock in one final focused block before the deadline.',
      tone: 'urgent',
    };
  }
  if (hoursLeft <= 72) {
    return {
      label: 'High-Yield Window',
      cue: isExam
        ? 'Target weak chapters and run timed active-recall drills today.'
        : 'Break the remaining milestones into 2 to 3 focused sprints today.',
      tone: 'soon',
    };
  }
  return {
    label: 'Steady Pace',
    cue: 'Two focused study blocks a day now beats last-minute cramming later.',
    tone: 'steady',
  };
}

/**
 * Generates an immediate grounding and motivating reply for a student's
 * 1-tap post-exam reflection check-in.
 */
export function getReflectionEncouragement(
  mood: ExamMoodReflection,
  finishedTitle: string,
  nextTitle?: string | null,
  nextTimeLabel?: string | null
): string {
  if (mood === 'well') {
    return nextTitle
      ? `Great job! Carry that confidence straight into ${nextTitle}${nextTimeLabel ? ` (${nextTimeLabel})` : ''}. Even one light session today keeps your momentum alive.`
      : `Great job finishing ${finishedTitle}! You earned a guilt-free breather.`;
  }
  if (mood === 'mixed') {
    return nextTitle
      ? `You showed up and cleared ${finishedTitle}. Take 15–30 minutes to decompress, then start fresh on ${nextTitle}${nextTimeLabel ? ` (${nextTimeLabel})` : ''}.`
      : `You showed up and cleared ${finishedTitle}. Step away from the desk and let your brain recover.`;
  }
  return nextTitle
    ? `Leave ${finishedTitle} in the exam hall—that paper is behind you now. Put 100% of your energy into ${nextTitle}${nextTimeLabel ? `, which still has ${nextTimeLabel} ahead` : ''}.`
    : `Leave ${finishedTitle} in the exam hall—you got through it. Rest up and be kind to yourself today.`;
}

const GENERIC_COUNTDOWN_STOPWORDS = new Set([
  'exam',
  'exams',
  'final',
  'finals',
  'midterm',
  'quiz',
  'test',
  'paper',
  'al',
  'ol',
  'igcse',
  'revision',
  'review',
  'deadline',
  'project',
  'milestone',
  'امتحان',
  'اختبار',
  'مراجعة',
  'نهائي',
]);

function extractSubjectTokens(rawTitle: string): string[] {
  return rawTitle
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !GENERIC_COUNTDOWN_STOPWORDS.has(t));
}

/**
 * Matches an active countdown title against non-archived task folders and counts
 * pending lessons/tasks and estimated study minutes inside that subject folder.
 */
export function matchCountdownFolderWorkload(
  countdownTitle: string,
  folders: Pick<TaskFolder, 'id' | 'name' | 'is_archived'>[],
  tasks: Pick<Task, 'folder_id' | 'status' | 'estimated_duration'>[]
): FolderWorkloadMatch | null {
  const tokens = extractSubjectTokens(countdownTitle);
  if (tokens.length === 0 || folders.length === 0) return null;

  let bestFolder: Pick<TaskFolder, 'id' | 'name' | 'is_archived'> | null = null;
  let bestScore = 0;

  for (const folder of folders) {
    if (folder.is_archived) continue;
    const folderLower = folder.name.toLowerCase();
    const folderTokens = extractSubjectTokens(folder.name);
    let score = 0;

    for (const token of tokens) {
      if (folderTokens.includes(token)) score += 3;
      else if (folderLower.includes(token)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestFolder = folder;
    }
  }

  if (!bestFolder || bestScore === 0) return null;

  const pending = tasks.filter(
    (t) => t.folder_id === bestFolder!.id && t.status !== 'done'
  );
  if (pending.length === 0) return null;

  const totalMinutes = pending.reduce(
    (sum, t) => sum + (Number(t.estimated_duration) > 0 ? Number(t.estimated_duration) : 30),
    0
  );

  return {
    folderId: bestFolder.id,
    folderName: bestFolder.name,
    pendingCount: pending.length,
    totalMinutes,
  };
}
