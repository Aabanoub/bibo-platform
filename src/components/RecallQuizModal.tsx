'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Loader2,
  CheckCircle2,
  Brain,
  Plus,
  AlertCircle,
  BookOpen,
  Upload,
} from 'lucide-react';
import VoiceRecorderButton from '@/components/VoiceRecorderButton';
import CurriculumMaterialsModal from '@/components/CurriculumMaterialsModal';
import { useNavigation } from '@/context/NavigationContext';

interface RecallQuestion {
  question: string;
  hint: string;
  key_concept: string;
  source_label?: string;
}

interface RecallGradeResult {
  score_pct: number;
  strengths: string;
  gaps: string;
  follow_up_task_title: string | null;
}

interface AvailableCurriculumFile {
  id: string;
  title: string;
  file_name: string;
  file_type: string;
}

interface RecallQuizModalProps {
  isOpen: boolean;
  taskTitle: string;
  folderId?: string | null;
  folderName?: string | null;
  materialId?: string | null;
  onClose: () => void;
  onCreateFollowUpTask?: (title: string) => Promise<void>;
}

/**
 * Active-recall quiz modal grounded in uploaded subject curriculum files
 * (PDFs, textbook photos, or study text) as well as user RAG notes.
 */
export default function RecallQuizModal({
  isOpen,
  taskTitle,
  folderId = null,
  folderName = null,
  materialId = null,
  onClose,
  onCreateFollowUpTask,
}: RecallQuizModalProps) {
  const { isFeatureEnabled } = useNavigation();
  const featureEnabled = isFeatureEnabled('curriculum_builder');
  const [loading, setLoading] = useState(false);
  const [grading, setGrading] = useState(false);
  const [questions, setQuestions] = useState<RecallQuestion[]>([]);
  const [answers, setAnswers] = useState<string[]>(['', '', '']);
  const [usedNotesCount, setUsedNotesCount] = useState(0);
  const [usedCurriculumTitles, setUsedCurriculumTitles] = useState<string[]>([]);
  const [resolvedFolderId, setResolvedFolderId] = useState<string | null>(folderId);
  const [resolvedFolderName, setResolvedFolderName] = useState<string | null>(folderName);
  const [availableMaterials, setAvailableMaterials] = useState<AvailableCurriculumFile[]>([]);
  const [selectedMaterialId, setSelectedMaterialId] = useState<string | null>(materialId);
  const [showCurriculumModal, setShowCurriculumModal] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [grade, setGrade] = useState<RecallGradeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addedFollowUp, setAddedFollowUp] = useState(false);

  useEffect(() => {
    setSelectedMaterialId(materialId || null);
  }, [materialId, isOpen]);

  useEffect(() => {
    if (isOpen && !featureEnabled) {
      onClose();
    }
  }, [isOpen, featureEnabled, onClose]);

  const fetchQuiz = useCallback(
    (activeRef: { current: boolean }) => {
      if (!isOpen || !taskTitle || !featureEnabled) return;

      setLoading(true);
      setError(null);
      setGrade(null);
      setAnswers(['', '', '']);
      setAddedFollowUp(false);

      fetch('/api/ai/recall', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'generate',
          taskTitle,
          folderId: folderId || undefined,
          materialId: selectedMaterialId || undefined,
        }),
      })
        .then(async (res) => {
          const json = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(json.error || 'Could not generate quiz');
          return json;
        })
        .then((data) => {
          if (!activeRef.current) return;
          setQuestions(data.questions || []);
          setUsedNotesCount(data.usedNotesCount || 0);
          setUsedCurriculumTitles(Array.isArray(data.usedCurriculumTitles) ? data.usedCurriculumTitles : []);
          setResolvedFolderId(data.resolvedFolderId || folderId || null);
          setResolvedFolderName(data.resolvedFolderName || folderName || null);
          setAvailableMaterials(Array.isArray(data.availableMaterials) ? data.availableMaterials : []);
        })
        .catch((err: unknown) => {
          if (activeRef.current) setError(err instanceof Error ? err.message : 'Quiz error');
        })
        .finally(() => {
          if (activeRef.current) setLoading(false);
        });
    },
    [isOpen, taskTitle, folderId, folderName, selectedMaterialId, featureEnabled]
  );

  useEffect(() => {
    if (!isOpen || !taskTitle || !featureEnabled) return;
    const activeRef = { current: true };
    fetchQuiz(activeRef);
    return () => {
      activeRef.current = false;
    };
  }, [isOpen, taskTitle, featureEnabled, fetchQuiz, refreshNonce]);

  useEffect(() => {
    if (!isOpen) return;
    const handleCurriculumChanged = () => {
      setRefreshNonce((n) => n + 1);
    };
    window.addEventListener('evolve:curriculum-updated', handleCurriculumChanged);
    return () => {
      window.removeEventListener('evolve:curriculum-updated', handleCurriculumChanged);
    };
  }, [isOpen]);

  // Guard: do not render modal when closed or disabled
  if (!isOpen || !featureEnabled) return null;

  /**
   * Submits the user's recall answers to the AI grading endpoint and stores
   * the resulting mastery score, strengths, gaps, and follow-up suggestion.
   */
  const handleGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (grading || questions.length === 0) return;
    setGrading(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/recall', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'grade',
          taskTitle,
          folderId: resolvedFolderId || folderId || undefined,
          materialId: selectedMaterialId || undefined,
          questions,
          answers,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Grading failed');
      setGrade(json);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to grade recall answers');
    } finally {
      setGrading(false);
    }
  };

  const activeFolderId = resolvedFolderId || folderId;
  const activeFolderLabel = resolvedFolderName || folderName || taskTitle;

  return (
    <>
      <div
        className="fixed inset-0 z-[100001] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-6 shadow-lg space-y-4 my-auto"
        >
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 shrink-0">
                <Brain className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white">Active Recall Check</h3>
                <p className="text-xs text-slate-400 truncate">
                  {taskTitle}
                  {usedCurriculumTitles.length > 0
                    ? ` · ${usedCurriculumTitles.length} curriculum file${usedCurriculumTitles.length === 1 ? '' : 's'}`
                    : usedNotesCount > 0
                    ? ` · ${usedNotesCount} note(s)`
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {activeFolderId && (
                <button
                  type="button"
                  onClick={() => setShowCurriculumModal(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/30 text-blue-300 text-[11px] font-semibold transition-colors"
                  title="Upload or manage curriculum files for this subject"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Curriculum ({availableMaterials.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close recall quiz"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Grounding Status / Curriculum Picker */}
          {!loading && !grade && activeFolderId && (
            availableMaterials.length === 0 ? (
              <div className="p-3 rounded-xl bg-amber-950/35 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-xs text-amber-200 space-y-0.5">
                  <p className="font-semibold">
                    No curriculum files added for {activeFolderLabel} yet
                  </p>
                  <p className="text-[11px] text-amber-300/80">
                    Upload a PDF, textbook photo, or notes so questions test your exact syllabus.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCurriculumModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shrink-0 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Add Curriculum</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-950/25 border border-emerald-500/25 text-[11px]">
                <span className="text-emerald-300 font-medium truncate">
                  Grounded in: {usedCurriculumTitles.join(', ')}
                </span>
                {availableMaterials.length > 1 && (
                  <select
                    value={selectedMaterialId || ''}
                    onChange={(e) => setSelectedMaterialId(e.target.value || null)}
                    aria-label="Filter quiz by curriculum file"
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200 outline-none focus:border-emerald-500"
                  >
                    <option value="">All files ({availableMaterials.length})</option>
                    {availableMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-950/50 border border-red-800 text-red-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-10 flex flex-col items-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
              <span>Generating active-recall questions from your curriculum...</span>
            </div>
          ) : grade ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-1">
                <p className="text-xs text-slate-400 uppercase tracking-wider font-semibold">
                  Recall Mastery Score
                </p>
                <p
                  className={`text-3xl font-black ${
                    grade.score_pct >= 80
                      ? 'text-emerald-400'
                      : grade.score_pct >= 55
                      ? 'text-amber-300'
                      : 'text-rose-400'
                  }`}
                >
                  {grade.score_pct}%
                </p>
              </div>

              <div className="space-y-2 text-xs">
                <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30">
                  <span className="font-bold text-emerald-300 block mb-0.5">What You Nailed</span>
                  <p className="text-slate-200">{grade.strengths}</p>
                </div>
                <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-500/30">
                  <span className="font-bold text-amber-300 block mb-0.5">Gaps to Review</span>
                  <p className="text-slate-200">{grade.gaps}</p>
                </div>
              </div>

              {grade.follow_up_task_title && onCreateFollowUpTask && !addedFollowUp && (
                <button
                  type="button"
                  onClick={async () => {
                    await onCreateFollowUpTask(grade.follow_up_task_title!);
                    setAddedFollowUp(true);
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Review Task: &quot;{grade.follow_up_task_title}&quot;</span>
                </button>
              )}

              {addedFollowUp && (
                <p className="text-xs text-emerald-400 text-center font-medium">
                  Follow-up review task added to your Tasks list.
                </p>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleGrade} className="space-y-3.5 max-h-[65vh] overflow-y-auto pr-1">
              {questions.map((q, idx) => (
                <div key={idx} className="p-3 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <p className="text-xs sm:text-sm font-semibold text-white">
                        {idx + 1}. {q.question}
                      </p>
                      {q.source_label && (
                        <span className="inline-block text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/60">
                          From: {q.source_label}
                        </span>
                      )}
                    </div>
                    <VoiceRecorderButton
                      onTranscribed={(txt) =>
                        setAnswers((prev) => prev.map((a, i) => (i === idx ? (a ? `${a} ${txt}` : txt) : a)))
                      }
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={answers[idx] || ''}
                    onChange={(e) =>
                      setAnswers((prev) => prev.map((a, i) => (i === idx ? e.target.value : a)))
                    }
                    placeholder={`Recall answer... (Hint: ${q.hint})`}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-emerald-500"
                  />
                </div>
              ))}

              <button
                type="submit"
                disabled={grading || questions.length === 0}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
              >
                {grading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Checking recall mastery...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Grade My Recall</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>

      {activeFolderId && (
        <CurriculumMaterialsModal
          isOpen={showCurriculumModal}
          folderId={activeFolderId}
          folderName={activeFolderLabel}
          onClose={() => setShowCurriculumModal(false)}
          onQuizTopic={(_topic, matId) => {
            setSelectedMaterialId(matId || null);
            setRefreshNonce((n) => n + 1);
          }}
        />
      )}
    </>
  );
}
