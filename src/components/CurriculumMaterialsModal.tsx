'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Camera,
  FileText,
  ImagePlus,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
  AlertCircle,
  Brain,
} from 'lucide-react';
import type { CurriculumMaterial } from '@/types';
import { formatFileSizeLabel, MAX_CURRICULUM_UPLOAD_BYTES } from '@/lib/curriculum-helpers';

interface CurriculumMaterialSummary extends CurriculumMaterial {
  preview?: string;
  extracted_length?: number;
}

interface CurriculumMaterialsModalProps {
  isOpen: boolean;
  folderId: string;
  folderName: string;
  onClose: () => void;
  onQuizTopic?: (topicTitle: string, materialId?: string) => void;
  onMaterialsChanged?: (count: number) => void;
}

/**
 * Compresses large camera/library images client-side so uploads stay compact
 * and well below the 4 MB serverless limit while keeping text sharp.
 */
async function compressImageForCurriculum(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= 1.4 * 1024 * 1024) {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1800;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const outName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
          resolve(new File([blob], outName, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.84
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

/**
 * Modal for attaching and managing curriculum materials (PDFs, textbook/slide photos,
 * or pasted chapter text) inside any subject or exam folder so Active Recall quizzes
 * and AI tutoring ground questions directly in the student's real syllabus content.
 */
export default function CurriculumMaterialsModal({
  isOpen,
  folderId,
  folderName,
  onClose,
  onQuizTopic,
  onMaterialsChanged,
}: CurriculumMaterialsModalProps) {
  const [materials, setMaterials] = useState<CurriculumMaterialSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [mounted, setMounted] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const onMaterialsChangedRef = useRef(onMaterialsChanged);
  onMaterialsChangedRef.current = onMaterialsChanged;

  useEffect(() => {
    setMounted(true);
  }, []);

  const loadMaterials = useCallback(async () => {
    if (!folderId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/curriculum?folderId=${encodeURIComponent(folderId)}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not load curriculum files');
      const list = (json.materials as CurriculumMaterialSummary[]) || [];
      setMaterials(list);
      onMaterialsChangedRef.current?.(list.length);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load curriculum files');
    } finally {
      setLoading(false);
    }
  }, [folderId]);

  useEffect(() => {
    if (!isOpen || !folderId) return;
    void loadMaterials();
  }, [isOpen, folderId, loadMaterials]);

  useEffect(() => {
    if (!isOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  if (!isOpen || !mounted) return null;

  const notifyCurriculumUpdated = (nextList: CurriculumMaterialSummary[]) => {
    onMaterialsChangedRef.current?.(nextList.length);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('evolve:curriculum-updated', { detail: { folderId } })
      );
    }
  };

  const handleUploadFile = async (rawFile: File | null | undefined) => {
    if (!rawFile || uploading) return;
    setError(null);
    setUploading(true);
    try {
      const prepared = rawFile.type.startsWith('image/')
        ? await compressImageForCurriculum(rawFile)
        : rawFile;

      if (prepared.size > MAX_CURRICULUM_UPLOAD_BYTES) {
        throw new Error(
          `${prepared.name} exceeds the 4 MB limit. Try a smaller PDF or split by chapter.`
        );
      }

      const fd = new FormData();
      fd.append('folderId', folderId);
      if (customTitle.trim()) fd.append('title', customTitle.trim());
      fd.append('file', prepared);

      const res = await fetch('/api/curriculum', { method: 'POST', body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Upload failed');

      if (json.material) {
        const nextList = [json.material as CurriculumMaterialSummary, ...materials];
        setMaterials(nextList);
        setCustomTitle('');
        notifyCurriculumUpdated(nextList);
      } else {
        await loadMaterials();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not process curriculum file');
    } finally {
      setUploading(false);
    }
  };

  const handleSavePastedText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pastedText.trim() || uploading) return;
    setError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('folderId', folderId);
      if (customTitle.trim()) fd.append('title', customTitle.trim());
      fd.append('pastedText', pastedText.trim());

      const res = await fetch('/api/curriculum', { method: 'POST', body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not save curriculum text');

      if (json.material) {
        const nextList = [json.material as CurriculumMaterialSummary, ...materials];
        setMaterials(nextList);
        setPastedText('');
        setCustomTitle('');
        setShowPasteBox(false);
        notifyCurriculumUpdated(nextList);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save study text');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (materialId: string) => {
    if (deletingId) return;
    setDeletingId(materialId);
    setError(null);
    try {
      const res = await fetch(`/api/curriculum?id=${encodeURIComponent(materialId)}`, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Delete failed');
      const nextList = materials.filter((m) => m.id !== materialId);
      setMaterials(nextList);
      notifyCurriculumUpdated(nextList);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not delete curriculum file');
    } finally {
      setDeletingId(null);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100003] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90dvh] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-6 shadow-xl space-y-4 my-auto"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-300 shrink-0">
              <BookOpen className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-white truncate">
                Curriculum Library: {folderName}
              </h3>
              <p className="text-xs text-slate-400">
                Add PDFs, book/slide photos, or study notes so Active Recall quizzes your real material.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close curriculum library"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-950/50 border border-red-800 text-red-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Hidden Inputs */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf,image/*,.txt,.md,text/plain"
          className="hidden"
          onChange={(e) => {
            void handleUploadFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void handleUploadFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {/* Upload Bar */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              disabled={uploading}
              placeholder="Optional chapter label (e.g. Unit 3 Grammar)"
              className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
            >
              {uploading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" strokeWidth={1.75} />
              )}
              <span>PDF / Image / TXT</span>
            </button>

            <button
              type="button"
              disabled={uploading}
              onClick={() => cameraInputRef.current?.click()}
              className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-slate-200 text-xs font-semibold transition-colors"
            >
              <Camera className="w-4 h-4 text-sky-400" strokeWidth={1.75} />
              <span>Snap Book Page</span>
            </button>

            <button
              type="button"
              disabled={uploading}
              onClick={() => setShowPasteBox((v) => !v)}
              className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-slate-200 text-xs font-semibold transition-colors"
            >
              <Plus className="w-4 h-4 text-emerald-400" strokeWidth={1.75} />
              <span>Paste Text</span>
            </button>
          </div>

          {uploading && (
            <p className="text-[11px] text-blue-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 animate-pulse" />
              <span>Reading & indexing study concepts for Active Recall...</span>
            </p>
          )}

          {showPasteBox && (
            <form onSubmit={handleSavePastedText} className="space-y-2 pt-1 border-t border-slate-800">
              <textarea
                rows={4}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Paste definitions, formulas, vocabulary list, or chapter notes..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-emerald-500"
                required
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowPasteBox(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!pastedText.trim() || uploading}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold"
                >
                  Save Curriculum Text
                </button>
              </div>
            </form>
          )}

          <p className="text-[11px] text-slate-500">
            Supports PDF, JPG/PNG/WebP photos, and TXT/Markdown up to 4 MB per file.
          </p>
        </div>

        {/* Uploaded Materials List */}
        {loading ? (
          <div className="py-8 flex flex-col items-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
            <span>Loading subject curriculum...</span>
          </div>
        ) : materials.length === 0 ? (
          <div className="py-8 px-4 rounded-xl border border-dashed border-slate-800 text-center space-y-1.5">
            <p className="text-xs font-semibold text-slate-300">
              No curriculum files uploaded for {folderName} yet
            </p>
            <p className="text-[11px] text-slate-500">
              Upload a PDF chapter, take a photo of your textbook, or paste study notes above.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[42vh] overflow-y-auto pr-1">
            {materials.map((mat) => {
              const TypeIcon =
                mat.file_type === 'image'
                  ? ImagePlus
                  : mat.file_type === 'pdf'
                  ? FileText
                  : BookOpen;
              return (
                <div
                  key={mat.id}
                  className="p-3 rounded-xl border border-slate-800 bg-slate-900/90 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="p-2 rounded-lg bg-slate-800 text-blue-300 shrink-0 mt-0.5">
                        <TypeIcon className="w-4 h-4" strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-xs sm:text-sm font-semibold text-white truncate">
                          {mat.title}
                        </h4>
                        <p className="text-[11px] text-slate-400 truncate">
                          {mat.file_name} · {formatFileSizeLabel(mat.file_size)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {onQuizTopic && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onQuizTopic(mat.title, mat.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold transition-colors"
                          title="Start Active Recall grounded in this file"
                        >
                          <Brain className="w-3.5 h-3.5" />
                          <span>Quiz</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={deletingId === mat.id}
                        onClick={() => void handleDelete(mat.id)}
                        aria-label={`Remove ${mat.title}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 transition-colors"
                      >
                        {deletingId === mat.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {mat.topics && mat.topics.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {mat.topics.slice(0, 5).map((tp, i) => (
                        <span
                          key={i}
                          className="text-[10px] px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700/60"
                        >
                          {tp}
                        </span>
                      ))}
                    </div>
                  )}

                  {(mat.preview || mat.extracted_text) && (
                    <p className="text-[11px] text-slate-400 line-clamp-2">
                      {mat.preview || mat.extracted_text}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
