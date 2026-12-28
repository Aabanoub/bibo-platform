'use client';

import React, { useState, useEffect } from 'react';
import type { FolderType, TaskFolder } from '@/types';
import {
  X,
  Folder,
  Calendar,
  Sparkles,
  Check,
  Loader2,
  GraduationCap,
} from 'lucide-react';

import { FOLDER_COLORS, FOLDER_ICONS } from '@/lib/folder-styles';
export { FOLDER_COLORS, FOLDER_ICONS };

interface TaskFolderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: {
    name: string;
    description: string;
    dueDate: string | null;
    color: string;
    icon: string;
    affinity: 'love' | 'neutral' | 'heavy';
    folderType: FolderType;
  }) => Promise<void>;
  initialFolder?: TaskFolder | null;
}

/**
 * Modal dialog for creating or editing a subject/exam task folder or regular
 * project folder. Distinguishes Exam folders (triggers Exam Survival & post-exam
 * cleanup) from Normal folders (keeps tasks as overdue when past due).
 */
export default function TaskFolderModal({
  isOpen,
  onClose,
  onSave,
  initialFolder,
}: TaskFolderModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [color, setColor] = useState('blue');
  const [icon, setIcon] = useState('book');
  const [affinity, setAffinity] = useState<'love' | 'neutral' | 'heavy'>('neutral');
  const [folderType, setFolderType] = useState<FolderType>('exam');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialFolder) {
      setName(initialFolder.name);
      setDescription(initialFolder.description || '');
      setColor(initialFolder.color || 'blue');
      setIcon(initialFolder.icon || 'book');
      setAffinity(initialFolder.affinity || 'neutral');
      setFolderType(initialFolder.folder_type === 'regular' ? 'regular' : 'exam');

      if (initialFolder.due_date) {
        const d = new Date(initialFolder.due_date);
        const offset = d.getTimezoneOffset() * 60000;
        setDueDate(new Date(d.getTime() - offset).toISOString().slice(0, 16));
      } else {
        setDueDate('');
      }
    } else {
      setName('');
      setDescription('');
      setDueDate('');
      setColor('blue');
      setIcon('book');
      setAffinity('neutral');
      setFolderType('exam');
    }
    setError(null);
  }, [initialFolder, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, saving, onClose]);

  // Guard: skip rendering modal when closed
  if (!isOpen) return null;

  /**
   * Sets the folder due date to `daysAhead` days from today at 9:00 AM local time.
   */
  const setDatePreset = (daysAhead: number) => {
    const target = new Date();
    target.setDate(target.getDate() + daysAhead);
    target.setHours(9, 0, 0, 0); // default 9:00 AM for exams
    const offset = target.getTimezoneOffset() * 60000;
    setDueDate(new Date(target.getTime() - offset).toISOString().slice(0, 16));
  };

  /**
   * Validates the folder name, converts the optional local due date to ISO,
   * invokes `onSave`, and closes the modal on success.
   */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;

    setSaving(true);
    setError(null);

    try {
      const dueDateISO = dueDate ? new Date(dueDate).toISOString() : null;
      await onSave({
        name: name.trim(),
        description: description.trim(),
        dueDate: dueDateISO,
        color,
        icon,
        affinity,
        folderType,
      });
      onClose();
    } catch (err: unknown) {
      console.error('Save folder error:', err);
      setError(err instanceof Error ? err.message : 'Failed to save folder');
    } finally {
      setSaving(false);
    }
  };

  const isEditing = Boolean(initialFolder);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain p-5 sm:p-6 shadow-lg relative animate-in fade-in duration-150 my-auto">
        {/* Modal Header */}
        <div className="flex items-start justify-between pb-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-3">
            <div className={`p-2.5 rounded-2xl border ${FOLDER_COLORS[color]?.bg} ${FOLDER_COLORS[color]?.border} ${FOLDER_COLORS[color]?.text}`}>
              {(() => {
                const IconComponent = FOLDER_ICONS[icon]?.icon || Folder;
                return <IconComponent className="w-5 h-5 sm:w-6 sm:h-6" />;
              })()}
            </div>
            <div>
              <h3 className="font-bold text-base sm:text-lg text-white tracking-tight">
                {isEditing
                  ? 'Edit Task Folder'
                  : folderType === 'regular'
                  ? 'Create Normal Folder'
                  : 'Create Exam Subject Folder'}
              </h3>
              <p className="text-xs text-slate-400">
                {folderType === 'regular'
                  ? 'Organize regular projects or tasks with due dates that stay active until done.'
                  : 'Group study lessons and set an exam date with live Survival Mode & countdown.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close folder modal"
            title="Close"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="my-3 p-3 rounded-xl bg-red-900/30 border border-red-800 text-red-300 text-xs">
            {error}
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="space-y-4 mt-4 relative z-10">
          {/* Folder Name (e.g. English) */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              Folder / Subject Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. English, Physics Exam, Calculus..."
              className="w-full bg-slate-800/90 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all font-medium"
              required
              autoFocus
            />
          </div>

          {/* Folder Purpose: Exam Subject vs Regular Task Folder */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              Folder Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFolderType('exam')}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-semibold transition-all ${
                  folderType === 'exam'
                    ? 'border-blue-400 bg-blue-500/20 text-white'
                    : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:text-white'
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5" />
                <span>Exam Subject</span>
              </button>
              <button
                type="button"
                onClick={() => setFolderType('regular')}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-semibold transition-all ${
                  folderType === 'regular'
                    ? 'border-emerald-400 bg-emerald-500/20 text-white'
                    : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:text-white'
                }`}
              >
                <Folder className="w-3.5 h-3.5" />
                <span>Normal Folder</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {folderType === 'exam'
                ? 'Exam subjects trigger Exam Survival Mode and auto-clear once the exam passes.'
                : 'Normal folders never auto-delete — past deadlines stay marked Overdue until finished.'}
            </p>
          </div>

          {/* Exam / Due Date with Presets */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-blue-400" />
                {folderType === 'exam' ? 'Exam Date & Time' : 'Target Due Date & Time'}
              </label>
              {dueDate && (
                <button
                  type="button"
                  onClick={() => setDueDate('')}
                  className="text-[11px] text-red-400 hover:underline"
                >
                  Clear date
                </button>
              )}
            </div>

            <input
              type="datetime-local"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full bg-slate-800/90 border border-slate-700 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all cursor-pointer"
            />

            {/* Quick Presets Strip */}
            <div className="flex items-center gap-1.5 mt-2 flex-wrap text-[11px]">
              <span className="text-slate-400 text-[10px] font-medium mr-1">Presets:</span>
              <button
                type="button"
                onClick={() => setDatePreset(3)}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/60 transition-colors"
              >
                In 3 Days
              </button>
              <button
                type="button"
                onClick={() => setDatePreset(7)}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/60 transition-colors"
              >
                In 1 Week
              </button>
              <button
                type="button"
                onClick={() => setDatePreset(14)}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/60 transition-colors"
              >
                In 2 Weeks
              </button>
              <button
                type="button"
                onClick={() => setDatePreset(30)}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700/60 transition-colors"
              >
                In 1 Month
              </button>
            </div>
          </div>

          {/* Icon & Color Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Icon Picker */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Folder Icon
              </label>
              <div className="flex items-center gap-2">
                {Object.entries(FOLDER_ICONS).map(([key, item]) => {
                  const IconComp = item.icon;
                  const isSelected = icon === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setIcon(key)}
                      title={item.label}
                      className={`p-2.5 rounded-xl border transition-all flex items-center justify-center flex-1 ${
                        isSelected
                          ? 'border-blue-500 bg-blue-500/20 text-white ring-2 ring-blue-500/30 scale-105'
                          : 'border-slate-700 bg-slate-800/80 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                      }`}
                    >
                      <IconComp className="w-4 h-4" />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Color Picker */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Accent Theme
              </label>
              <div className="flex items-center gap-2">
                {Object.entries(FOLDER_COLORS).map(([key, item]) => {
                  const isSelected = color === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setColor(key)}
                      title={item.label}
                      className={`h-9 flex-1 rounded-xl border transition-all flex items-center justify-center relative ${
                        isSelected
                          ? `${item.border} ring-2 ${item.ring} scale-105`
                          : 'border-slate-700 hover:scale-105'
                      }`}
                      style={{
                        background:
                          key === 'blue'
                            ? '#0A84FF'
                            : key === 'purple'
                            ? '#9333ea'
                            : key === 'emerald'
                            ? '#10b981'
                            : key === 'amber'
                            ? '#f59e0b'
                            : key === 'rose'
                            ? '#f43f5e'
                            : '#06b6d4',
                      }}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* How You Feel About This Subject (Smart Mood Scheduling) */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              Subject Affinity (Guides AI Mood Scheduling)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'love' as const, label: 'Enjoyable' },
                { id: 'neutral' as const, label: 'Neutral' },
                { id: 'heavy' as const, label: 'Demanding' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAffinity(opt.id)}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-semibold transition-all ${
                    affinity === opt.id
                      ? 'border-blue-400 bg-blue-500/20 text-white'
                      : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Description / Notes */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              Description / Included Lessons (optional)
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="e.g. Lessons 1 to 6 included in this exam, grammar rules & vocabulary..."
              className="w-full bg-slate-800/90 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all resize-none"
            />
          </div>

          {/* Modal Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none text-slate-300 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim() || saving}
              className={`px-5 py-2.5 rounded-xl text-xs font-bold text-white transition-all flex items-center gap-2 shadow-lg disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none bg-gradient-to-r ${FOLDER_COLORS[color]?.gradient || 'from-blue-600 to-cyan-500'} shadow-blue-500/25`}
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isEditing ? 'Saving Changes...' : 'Creating Folder...'}</span>
                </>
              ) : isEditing ? (
                <>
                  <Check className="w-4 h-4" />
                  Save Changes
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Create Folder
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
