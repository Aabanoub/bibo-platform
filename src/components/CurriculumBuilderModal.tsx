'use client';

import React, { useEffect, useState } from 'react';
import { useNavigation } from '@/context/NavigationContext';
import {
  Sparkles,
  X,
  Loader2,
  Rocket,
  GraduationCap,
  Clock,
  CheckCircle2,
  Calendar,
} from 'lucide-react';
import type { FolderAffinity, Task, TaskFolder } from '@/types';
import type { GeneratedCurriculum } from '@/app/api/ai/curriculum/route';

interface CurriculumBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCommitted: (result: {
    folder: TaskFolder;
    tasksCreated: number;
    sessionsScheduled: number;
    daysUsed: number;
  }) => void;
}

/**
 * Interactive AI Course & Skill Curriculum modal.
 * Lets the user request any topic (e.g. "I want to learn AI"), builds a sequenced
 * roadmap with behavioral 2-minute micro-start steps, and auto-distributes every
 * lesson across upcoming calendar days into `task_folders`, `tasks`, and `daily_schedule_items`.
 */
export default function CurriculumBuilderModal({
  isOpen,
  onClose,
  onCommitted,
}: CurriculumBuilderModalProps) {
  const { isFeatureEnabled } = useNavigation();
  const featureEnabled = isFeatureEnabled('curriculum_builder');
  const [topic, setTopic] = useState('');
  const [currentLevel, setCurrentLevel] = useState('Beginner');
  const [dailyMinutes, setDailyMinutes] = useState<number>(45);
  const [targetWeeks, setTargetWeeks] = useState<number>(4);
  const [affinity, setAffinity] = useState<FolderAffinity>('love');
  const [generating, setGenerating] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [curriculum, setCurriculum] = useState<GeneratedCurriculum | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && !featureEnabled) {
      onClose();
    }
  }, [isOpen, featureEnabled, onClose]);

  if (!isOpen || !featureEnabled) return null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/curriculum', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'generate',
          topic,
          currentLevel,
          dailyMinutes,
          targetWeeks,
          affinity,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not generate curriculum.');
      setCurriculum(json.curriculum);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCommit = async () => {
    if (!curriculum) return;
    setCommitting(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/curriculum', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'commit',
          curriculum,
          dailyMinutes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not schedule curriculum.');
      onCommitted(json);
      setCurriculum(null);
      setTopic('');
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save curriculum.');
    } finally {
      setCommitting(false);
    }
  };

  const toggleLesson = (id: string) => {
    setCurriculum((prev) =>
      prev
        ? {
            ...prev,
            lessons: prev.lessons.map((l) => (l.id === id ? { ...l, selected: !l.selected } : l)),
          }
        : prev
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-2xl max-h-[90dvh] overflow-y-auto overscroll-contain p-5 sm:p-6 shadow-lg space-y-5 my-auto">
        <div className="flex items-start justify-between border-b border-[var(--border-subtle)] pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent-text)]">
              <GraduationCap className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-white">
                AI Course &amp; Curriculum Architect
              </h3>
              <p className="text-xs text-slate-400">
                Tell Evolve what you want to learn — get a full step-by-step course automatically
                distributed onto your calendar.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close curriculum builder"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {!curriculum ? (
          <form onSubmit={handleGenerate} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                What do you want to learn or master?
              </label>
              <input
                type="text"
                dir="auto"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g., I want to learn AI and Machine Learning, System Design, كورس لغة إنجليزية..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                required
                autoFocus
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Your Current Level
                </label>
                <select
                  value={currentLevel}
                  onChange={(e) => setCurrentLevel(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                >
                  <option value="Complete Beginner">Complete Beginner</option>
                  <option value="Beginner">Beginner</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Advanced">Advanced</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Minutes per Session
                </label>
                <select
                  value={dailyMinutes}
                  onChange={(e) => setDailyMinutes(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                >
                  <option value={30}>30 min / day</option>
                  <option value={45}>45 min / day</option>
                  <option value={60}>60 min / day</option>
                  <option value={90}>90 min / day</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Duration Horizon
                </label>
                <select
                  value={targetWeeks}
                  onChange={(e) => setTargetWeeks(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                >
                  <option value={2}>2 Weeks Sprint</option>
                  <option value={4}>4 Weeks (1 Month)</option>
                  <option value={8}>8 Weeks (2 Months)</option>
                  <option value={12}>12 Weeks (Quarter)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                How do you feel about learning this?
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
                    className={`rounded-xl border py-2 px-3 text-xs font-semibold transition ${
                      affinity === opt.id
                        ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                        : 'border-slate-700 bg-slate-950/50 text-slate-400 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={generating || !topic.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Designing Course Curriculum...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Generate Full Course</span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-cyan-500/30 bg-cyan-950/20 p-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h4 dir="auto" className="text-base font-bold text-white">
                  {curriculum.course_title}
                </h4>
                <button
                  type="button"
                  onClick={() => setCurriculum(null)}
                  className="text-xs text-cyan-300 hover:underline"
                >
                  Change Topic
                </button>
              </div>
              <p dir="auto" className="text-xs text-slate-300">
                {curriculum.overview}
              </p>
            </div>

            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {curriculum.lessons.map((lesson) => (
                <div
                  key={lesson.id}
                  onClick={() => toggleLesson(lesson.id)}
                  className={`cursor-pointer rounded-xl border p-3 transition ${
                    lesson.selected
                      ? 'border-slate-700 bg-slate-950/70'
                      : 'border-slate-800/50 bg-slate-950/25 opacity-45'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          lesson.selected ? 'text-cyan-400' : 'text-slate-600'
                        }`}
                      />
                      <span dir="auto" className="text-xs font-semibold text-white truncate">
                        {lesson.title}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 shrink-0">
                      <Clock className="w-3 h-3" />
                      {lesson.estimated_duration}m
                    </span>
                  </div>
                  {lesson.first_2_min_step && (
                    <p dir="auto" className="mt-1 pl-6 text-[11px] text-emerald-300/90">
                      First 2 min: {lesson.first_2_min_step}
                    </p>
                  )}
                </div>
              ))}
            </div>

            {curriculum.companion_habit && (
              <label className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs text-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={curriculum.companion_habit.selected}
                  onChange={() =>
                    setCurriculum((prev) =>
                      prev?.companion_habit
                        ? {
                            ...prev,
                            companion_habit: {
                              ...prev.companion_habit,
                              selected: !prev.companion_habit.selected,
                            },
                          }
                        : prev
                    )
                  }
                  className="h-4 w-4 rounded accent-emerald-500"
                />
                <span>
                  Also create companion habit:{' '}
                  <strong>
                    {curriculum.companion_habit.icon} {curriculum.companion_habit.name}
                  </strong>{' '}
                  ({curriculum.companion_habit.frequency})
                </span>
              </label>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-800 pt-3">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <Calendar className="w-3.5 h-3.5 text-cyan-400" />
                Lessons will be auto-scheduled across upcoming calendar days
              </span>
              <button
                type="button"
                onClick={handleCommit}
                disabled={committing}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 disabled:opacity-50"
              >
                {committing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Distributing Across Calendar...</span>
                  </>
                ) : (
                  <>
                    <Rocket className="w-4 h-4" />
                    <span>Add &amp; Auto-Distribute to Calendar</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
