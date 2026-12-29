'use client';

import {
  Bell,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  Folder,
  GripVertical,
  Loader2,
  Lock,
  Trash2,
  Zap,
} from 'lucide-react';
import type { Task, TaskFolder } from '@/types';
import { FOLDER_COLORS, FOLDER_ICONS } from '@/components/TaskFolderModal';
import { getFolderCountdown } from '@/components/TaskFolderCard';
import { parseLocalDate } from '@/lib/date-utils';
import {
  PRIORITY_CONFIG,
  getDaysOverdue,
  isTaskDueToday,
  isTaskOverdue,
} from '@/lib/task-utils';

/** Props for {@link TaskItem}. */
export interface TaskItemProps {
  task: Task;
  folder?: TaskFolder;
  isDeleting?: boolean;
  canReorder?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  isDragging?: boolean;
  isDragTarget?: boolean;
  onToggleDone: (task: Task) => void;
  onToggleInProgress: (task: Task, e: React.MouseEvent) => void;
  onStartFocus?: (task: Task, e: React.MouseEvent) => void;
  onMoveUp?: (e: React.MouseEvent) => void;
  onMoveDown?: (e: React.MouseEvent) => void;
  onDragStart?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: () => void;
  onDragEnd?: () => void;
  onEdit: (task: Task, e: React.MouseEvent) => void;
  onDelete: (id: string, e: React.MouseEvent) => void;
  onSelectFolder?: (folderId: string) => void;
}

/**
 * Renders a minimalist task/lesson row with 1-tap completion, manual Up/Down &
 * drag-and-drop ordering, and 1-tap Focus Lockdown launch (freezing navigation
 * and enabling Noise Guard mic monitoring).
 */
export default function TaskItem({
  task,
  folder,
  isDeleting,
  canReorder = false,
  canMoveUp = false,
  canMoveDown = false,
  isDragging = false,
  isDragTarget = false,
  onToggleDone,
  onToggleInProgress,
  onStartFocus,
  onMoveUp,
  onMoveDown,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onEdit,
  onDelete,
  onSelectFolder,
}: TaskItemProps) {
  const overdue = isTaskOverdue(task, folder);
  const dueToday = isTaskDueToday(task, folder);
  const isDone = task.status === 'done';
  const isInProgress = task.status === 'in_progress';
  const daysOverdue = overdue ? getDaysOverdue(task, folder) : 0;
  const folderType = folder?.folder_type === 'regular' ? 'regular' : 'exam';
  const folderCountdown = folder?.due_date ? getFolderCountdown(folder.due_date, folderType) : null;

  return (
    <div
      draggable={canReorder && !isDone}
      onDragStart={() => onDragStart?.()}
      onDragOver={(e) => onDragOver?.(e)}
      onDrop={() => onDrop?.()}
      onDragEnd={() => onDragEnd?.()}
      onClick={(e) => onEdit(task, e)}
      className={`group relative flex items-start sm:items-center justify-between gap-2.5 sm:gap-3 p-3.5 sm:px-4 rounded-xl border transition-colors cursor-pointer ${
        isDragging
          ? 'opacity-40 border-dashed border-blue-500'
          : isDragTarget
            ? 'border-t-2 border-t-blue-400 bg-blue-950/20'
            : isDone
              ? 'bg-[var(--bg-surface)]/50 border-[var(--border-subtle)] opacity-60 hover:opacity-90'
              : overdue
                ? 'bg-red-950/20 border-red-800/40 hover:border-red-700/60'
                : isInProgress
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)]/35 hover:border-[var(--accent)]/55'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/60'
      }`}
    >
      {/* LEFT: Reorder Controls + 1-Tap Checkbox & Content */}
      <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
        {canReorder && !isDone && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col items-center justify-center shrink-0 -ml-1 text-slate-500"
          >
            <button
              type="button"
              disabled={!canMoveUp}
              onClick={(e) => onMoveUp?.(e)}
              aria-label="Move task up"
              title="Move up"
              className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white disabled:opacity-20 disabled:pointer-events-none transition"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <span
              className="hidden sm:inline-flex cursor-grab active:cursor-grabbing text-slate-600 hover:text-slate-300"
              title="Drag to arrange"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </span>
            <button
              type="button"
              disabled={!canMoveDown}
              onClick={(e) => onMoveDown?.(e)}
              aria-label="Move task down"
              title="Move down"
              className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white disabled:opacity-20 disabled:pointer-events-none transition"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 1-Tap Circular Complete Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleDone(task);
          }}
          aria-label={isDone ? 'Mark task as incomplete' : 'Mark task as done'}
          className="shrink-0 -m-1.5 flex h-9 w-9 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70"
          title={isDone ? 'Mark as incomplete' : 'Mark as done'}
        >
          <span
            className={`w-6 h-6 rounded-full border flex items-center justify-center transition-all ${
              isDone
                ? 'bg-emerald-500 border-emerald-500 text-white shadow-sm shadow-emerald-500/30'
                : overdue
                  ? 'border-red-500 hover:bg-red-500/20 text-transparent hover:text-red-300'
                  : 'border-slate-600 hover:border-blue-400 hover:bg-blue-500/10 text-transparent hover:text-blue-400'
            }`}
          >
            <Check className="w-3.5 h-3.5 stroke-[3]" />
          </span>
        </button>

        {/* Task Details */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`text-sm sm:text-base font-medium break-words transition-all ${
                isDone
                  ? 'line-through text-slate-500'
                  : overdue
                    ? 'text-red-200'
                    : 'text-slate-100 group-hover:text-white'
              }`}
            >
              {task.title}
            </span>

            {isInProgress && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-blue-500/20 text-blue-300 border border-blue-500/30 font-medium">
                In Progress
              </span>
            )}
          </div>

          {task.description && (
            <p className="text-xs text-slate-400 line-clamp-1 mt-0.5">{task.description}</p>
          )}

          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
            {folder && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectFolder?.(folder.id);
                }}
                className={`inline-flex items-center gap-1 min-h-[24px] text-[10px] font-semibold px-2 py-1 rounded-md border transition-all hover:scale-105 ${
                  FOLDER_COLORS[folder.color]?.bg || 'bg-blue-500/15'
                } ${FOLDER_COLORS[folder.color]?.text || 'text-blue-300'} ${
                  FOLDER_COLORS[folder.color]?.border || 'border-blue-500/30'
                }`}
                title={`Filter by folder: ${folder.name}`}
              >
                {(() => {
                  const IconComp = FOLDER_ICONS[folder.icon]?.icon || Folder;
                  return <IconComp className="w-2.5 h-2.5" />;
                })()}
                <span className="truncate max-w-[120px]">{folder.name}</span>
              </button>
            )}

            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                PRIORITY_CONFIG[task.priority].badge
              }`}
            >
              {PRIORITY_CONFIG[task.priority].label}
            </span>

            {task.due_date && (
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md ${
                  overdue
                    ? 'bg-red-500/20 text-red-300 border border-red-500/30 font-semibold'
                    : dueToday
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium'
                      : 'bg-slate-800 text-slate-400'
                }`}
              >
                <Calendar className="w-3 h-3 shrink-0" />
                {overdue
                  ? `Overdue (${daysOverdue}d ago)`
                  : dueToday
                    ? 'Due Today'
                    : parseLocalDate(task.due_date.slice(0, 10)).toLocaleDateString([], {
                        month: 'short',
                        day: 'numeric',
                      })}
              </span>
            )}

            {task.estimated_duration && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-800/70 text-slate-400 border border-slate-700/40">
                <Clock className="w-2.5 h-2.5 shrink-0" />
                {task.estimated_duration}m
              </span>
            )}

            {!task.due_date && folder?.due_date && folderCountdown && (
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md border ${
                  folderCountdown.isOverdue
                    ? 'bg-red-500/15 text-red-300 border-red-500/30'
                    : folderCountdown.isToday
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/30 animate-pulse'
                      : 'bg-slate-800/90 text-slate-300 border-slate-700/60'
                }`}
                title={`${folderType === 'regular' ? 'Due date' : 'Exam date'} for ${folder.name}`}
              >
                <Calendar className="w-3 h-3 text-blue-400 shrink-0" />
                <span>
                  {folderType === 'regular' ? 'Due' : 'Exam'}: {folderCountdown.formattedDate}
                </span>
                <span className="text-[10px] opacity-80">({folderCountdown.label})</span>
              </span>
            )}

            {task.reminder_at && (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-400 font-medium px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/20">
                <Bell className="w-3 h-3 shrink-0" />
                {new Date(task.reminder_at).toLocaleString([], {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })}
                {task.reminder_sent && (
                  <span className="text-[9px] text-slate-300 bg-slate-800 px-1 py-0.5 rounded border border-slate-700 ml-0.5">
                    Sent
                  </span>
                )}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT: Focus Lockdown + Quick Action Buttons */}
      <div className="flex items-center gap-1 shrink-0">
        {!isDone && onStartFocus && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onStartFocus(task, e);
            }}
            aria-label={`Start Focus Lockdown for ${task.title}`}
            title="Start Focus Lockdown + Noise Guard sound test"
            className="px-2.5 py-1.5 min-h-[34px] flex items-center gap-1 rounded-lg bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/35 text-[11px] font-semibold transition-colors"
          >
            <Lock className="w-3 h-3" aria-hidden="true" />
            <span className="hidden xs:inline sm:inline">Focus</span>
          </button>
        )}

        <div className="flex items-center gap-0.5 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 transition-opacity">
          {!isDone && (
            <button
              type="button"
              onClick={(e) => onToggleInProgress(task, e)}
              aria-label={isInProgress ? 'Set back to To Do' : 'Mark as In Progress'}
              className={`p-1.5 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-xs transition-colors ${
                isInProgress
                  ? 'bg-blue-600/30 text-blue-300 hover:bg-blue-600/50'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
              title={isInProgress ? 'Set back to To Do' : 'Mark as In Progress'}
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={(e) => onEdit(task, e)}
            aria-label="Edit task"
            className="p-1.5 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Edit task"
          >
            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={isDeleting}
            onClick={(e) => onDelete(task.id, e)}
            aria-label="Delete task"
            className="p-1.5 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 disabled:opacity-50 disabled:pointer-events-none transition-colors"
            title="Delete task"
          >
            {isDeleting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-red-400" aria-hidden="true" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
