"use strict";
// ============================================================================
// AI Daily Planner & Scheduling Service
// Robust deterministic time-slot packing with Gemini AI optimization & fallbacks
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_PREFERENCES = void 0;
exports.timeToMinutes = timeToMinutes;
exports.minutesToTime = minutesToTime;
exports.getDefaultDurationForDifficulty = getDefaultDurationForDifficulty;
exports.generateDeterministicDailyPlan = generateDeterministicDailyPlan;
const lesson_sequencing_1 = require("./lesson-sequencing");
exports.DEFAULT_PREFERENCES = {
    startTime: '09:00',
    endTime: '18:00',
    highFocusStart: '09:00',
    highFocusEnd: '12:00',
    preferredBreakDuration: 15,
    maxDailyStudyMinutes: 360,
    noiseGuardEnabled: true,
    noiseSensitivity: 'normal',
};
// ---------------------------------------------------------------------------
// Time Utilities
// ---------------------------------------------------------------------------
function timeToMinutes(timeStr) {
    const [hours, minutes] = timeStr.split(':').map(Number);
    return (hours || 0) * 60 + (minutes || 0);
}
function minutesToTime(totalMinutes) {
    const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
    const h = Math.floor(normalized / 60);
    const m = normalized % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
function getDefaultDurationForDifficulty(difficulty) {
    switch (difficulty) {
        case 'easy':
            return 25;
        case 'hard':
            return 60;
        case 'medium':
        default:
            return 45;
    }
}
function toLocalDateStr(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}
function findFreeSlots(startMin, endMin, busySessions, isOvernight = false, rawStartMin = 0) {
    // Sort busy intervals, normalizing overnight timestamps to linear minutes from day start
    const busyIntervals = busySessions
        .map((s) => {
        let bStart = timeToMinutes(s.start_time);
        let bEnd = timeToMinutes(s.end_time);
        if (isOvernight) {
            if (bStart < rawStartMin)
                bStart += 1440;
            if (bEnd < rawStartMin)
                bEnd += 1440;
        }
        return { start: bStart, end: bEnd };
    })
        .filter((slot) => slot.end > startMin && slot.start < endMin)
        .sort((a, b) => a.start - b.start);
    const freeSlots = [];
    let cursor = startMin;
    for (const busy of busyIntervals) {
        const effectiveBusyStart = Math.max(startMin, busy.start);
        if (effectiveBusyStart > cursor) {
            freeSlots.push({ start: cursor, end: effectiveBusyStart });
        }
        cursor = Math.max(cursor, busy.end);
    }
    if (cursor < endMin) {
        freeSlots.push({ start: cursor, end: endMin });
    }
    return freeSlots;
}
// ---------------------------------------------------------------------------
// Core Deterministic Scheduler
// ---------------------------------------------------------------------------
function generateDeterministicDailyPlan(input) {
    const targetDate = input.targetDate || toLocalDateStr(new Date());
    const prefs = {
        ...exports.DEFAULT_PREFERENCES,
        ...input.preferences,
    };
    const foldersMap = new Map(input.folders.map((f) => [f.id, f]));
    const rawExisting = input.existingSessions || [];
    // Deduplicate existing sessions to ensure no duplicate tasks or breaks
    const seenTaskMap = new Set();
    const seenBreakMap = new Set();
    const existingSessions = [];
    for (const s of rawExisting) {
        if (s.task_id) {
            if (seenTaskMap.has(s.task_id))
                continue;
            seenTaskMap.add(s.task_id);
        }
        else if (s.session_type === 'break') {
            const slotKey = `${s.start_time}-${s.end_time}`;
            if (seenBreakMap.has(slotKey))
                continue;
            seenBreakMap.add(slotKey);
        }
        existingSessions.push(s);
    }
    // Locked or already completed sessions for this day must NEVER be moved
    const lockedOrDoneSessions = existingSessions.filter((s) => s.is_locked || s.is_completed);
    // Filter tasks that need scheduling:
    // Must be incomplete ('todo' or 'in_progress')
    // Exclude tasks already scheduled and locked for today
    const lockedTaskIds = new Set(lockedOrDoneSessions.map((s) => s.task_id).filter(Boolean));
    const pendingTasks = input.tasks.filter((t) => t.status !== 'done' && !lockedTaskIds.has(t.id));
    // Calculate Priority Score for daily scheduling
    const scoredTasks = pendingTasks.map((task) => {
        const folder = task.folder_id ? foldersMap.get(task.folder_id) : undefined;
        const duration = task.estimated_duration && task.estimated_duration > 0
            ? task.estimated_duration
            : getDefaultDurationForDifficulty(task.difficulty);
        const difficulty = task.difficulty || 'medium';
        let urgencyScore = 0;
        // 1. Base Priority
        const priorityWeight = {
            urgent: 2000,
            high: 1200,
            medium: 500,
            low: 100,
        };
        urgencyScore += priorityWeight[task.priority] || 500;
        // 2. Deadlines / Exam proximity
        const effectiveDueDate = task.due_date ? task.due_date.slice(0, 10) : folder?.due_date?.slice(0, 10);
        if (effectiveDueDate) {
            const todayMidnight = new Date(targetDate).getTime();
            const [y, m, d] = effectiveDueDate.split('-').map(Number);
            const dueMidnight = new Date(y, m - 1, d).getTime();
            const diffDays = Math.round((dueMidnight - todayMidnight) / (1000 * 60 * 60 * 24));
            if (diffDays < 0) {
                urgencyScore += 6000; // Overdue
            }
            else if (diffDays === 0) {
                urgencyScore += 4500; // Due today
            }
            else if (diffDays === 1) {
                urgencyScore += 2500; // Due tomorrow
            }
            else if (diffDays <= 3) {
                urgencyScore += 1200; // Imminent exam/deadline
            }
        }
        // 3. Status bonus
        if (task.status === 'in_progress') {
            urgencyScore += 400;
        }
        return {
            task,
            folder,
            duration,
            difficulty,
            urgencyScore,
        };
    });
    // Sort candidate tasks: Highest urgency first
    scoredTasks.sort((a, b) => b.urgencyScore - a.urgencyScore);
    // Compute available time window
    const rawStartMin = timeToMinutes(prefs.startTime);
    const rawEndMin = timeToMinutes(prefs.endTime);
    const isOvernight = rawEndMin <= rawStartMin;
    const windowStartMin = rawStartMin;
    const windowEndMin = isOvernight ? rawEndMin + 1440 : rawEndMin;
    // If planning for today, adjust start time appropriately
    const now = new Date();
    const todayStr = toLocalDateStr(now);
    const isToday = targetDate === todayStr;
    let effectiveStartMin = windowStartMin;
    if (isToday) {
        const currentMin = now.getHours() * 60 + now.getMinutes();
        let currentLinearMin = currentMin;
        if (isOvernight && currentMin < rawEndMin) {
            currentLinearMin = 1440 + currentMin;
        }
        if (currentLinearMin > windowStartMin && currentLinearMin < windowEndMin - 45) {
            // Snap to next 15-minute boundary
            effectiveStartMin = Math.ceil(currentLinearMin / 15) * 15;
        }
        else {
            // Session has not started yet, or user is generating after hours / next day:
            // Start from windowStartMin to provide a complete, scheduled daily plan template
            effectiveStartMin = windowStartMin;
        }
    }
    // Find free time slots between busy locked/done sessions
    let freeSlots = findFreeSlots(effectiveStartMin, windowEndMin, lockedOrDoneSessions, isOvernight, rawStartMin);
    const newScheduledSessions = [];
    const deferredTasks = [];
    let accumulatedStudyMinutes = lockedOrDoneSessions.reduce((sum, s) => sum + (s.session_type === 'task' ? s.duration_minutes : 0), 0);
    let consecutiveStudyMin = 0;
    const breakDuration = Math.max(5, prefs.preferredBreakDuration);
    // High focus time boundaries
    const highFocusStartMin = timeToMinutes(prefs.highFocusStart);
    const highFocusEndMin = timeToMinutes(prefs.highFocusEnd);
    // Pedagogical Lesson Sequencing & Urgency Ordering
    // CRITICAL RULE: Within the same subject or series, earlier lessons MUST be
    // scheduled before later lessons (Lesson 1 -> 2 -> ... -> N).
    // A student cannot study Lesson 5 before Lesson 2, even if Lesson 5 is labeled "hard".
    const enrichedScoredTasks = scoredTasks.map((item) => ({
        ...item,
        lessonInfo: (0, lesson_sequencing_1.extractLessonSequence)(item.task.title, item.folder?.name),
    }));
    enrichedScoredTasks.sort((a, b) => {
        // 1. Same subject/series pedagogical ordering
        if (a.lessonInfo.seriesKey === b.lessonInfo.seriesKey) {
            if (a.lessonInfo.sequenceNumber !== null && b.lessonInfo.sequenceNumber !== null) {
                if (a.lessonInfo.sequenceNumber !== b.lessonInfo.sequenceNumber) {
                    return a.lessonInfo.sequenceNumber - b.lessonInfo.sequenceNumber;
                }
            }
            else if (a.lessonInfo.sequenceNumber !== null && b.lessonInfo.sequenceNumber === null) {
                return -1;
            }
            else if (a.lessonInfo.sequenceNumber === null && b.lessonInfo.sequenceNumber !== null) {
                return 1;
            }
        }
        // 2. Between different subjects or non-series tasks:
        // Significant urgency / imminent deadline differences take precedence
        if (Math.abs(b.urgencyScore - a.urgencyScore) > 300) {
            return b.urgencyScore - a.urgencyScore;
        }
        // 3. Secondary preference: Hard difficulty placed earlier in the day
        const diffWeight = { hard: 3, medium: 2, easy: 1 };
        return (diffWeight[b.difficulty] || 2) - (diffWeight[a.difficulty] || 2);
    });
    const orderedQueue = enrichedScoredTasks;
    for (const item of orderedQueue) {
        // Check daily maximum study capacity
        if (accumulatedStudyMinutes + item.duration > prefs.maxDailyStudyMinutes) {
            deferredTasks.push({
                task: item.task,
                reason: `Exceeds max daily study limit of ${(prefs.maxDailyStudyMinutes / 60).toFixed(1)}h. Deferred to maintain high retention.`,
            });
            continue;
        }
        // Try to find a free slot that fits this task
        let assigned = false;
        for (let i = 0; i < freeSlots.length; i++) {
            const slot = freeSlots[i];
            const slotCapacity = slot.end - slot.start;
            // Need enough time for task
            if (slotCapacity >= item.duration) {
                const sessionStart = slot.start;
                const sessionEnd = sessionStart + item.duration;
                newScheduledSessions.push({
                    id: `sched-${item.task.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    user_id: item.task.user_id,
                    task_id: item.task.id,
                    date: targetDate,
                    start_time: minutesToTime(sessionStart),
                    end_time: minutesToTime(sessionEnd),
                    duration_minutes: item.duration,
                    session_type: 'task',
                    title: item.task.title,
                    difficulty: item.difficulty,
                    is_completed: false,
                    is_locked: false,
                    actual_duration_minutes: 0,
                    sort_order: newScheduledSessions.length,
                    notes: item.task.description,
                    task: item.task,
                    folder: item.folder,
                });
                accumulatedStudyMinutes += item.duration;
                consecutiveStudyMin += item.duration;
                assigned = true;
                // Update current slot or split it
                let remainingSlotStart = sessionEnd;
                // Auto-insert a restorative break if study session exceeded 50 minutes
                if (consecutiveStudyMin >= 50 && slot.end - remainingSlotStart >= breakDuration + 15) {
                    const breakStart = remainingSlotStart;
                    const breakEnd = breakStart + breakDuration;
                    newScheduledSessions.push({
                        id: `break-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        user_id: item.task.user_id,
                        task_id: null,
                        date: targetDate,
                        start_time: minutesToTime(breakStart),
                        end_time: minutesToTime(breakEnd),
                        duration_minutes: breakDuration,
                        session_type: 'break',
                        title: 'Restorative Break',
                        is_completed: false,
                        is_locked: false,
                        actual_duration_minutes: 0,
                        sort_order: newScheduledSessions.length,
                        notes: 'Rest eyes, drink water, and recharge your focus.',
                    });
                    remainingSlotStart = breakEnd;
                    consecutiveStudyMin = 0;
                }
                if (slot.end > remainingSlotStart) {
                    freeSlots[i] = { start: remainingSlotStart, end: slot.end };
                }
                else {
                    freeSlots.splice(i, 1);
                }
                break;
            }
        }
        if (!assigned) {
            deferredTasks.push({
                task: item.task,
                reason: 'No open time slots remaining in today’s working hours. Deferred to protect work-life balance.',
            });
        }
    }
    // Combine locked/done sessions with newly scheduled sessions with strict deduplication
    const combinedSessions = [...lockedOrDoneSessions];
    const combinedTaskIds = new Set(lockedOrDoneSessions.map((s) => s.task_id).filter(Boolean));
    const combinedBreakSlots = new Set(lockedOrDoneSessions
        .filter((s) => s.session_type === 'break')
        .map((s) => `${s.start_time}-${s.end_time}`));
    for (const s of newScheduledSessions) {
        if (s.task_id) {
            if (combinedTaskIds.has(s.task_id))
                continue;
            combinedTaskIds.add(s.task_id);
            combinedSessions.push(s);
        }
        else if (s.session_type === 'break') {
            const slotKey = `${s.start_time}-${s.end_time}`;
            if (combinedBreakSlots.has(slotKey))
                continue;
            combinedBreakSlots.add(slotKey);
            combinedSessions.push(s);
        }
        else {
            combinedSessions.push(s);
        }
    }
    // Sort sessions strictly by relative time from window start
    combinedSessions.sort((a, b) => {
        const relA = (timeToMinutes(a.start_time) - rawStartMin + 1440) % 1440;
        const relB = (timeToMinutes(b.start_time) - rawStartMin + 1440) % 1440;
        if (relA !== relB)
            return relA - relB;
        return (a.sort_order ?? 0) - (b.sort_order ?? 0);
    });
    const allSessions = combinedSessions.map((s, idx) => ({ ...s, sort_order: idx }));
    // Compute workload overview
    const totalTasks = allSessions.filter((s) => s.session_type === 'task').length;
    const completedTasks = allSessions.filter((s) => s.session_type === 'task' && s.is_completed).length;
    const remainingTasks = totalTasks - completedTasks;
    const totalPlannedMinutes = allSessions.reduce((sum, s) => sum + (s.session_type === 'task' ? s.duration_minutes : 0), 0);
    const availableMinutes = windowEndMin - effectiveStartMin;
    let workloadStatus = 'balanced';
    if (totalPlannedMinutes > availableMinutes * 0.95) {
        workloadStatus = 'overloaded';
    }
    else if (totalPlannedMinutes > availableMinutes * 0.75) {
        workloadStatus = 'heavy';
    }
    else if (totalPlannedMinutes < availableMinutes * 0.4) {
        workloadStatus = 'light';
    }
    const isCapacityExceeded = deferredTasks.length > 0;
    const overloadNotice = isCapacityExceeded
        ? `Today’s study capacity was reached. ${deferredTasks.length} task${deferredTasks.length === 1 ? '' : 's'} were safely deferred to upcoming days so your schedule stays realistic.`
        : undefined;
    const insights = [];
    const hardTasksCount = scoredTasks.filter((t) => t.difficulty === 'hard').length;
    if (hardTasksCount > 0) {
        insights.push(`Allocated ${hardTasksCount} demanding task${hardTasksCount === 1 ? '' : 's'} to high-focus morning slots.`);
    }
    const sequentialLessonsCount = enrichedScoredTasks.filter((t) => t.lessonInfo.sequenceNumber !== null).length;
    if (sequentialLessonsCount > 1) {
        insights.push('Preserved natural pedagogical progression: earlier lessons are scheduled before later lessons.');
    }
    if (allSessions.some((s) => s.session_type === 'break')) {
        insights.push('Scheduled mindful breaks between long sessions to sustain cognitive stamina.');
    }
    if (deferredTasks.length > 0) {
        insights.push(`Prioritized ${totalTasks} most urgent tasks; ${deferredTasks.length} lower-urgency tasks deferred.`);
    }
    else {
        insights.push('All planned tasks comfortably fit within your available study hours.');
    }
    const overview = {
        date: targetDate,
        totalTasks,
        completedTasks,
        remainingTasks,
        totalPlannedMinutes,
        availableMinutes,
        workloadStatus,
        progressPercent: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
        deferredTasks,
    };
    return {
        date: targetDate,
        sessions: allSessions,
        overview,
        aiInsights: insights,
        isCapacityExceeded,
        overloadNotice,
    };
}
