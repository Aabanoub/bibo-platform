'use client';

import React from 'react';
import type { TaskFolder } from '@/types';
import { parseLocalDate } from '@/lib/date-utils';
import { formatEstimatedMinutes } from '@/lib/task-utils';
import {
  FOLDER_COLORS,
  FOLDER_ICONS,
} from '@/lib/folder-styles';
import {
  Calendar,
  Clock,
  Plus,
  Edit3,
  Trash2,
  ChevronRight,
  Folder,
  BookOpen,
} from 'lucide-react';

/**
 * Computes human-readable countdown status, urgency badge styling, and
 * formatted date/time strings for an exam or regular folder's due date.
 */
export function getFolderCountdown(
  dueDateStr: string | null,
  folderType: 'exam' | 'regular' = 'exam'
) {
  if (!dueDateStr) return null;
  const now = new Date();
  const hasTime =
    dueDateStr.includes('T') &&
    !/T00:00:00(?:\.000)?(?:Z|[+-]00:00)?$/i.test(dueDateStr.trim());
  const localDay = parseLocalDate(dueDateStr);
  const due = hasTime
    ? new Date(dueDateStr)
    : new Date(localDay.getFullYear(), localDay.getMonth(), localDay.getDate(), 23, 59, 59, 999);

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dueMidnight = new Date(
    localDay.getFullYear(),
    localDay.getMonth(),
    localDay.getDate()
  ).getTime();
  const diffMs = due.getTime() - now.getTime();
  const diffDays = Math.round((dueMidnight - todayMidnight) / 86_400_000);
  const diffHours = Math.round(diffMs / (1000 * 60 * 60));

  const isOverdue = hasTime ? diffMs < 0 && Math.abs(diffHours) >= 1 : diffDays < 0;
  const isToday = !isOverdue && diffDays === 0;
  const isTomorrow = !isOverdue && diffDays === 1;
  const isRegular = folderType === 'regular';

  let label = '';
  let badgeColor = '';

  if (isOverdue) {
    label = isRegular ? 'Overdue' : 'Exam Finished';
    badgeColor = isRegular
      ? 'bg-red-500/20 text-red-300 border-red-500/30'
      : 'bg-slate-800/80 text-slate-300 border-slate-700';
  } else if (isToday) {
    label = isRegular
      ? 'Due Today'
      : diffHours > 0
      ? `Exam in ${diffHours}h today!`
      : 'Exam Today!';
    badgeColor = 'bg-amber-500/25 text-amber-300 border-amber-500/40 animate-pulse';
  } else if (isTomorrow) {
    label = isRegular ? 'Due Tomorrow' : 'Exam Tomorrow';
    badgeColor = 'bg-amber-500/20 text-amber-300 border-amber-500/30';
  } else if (diffDays <= 7) {
    label = `${diffDays} ${diffDays === 1 ? 'day' : 'days'} left`;
    badgeColor = 'bg-sky-500/20 text-sky-300 border-sky-500/30';
  } else {
    label = `${diffDays} ${diffDays === 1 ? 'day' : 'days'} left`;
    badgeColor = 'bg-slate-800 text-slate-300 border-slate-700';
  }

  const formattedDate = due.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: due.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });

  const formattedTime = hasTime
    ? due.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null;

  return { label, badgeColor, formattedDate, formattedTime, isOverdue, isToday, diffDays };
}

interface TaskFolderCardProps {
  folder: TaskFolder;
  totalTasks: number;
  completedTasks: number;
  remainingMinutes?: number;
  totalMinutes?: number;
  curriculumCount?: number;
  isSelected: boolean;
  onSelect: (folderId: string) => void;
  onEdit: (folder: TaskFolder, e: React.MouseEvent) => void;
  onDelete: (folder: TaskFolder, e: React.MouseEvent) => void;
  onAddLesson: (folder: TaskFolder, e: React.MouseEvent) => void;
  onOpenCurriculum?: (folder: TaskFolder, e: React.MouseEvent) => void;
}

/**
 * Interactive card representing a task or exam subject folder.
 * Displays folder theme styling, exam/due countdown badge, lesson completion
 * progress bar, and quick actions to edit, delete, manage curriculum, or add a lesson.
 */
export default function TaskFolderCard({
  folder,
  totalTasks,
  completedTasks,
  remainingMinutes = 0,
  totalMinutes = 0,
  curriculumCount = 0,
  isSelected,
  onSelect,
  onEdit,
  onDelete,
  onAddLesson,
  onOpenCurriculum,
}: TaskFolderCardProps) {
  const colorCfg = FOLDER_COLORS[folder.color] || FOLDER_COLORS.blue;
  const IconComponent = FOLDER_ICONS[folder.icon]?.icon || Folder;
  const folderType = folder.folder_type === 'regular' ? 'regular' : 'exam';
  const countdown = getFolderCountdown(folder.due_date, folderType);
  const percent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
  const isAllDone = totalTasks > 0 && completedTasks === totalTasks;

  return (
    <div
      onClick={() => onSelect(folder.id)}
      className={`group relative rounded-xl border p-4 sm:p-5 transition-colors cursor-pointer flex flex-col justify-between overflow-hidden ${
        isSelected
          ? `${colorCfg.border} bg-[var(--bg-elevated)] ring-1 ${colorCfg.ring}`
          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/60'
      }`}
    >
      <div>
        {/* Top Header: Icon, Name & Action Menu */}
        <div className="flex items-start justify-between gap-2 mb-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`p-2 rounded-lg border shrink-0 ${colorCfg.bg} ${colorCfg.border} ${colorCfg.text}`}
            >
              <IconComponent className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h4 className="text-sm sm:text-base font-bold text-white tracking-tight truncate">
                  {folder.name}
                </h4>
                {isSelected && (
                  <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-blue-500/25 border border-blue-500/40 text-blue-300">
                    Active
                  </span>
                )}
                {isAllDone && (
                  <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-500/40 text-emerald-300">
                    Done
                  </span>
                )}
              </div>

              {folder.description && (
                <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">
                  {folder.description}
                </p>
              )}
            </div>
          </div>

          {/* Action buttons (Edit & Delete) */}
          <div className="flex items-center gap-1 shrink-0 opacity-90 lg:opacity-75 lg:group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={(e) => onEdit(folder, e)}
              aria-label={`Edit ${folder.name}`}
              className="p-1.5 min-w-[34px] min-h-[34px] lg:min-w-[28px] lg:min-h-[28px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              title="Edit folder"
            >
              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={(e) => onDelete(folder, e)}
              aria-label={`Delete ${folder.name}`}
              className="p-1.5 min-w-[34px] min-h-[34px] lg:min-w-[28px] lg:min-h-[28px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
              title="Delete folder"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Exam Due Date & Countdown Pill */}
        {countdown ? (
          <div className="flex items-center gap-1.5 flex-wrap mt-2 mb-3">
            <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium text-slate-300 bg-slate-800/80 border border-slate-700/60 px-2 py-0.5 rounded-lg">
              <Calendar className="w-3 h-3 text-blue-400 shrink-0" />
              <span>
                {folderType === 'regular' ? 'Due' : 'Exam'}: {countdown.formattedDate}
              </span>
              {countdown.formattedTime && (
                <span className="text-slate-400 font-normal">({countdown.formattedTime})</span>
              )}
            </span>

            <span
              className={`inline-flex items-center gap-1 whitespace-nowrap text-[10px] font-semibold px-2 py-0.5 rounded-lg border ${countdown.badgeColor}`}
            >
              <Clock className="w-2.5 h-2.5 shrink-0" />
              <span>{countdown.label}</span>
            </span>
          </div>
        ) : (
          <div className="mt-1 mb-2.5 text-[11px] text-slate-500 italic">
            {folderType === 'regular' ? 'Regular task folder' : 'No exam date set'}
          </div>
        )}
      </div>

      {/* Progress & Bottom Controls */}
      <div className="mt-2 pt-2.5 border-t border-slate-800/80 space-y-2">
        {/* Progress Bar & Ratio */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] gap-2 flex-wrap">
            <span className="text-slate-400">
              {totalTasks === 0
                ? 'No lessons yet'
                : `${completedTasks} of ${totalTasks} lesson${totalTasks === 1 ? '' : 's'} done`}
            </span>
            <div className="flex items-center gap-2 ml-auto">
              {totalTasks > 0 && remainingMinutes > 0 && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded-md font-mono">
                  <Clock className="w-2.5 h-2.5 shrink-0" />
                  <span>{formatEstimatedMinutes(remainingMinutes)} needed</span>
                </span>
              )}
              {totalTasks > 0 && remainingMinutes === 0 && totalMinutes > 0 && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 rounded-md font-mono">
                  <Clock className="w-2.5 h-2.5 shrink-0" />
                  <span>Done ({formatEstimatedMinutes(totalMinutes)})</span>
                </span>
              )}
              <span className="font-semibold text-slate-300 font-mono text-[11px]">
                {percent}%
              </span>
            </div>
          </div>

          <div className="h-1.5 w-full bg-[var(--bg-elevated)] rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500 bg-[var(--accent)]"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>

        {/* Direct Action: + Add Lesson & Curriculum */}
        <div className="flex items-center justify-between pt-1 flex-wrap gap-1">
          <div className="flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={(e) => onAddLesson(folder, e)}
              className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-blue-400 hover:text-blue-300 py-1 px-2.5 rounded-lg hover:bg-blue-500/10 transition-colors"
            >
              <Plus className="w-3 h-3 shrink-0" />
              <span>Add Lesson</span>
            </button>
            {onOpenCurriculum && (
              <button
                type="button"
                onClick={(e) => onOpenCurriculum(folder, e)}
                className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 py-1 px-2.5 rounded-lg hover:bg-emerald-500/10 transition-colors"
                title={`Upload or manage curriculum files for ${folder.name}`}
              >
                <BookOpen className="w-3 h-3 shrink-0" />
                <span>{curriculumCount > 0 ? `Files (${curriculumCount})` : 'Curriculum'}</span>
              </button>
            )}
          </div>

          <span className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 group-hover:text-slate-200 transition-colors ml-auto">
            {isSelected ? 'Viewing' : 'View'}
            <ChevronRight className="w-3 h-3" />
          </span>
        </div>
      </div>
    </div>
  );
}
