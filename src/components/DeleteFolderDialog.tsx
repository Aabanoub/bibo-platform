'use client';

import React, { useState, useEffect } from 'react';
import type { TaskFolder } from '@/types';
import { AlertCircle, Trash2, X, Loader2 } from 'lucide-react';

export type DeleteFolderMode = 'keep_tasks' | 'clear_tasks_only' | 'delete_folder_and_tasks';

interface DeleteFolderDialogProps {
  isOpen: boolean;
  folder: TaskFolder | null;
  taskCount: number;
  onClose: () => void;
  onConfirm: (mode: DeleteFolderMode) => Promise<void>;
}

/**
 * Confirmation modal for deleting or clearing a task folder.
 * When the folder contains tasks, lets the user choose between keeping tasks,
 * clearing only the tasks inside, or permanently deleting both folder and tasks.
 */
export default function DeleteFolderDialog({
  isOpen,
  folder,
  taskCount,
  onClose,
  onConfirm,
}: DeleteFolderDialogProps) {
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<DeleteFolderMode>('keep_tasks');

  useEffect(() => {
    setMode('keep_tasks');
  }, [isOpen, folder?.id]);

  // Guard: skip rendering when dialog is closed or no folder is targeted
  if (!isOpen || !folder) return null;

  const isClearTasksOnly = taskCount > 0 && mode === 'clear_tasks_only';
  const taskLabel = taskCount === 1 ? 'task' : 'tasks';

  /**
   * Invokes the parent confirmation handler with the chosen deletion mode
   * and closes the dialog once complete.
   */
  const handleConfirm = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await onConfirm(mode);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain p-5 sm:p-6 shadow-lg relative animate-in fade-in duration-150 my-auto">
        <div className="flex items-start justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div
              className={`p-2.5 rounded-2xl border ${
                isClearTasksOnly
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                  : 'bg-red-500/15 border-red-500/30 text-red-400'
              }`}
            >
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">
                {isClearTasksOnly ? 'Clear Folder Tasks' : 'Delete Folder'}
              </h3>
              <p className="text-xs text-slate-400">
                {isClearTasksOnly ? `Empty "${folder.name}"` : `Remove "${folder.name}"`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            aria-label="Close delete folder dialog"
            title="Close"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-40 disabled:pointer-events-none"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="py-4 space-y-4">
          <p className="text-xs sm:text-sm text-slate-300">
            {isClearTasksOnly ? (
              <>
                Remove all {taskCount} {taskLabel} inside <strong className="text-white">&quot;{folder.name}&quot;</strong> while keeping the folder?
              </>
            ) : (
              <>
                Are you sure you want to delete the folder <strong className="text-white">&quot;{folder.name}&quot;</strong>?
              </>
            )}
          </p>

          {taskCount > 0 ? (
            <div className="p-3.5 rounded-2xl bg-slate-800/80 border border-slate-700/80 space-y-3">
              <div className="flex items-center gap-2 text-xs text-amber-300 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>This folder currently contains {taskCount} lesson(s) / task(s).</span>
              </div>

              <div className="space-y-2 pt-1 text-xs">
                <label className="flex items-start gap-2.5 p-2 rounded-xl hover:bg-slate-700/40 cursor-pointer transition-colors">
                  <input
                    type="radio"
                    name="deleteChoice"
                    checked={mode === 'keep_tasks'}
                    onChange={() => setMode('keep_tasks')}
                    className="mt-0.5 accent-blue-500"
                  />
                  <div>
                    <span className="font-semibold text-white block">Keep tasks (Recommended)</span>
                    <span className="text-slate-400 text-[11px]">
                      Deletes the folder; your {taskCount} {taskLabel} remain intact in your general task list.
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-2 rounded-xl hover:bg-amber-950/30 cursor-pointer transition-colors">
                  <input
                    type="radio"
                    name="deleteChoice"
                    checked={mode === 'clear_tasks_only'}
                    onChange={() => setMode('clear_tasks_only')}
                    className="mt-0.5 accent-amber-500"
                  />
                  <div>
                    <span className="font-semibold text-amber-300 block">
                      Delete {taskCount} {taskLabel} only (Keep folder)
                    </span>
                    <span className="text-amber-400/80 text-[11px]">
                      Deletes the tasks inside, leaving &quot;{folder.name}&quot; empty.
                    </span>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-2 rounded-xl hover:bg-red-950/30 cursor-pointer transition-colors">
                  <input
                    type="radio"
                    name="deleteChoice"
                    checked={mode === 'delete_folder_and_tasks'}
                    onChange={() => setMode('delete_folder_and_tasks')}
                    className="mt-0.5 accent-red-500"
                  />
                  <div>
                    <span className="font-semibold text-red-300 block">
                      Delete folder and all {taskCount} {taskLabel}
                    </span>
                    <span className="text-red-400/80 text-[11px]">
                      Permanently wipes the folder and its contents.
                    </span>
                  </div>
                </label>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              This folder is currently empty.
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none text-slate-300 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={loading}
            className={`px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-50 disabled:pointer-events-none disabled:cursor-not-allowed text-white transition-colors flex items-center gap-1.5 shadow-lg ${
              isClearTasksOnly
                ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/30'
                : 'bg-red-600 hover:bg-red-500 shadow-red-600/30'
            }`}
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            <span>
              {loading
                ? isClearTasksOnly
                  ? 'Clearing Tasks...'
                  : 'Deleting Folder...'
                : isClearTasksOnly
                ? 'Clear Tasks'
                : 'Confirm Delete'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
