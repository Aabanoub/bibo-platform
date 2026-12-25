'use client';

import React, { useState } from 'react';
import {
  Megaphone,
  Type,
  Square,
  Circle,
  Star,
  ArrowRight,
  Image as ImageIcon,
  Video as VideoIcon,
  MousePointerClick,
  Plus,
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  Save,
  Send,
  PauseCircle,
  Eye,
  Upload,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Palette,
  X,
} from 'lucide-react';
import PopupCanvasStage from '@/components/PopupCanvasStage';
import {
  BROADCAST_TEMPLATES,
  type BackdropStyle,
  type CanvasElement,
  type PopupBroadcast,
  type ShapeKind,
  type ShowFrequency,
} from '@/lib/broadcast-types';

interface BroadcastStudioProps {
  initialBroadcasts: PopupBroadcast[];
}

const THEME_PRESETS = [
  {
    name: 'Cyber Midnight',
    from: '#090d1a',
    to: '#1e1b4b',
    border: 'rgba(34,211,238,0.45)',
  },
  {
    name: 'Rose Sunset',
    from: '#3b0764',
    to: '#be185d',
    border: 'rgba(244,114,182,0.45)',
  },
  {
    name: 'Emerald Matrix',
    from: '#052e16',
    to: '#065f46',
    border: 'rgba(52,211,153,0.45)',
  },
  {
    name: 'Royal Crimson',
    from: '#1f102e',
    to: '#7f1d1d',
    border: 'rgba(251,146,60,0.45)',
  },
  {
    name: 'Clean Light',
    from: '#f8fafc',
    to: '#e2e8f0',
    border: 'rgba(148,163,184,0.55)',
  },
];

function createBlankDraft(templateKey: 'launch' | 'blank' = 'launch'): PopupBroadcast {
  const tpl = BROADCAST_TEMPLATES[templateKey] || BROADCAST_TEMPLATES.launch;
  return {
    id: '',
    title: tpl.title,
    is_active: false,
    show_frequency: 'once',
    canvas_width: tpl.canvas_width,
    canvas_height: tpl.canvas_height,
    background: { ...tpl.background },
    elements: tpl.elements.map((e) => ({ ...e })),
    backdrop_style: 'dark-blur',
    border_color: tpl.border_color,
    border_radius: tpl.border_radius,
    starts_at: null,
    expires_at: null,
  };
}

/**
 * Owner-only Word/Canva-style freeform Popup Broadcast Editor allowing full
 * drag-and-move layout customization of text, shapes, images, videos, themes,
 * and action buttons sent live to all Evolve users.
 */
export default function BroadcastStudio({ initialBroadcasts }: BroadcastStudioProps) {
  const [campaigns, setCampaigns] = useState<PopupBroadcast[]>(initialBroadcasts);
  const [draft, setDraft] = useState<PopupBroadcast>(() =>
    initialBroadcasts[0] ? { ...initialBroadcasts[0] } : createBlankDraft('launch')
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    () => (initialBroadcasts[0]?.elements?.[0]?.id ?? 'el-heading') || null
  );

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const selectedElement =
    draft.elements.find((el) => el.id === selectedId) || null;

  /** Updates top-level draft canvas settings cleanly. */
  const patchDraft = (partial: Partial<PopupBroadcast>) => {
    setDraft((prev) => ({ ...prev, ...partial }));
    setStatusBanner(null);
  };

  /** Updates a single positioned element on the canvas. */
  const updateElement = (id: string, patch: Partial<CanvasElement>) => {
    setDraft((prev) => ({
      ...prev,
      elements: prev.elements.map((el) => (el.id === id ? { ...el, ...patch } : el)),
    }));
  };

  /** Inserts a new element of the requested type onto the center of the canvas. */
  const insertElement = (kind: 'text' | ShapeKind | 'image' | 'video' | 'button') => {
    const nextZ =
      draft.elements.reduce((max, el) => Math.max(max, el.zIndex || 1), 1) + 1;
    const cx = Math.max(20, Math.round(draft.canvas_width / 2 - 120));
    const cy = Math.max(20, Math.round(draft.canvas_height / 2 - 45));
    const id = `el-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    let el: CanvasElement;
    if (kind === 'text') {
      el = {
        id,
        type: 'text',
        x: cx,
        y: cy,
        width: 260,
        height: 76,
        rotation: 0,
        zIndex: nextZ,
        opacity: 1,
        text: 'Double-edit text from panel →',
        fontSize: 22,
        fontWeight: 'bold',
        textAlign: 'center',
        textColor: '#ffffff',
        fillColor: 'transparent',
        borderWidth: 0,
        borderRadius: 8,
      };
    } else if (kind === 'image') {
      el = {
        id,
        type: 'image',
        x: cx,
        y: cy - 30,
        width: 240,
        height: 160,
        rotation: 0,
        zIndex: nextZ,
        opacity: 1,
        mediaUrl: '',
        objectFit: 'cover',
        borderRadius: 16,
        borderWidth: 0,
        shadow: true,
      };
    } else if (kind === 'video') {
      el = {
        id,
        type: 'video',
        x: cx - 20,
        y: cy - 40,
        width: 300,
        height: 180,
        rotation: 0,
        zIndex: nextZ,
        opacity: 1,
        mediaUrl: '',
        objectFit: 'cover',
        autoplay: false,
        muted: true,
        loop: true,
        borderRadius: 16,
        borderWidth: 0,
        shadow: true,
      };
    } else if (kind === 'button') {
      el = {
        id,
        type: 'button',
        x: cx + 20,
        y: draft.canvas_height - 86,
        width: 200,
        height: 48,
        rotation: 0,
        zIndex: nextZ,
        opacity: 1,
        text: 'Check It Out',
        fontSize: 15,
        fontWeight: 'bold',
        textAlign: 'center',
        textColor: '#ffffff',
        fillColor: '#2563eb',
        fillGradientTo: '#7c3aed',
        borderRadius: 14,
        href: '/',
        shadow: true,
      };
    } else {
      const isCircle = kind === 'circle';
      const isStar = kind === 'star';
      const isPill = kind === 'pill' || kind === 'badge';
      el = {
        id,
        type: 'shape',
        shapeKind: kind,
        x: cx + 30,
        y: cy,
        width: isCircle || isStar ? 100 : isPill ? 180 : 190,
        height: isCircle || isStar ? 100 : isPill ? 44 : 110,
        rotation: 0,
        zIndex: nextZ,
        opacity: 1,
        text: isStar ? '' : isPill ? 'NEW' : '',
        fontSize: 14,
        fontWeight: 'bold',
        textAlign: 'center',
        textColor: '#ffffff',
        fillColor: isStar ? '#facc15' : '#3b82f6',
        fillGradientTo: isStar ? '' : '#8b5cf6',
        borderWidth: 0,
        borderRadius: isPill ? 999 : isCircle ? 999 : kind === 'rectangle' ? 0 : 18,
        shadow: true,
      };
    }

    patchDraft({ elements: [...draft.elements, el] });
    setSelectedId(id);
  };

  /** Duplicates the currently selected element cleanly with a slight offset. */
  const duplicateSelected = () => {
    if (!selectedElement) return;
    const copy: CanvasElement = {
      ...selectedElement,
      id: `el-${Date.now()}`,
      x: selectedElement.x + 20,
      y: selectedElement.y + 20,
      zIndex: (selectedElement.zIndex || 1) + 1,
    };
    patchDraft({ elements: [...draft.elements, copy] });
    setSelectedId(copy.id);
  };

  /** Deletes the currently selected canvas element. */
  const deleteSelected = () => {
    if (!selectedElement) return;
    patchDraft({ elements: draft.elements.filter((el) => el.id !== selectedElement.id) });
    setSelectedId(null);
  };

  /** Moves the selected element forward or backward in z-order. */
  const shiftLayer = (delta: number) => {
    if (!selectedElement) return;
    updateElement(selectedElement.id, {
      zIndex: Math.max(1, (selectedElement.zIndex || 1) + delta),
    });
  };

  /** Uploads an image or video directly to Supabase Storage via an owner-signed URL. */
  async function handleMediaFileUpload(
    e: React.ChangeEvent<HTMLInputElement>,
    targetKind: 'image' | 'video' | 'background'
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    setStatusBanner(null);
    try {
      const prepRes = await fetch('/api/broadcasts/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: file.name }),
      });
      const prep = await prepRes.json();
      if (!prepRes.ok || !prep.signedUrl) {
        setStatusBanner({
          type: 'error',
          text: prep?.error || 'Could not start upload.',
        });
        return;
      }

      const uploadRes = await fetch(prep.signedUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
        },
        body: file,
      });

      if (!uploadRes.ok) {
        setStatusBanner({
          type: 'error',
          text: 'File upload failed. Check file size (max 50MB) and format.',
        });
        return;
      }

      if (targetKind === 'background') {
        patchDraft({
          background: {
            ...draft.background,
            type: 'image',
            imageUrl: prep.publicUrl,
          },
        });
      } else if (selectedElement && selectedElement.type === targetKind) {
        updateElement(selectedElement.id, { mediaUrl: prep.publicUrl });
      } else {
        const id = `el-${Date.now()}`;
        const nextEl: CanvasElement = {
          id,
          type: targetKind,
          x: Math.max(20, Math.round(draft.canvas_width / 2 - 140)),
          y: Math.max(20, Math.round(draft.canvas_height / 2 - 90)),
          width: targetKind === 'video' ? 300 : 240,
          height: targetKind === 'video' ? 180 : 160,
          rotation: 0,
          zIndex: draft.elements.length + 2,
          opacity: 1,
          mediaUrl: prep.publicUrl,
          objectFit: 'cover',
          autoplay: targetKind === 'video',
          muted: true,
          loop: true,
          borderRadius: 16,
          shadow: true,
        };
        patchDraft({ elements: [...draft.elements, nextEl] });
        setSelectedId(id);
      }

      setStatusBanner({
        type: 'success',
        text: `${targetKind === 'video' ? 'Video' : 'Image'} uploaded & inserted!`,
      });
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Upload error occurred.',
      });
    } finally {
      setUploading(false);
    }
  }

  /** Saves (or saves + publishes live) the current popup broadcast campaign. */
  async function handleSaveCampaign(publishState?: boolean) {
    setSaving(true);
    setStatusBanner(null);
    const nextPayload = {
      ...draft,
      is_active: publishState !== undefined ? publishState : draft.is_active,
    };

    try {
      const isExisting = Boolean(draft.id);
      const res = await fetch('/api/broadcasts', {
        method: isExisting ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextPayload),
      });
      const data = await res.json();
      if (!res.ok || !data.broadcast) {
        setStatusBanner({
          type: 'error',
          text: data?.error || 'Could not save broadcast.',
        });
        return;
      }

      const saved: PopupBroadcast = data.broadcast;
      setDraft(saved);
      setCampaigns((prev) => {
        const idx = prev.findIndex((c) => c.id === saved.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = saved;
          return copy;
        }
        return [saved, ...prev];
      });

      setStatusBanner({
        type: 'success',
        text: saved.is_active
          ? 'Broadcast is LIVE! All signed-in users will see this popup automatically.'
          : 'Saved as paused draft.',
      });
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Save failed.',
      });
    } finally {
      setSaving(false);
    }
  }

  /** Deletes a saved broadcast campaign. */
  async function handleDeleteCampaign(id: string) {
    if (!id) return;
    try {
      const res = await fetch(`/api/broadcasts?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) return;
      const remaining = campaigns.filter((c) => c.id !== id);
      setCampaigns(remaining);
      if (draft.id === id) {
        setDraft(remaining[0] ? { ...remaining[0] } : createBlankDraft('launch'));
      }
      setStatusBanner({ type: 'success', text: 'Broadcast removed.' });
    } catch {
      // ignore
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 pb-10">
      {/* Studio Top Bar */}
      <header className="flex flex-col gap-3 rounded-3xl border border-slate-800 bg-slate-900/90 p-4 shadow-xl sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-cyan-300">
              <Megaphone size={12} />
              <span>Owner Popup Studio</span>
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase ${
                draft.is_active
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {draft.is_active ? 'LIVE TO ALL USERS' : 'PAUSED DRAFT'}
            </span>
          </div>
          <h1 className="text-lg font-black text-white sm:text-2xl truncate">
            {draft.title || 'Untitled Popup'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="btn-secondary min-h-[42px] text-xs"
          >
            <Eye size={15} />
            <span>Preview</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveCampaign(false)}
            className="btn-secondary min-h-[42px] text-xs"
          >
            <Save size={15} />
            <span>{saving ? 'Saving...' : 'Save Draft'}</span>
          </button>
          {draft.is_active ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveCampaign(false)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 px-4 py-2 text-xs font-extrabold text-amber-200 hover:bg-amber-500/30"
            >
              <PauseCircle size={15} />
              <span>Pause Live Popup</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveCampaign(true)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 via-blue-600 to-purple-600 px-4 py-2 text-xs font-black text-white shadow-lg hover:brightness-110 active:scale-95"
            >
              <Send size={15} />
              <span>Send to All Users</span>
            </button>
          )}
        </div>
      </header>

      {/* Status Alert */}
      {statusBanner && (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-2xl border p-3.5 text-xs sm:text-sm ${
            statusBanner.type === 'error'
              ? 'border-red-500/40 bg-red-500/15 text-red-200'
              : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
          }`}
        >
          {statusBanner.type === 'error' ? (
            <AlertCircle size={17} className="shrink-0 text-red-400" />
          ) : (
            <CheckCircle2 size={17} className="shrink-0 text-emerald-400" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Campaigns Strip */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-2.5">
        <button
          type="button"
          onClick={() => {
            const fresh = createBlankDraft('launch');
            setDraft(fresh);
            setSelectedId(fresh.elements[0]?.id || null);
          }}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-blue-600/20 border border-blue-500/30 px-3 text-xs font-bold text-blue-300 hover:bg-blue-600/30"
        >
          <Plus size={14} />
          <span>New Template</span>
        </button>
        <button
          type="button"
          onClick={() => {
            const blank = createBlankDraft('blank');
            setDraft(blank);
            setSelectedId(blank.elements[0]?.id || null);
          }}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-slate-800 px-3 text-xs font-bold text-slate-300 hover:bg-slate-700"
        >
          <Sparkles size={14} />
          <span>Blank Canvas</span>
        </button>

        <div className="h-5 w-px bg-slate-800 mx-1 hidden sm:block" />

        {campaigns.map((camp) => (
          <div
            key={camp.id}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-bold transition ${
              draft.id === camp.id
                ? 'border-cyan-400 bg-cyan-500/15 text-white'
                : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:text-white'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setDraft({ ...camp });
                setSelectedId(camp.elements?.[0]?.id || null);
              }}
              className="flex items-center gap-1.5 py-0.5"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  camp.is_active ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'
                }`}
              />
              <span className="max-w-[140px] truncate">{camp.title}</span>
            </button>
            <button
              type="button"
              aria-label={`Delete ${camp.title}`}
              onClick={() => handleDeleteCampaign(camp.id)}
              className="ml-1 text-slate-500 hover:text-red-400"
            >
              <Trash2 size={12} />
            </button>
          </div>
        ))}
      </div>

      {/* Word-Style Insert Ribbon */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/90 p-2.5 shadow">
        <span className="px-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
          Insert:
        </span>
        {[
          { label: 'Text', icon: <Type size={14} />, onClick: () => insertElement('text') },
          { label: 'Box', icon: <Square size={14} />, onClick: () => insertElement('rounded') },
          { label: 'Circle', icon: <Circle size={14} />, onClick: () => insertElement('circle') },
          { label: 'Pill', icon: <Sparkles size={14} />, onClick: () => insertElement('pill') },
          { label: 'Star', icon: <Star size={14} />, onClick: () => insertElement('star') },
          { label: 'Arrow', icon: <ArrowRight size={14} />, onClick: () => insertElement('arrow-right') },
          { label: 'Button', icon: <MousePointerClick size={14} />, onClick: () => insertElement('button') },
          { label: 'Image', icon: <ImageIcon size={14} />, onClick: () => insertElement('image') },
          { label: 'Video', icon: <VideoIcon size={14} />, onClick: () => insertElement('video') },
        ].map((btn) => (
          <button
            key={btn.label}
            type="button"
            onClick={btn.onClick}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-950/70 px-2.5 py-1.5 text-xs font-bold text-slate-200 transition hover:border-cyan-400 hover:bg-slate-800 hover:text-white active:scale-95"
          >
            {btn.icon}
            <span>{btn.label}</span>
          </button>
        ))}

        {/* Quick Direct Media Upload Shortcuts */}
        <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-purple-500/40 bg-purple-500/15 px-3 py-1.5 text-xs font-bold text-purple-200 hover:bg-purple-500/25">
          <Upload size={14} />
          <span>{uploading ? 'Uploading...' : 'Upload Image/Video'}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              handleMediaFileUpload(
                e,
                f.type.startsWith('video/') ? 'video' : 'image'
              );
            }}
          />
        </label>
      </div>

      {/* Main Editor Grid: Interactive Drag Canvas + Inspector */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left/Center Canvas Workspace */}
        <section className="space-y-3 rounded-3xl border border-slate-800 bg-slate-950/80 p-4 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5 text-xs">
            <span className="font-semibold text-slate-400">
              Drag any item freely • Drag corners to resize • Canvas {draft.canvas_width}×{draft.canvas_height}
            </span>
            {selectedElement && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftLayer(1)}
                  title="Bring Forward"
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-800 px-2 text-slate-300 hover:text-white"
                >
                  <ArrowUp size={13} />
                  <span>Front</span>
                </button>
                <button
                  type="button"
                  onClick={() => shiftLayer(-1)}
                  title="Send Backward"
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-800 px-2 text-slate-300 hover:text-white"
                >
                  <ArrowDown size={13} />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={duplicateSelected}
                  title="Duplicate"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:text-white"
                >
                  <Copy size={13} />
                </button>
                <button
                  type="button"
                  onClick={deleteSelected}
                  title="Delete Element"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-500/15 text-red-300 hover:bg-red-500/25"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )}
          </div>

          <div className="flex min-h-[280px] items-center justify-center rounded-2xl bg-[#050811] p-3 sm:p-5">
            <PopupCanvasStage
              canvasWidth={draft.canvas_width}
              canvasHeight={draft.canvas_height}
              background={draft.background}
              elements={draft.elements}
              borderColor={draft.border_color}
              borderRadius={draft.border_radius}
              interactive={true}
              selectedId={selectedId}
              onSelectElement={setSelectedId}
              onChangeElement={updateElement}
            />
          </div>
        </section>

        {/* Right Inspector Panel */}
        <aside className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/90 p-4 lg:col-span-4">
          {selectedElement ? (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-cyan-300">
                  Editing: {selectedElement.type}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="text-xs font-bold text-slate-400 hover:text-white"
                >
                  Canvas Settings →
                </button>
              </div>

              {(selectedElement.type === 'text' ||
                selectedElement.type === 'shape' ||
                selectedElement.type === 'button') && (
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-300">Text</label>
                  <textarea
                    rows={2}
                    value={selectedElement.text || ''}
                    onChange={(e) =>
                      updateElement(selectedElement.id, { text: e.target.value })
                    }
                    className="input"
                  />
                </div>
              )}

              {(selectedElement.type === 'image' || selectedElement.type === 'video') && (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-300">
                    {selectedElement.type === 'video'
                      ? 'Video URL (YouTube or MP4/WebM)'
                      : 'Image URL'}
                  </label>
                  <input
                    type="url"
                    value={selectedElement.mediaUrl || ''}
                    onChange={(e) =>
                      updateElement(selectedElement.id, { mediaUrl: e.target.value })
                    }
                    placeholder={
                      selectedElement.type === 'video'
                        ? 'https://youtube.com/watch?v=... or uploaded MP4'
                        : 'https://... or upload below'
                    }
                    className="input"
                  />
                  <label className="flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/70 text-xs font-bold text-cyan-300 hover:bg-slate-800">
                    <Upload size={14} />
                    <span>
                      {uploading
                        ? 'Uploading...'
                        : `Upload ${selectedElement.type === 'video' ? 'MP4/WebM' : 'Image'} File`}
                    </span>
                    <input
                      type="file"
                      accept={
                        selectedElement.type === 'video'
                          ? 'video/mp4,video/webm'
                          : 'image/png,image/jpeg,image/webp,image/gif'
                      }
                      className="hidden"
                      onChange={(e) =>
                        handleMediaFileUpload(
                          e,
                          selectedElement.type === 'video' ? 'video' : 'image'
                        )
                      }
                    />
                  </label>
                </div>
              )}

              {selectedElement.type === 'button' && (
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-300">
                    Action Link / Route
                  </label>
                  <input
                    type="text"
                    value={selectedElement.href || ''}
                    onChange={(e) =>
                      updateElement(selectedElement.id, { href: e.target.value })
                    }
                    placeholder="/tasks or https://..."
                    className="input"
                  />
                </div>
              )}

              {/* Typography & Style Controls */}
              {(selectedElement.type === 'text' ||
                selectedElement.type === 'shape' ||
                selectedElement.type === 'button') && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-400">
                      Font Size ({selectedElement.fontSize || 18}px)
                    </label>
                    <input
                      type="range"
                      min={10}
                      max={64}
                      value={selectedElement.fontSize || 18}
                      onChange={(e) =>
                        updateElement(selectedElement.id, {
                          fontSize: Number(e.target.value),
                        })
                      }
                      className="w-full accent-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-400">
                      Weight &amp; Align
                    </label>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateElement(selectedElement.id, {
                            fontWeight:
                              selectedElement.fontWeight === 'black' ? 'normal' : 'black',
                          })
                        }
                        className={`flex-1 rounded-lg py-1 text-xs font-black ${
                          selectedElement.fontWeight === 'black' ||
                          selectedElement.fontWeight === 'bold'
                            ? 'bg-cyan-500/20 text-cyan-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateElement(selectedElement.id, {
                            fontStyle:
                              selectedElement.fontStyle === 'italic' ? 'normal' : 'italic',
                          })
                        }
                        className={`flex-1 rounded-lg py-1 text-xs italic font-bold ${
                          selectedElement.fontStyle === 'italic'
                            ? 'bg-cyan-500/20 text-cyan-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        I
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateElement(selectedElement.id, {
                            textAlign:
                              selectedElement.textAlign === 'left'
                                ? 'center'
                                : selectedElement.textAlign === 'center'
                                ? 'right'
                                : 'left',
                          })
                        }
                        className="flex-1 rounded-lg bg-slate-800 py-1 text-[11px] font-bold text-slate-200 uppercase"
                      >
                        {selectedElement.textAlign || 'center'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Colors */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-400">
                    Text Color
                  </label>
                  <input
                    type="color"
                    value={selectedElement.textColor || '#ffffff'}
                    onChange={(e) =>
                      updateElement(selectedElement.id, { textColor: e.target.value })
                    }
                    className="h-9 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-400">
                    Fill Color
                  </label>
                  <input
                    type="color"
                    value={
                      selectedElement.fillColor &&
                      selectedElement.fillColor !== 'transparent'
                        ? selectedElement.fillColor
                        : '#3b82f6'
                    }
                    onChange={(e) =>
                      updateElement(selectedElement.id, { fillColor: e.target.value })
                    }
                    className="h-9 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-400">
                    Gradient 2
                  </label>
                  <input
                    type="color"
                    value={selectedElement.fillGradientTo || '#7c3aed'}
                    onChange={(e) =>
                      updateElement(selectedElement.id, {
                        fillGradientTo: e.target.value,
                      })
                    }
                    className="h-9 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950"
                  />
                </div>
              </div>

              {selectedElement.type === 'text' && (
                <button
                  type="button"
                  onClick={() =>
                    updateElement(selectedElement.id, {
                      fillColor:
                        selectedElement.fillColor === 'transparent'
                          ? '#1e293b'
                          : 'transparent',
                      fillGradientTo: '',
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 py-1.5 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  {selectedElement.fillColor === 'transparent'
                    ? 'Add Text Box Background'
                    : 'Make Background Transparent'}
                </button>
              )}

              {/* Rotation, Opacity & Radius */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-400">
                    Rotate ({selectedElement.rotation || 0}°)
                  </label>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={selectedElement.rotation || 0}
                    onChange={(e) =>
                      updateElement(selectedElement.id, {
                        rotation: Number(e.target.value),
                      })
                    }
                    className="w-full accent-purple-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-400">
                    Opacity ({Math.round((selectedElement.opacity ?? 1) * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round((selectedElement.opacity ?? 1) * 100)}
                    onChange={(e) =>
                      updateElement(selectedElement.id, {
                        opacity: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-cyan-400"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="flex items-center gap-2 border-b border-slate-800 pb-2 text-xs font-extrabold uppercase tracking-wider text-purple-300">
                <Palette size={15} />
                <span>Canvas &amp; Delivery Settings</span>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">
                  Campaign Title
                </label>
                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => patchDraft({ title: e.target.value })}
                  className="input"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">
                  How Often Users See It
                </label>
                <select
                  value={draft.show_frequency}
                  onChange={(e) =>
                    patchDraft({ show_frequency: e.target.value as ShowFrequency })
                  }
                  className="input"
                >
                  <option value="once">Once per user (until dismissed)</option>
                  <option value="daily">Once every 24 hours</option>
                  <option value="always">Every visit until paused</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">
                  Canvas Aspect Size
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { label: 'Wide', w: 680, h: 420 },
                    { label: 'Square', w: 540, h: 540 },
                    { label: 'Story', w: 390, h: 580 },
                  ].map((sz) => (
                    <button
                      key={sz.label}
                      type="button"
                      onClick={() =>
                        patchDraft({ canvas_width: sz.w, canvas_height: sz.h })
                      }
                      className={`rounded-xl border py-1.5 text-xs font-bold ${
                        draft.canvas_width === sz.w && draft.canvas_height === sz.h
                          ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                          : 'border-slate-800 bg-slate-950/70 text-slate-400'
                      }`}
                    >
                      {sz.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-bold text-slate-300">
                  Theme Presets
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {THEME_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() =>
                        patchDraft({
                          background: {
                            ...draft.background,
                            type: 'gradient',
                            gradientFrom: preset.from,
                            gradientTo: preset.to,
                          },
                          border_color: preset.border,
                        })
                      }
                      className="rounded-xl border border-slate-700 bg-slate-950/80 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-cyan-400"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-400">
                    Gradient Start
                  </label>
                  <input
                    type="color"
                    value={draft.background.gradientFrom || '#0f172a'}
                    onChange={(e) =>
                      patchDraft({
                        background: {
                          ...draft.background,
                          type: 'gradient',
                          gradientFrom: e.target.value,
                        },
                      })
                    }
                    className="h-9 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-400">
                    Gradient End
                  </label>
                  <input
                    type="color"
                    value={draft.background.gradientTo || '#312e81'}
                    onChange={(e) =>
                      patchDraft({
                        background: {
                          ...draft.background,
                          type: 'gradient',
                          gradientTo: e.target.value,
                        },
                      })
                    }
                    className="h-9 w-full cursor-pointer rounded-lg border border-slate-700 bg-slate-950"
                  />
                </div>
              </div>

              <label className="flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/70 text-xs font-bold text-cyan-300 hover:bg-slate-800">
                <Upload size={14} />
                <span>{uploading ? 'Uploading...' : 'Upload Background Image'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => handleMediaFileUpload(e, 'background')}
                />
              </label>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-300">
                  Backdrop Style
                </label>
                <select
                  value={draft.backdrop_style}
                  onChange={(e) =>
                    patchDraft({ backdrop_style: e.target.value as BackdropStyle })
                  }
                  className="input"
                >
                  <option value="dark-blur">Dark Glass Blur</option>
                  <option value="neon-glow">Deep Neon Blur</option>
                  <option value="soft-tint">Soft Dim Tint</option>
                </select>
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Live Preview Modal */}
      {previewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/80 p-3 sm:p-4 overflow-y-auto overscroll-contain backdrop-blur-md"
        >
          <div
            className="relative w-full max-h-[90dvh] overflow-y-auto overscroll-contain my-auto pt-3 pr-2"
            style={{ maxWidth: `${Math.min(820, draft.canvas_width)}px` }}
          >
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              aria-label="Close preview"
              className="absolute -right-1 -top-1 z-30 flex h-9 w-9 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-white shadow-xl sm:-right-3 sm:-top-3"
            >
              <X size={18} />
            </button>
            <PopupCanvasStage
              canvasWidth={draft.canvas_width}
              canvasHeight={draft.canvas_height}
              background={draft.background}
              elements={draft.elements}
              borderColor={draft.border_color}
              borderRadius={draft.border_radius}
              interactive={false}
              onActionClick={() => setPreviewOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
