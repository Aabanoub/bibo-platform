'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Calendar,
  Clock,
  Bell,
  Sparkles,
  Trash2,
  Check,
  Tag,
  Palette,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import UiIcon, { COUNTDOWN_ICON_OPTIONS } from '@/components/UiIcon';
import type { CountdownEvent, ReminderIntervalId } from '@/types';

interface CountdownModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (event: Omit<CountdownEvent, 'id' | 'created_at'>, existingId?: string) => void;
  onDelete?: (id: string) => void;
  initialEvent?: CountdownEvent | null;
}

const CATEGORIES = [
  { id: 'event', label: 'Event', defaultEmoji: 'calendar' },
  { id: 'goal', label: 'Goal', defaultEmoji: 'target' },
  { id: 'deadline', label: 'Deadline', defaultEmoji: 'clock' },
  { id: 'launch', label: 'Launch', defaultEmoji: 'rocket' },
  { id: 'exam', label: 'Exam', defaultEmoji: 'book' },
  { id: 'travel', label: 'Travel', defaultEmoji: 'plane' },
  { id: 'birthday', label: 'Birthday', defaultEmoji: 'gift' },
  { id: 'other', label: 'Milestone', defaultEmoji: 'star' },
] as const;

const COLOR_THEMES = [
  { id: 'blue', label: 'Blue', border: 'border-blue-500', bg: 'bg-blue-500/20', text: 'text-blue-400', ring: 'ring-blue-500' },
  { id: 'purple', label: 'Purple', border: 'border-purple-500', bg: 'bg-purple-500/20', text: 'text-purple-400', ring: 'ring-purple-500' },
  { id: 'pink', label: 'Pink', border: 'border-pink-500', bg: 'bg-pink-500/20', text: 'text-pink-400', ring: 'ring-pink-500' },
  { id: 'emerald', label: 'Emerald', border: 'border-emerald-500', bg: 'bg-emerald-500/20', text: 'text-emerald-400', ring: 'ring-emerald-500' },
  { id: 'amber', label: 'Amber', border: 'border-amber-500', bg: 'bg-amber-500/20', text: 'text-amber-400', ring: 'ring-amber-500' },
  { id: 'rose', label: 'Rose', border: 'border-rose-500', bg: 'bg-rose-500/20', text: 'text-rose-400', ring: 'ring-rose-500' },
  { id: 'cyan', label: 'Cyan', border: 'border-cyan-500', bg: 'bg-cyan-500/20', text: 'text-cyan-400', ring: 'ring-cyan-500' },
] as const;

export const REMINDER_OPTIONS: { id: ReminderIntervalId; label: string; minutes: number }[] = [
  { id: 'at_time', label: 'At time of event (0m)', minutes: 0 },
  { id: '15m', label: '15 minutes before', minutes: 15 },
  { id: '1h', label: '1 hour before', minutes: 60 },
  { id: '3h', label: '3 hours before', minutes: 180 },
  { id: '1d', label: '1 day before (24h)', minutes: 1440 },
  { id: '3d', label: '3 days before', minutes: 4320 },
  { id: '1w', label: '1 week before', minutes: 10080 },
];

/**
 * Modal dialog for creating or editing a countdown event.
 * Lets the user configure a title, emoji, target date/time, category,
 * color theme, dashboard pinning, and push notification reminder intervals.
 */
export default function CountdownModal({
  isOpen,
  onClose,
  onSave,
  onDelete,
  initialEvent,
}: CountdownModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [category, setCategory] = useState<CountdownEvent['category']>('event');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [emoji, setEmoji] = useState('target');
  const [color, setColor] = useState<CountdownEvent['color']>('blue');
  const [isPinned, setIsPinned] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedReminders, setSelectedReminders] = useState<ReminderIntervalId[]>([
    'at_time',
    '1h',
    '1d',
  ]);

  // Load initial data when editing or opening
  useEffect(() => {
    if (initialEvent) {
      setTitle(initialEvent.title);
      setDescription(initialEvent.description || '');
      // Format to datetime-local format: YYYY-MM-DDTHH:MM
      try {
        const d = new Date(initialEvent.target_date);
        const offset = d.getTimezoneOffset() * 60000;
        const localISOTime = new Date(d.getTime() - offset).toISOString().slice(0, 16);
        setTargetDate(localISOTime);
      } catch {
        setTargetDate('');
      }
      setCategory(initialEvent.category);
      setEmoji(initialEvent.emoji || 'target');
      setColor(initialEvent.color || 'blue');
      setIsPinned(initialEvent.is_pinned ?? true);
      setSelectedReminders(initialEvent.reminder_intervals || ['at_time', '1h', '1d']);
    } else {
      // Default: Target date set to 7 days from now at 12:00 PM
      const future = new Date();
      future.setDate(future.getDate() + 7);
      future.setHours(12, 0, 0, 0);
      const offset = future.getTimezoneOffset() * 60000;
      const localISOTime = new Date(future.getTime() - offset).toISOString().slice(0, 16);

      setTitle('');
      setDescription('');
      setTargetDate(localISOTime);
      setCategory('event');
      setEmoji('target');
      setColor('blue');
      setIsPinned(true);
      setSelectedReminders(['at_time', '1h', '1d']);
    }
  }, [initialEvent, isOpen]);

  // Guard: do not render modal markup when closed
  if (!isOpen) return null;

  const toggleReminder = (id: ReminderIntervalId) => {
    setSelectedReminders((prev) =>
      prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]
    );
  };

  /**
   * Sets the target date input to a preset number of days ahead at noon local time.
   */
  const handlePresetDate = (daysAhead: number) => {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    d.setHours(12, 0, 0, 0);
    const offset = d.getTimezoneOffset() * 60000;
    setTargetDate(new Date(d.getTime() - offset).toISOString().slice(0, 16));
  };

  /**
   * Sets the target date to midnight on the upcoming January 1st and fills
   * a default New Year title and celebration emoji if needed.
   */
  const handleNewYear = () => {
    const nextYear = new Date().getFullYear() + 1;
    const d = new Date(nextYear, 0, 1, 0, 0, 0);
    const offset = d.getTimezoneOffset() * 60000;
    setTargetDate(new Date(d.getTime() - offset).toISOString().slice(0, 16));
    setTitle(title || `New Year ${nextYear}`);
    setEmoji('calendar');
  };

  /**
   * Validates the countdown form, converts the local datetime to an ISO string,
   * invokes `onSave`, and closes the modal once persistence completes.
   */
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !targetDate || saving) return;
    setSaving(true);

    try {
      // Convert local targetDate string into full ISO string
      const targetISO = new Date(targetDate).toISOString();

      await Promise.resolve(
        onSave(
          {
            title: title.trim(),
            description: description.trim() || null,
            target_date: targetISO,
            category,
            emoji,
            color,
            is_pinned: isPinned,
            reminder_intervals: selectedReminders,
            triggered_reminders: initialEvent?.triggered_reminders || [],
          },
          initialEvent?.id
        )
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm overflow-y-auto overscroll-contain animate-fade-in">
      <div className="relative w-full max-w-xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg p-5 sm:p-7 max-h-[90dvh] overflow-y-auto overscroll-contain my-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent)] text-white">
              <Clock size={18} strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-zinc-100">
                {initialEvent ? 'Edit Countdown Event' : 'Create Countdown Event'}
              </h2>
              <p className="text-xs text-zinc-400">
                Anchored live countdown with configurable reminders
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close countdown modal"
            title="Close"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-[var(--bg-elevated)] hover:text-zinc-100 disabled:opacity-40 disabled:pointer-events-none transition-colors"
          >
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {/* Title & Icon */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium uppercase tracking-wider text-zinc-300">
              Event Title <span className="text-rose-400">*</span>
            </label>
            <div className="flex gap-2">
              <div className="relative flex-shrink-0">
                <span className="flex h-11 w-12 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--accent-text)]">
                  <UiIcon value={emoji} size={20} />
                </span>
              </div>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Product Launch, Final Exam, Vacation"
                className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {COUNTDOWN_ICON_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.label}
                  aria-label={opt.label}
                  onClick={() => setEmoji(opt.id)}
                  className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                    emoji === opt.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-zinc-400 hover:border-[var(--border-strong)] hover:text-zinc-100'
                  }`}
                >
                  <UiIcon value={opt.id} size={15} />
                </button>
              ))}
            </div>
          </div>

          {/* Target Date & Time */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
              Target Date & Time <span className="text-rose-400">*</span>
            </label>
            <div className="relative">
              <input
                type="datetime-local"
                required
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            {/* Quick date presets */}
            <div className="flex flex-wrap gap-1.5 pt-1 text-xs">
              <button
                type="button"
                onClick={() => handlePresetDate(1)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              >
                Tomorrow
              </button>
              <button
                type="button"
                onClick={() => handlePresetDate(3)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              >
                In 3 Days
              </button>
              <button
                type="button"
                onClick={() => handlePresetDate(7)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              >
                In 1 Week
              </button>
              <button
                type="button"
                onClick={() => handlePresetDate(30)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              >
                In 1 Month
              </button>
              <button
                type="button"
                onClick={handleNewYear}
                className="px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] hover:bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-subtle)] transition-colors"
              >
                New Year
              </button>
            </div>
          </div>

          {/* Category & Color Theme */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Category */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Tag size={13} /> Category
              </label>
              <select
                value={category}
                onChange={(e) => {
                  const cat = e.target.value as CountdownEvent['category'];
                  setCategory(cat);
                  const found = CATEGORIES.find((c) => c.id === cat);
                  if (found) setEmoji(found.defaultEmoji);
                }}
                className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.defaultEmoji} {c.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Color Accent */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Palette size={13} /> Color Accent
              </label>
              <div className="flex items-center gap-2 pt-1.5">
                {COLOR_THEMES.map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => setColor(theme.id as any)}
                    className={`h-7 w-7 rounded-full border-2 transition-transform ${
                      theme.border
                    } ${theme.bg} ${
                      color === theme.id ? 'scale-125 ring-2 ' + theme.ring : 'hover:scale-110'
                    }`}
                    title={theme.label}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Reminder Intervals Config (Telegram Notifications) */}
          <div className="space-y-2 rounded-xl border border-slate-700/60 bg-slate-800/40 p-4">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Bell size={14} className="text-yellow-400" />
                Telegram Reminder Intervals
              </label>
              <span className="flex items-center gap-1 text-[11px] text-cyan-300 font-medium">
                <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
                Via Telegram
              </span>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              Select specific intervals before the event. Alerts are delivered directly to your connected Telegram chat:
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {REMINDER_OPTIONS.map((opt) => {
                const isSelected = selectedReminders.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleReminder(opt.id)}
                    className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-medium transition text-left ${
                      isSelected
                        ? 'border-blue-500/60 bg-blue-600/15 text-blue-200'
                        : 'border-slate-700/70 bg-slate-800/40 text-slate-400 hover:border-slate-600 hover:text-slate-300'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <div
                      className={`flex h-4 w-4 items-center justify-center rounded border transition ${
                        isSelected
                          ? 'border-blue-500 bg-blue-600 text-white'
                          : 'border-slate-600 bg-slate-700/50'
                      }`}
                    >
                      {isSelected && <Check size={11} />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Description (Optional) */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
              Notes or Description <span className="text-slate-500 font-normal">(Optional)</span>
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add key milestones, location, or preparatory tasks..."
              className="w-full rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {/* Pin as primary countdown */}
          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-300 select-none">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="h-4 w-4 rounded border-slate-700 bg-slate-800 text-blue-600 focus:ring-0"
              />
              <span>Set as active hero countdown on Dashboard</span>
            </label>
          </div>

          {/* Modal Actions */}
          <div className="flex items-center justify-between pt-4 border-t border-slate-800">
            {initialEvent && onDelete ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      onDelete(initialEvent.id);
                      setConfirmDelete(false);
                      onClose();
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-40 transition"
                  >
                    <Trash2 size={14} />
                    <span>Confirm Delete</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-2 min-h-[36px] rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800 transition"
                  >
                    Keep
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmDelete(true)}
                  className="flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-xl text-xs font-semibold text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 disabled:pointer-events-none transition"
                >
                  <Trash2 size={15} />
                  <span>Delete</span>
                </button>
              )
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!title.trim() || !targetDate || saving}
                className="flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-xs font-medium text-white disabled:opacity-50 disabled:pointer-events-none disabled:cursor-not-allowed transition-colors"
              >
                {saving ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Sparkles size={14} />
                )}
                <span>{saving ? 'Saving...' : initialEvent ? 'Save Changes' : 'Start Countdown'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
