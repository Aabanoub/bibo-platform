'use client';

import React, { useEffect, useState, useRef } from 'react';
import { useNavigation } from '@/context/NavigationContext';
import {
  Sparkles,
  X,
  Upload,
  FileText,
  Loader2,
  Calendar,
  Check,
  AlertCircle,
  BookOpen,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import { calculateSmartDistribution, type SmartDistributionPlan } from '@/lib/smart-distribution';
import { toLocalDateStr, getLocalDayOffsetStr } from '@/lib/date-utils';
import type { Task, TaskFolder } from '@/types';

interface SyllabusImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImported: (newFolder: TaskFolder, newTasks: Task[]) => void;
}

interface LessonDraft {
  title: string;
  priority: 'urgent' | 'high' | 'medium' | 'low';
  difficulty: 'easy' | 'medium' | 'hard';
  estimated_duration: number;
}

/**
 * Modal for converting a pasted course outline or uploaded syllabus photo into
 * a structured folder and evenly distributed lesson tasks before an exam date.
 */
export default function SyllabusImportModal({
  isOpen,
  onClose,
  onImported,
}: SyllabusImportModalProps) {
  const supabase = createClient();
  const { isFeatureEnabled } = useNavigation();
  const featureEnabled = isFeatureEnabled('syllabus_import');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<'text' | 'image'>('text');
  const [rawText, setRawText] = useState('');
  const [folderName, setFolderName] = useState('');
  const [deadline, setDeadline] = useState(() => getLocalDayOffsetStr(14));
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<SmartDistributionPlan<LessonDraft> | null>(null);

  useEffect(() => {
    if (isOpen && !featureEnabled) {
      onClose();
    }
  }, [isOpen, featureEnabled, onClose]);

  // Guard: do not render modal when closed
  if (!isOpen || !featureEnabled) return null;

  /**
   * Sends pasted syllabus outline text and target deadline to `/api/ai/syllabus`
   * to generate a sequenced study distribution plan preview.
   */
  const analyzeText = async () => {
    if (!rawText.trim() || analyzing) return;
    setAnalyzing(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/syllabus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: rawText.trim(),
          folderName: folderName.trim() || undefined,
          deadline,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to analyze syllabus');
      if (data.folder_name && !folderName.trim()) setFolderName(data.folder_name);
      setPlan(data.distribution);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Syllabus analysis failed');
    } finally {
      setAnalyzing(false);
    }
  };

  /**
   * Sends an uploaded syllabus photo to Vision AI, normalizes detected lessons,
   * and computes a balanced study schedule up to the resolved exam deadline.
   */
  const analyzeImage = async (file: File) => {
    if (!file || analyzing) return;
    setAnalyzing(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('image', file);
      fd.append('mode', 'syllabus');

      const res = await fetch('/api/ai/vision', { method: 'POST', body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Vision scan failed');

      const extracted = json.data || {};
      const resolvedFolder = folderName.trim() || extracted.folder_name || 'Course Syllabus';
      const resolvedDeadline = extracted.deadline && /^\d{4}-\d{2}-\d{2}$/.test(extracted.deadline)
        ? extracted.deadline
        : deadline;

      setFolderName(resolvedFolder);
      setDeadline(resolvedDeadline);

      const lessons: LessonDraft[] = (extracted.lessons || [])
        .filter((l: any) => l?.title)
        .slice(0, 25)
        .map((l: any) => ({
          title: String(l.title).trim(),
          priority: ['urgent', 'high', 'medium', 'low'].includes(l.priority) ? l.priority : 'medium',
          difficulty: ['easy', 'medium', 'hard'].includes(l.difficulty) ? l.difficulty : 'medium',
          estimated_duration: Math.max(15, Math.min(120, Number(l.estimated_duration) || 45)),
        }));

      if (lessons.length === 0) {
        throw new Error('Could not detect any lessons or chapters in the image.');
      }

      setPlan(calculateSmartDistribution(lessons, resolvedDeadline, toLocalDateStr()));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to scan syllabus image');
    } finally {
      setAnalyzing(false);
    }
  };

  /**
   * Creates the target subject folder and bulk-inserts all planned lesson tasks
   * into Supabase, then passes the created records back via `onImported`.
   */
  const handleSaveRoadmap = async () => {
    if (!plan || plan.schedule.length === 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error('You must be signed in.');

      const finalFolderName = folderName.trim() || 'AI Syllabus Plan';
      const examDateISO = deadline ? new Date(`${deadline}T09:00:00`).toISOString() : null;

      const { data: createdFolder, error: folderErr } = await supabase
        .from('task_folders')
        .insert({
          user_id: user.id,
          name: finalFolderName,
          description: `AI-structured syllabus (${plan.totalTasks} lessons)`,
          due_date: examDateISO,
          color: 'purple',
          icon: 'book',
        })
        .select()
        .single();

      if (folderErr || !createdFolder) throw folderErr || new Error('Failed to create folder');

      const tasksPayload = plan.schedule.map((item) => ({
        user_id: user.id,
        folder_id: createdFolder.id,
        title: item.task.title,
        priority: item.task.priority,
        difficulty: item.task.difficulty,
        estimated_duration: item.task.estimated_duration,
        status: 'todo',
        due_date: item.suggestedDueDate,
      }));

      const { data: createdTasks, error: tasksErr } = await supabase
        .from('tasks')
        .insert(tasksPayload)
        .select();

      if (tasksErr) throw tasksErr;

      onImported(createdFolder as TaskFolder, (createdTasks || []) as Task[]);
      setPlan(null);
      setRawText('');
      setFolderName('');
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save roadmap');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-6 shadow-lg space-y-4 my-auto"
      >
        <div className="flex items-start justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-purple-600/20 border border-purple-500/30 text-purple-300">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-white">AI Syllabus → Study Roadmap</h3>
              <p className="text-xs text-slate-400">
                Paste outline text or snap a syllabus photo to auto-sequence & distribute lessons before exam day.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close syllabus importer"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Folder Name & Exam Deadline */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Subject / Folder Name
            </label>
            <input
              type="text"
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="Auto-detect or enter subject..."
              className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs sm:text-sm text-white outline-none focus:border-purple-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Target Exam / Deadline
            </label>
            <div className="relative">
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs sm:text-sm text-white outline-none focus:border-purple-500"
              />
            </div>
          </div>
        </div>

        {/* Mode Switch */}
        <div className="flex gap-1.5 p-1 rounded-xl bg-slate-900 border border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => setMode('text')}
            className={`flex-1 py-2 px-3 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition ${
              mode === 'text' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> Paste Outline / Topics
          </button>
          <button
            type="button"
            onClick={() => setMode('image')}
            className={`flex-1 py-2 px-3 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition ${
              mode === 'image' ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Upload className="w-3.5 h-3.5" /> Scan Syllabus Photo
          </button>
        </div>

        {mode === 'text' ? (
          <div className="space-y-2.5">
            <textarea
              rows={4}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste chapters, lecture titles, or bulleted curriculum (e.g. Ch 1 Vectors, Ch 2 Forces, Ch 3 Momentum, Ch 4 Work & Energy...)"
              className="w-full bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs sm:text-sm text-white placeholder-slate-500 outline-none focus:border-purple-500"
            />
            <button
              type="button"
              onClick={analyzeText}
              disabled={!rawText.trim() || analyzing}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:brightness-110 disabled:opacity-40 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition"
            >
              {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{analyzing ? 'Sequencing & Balancing Workload...' : 'Generate Smart Roadmap Preview'}</span>
            </button>
          </div>
        ) : (
          <div
            onClick={() => fileInputRef.current?.click()}
            className="p-6 rounded-2xl border-2 border-dashed border-slate-700 hover:border-purple-500/60 bg-slate-900/50 text-center cursor-pointer transition space-y-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) analyzeImage(f);
              }}
            />
            {analyzing ? (
              <div className="flex flex-col items-center gap-2 text-xs text-purple-300">
                <Loader2 className="w-6 h-6 animate-spin" />
                <span>Scanning syllabus image with Gemini Vision...</span>
              </div>
            ) : (
              <>
                <Upload className="w-7 h-7 mx-auto text-purple-400" />
                <p className="text-xs sm:text-sm font-semibold text-white">Tap to upload syllabus or textbook table of contents</p>
                <p className="text-[11px] text-slate-400">Supports printed schedules, screenshots & whiteboard photos</p>
              </>
            )}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-950/50 border border-red-800 text-red-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Distribution Preview */}
        {plan && plan.schedule.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                <BookOpen className="w-4 h-4" />
                {plan.totalTasks} Sequenced Lessons (~{plan.tasksPerDay}/day across {plan.studyDays}d)
              </span>
              <span className="text-slate-400">Exam: {plan.deadlineFormatted}</span>
            </div>

            <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
              {plan.schedule.map((item, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-100 truncate">{item.task.title}</p>
                    <p className="text-[10px] text-slate-400">
                      {item.task.difficulty.toUpperCase()} • {item.task.estimated_duration}m • {item.task.priority}
                    </p>
                  </div>
                  <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/15 border border-blue-500/30 text-blue-300 text-[11px] font-medium">
                    <Calendar className="w-3 h-3" />
                    {item.formattedDate}
                  </span>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={handleSaveRoadmap}
              disabled={saving}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>
                {saving
                  ? 'Saving Folder & Lessons...'
                  : `Create "${folderName || 'Course'}" & Schedule ${plan.totalTasks} Lessons`}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
