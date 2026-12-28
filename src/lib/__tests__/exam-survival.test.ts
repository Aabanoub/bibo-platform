import { describe, expect, it } from 'vitest';
import type { Task, TaskFolder } from '@/types';
import {
  computeExamSurvivalState,
  getExamDaysLeft,
  isEssentialExamHabit,
} from '@/lib/exam-survival';
import {
  collectExpiredExamSubjectAssetIds,
  collectFoldersToAutoRemove,
  isStandaloneExamTaskExpired,
} from '@/lib/exam-cleanup';

/** Creates a minimal TaskFolder fixture for Exam Survival unit tests. */
function makeFolder(overrides: Partial<TaskFolder> = {}): TaskFolder {
  return {
    id: 'f-1',
    user_id: 'u-1',
    name: 'Organic Chemistry',
    description: null,
    due_date: null,
    color: 'blue',
    icon: 'book',
    is_archived: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

/** Creates a minimal Task fixture for Exam Survival unit tests. */
function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't-1',
    user_id: 'u-1',
    folder_id: null,
    title: 'Sample Lesson',
    description: null,
    priority: 'medium',
    status: 'todo',
    due_date: null,
    reminder_at: null,
    reminder_sent: false,
    difficulty: 'medium',
    estimated_duration: 30,
    completed_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('exam-survival', () => {
  it('computes calendar days remaining accurately without timezone slippage', () => {
    const now = new Date(2026, 9, 10, 22, 0, 0); // Oct 10, 2026
    expect(getExamDaysLeft('2026-10-10', now)).toBe(0);
    expect(getExamDaysLeft('2026-10-13T15:00:00Z', now)).toBe(3);
    expect(getExamDaysLeft('2026-10-09', now)).toBe(-1);
  });

  it('activates when an active folder exam is <= 5 days away and sequences critical lessons', () => {
    const now = new Date(2026, 9, 10, 9, 0, 0);
    const farExam = makeFolder({ id: 'f-far', name: 'History', due_date: '2026-10-20' });
    const nearExam = makeFolder({ id: 'f-near', name: 'Physics', due_date: '2026-10-13' });

    const state = computeExamSurvivalState({
      now,
      folders: [farExam, nearExam],
      tasks: [
        makeTask({ id: 'l5', folder_id: 'f-near', title: 'Lesson 5: Optics', priority: 'high' }),
        makeTask({ id: 'l1', folder_id: 'f-near', title: 'Lesson 1: Kinematics', priority: 'high' }),
        makeTask({ id: 'chore', folder_id: null, title: 'Organize desk', priority: 'low' }),
      ],
    });

    expect(state.isActive).toBe(true);
    expect(state.primaryExam?.folder.id).toBe('f-near');
    expect(state.primaryExam?.daysLeft).toBe(3);
    expect(state.criticalLessons.map((t) => t.id)).toEqual(['l1', 'l5']);
    expect(state.pausedChoresCount).toBe(1);
  });

  it('stays inactive for exams > 5 days away, past exams, or when manually dismissed', () => {
    const now = new Date(2026, 9, 10, 9, 0, 0);
    const farExam = makeFolder({ id: 'f-far', due_date: '2026-10-16' }); // 6 days away
    const nearExam = makeFolder({ id: 'f-near', due_date: '2026-10-12' });

    expect(
      computeExamSurvivalState({
        now,
        folders: [farExam],
        tasks: [makeTask({ folder_id: 'f-far' })],
      }).isActive
    ).toBe(false);

    expect(
      computeExamSurvivalState({
        now,
        folders: [nearExam],
        tasks: [makeTask({ folder_id: 'f-near' })],
        dismissed: true,
      }).isActive
    ).toBe(false);
  });

  it('ignores exams whose time already passed or have 0 remaining lessons, advancing to tomorrow exam', () => {
    // 12:45 local time on Dec 28 — French exam was at 08:30 AM today; English exam is tomorrow
    const now = new Date(2026, 11, 28, 12, 45, 0);
    const frenchFolder = makeFolder({ id: 'f-fr', name: 'French AL', due_date: '2026-12-28' });
    const englishFolder = makeFolder({ id: 'f-en', name: 'English', due_date: '2026-12-29' });
    const donePhysics = makeFolder({ id: 'f-ph', name: 'Physics', due_date: '2026-12-29' });

    const state = computeExamSurvivalState({
      now,
      folders: [frenchFolder, englishFolder, donePhysics],
      countdowns: [
        {
          title: 'French AL Exam',
          category: 'exam',
          target_date: new Date(2026, 11, 28, 8, 30, 0).toISOString(),
        },
        {
          title: 'English Exam',
          category: 'exam',
          target_date: new Date(2026, 11, 29, 9, 0, 0).toISOString(),
        },
      ],
      tasks: [
        makeTask({ id: 't-fr', folder_id: 'f-fr', title: 'Exam: French AL (08:30)', status: 'todo' }),
        makeTask({ id: 't-en', folder_id: 'f-en', title: 'Essay Writing Revision', status: 'todo' }),
        makeTask({ id: 't-ph', folder_id: 'f-ph', title: 'Wave Optics', status: 'done' }),
      ],
    });

    expect(state.isActive).toBe(true);
    expect(state.primaryExam?.folder.id).toBe('f-en');
    expect(state.urgentExams.map((e) => e.folder.id)).toEqual(['f-en']);
  });

  it('collects finished exam folders, standalone exam tasks, and 100%-done folders for auto-removal', () => {
    const now = new Date(2026, 11, 28, 12, 45, 0);
    const frenchFolder = makeFolder({ id: 'f-fr', name: 'French AL', due_date: '2026-12-28' });
    const doneBioFolder = makeFolder({ id: 'f-bio', name: 'Biology', due_date: null });
    const activeEnglish = makeFolder({ id: 'f-en', name: 'English', due_date: '2026-12-29' });
    const emptyNewFolder = makeFolder({ id: 'f-new', name: 'Chemistry', due_date: null });

    const tasks = [
      makeTask({ id: 't-fr-1', folder_id: 'f-fr', title: 'Exam: French AL (08:30)', status: 'todo' }),
      makeTask({ id: 't-bio-1', folder_id: 'f-bio', title: 'Cell Division', status: 'done' }),
      makeTask({ id: 't-en-1', folder_id: 'f-en', title: 'Reading Practice', status: 'todo' }),
      makeTask({
        id: 't-unfiled-exam',
        folder_id: null,
        title: 'French AL Exam',
        due_date: '2026-12-28',
        status: 'todo',
      }),
    ];

    const countdowns = [
      {
        title: 'French AL Exam',
        category: 'exam' as const,
        target_date: new Date(2026, 11, 28, 8, 30, 0).toISOString(),
      },
    ];

    const plan = collectFoldersToAutoRemove({
      folders: [frenchFolder, doneBioFolder, activeEnglish, emptyNewFolder],
      tasks,
      countdowns,
      now,
    });

    expect(plan.expiredExamFolderIds).toEqual(['f-fr']);
    expect(plan.completedFolderIds).toEqual(['f-bio']);
    expect(plan.standaloneExpiredExamTaskIds).toEqual(['t-unfiled-exam']);
    expect(plan.allFolderIds).toEqual(['f-fr', 'f-bio']);
    expect(plan.allTaskIds).toEqual(['t-fr-1', 't-bio-1', 't-unfiled-exam']);

    const assetMatch = collectExpiredExamSubjectAssetIds({
      expiredExams: [{ title: 'French AL Exam', category: 'exam' }],
      folders: [frenchFolder, activeEnglish],
      tasks,
    });
    expect(assetMatch.folderIds).toEqual(['f-fr']);
    expect(assetMatch.taskIds).toEqual(['t-fr-1', 't-unfiled-exam']);

    const map = new Map([[activeEnglish.id, activeEnglish]]);
    expect(
      isStandaloneExamTaskExpired(
        makeTask({ title: 'English Exam', folder_id: 'f-en' }),
        map,
        [],
        now
      )
    ).toBe(false);
  });

  it('preserves regular non-exam folders with due dates and never activates survival or auto-deletes them', () => {
    const now = new Date(2026, 11, 28, 12, 0, 0);
    const regularPastFolder = makeFolder({
      id: 'f-work',
      name: 'Client Website Redesign',
      folder_type: 'regular',
      due_date: '2026-12-26',
    });
    const regularUpcomingFolder = makeFolder({
      id: 'f-home',
      name: 'Apartment Errands',
      folder_type: 'regular',
      due_date: '2026-12-30',
    });
    const openWorkTask = makeTask({
      id: 't-work-1',
      folder_id: 'f-work',
      title: 'Fix header responsiveness',
      status: 'todo',
    });
    const openHomeTask = makeTask({
      id: 't-home-1',
      folder_id: 'f-home',
      title: 'Pay internet bill',
      status: 'todo',
    });

    const survival = computeExamSurvivalState({
      now,
      folders: [regularPastFolder, regularUpcomingFolder],
      tasks: [openWorkTask, openHomeTask],
    });
    expect(survival.isActive).toBe(false);
    expect(survival.urgentExams).toEqual([]);

    const cleanupPlan = collectFoldersToAutoRemove({
      now,
      folders: [regularPastFolder, regularUpcomingFolder],
      tasks: [openWorkTask, openHomeTask],
      countdowns: [],
    });
    expect(cleanupPlan.expiredExamFolderIds).toEqual([]);
    expect(cleanupPlan.allFolderIds).toEqual([]);
    expect(cleanupPlan.allTaskIds).toEqual([]);
  });

  it('identifies baseline study/health essential habits during survival filtering', () => {
    expect(isEssentialExamHabit('Drink 2L Water')).toBe(true);
    expect(isEssentialExamHabit('Deep Study Session')).toBe(true);
    expect(isEssentialExamHabit('Clean Gaming Setup')).toBe(false);
  });
});
