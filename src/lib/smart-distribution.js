"use strict";
// ============================================================================
// Smart Task Distribution Engine
// Distributes workload evenly across the timeframe preceding a deadline/exam.
// ============================================================================
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateSmartDistribution = calculateSmartDistribution;
const lesson_sequencing_1 = require("./lesson-sequencing");
/**
 * Calculates an even distribution of tasks across the available timeframe
 * preceding a deadline (e.g., an exam date).
 *
 * Example:
 * If 10 tasks are due on Dec 2nd and today is Nov 20th (12 days total),
 * the algorithm allocates ~1 task per day across the 10 preceding days (Nov 21 - Nov 30),
 * leaving the final days (Dec 1 - Dec 2) for comprehensive review.
 */
function calculateSmartDistribution(tasks, deadlineInput, startDateInput = new Date(), folderMap) {
    const pendingTasks = tasks.filter((t) => t.status !== 'done');
    // Enforce pedagogical lesson sequencing (Lesson 1 before Lesson 2, Lesson 2 before Lesson 5)
    const sequentiallyOrderedTasks = (0, lesson_sequencing_1.sortTasksByLessonSequence)(pendingTasks, folderMap);
    const totalTasks = sequentiallyOrderedTasks.length;
    function formatLocalIsoDate(d) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }
    function parseDateToLocalMidnight(input) {
        if (input instanceof Date) {
            return new Date(input.getFullYear(), input.getMonth(), input.getDate());
        }
        const trimmed = String(input).trim().slice(0, 10);
        const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (match) {
            return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
        }
        const d = new Date(input);
        if (Number.isNaN(d.getTime())) {
            const now = new Date();
            return new Date(now.getFullYear(), now.getMonth(), now.getDate());
        }
        return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
    // Normalize startDate to local midnight
    const start = parseDateToLocalMidnight(startDateInput);
    // Normalize deadline to local midnight
    const deadline = parseDateToLocalMidnight(deadlineInput);
    const diffMs = deadline.getTime() - start.getTime();
    const totalDays = Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
    const deadlineStr = formatLocalIsoDate(deadline);
    const deadlineFormatted = deadline.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
    if (totalTasks === 0 || totalDays <= 0) {
        const todayStr = formatLocalIsoDate(start);
        return {
            schedule: sequentiallyOrderedTasks.map((task) => ({
                task,
                suggestedDueDate: deadlineStr || todayStr,
                dayOffset: 0,
                formattedDate: deadlineFormatted,
                formattedWeekday: deadline.toLocaleDateString('en-US', { weekday: 'short' }),
            })),
            totalTasks,
            totalDays,
            studyDays: 0,
            reviewBufferDays: 0,
            tasksPerDay: totalTasks,
            deadlineStr,
            deadlineFormatted,
            summary: 'Due immediately or on deadline day.',
        };
    }
    // Determine review buffer:
    // If we have generous timeframe (totalDays >= totalTasks + 2), reserve 1-2 days buffer for exam review
    let reviewBufferDays = 0;
    if (totalDays >= totalTasks + 3) {
        reviewBufferDays = 2; // e.g. 1 review day + exam day
    }
    else if (totalDays >= totalTasks + 1) {
        reviewBufferDays = 1; // exam day reserved
    }
    const studyDays = Math.max(1, totalDays - reviewBufferDays);
    const tasksPerDay = Number((totalTasks / studyDays).toFixed(1));
    // Determine starting offset:
    // If totalDays > 1, start tomorrow (dayOffset = 1) so user has time to prepare today.
    // If totalDays === 1, start today (dayOffset = 0).
    const startDayOffset = totalDays > 1 ? 1 : 0;
    const effectiveStudyDays = totalDays > 1 ? Math.max(1, studyDays) : 1;
    const schedule = sequentiallyOrderedTasks.map((task, index) => {
        // Distribute index evenly across study days
        // fraction from 0 to 1
        const progress = totalTasks === 1 ? 0 : index / (totalTasks - 1 || 1);
        const dayOffset = startDayOffset + Math.round(progress * (effectiveStudyDays - 1));
        let assignedDate = new Date(start);
        assignedDate.setDate(assignedDate.getDate() + dayOffset);
        // Ensure it never exceeds the day before the deadline if reviewBufferDays > 0
        if (reviewBufferDays > 0 && assignedDate >= deadline) {
            assignedDate = new Date(deadline.getFullYear(), deadline.getMonth(), deadline.getDate() - 1);
        }
        const assignedIso = formatLocalIsoDate(assignedDate);
        return {
            task,
            suggestedDueDate: assignedIso,
            dayOffset,
            formattedDate: assignedDate.toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
            }),
            formattedWeekday: assignedDate.toLocaleDateString('en-US', {
                weekday: 'short',
            }),
        };
    });
    const hasSequentialLessons = sequentiallyOrderedTasks.some((t) => (0, lesson_sequencing_1.extractLessonSequence)(t.title).sequenceNumber !== null);
    const summary = totalDays === 1
        ? `${totalTasks} task${totalTasks === 1 ? '' : 's'} scheduled for deadline day (${deadlineFormatted}).`
        : `${totalTasks} task${totalTasks === 1 ? '' : 's'} ${hasSequentialLessons ? 'sequenced in pedagogical order (e.g. Lesson 1 → Lesson N) and ' : ''}evenly distributed at ~${tasksPerDay} per day over ${studyDays} day${studyDays === 1 ? '' : 's'}, leaving ${reviewBufferDays} review buffer day${reviewBufferDays === 1 ? '' : 's'} before ${deadlineFormatted}.`;
    return {
        schedule,
        totalTasks,
        totalDays,
        studyDays,
        reviewBufferDays,
        tasksPerDay,
        deadlineStr,
        deadlineFormatted,
        summary,
    };
}
