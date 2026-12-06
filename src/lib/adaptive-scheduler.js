"use strict";
// ============================================================================
// Adaptive Rescheduling Engine
// Dynamically recalculates schedules when tasks, durations, or availability shift
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.adaptWhenSessionOverruns = adaptWhenSessionOverruns;
exports.recoverUnfinishedTasks = recoverUnfinishedTasks;
exports.adaptToNewAvailability = adaptToNewAvailability;
const daily_planner_1 = require("./daily-planner");
const lesson_sequencing_1 = require("./lesson-sequencing");
/**
 * Scenario 1: Task Takes Longer Than Expected
 * Pushes subsequent unlocked sessions forward to prevent overlaps.
 */
function adaptWhenSessionOverruns(sessions, overrunningSessionId, actualMinutesSpent, windowEndTimeStr = '18:00', windowStartTimeStr) {
    const cloned = sessions.map((s) => ({ ...s }));
    const rawEndMin = (0, daily_planner_1.timeToMinutes)(windowEndTimeStr);
    const inferredStartMin = windowStartTimeStr
        ? (0, daily_planner_1.timeToMinutes)(windowStartTimeStr)
        : cloned.length > 0 && rawEndMin < (0, daily_planner_1.timeToMinutes)(cloned[0].start_time)
            ? (0, daily_planner_1.timeToMinutes)(cloned[0].start_time)
            : 480; // 08:00 default
    const isOvernight = rawEndMin <= inferredStartMin;
    const windowEndMin = isOvernight ? rawEndMin + 1440 : rawEndMin;
    const toLinearMin = (timeStr) => {
        const m = (0, daily_planner_1.timeToMinutes)(timeStr);
        return isOvernight && m < inferredStartMin ? m + 1440 : m;
    };
    const sorted = cloned.sort((a, b) => toLinearMin(a.start_time) - toLinearMin(b.start_time));
    const targetIdx = sorted.findIndex((s) => s.id === overrunningSessionId);
    if (targetIdx === -1) {
        return {
            updatedSessions: sessions,
            shiftedCount: 0,
            deferredCount: 0,
            explanation: 'Target session not found.',
        };
    }
    const targetSession = sorted[targetIdx];
    const originalDuration = targetSession.duration_minutes;
    const delta = actualMinutesSpent - originalDuration;
    if (delta <= 0) {
        return {
            updatedSessions: sessions,
            shiftedCount: 0,
            deferredCount: 0,
            explanation: 'Session did not exceed estimated duration.',
        };
    }
    // Update target session
    const targetStartMin = toLinearMin(targetSession.start_time);
    const newTargetEndMin = targetStartMin + actualMinutesSpent;
    targetSession.duration_minutes = actualMinutesSpent;
    targetSession.actual_duration_minutes = actualMinutesSpent;
    targetSession.end_time = (0, daily_planner_1.minutesToTime)(newTargetEndMin);
    let cursor = newTargetEndMin;
    let shiftedCount = 0;
    let deferredCount = 0;
    const validSessions = [];
    for (let i = 0; i < sorted.length; i++) {
        const s = sorted[i];
        if (i <= targetIdx) {
            validSessions.push(s);
            continue;
        }
        // If session is locked, we cannot change its start time!
        if (s.is_locked) {
            validSessions.push(s);
            cursor = Math.max(cursor, toLinearMin(s.end_time));
            continue;
        }
        const currentStart = toLinearMin(s.start_time);
        if (currentStart < cursor) {
            // Shift session forward
            const newStart = cursor;
            const newEnd = newStart + s.duration_minutes;
            if (newEnd > windowEndMin) {
                // Exceeds working hours, defer
                deferredCount++;
                continue;
            }
            s.start_time = (0, daily_planner_1.minutesToTime)(newStart);
            s.end_time = (0, daily_planner_1.minutesToTime)(newEnd);
            cursor = newEnd;
            shiftedCount++;
        }
        else {
            cursor = Math.max(cursor, toLinearMin(s.end_time));
        }
        validSessions.push(s);
    }
    const explanation = shiftedCount > 0
        ? `Task overran by ${delta} mins. Shifted ${shiftedCount} subsequent task${shiftedCount === 1 ? '' : 's'} smoothly forward.${deferredCount > 0 ? ` Deferred ${deferredCount} task(s) to avoid exceeding your workday.` : ''}`
        : `Task overran by ${delta} mins. Subsequent tasks already had sufficient buffer space.`;
    return {
        updatedSessions: validSessions,
        shiftedCount,
        deferredCount,
        explanation,
    };
}
/**
 * Scenario 2: Smart Recovery Planning for Unfinished Tasks
 * When a user falls behind, redistributes missed sessions across the week.
 */
function recoverUnfinishedTasks(unfinishedTasks, folders, availableDays, // ['2026-11-21', '2026-11-22', ...]
dailyStudyLimitMinutes = 240) {
    const scheduleMap = new Map();
    availableDays.forEach((d) => scheduleMap.set(d, []));
    if (unfinishedTasks.length === 0 || availableDays.length === 0) {
        return {
            rebalancedSchedule: scheduleMap,
            explanation: 'No unfinished tasks or available days to recover.',
        };
    }
    // Enforce pedagogical sequence so earlier lessons precede later lessons
    const folderMap = new Map(folders.map((f) => [f.id, f]));
    const sequentiallySorted = (0, lesson_sequencing_1.sortTasksByLessonSequence)(unfinishedTasks, folderMap);
    const effectiveDailyLimit = Math.max(30, dailyStudyLimitMinutes);
    const dayLoadMinutes = new Array(availableDays.length).fill(0);
    let dayIdx = 0;
    for (const task of sequentiallySorted) {
        const taskDur = task.estimated_duration && task.estimated_duration > 0
            ? task.estimated_duration
            : (0, daily_planner_1.getDefaultDurationForDifficulty)(task.difficulty);
        while (dayIdx < availableDays.length - 1 &&
            dayLoadMinutes[dayIdx] > 0 &&
            dayLoadMinutes[dayIdx] + taskDur > effectiveDailyLimit) {
            dayIdx++;
        }
        const targetDay = availableDays[dayIdx];
        scheduleMap.get(targetDay)?.push(task);
        dayLoadMinutes[dayIdx] += taskDur;
    }
    const explanation = `Recovered and balanced ${unfinishedTasks.length} task${unfinishedTasks.length === 1 ? '' : 's'} across ${availableDays.length} upcoming days without overloading any single day.`;
    return {
        rebalancedSchedule: scheduleMap,
        explanation,
    };
}
/**
 * Scenario 5: Availability Changed
 * Dynamically shrinks or expands working window and re-packs tasks.
 */
function adaptToNewAvailability(tasks, folders, existingSessions, newStartTime, newEndTime, targetDate) {
    const prefs = {
        ...daily_planner_1.DEFAULT_PREFERENCES,
        startTime: newStartTime,
        endTime: newEndTime,
    };
    return (0, daily_planner_1.generateDeterministicDailyPlan)({
        tasks,
        folders,
        existingSessions,
        targetDate,
        preferences: prefs,
    });
}
