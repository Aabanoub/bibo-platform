'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
import { createClient } from '@/lib/supabase';
import { useNavigation } from '@/context/NavigationContext';
import { useDebounce } from '@/hooks/useDebounce';
import { getSwrCache, setSwrCache } from '@/lib/swr-cache';
import type { Note } from '@/types';
import {
  Plus,
  Search,
  Pin,
  PinOff,
  Trash2,
  Tag,
  X,
  FileText,
  Loader2,
  AlertCircle,
  StickyNote,
  Camera,
  ChevronLeft,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
const DocumentScannerModal = dynamic(() => import('@/components/DocumentScannerModal'), {
  ssr: false,
});
import VoiceRecorderButton from '@/components/VoiceRecorderButton';

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * NotesPage
 *
 * Full-featured notes workspace with an interactive sidebar list and markdown-style
 * editor. Supports instant SWR caching, debounced auto-save, Supabase Realtime sync,
 * AI voice-to-note transcription (with task extraction), AI document scanning, pinning,
 * tag filtering, and client-side pagination.
 */
export interface NotesClientProps {
  initialNotes?: Note[] | null;
  initialUserId?: string | null;
}

export default function NotesClient({
  initialNotes = null,
  initialUserId = null,
}: NotesClientProps = {}) {
  const supabase = createClient();
  const { authReady, currentUser } = useNavigation();
  const activeUserId = currentUser?.id || initialUserId;

  // -------------------------------------------------------------------------
  // Component State
  // -------------------------------------------------------------------------
  const [notes, setNotes] = useState<Note[]>(initialNotes ?? []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [newTag, setNewTag] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTag, setFilterTag] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(40);
  const [loading, setLoading] = useState(!initialNotes);
  const [saving, setSaving] = useState(false);
  const [isCreatingNote, setIsCreatingNote] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [voiceProcessing, setVoiceProcessing] = useState(false);
  const [voiceTasksBanner, setVoiceTasksBanner] = useState<{
    tasks: { title: string; priority: string; estimated_duration: number }[];
    added: boolean;
  } | null>(null);

  // -------------------------------------------------------------------------
  // AI Voice Brain Dump & Document Scanner Handlers
  // -------------------------------------------------------------------------

  /**
   * Fires a non-blocking background request to compute/update the pgvector
   * semantic embedding for a note so AI search stays up to date.
   *
   * @param noteId - ID of the newly created or updated note.
   */
  const triggerNoteEmbed = useCallback((noteId: string) => {
    fetch('/api/ai/embed-note', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ noteId }),
    }).catch(() => {});
  }, []);

  /**
   * Sends a voice recording transcript to `/api/ai/voice-note` to structure it
   * into a title, markdown content, tags, and optional action items, then saves
   * the resulting note to Supabase and surfaces any extracted tasks.
   *
   * @param transcript - Raw speech-to-text transcript from the voice recorder.
   */
  const handleVoiceBrainDump = async (transcript: string) => {
    if (!transcript.trim()) return;
    setVoiceProcessing(true);
    setError(null);
    setVoiceTasksBanner(null);
    try {
      const uid = activeUserId || (await supabase.auth.getUser()).data.user?.id;
      if (!uid) throw new Error('Please sign in to save voice notes.');

      const res = await fetch('/api/ai/voice-note', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript }),
      });
      const structured = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(structured.error || 'Voice note structuring failed.');

      const { data: newRow, error: insertErr } = await supabase
        .from('notes')
        .insert({
          user_id: uid,
          title: structured.title || 'Voice Note',
          content: structured.markdown_content || transcript,
          tags: structured.tags || ['voice'],
          is_pinned: false,
        })
        .select()
        .single();

      if (insertErr) throw insertErr;
      if (newRow) {
        setNotes((prev) => [newRow as Note, ...prev]);
        selectNote(newRow as Note);
        triggerNoteEmbed(newRow.id);
      }
      if (Array.isArray(structured.extracted_tasks) && structured.extracted_tasks.length > 0) {
        setVoiceTasksBanner({ tasks: structured.extracted_tasks, added: false });
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to process voice note');
    } finally {
      setVoiceProcessing(false);
    }
  };

  /**
   * Batch-inserts tasks extracted from the most recent voice brain dump into
   * the `tasks` table and marks the banner as added.
   */
  const handleSaveExtractedTasks = async () => {
    if (!voiceTasksBanner || voiceTasksBanner.added) return;
    try {
      const uid = activeUserId || (await supabase.auth.getUser()).data.user?.id;
      if (!uid) return;
      const rows = voiceTasksBanner.tasks.map((t) => ({
        user_id: uid,
        title: t.title,
        priority: t.priority,
        difficulty: 'medium',
        estimated_duration: t.estimated_duration,
        status: 'todo',
      }));
      await supabase.from('tasks').insert(rows);
      setVoiceTasksBanner({ ...voiceTasksBanner, added: true });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to add extracted tasks');
    }
  };

  /**
   * Saves a note produced by the AI Document Scanner modal, ensuring the user's
   * profile row exists first, then selects the new note and triggers embedding.
   *
   * @param data - Structured title, markdown/text content, and tags from the scan.
   */
  const handleSaveScannedNote = async (data: {
    title: string;
    content: string;
    tags: string[];
  }) => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error('Not authenticated');

    await supabase.from('profiles').upsert(
      {
        id: user.id,
        full_name: user.user_metadata?.full_name || user.email?.split('@')[0] || 'User',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );

    const { data: newRow, error: insertErr } = await supabase
      .from('notes')
      .insert({
        user_id: user.id,
        title: data.title || 'Scanned Note',
        content: data.content || '',
        tags: data.tags || [],
        is_pinned: false,
      })
      .select()
      .single();

    if (insertErr) throw insertErr;
    if (newRow) {
      setNotes((prev) => [newRow as Note, ...prev]);
      selectNote(newRow as Note);
      triggerNoteEmbed(newRow.id);
    }
  };

  // -------------------------------------------------------------------------
  // Auto-Save Refs & Data Fetching (SWR Cache + Supabase)
  // -------------------------------------------------------------------------
  const debouncedTitle = useDebounce(title, 1000);
  const debouncedContent = useDebounce(content, 1000);
  const isAutoSaving = useRef(false);
  const lastSaved = useRef<{ title: string; content: string }>({ title: '', content: '' });

  /**
   * Loads up to 500 notes for the current user using stale-while-revalidate
   * caching for instant UI display, followed by a fresh Supabase fetch and a
   * one-time-per-session embedding backfill.
   */
  const fetchNotes = useCallback(async () => {
    try {
      setError(null);
      const cached = getSwrCache<Note[]>('notes_list_v1');
      if (cached) {
        setNotes(cached);
        setLoading(false);
      }

      const { data, error: err } = await supabase
        .from('notes')
        .select('id, user_id, title, content, tags, is_pinned, created_at, updated_at')
        .order('is_pinned', { ascending: false })
        .order('updated_at', { ascending: false })
        .limit(500);

      if (err) throw err;
      const nextNotes = (data as Note[]) ?? [];
      setNotes(nextNotes);
      setSwrCache('notes_list_v1', nextNotes);
      // Quietly backfill pgvector embeddings once per browser session (if notes exist)
      if ((data ?? []).length > 0 && typeof window !== 'undefined') {
        const flagKey = 'evolve_notes_backfilled_v1';
        if (!sessionStorage.getItem(flagKey)) {
          sessionStorage.setItem(flagKey, '1');
          fetch('/api/ai/embed-note', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ backfill: true }),
          }).catch((err) => console.warn('[NotesClient] Embedding backfill skipped:', err));
        }
      }
    } catch (e: any) {
      const msg = e?.message || e?.error_description || (e instanceof Error ? e.message : 'Failed to load notes');
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  const createNoteRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    fetchNotes().then(() => {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        if (params.get('new') === 'true') {
          window.history.replaceState({}, '', '/notes');
          createNoteRef.current?.();
        }
      }
    });
  }, [fetchNotes]);

  // ---------------------------------------------------------------------------
  // Supabase Realtime Subscription for Notes
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const uid = currentUser?.id || initialUserId;
    if (!uid) {
      if (!authReady) return;
      return;
    }

    const channel = supabase
      .channel(`notes-live-${uid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notes', filter: `user_id=eq.${uid}` },
        (payload: any) => {
          if (payload.eventType === 'INSERT') {
            const newNote = payload.new as Note;
            setNotes((prev) => (prev.some((n) => n.id === newNote.id) ? prev : [newNote, ...prev]));
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as Note;
            setNotes((prev) => prev.map((n) => (n.id === updated.id ? { ...n, ...updated } : n)));
          } else if (payload.eventType === 'DELETE') {
            const deletedId = payload.old.id;
            setNotes((prev) => prev.filter((n) => n.id !== deletedId));
            if (selectedIdRef.current === deletedId) {
              setSelectedId(null);
              setTitle('');
              setContent('');
              setTags([]);
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, authReady, currentUser?.id, initialUserId]);

  // ---------------------------------------------------------------------------
  // Tab Visibility Sync
  // ---------------------------------------------------------------------------
  useEffect(() => {
    /**
     * Refreshes the notes list whenever the user switches back to this browser tab.
     */
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        fetchNotes();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [fetchNotes]);

  // -------------------------------------------------------------------------
  // Debounced Auto-Save
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!selectedId) return;
    if (
      debouncedTitle === lastSaved.current.title &&
      debouncedContent === lastSaved.current.content
    )
      return;
    if (isAutoSaving.current) return;

    /**
     * Persists debounced title and content changes for the currently selected
     * note to Supabase and refreshes its semantic embedding.
     */
    const save = async () => {
      isAutoSaving.current = true;
      setSaving(true);
      try {
        const { error: err } = await supabase
          .from('notes')
          .update({ title: debouncedTitle, content: debouncedContent, updated_at: new Date().toISOString() })
          .eq('id', selectedId);
        if (err) throw err;
        lastSaved.current = { title: debouncedTitle, content: debouncedContent };
        setNotes((prev) =>
          prev.map((n) =>
            n.id === selectedId
              ? { ...n, title: debouncedTitle, content: debouncedContent, updated_at: new Date().toISOString() }
              : n,
          ),
        );
        triggerNoteEmbed(selectedId);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : 'Auto-save failed');
      } finally {
        setSaving(false);
        isAutoSaving.current = false;
      }
    };
    save();
  }, [debouncedTitle, debouncedContent, selectedId, supabase, triggerNoteEmbed]);

  // -------------------------------------------------------------------------
  // Note CRUD & Tag Actions
  // -------------------------------------------------------------------------

  /**
   * Opens a note in the editor pane and records its current title/content so
   * auto-save only fires on subsequent edits.
   *
   * @param note - The note record selected from the sidebar.
   */
  const selectNote = (note: Note) => {
    setSelectedId(note.id);
    setTitle(note.title);
    setContent(note.content ?? '');
    setTags(note.tags ?? []);
    lastSaved.current = { title: note.title, content: note.content ?? '' };
    setDeleteConfirm(null);
  };

  /**
   * Creates a new blank "Untitled Note" in Supabase (upserting the user's
   * profile row first if needed) and immediately opens it in the editor.
   */
  const createNote = async () => {
    if (isCreatingNote) return;
    setIsCreatingNote(true);
    try {
      setError(null);
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        setError('Please sign in to create notes.');
        return;
      }

      // Ensure profile row exists to satisfy foreign key constraints
      try {
        await supabase.from('profiles').upsert(
          {
            id: user.id,
            full_name: user.user_metadata?.full_name || user.email?.split('@')[0] || 'User',
          },
          { onConflict: 'id' }
        );
      } catch {}

      const { data, error: err } = await supabase
        .from('notes')
        .insert({
          user_id: user.id,
          title: 'Untitled Note',
          content: '',
          tags: [],
          is_pinned: false,
        })
        .select()
        .single();

      if (err) throw err;
      const note = data as Note;
      setNotes((prev) => [note, ...prev]);
      selectNote(note);
    } catch (e: any) {
      console.error('createNote error:', e);
      const msg = e?.message || e?.error_description || (e instanceof Error ? e.message : 'Failed to create note');
      setError(msg);
    } finally {
      setIsCreatingNote(false);
    }
  };
  createNoteRef.current = createNote;

  /**
   * Optimistically removes a note from local state (clearing the editor if it
   * was open) and deletes it from Supabase, rolling back on failure.
   *
   * @param id - ID of the note to delete.
   */
  const deleteNote = async (id: string) => {
    const prevNotes = notes;
    const prevSelectedId = selectedId;
    const prevTitle = title;
    const prevContent = content;
    const prevTags = tags;
    try {
      setError(null);
      setNotes((prev) => prev.filter((n) => n.id !== id));
      if (selectedId === id) {
        setSelectedId(null);
        setTitle('');
        setContent('');
        setTags([]);
      }
      setDeleteConfirm(null);
      const { error: err } = await supabase.from('notes').delete().eq('id', id);
      if (err) throw err;
    } catch (e: unknown) {
      setNotes(prevNotes);
      setSelectedId(prevSelectedId);
      setTitle(prevTitle);
      setContent(prevContent);
      setTags(prevTags);
      setError(e instanceof Error ? e.message : 'Failed to delete note');
    }
  };

  /**
   * Optimistically toggles a note's `is_pinned` flag, re-sorts the list so
   * pinned notes stay on top, and persists the change to Supabase with rollback.
   *
   * @param note - Note whose pinned status should be toggled.
   */
  const togglePin = async (note: Note) => {
    const prevNotes = notes;
    try {
      setError(null);
      setNotes((prev) =>
        prev
          .map((n) => (n.id === note.id ? { ...n, is_pinned: !n.is_pinned } : n))
          .sort((a, b) => {
            if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
            return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
          }),
      );
      const { error: err } = await supabase
        .from('notes')
        .update({ is_pinned: !note.is_pinned })
        .eq('id', note.id);
      if (err) throw err;
    } catch (e: unknown) {
      setNotes(prevNotes);
      setError(e instanceof Error ? e.message : 'Failed to update pin');
    }
  };

  // -------------------------------------------------------------------------
  // Tag Management
  // -------------------------------------------------------------------------

  /**
   * Appends the normalized `newTag` input value to the selected note's tags
   * array and persists it to Supabase.
   */
  const addTag = async () => {
    if (!newTag.trim() || !selectedId) return;
    const updated = Array.from(new Set([...tags, newTag.trim().toLowerCase()]));
    setTags(updated);
    setNewTag('');
    try {
      const { error: err } = await supabase.from('notes').update({ tags: updated }).eq('id', selectedId);
      if (err) throw err;
      setNotes((prev) => prev.map((n) => (n.id === selectedId ? { ...n, tags: updated } : n)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to update tags');
    }
  };

  /**
   * Removes a specific tag from the currently selected note and saves the
   * updated tags array to Supabase.
   *
   * @param tag - Tag string to remove.
   */
  const removeTag = async (tag: string) => {
    if (!selectedId) return;
    const updated = tags.filter((t) => t !== tag);
    setTags(updated);
    try {
      const { error: err } = await supabase.from('notes').update({ tags: updated }).eq('id', selectedId);
      if (err) throw err;
      setNotes((prev) => prev.map((n) => (n.id === selectedId ? { ...n, tags: updated } : n)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to remove tag');
    }
  };

  // ---- filtering ----------------------------------------------------------
  const debouncedSearchQuery = useDebounce(searchQuery, 200);
  const allTags = useMemo(
    () => Array.from(new Set(notes.flatMap((n) => n.tags ?? []))),
    [notes]
  );

  const filtered = useMemo(() => {
    const q = debouncedSearchQuery.trim().toLowerCase();
    return notes.filter((n) => {
      const matchesSearch =
        !q || n.title.toLowerCase().includes(q) || (n.content ?? '').toLowerCase().includes(q);
      const matchesTag = !filterTag || (n.tags ?? []).includes(filterTag);
      return matchesSearch && matchesTag;
    });
  }, [notes, debouncedSearchQuery, filterTag]);

  useEffect(() => {
    setVisibleCount(40);
  }, [debouncedSearchQuery, filterTag]);

  const selectedNote = notes.find((n) => n.id === selectedId);

  // ---- render -------------------------------------------------------------
  return (
    <div className="h-[calc(100dvh-11rem)] lg:h-[calc(100dvh-3.5rem)] flex flex-col md:flex-row rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden shadow-xl text-slate-100">
      {/* Notes List / Sidebar */}
      <aside
        className={`${
          selectedId !== null ? 'hidden md:flex' : 'flex'
        } w-full md:w-80 flex-shrink-0 border-r border-slate-800 flex-col bg-slate-900 h-full`}
      >
        {/* Header */}
        <div className="p-3 sm:p-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center justify-between mb-3">
            <h1 className="text-lg sm:text-xl font-bold flex items-center gap-2">
              <StickyNote className="w-5 h-5 text-indigo-400" />
              Notes
            </h1>
            <div className="flex items-center gap-1.5">
              <VoiceRecorderButton
                onTranscribed={handleVoiceBrainDump}
                disabled={voiceProcessing}
              />
              <button
                onClick={() => setScannerOpen(true)}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-blue-400 border border-blue-500/20 transition-colors active:scale-95"
                title="Scan Document or Photo (AI)"
              >
                <Camera className="w-4 h-4" />
              </button>
              <button
                onClick={createNote}
                disabled={isCreatingNote}
                className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:pointer-events-none text-white transition-colors active:scale-95 flex items-center gap-1"
                title="New Note"
              >
                {isCreatingNote ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span className="text-xs font-medium md:hidden pr-1">{isCreatingNote ? 'Creating...' : 'New'}</span>
              </button>
            </div>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="text"
              placeholder="Search notes…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder-slate-500"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Tag filter */}
          {voiceProcessing && (
            <div className="mt-2.5 p-2 rounded-lg bg-indigo-950/60 border border-indigo-500/30 text-indigo-200 text-xs flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 animate-pulse text-indigo-400 shrink-0" />
              <span>Structuring voice transcript with AI...</span>
            </div>
          )}
          {voiceTasksBanner && (
            <div className="mt-2.5 p-2.5 rounded-xl bg-emerald-950/50 border border-emerald-500/30 text-emerald-200 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">
                  Found {voiceTasksBanner.tasks.length} task(s) in your voice note
                </span>
                <button
                  type="button"
                  onClick={() => setVoiceTasksBanner(null)}
                  className="text-slate-400 hover:text-white"
                  aria-label="Dismiss voice tasks banner"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {voiceTasksBanner.added ? (
                <p className="text-[11px] text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Added to Tasks!
                </p>
              ) : (
                <button
                  type="button"
                  onClick={handleSaveExtractedTasks}
                  className="w-full py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition"
                >
                  + Add {voiceTasksBanner.tasks.length} Extracted Tasks
                </button>
              )}
            </div>
          )}
          {allTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2.5 max-h-16 overflow-y-auto">
              {filterTag && (
                <button
                  onClick={() => setFilterTag(null)}
                  className="text-xs px-2 py-0.5 rounded-full bg-indigo-600 text-white flex items-center gap-1"
                >
                  {filterTag} <X className="w-3 h-3" />
                </button>
              )}
              {allTags
                .filter((t) => t !== filterTag)
                .map((tag) => (
                  <button
                    key={tag}
                    onClick={() => setFilterTag(tag)}
                    className="text-xs px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                  >
                    {tag}
                  </button>
                ))}
            </div>
          )}
        </div>

        {/* Note list items */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
          {loading ? (
            <div className="divide-y divide-slate-800/60 animate-pulse" aria-busy="true" aria-label="Loading notes">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="p-3.5 space-y-2">
                  <div className="h-4 w-3/4 rounded bg-slate-800" />
                  <div className="h-3 w-full rounded bg-slate-800/60" />
                  <div className="flex gap-2 pt-0.5">
                    <div className="h-3 w-12 rounded bg-slate-800/50" />
                    <div className="h-3 w-16 rounded bg-slate-800/50" />
                  </div>
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-12 px-4">
              <FileText className="w-10 h-10 text-slate-700 mx-auto mb-2" />
              <p className="text-sm text-slate-400 font-medium">
                {searchQuery || filterTag ? 'No matching notes' : 'No notes yet'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {searchQuery || filterTag ? 'Try another search or filter' : 'Tap New Note to write your first note'}
              </p>
              {!searchQuery && !filterTag && (
                <button
                  onClick={createNote}
                  disabled={isCreatingNote}
                  className="mt-4 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:pointer-events-none text-xs font-medium text-white transition inline-flex items-center gap-1.5"
                >
                  {isCreatingNote ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{isCreatingNote ? 'Creating Note...' : 'Create Note'}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {filtered.slice(0, visibleCount).map((note) => (
              <div
                key={note.id}
                onClick={() => selectNote(note)}
                className={`p-3 cursor-pointer transition-colors group relative ${
                  note.id === selectedId
                    ? 'bg-indigo-950/40 border-l-2 border-indigo-500'
                    : 'hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {note.is_pinned && <Pin className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />}
                      <p className="text-sm font-semibold truncate text-slate-200">
                        {note.title || 'Untitled Note'}
                      </p>
                    </div>
                    <p className="text-xs text-slate-400 truncate mt-1">
                      {note.content?.slice(0, 90) || 'Empty note'}
                    </p>
                    {(note.tags ?? []).length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {note.tags.map((t) => (
                          <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/50">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Actions (visible on mobile/tablet touch, hover on desktop) */}
                  <div className="flex items-center gap-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity flex-shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePin(note);
                      }}
                      className="min-w-[32px] min-h-[32px] lg:min-w-[26px] lg:min-h-[26px] flex items-center justify-center rounded-md hover:bg-slate-700 text-slate-400 hover:text-white transition"
                      title={note.is_pinned ? 'Unpin' : 'Pin'}
                    >
                      {note.is_pinned ? (
                        <PinOff className="w-3.5 h-3.5 text-amber-400" />
                      ) : (
                        <Pin className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (deleteConfirm === note.id) {
                          deleteNote(note.id);
                        } else {
                          setDeleteConfirm(note.id);
                        }
                      }}
                      className={`min-w-[32px] min-h-[32px] lg:min-w-[26px] lg:min-h-[26px] flex items-center justify-center rounded-md hover:bg-slate-700 transition ${
                        deleteConfirm === note.id ? 'text-red-400 bg-red-500/10' : 'text-slate-400 hover:text-red-400'
                      }`}
                      title={deleteConfirm === note.id ? 'Click again to confirm' : 'Delete'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {deleteConfirm === note.id && (
                  <p className="text-[10px] text-red-400 mt-1.5 bg-red-500/10 rounded px-2 py-1">
                    Tap trash icon again to permanently delete
                  </p>
                )}
              </div>
            ))}
              {filtered.length > visibleCount && (
                <div className="p-3 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + 40)}
                    className="px-3.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-300 transition"
                  >
                    Show more notes ({filtered.length - visibleCount} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      {/* Editor Main Pane */}
      <div
        className={`${
          selectedId === null ? 'hidden md:flex' : 'flex'
        } flex-1 flex-col min-w-0 bg-slate-950/40 h-full overflow-hidden`}
      >
        {error && (
          <div className="mx-3 mt-3 p-3 rounded-lg bg-red-900/30 border border-red-800 text-red-300 text-xs sm:text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span className="flex-1">{error}</span>
            <button onClick={() => setError(null)} className="ml-auto p-1">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {selectedNote ? (
          <div className="flex-1 flex flex-col h-full overflow-hidden">
            {/* Top Toolbar */}
            <div className="flex items-center justify-between border-b border-slate-800/80 px-3 sm:px-6 py-2.5 bg-slate-900/40 shrink-0">
              {/* Back button (Mobile only) */}
              <button
                onClick={() => setSelectedId(null)}
                className="md:hidden flex items-center gap-1.5 text-xs font-semibold text-indigo-400 hover:text-indigo-300 py-1 px-2.5 -ml-1 rounded-lg bg-slate-800/70 border border-slate-700 transition active:scale-95"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>All Notes</span>
              </button>

              <div className="flex items-center gap-2 ml-auto">
                {saving && (
                  <span className="text-xs text-slate-400 flex items-center gap-1 mr-2">
                    <Loader2 className="w-3 h-3 animate-spin text-indigo-400" />
                    <span className="hidden sm:inline">Saving…</span>
                  </span>
                )}
                <button
                  onClick={() => togglePin(selectedNote)}
                  className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition"
                  title={selectedNote.is_pinned ? 'Unpin' : 'Pin'}
                >
                  {selectedNote.is_pinned ? (
                    <PinOff className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Pin className="w-4 h-4" />
                  )}
                </button>
                <button
                  onClick={() => {
                    if (deleteConfirm === selectedNote.id) {
                      deleteNote(selectedNote.id);
                    } else {
                      setDeleteConfirm(selectedNote.id);
                    }
                  }}
                  className={`p-1.5 rounded-lg hover:bg-slate-800 transition ${
                    deleteConfirm === selectedNote.id ? 'text-red-400 bg-red-500/10' : 'text-slate-400 hover:text-red-400'
                  }`}
                  title={deleteConfirm === selectedNote.id ? 'Click again to confirm' : 'Delete note'}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Note Body */}
            <div className="flex-1 flex flex-col p-4 sm:p-6 overflow-y-auto">
              {/* Title */}
              <div className="mb-1">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Note title"
                  className="w-full text-xl sm:text-2xl font-bold bg-transparent border-none outline-none placeholder-slate-600 text-white"
                />
              </div>

              <p className="text-[11px] sm:text-xs text-slate-500 mb-3">
                Updated {new Date(selectedNote.updated_at).toLocaleString()}
              </p>

              {/* Tags */}
              <div className="flex flex-wrap items-center gap-1.5 mb-4">
                <Tag className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="text-xs px-2 py-1 rounded-full bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 flex items-center gap-1"
                  >
                    {tag}
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      aria-label={`Remove tag ${tag}`}
                      title={`Remove tag ${tag}`}
                      className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-indigo-500/30 hover:text-white"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addTag();
                  }}
                  className="flex items-center"
                >
                  <input
                    type="text"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder="Add tag…"
                    aria-label="New tag name"
                    className="h-7 text-xs bg-slate-800 border border-slate-700 rounded-l px-2.5 py-1 w-28 min-w-[110px] outline-none focus:ring-1 focus:ring-indigo-500 placeholder-slate-500"
                  />
                  <button
                    type="submit"
                    aria-label="Add tag"
                    title="Add tag"
                    className="h-7 min-h-[28px] min-w-[28px] flex items-center justify-center text-xs bg-slate-700 hover:bg-slate-600 border border-l-0 border-slate-700 rounded-r px-2 py-1 transition-colors text-slate-300"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </form>
              </div>

              {/* Content */}
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Start typing your note here…"
                className="w-full flex-1 bg-transparent border-none outline-none resize-none text-slate-200 text-sm sm:text-base leading-relaxed placeholder-slate-600 min-h-[300px]"
              />
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-600">
            <div className="h-16 w-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-indigo-400 mb-4 shadow-inner">
              <StickyNote className="w-8 h-8" />
            </div>
            <p className="text-base sm:text-lg font-semibold text-slate-300">Select a note or create a new one</p>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-sm">
              Your thoughts, scanned documents, and knowledge are saved automatically.
            </p>
            <div className="flex items-center gap-2 mt-5">
              <button
                onClick={() => setScannerOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-blue-400 text-xs sm:text-sm font-medium transition border border-blue-500/20 flex items-center gap-1.5"
              >
                <Camera className="w-4 h-4" /> Scan Photo (AI)
              </button>
              <button
                onClick={createNote}
                disabled={isCreatingNote}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:pointer-events-none text-white text-xs sm:text-sm font-medium transition flex items-center gap-1.5 shadow-md shadow-indigo-600/20"
              >
                {isCreatingNote ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>{isCreatingNote ? 'Creating Note...' : 'New Note'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <DocumentScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onSaveNote={handleSaveScannedNote}
      />
    </div>
  );
}
