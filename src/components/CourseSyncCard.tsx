'use client';

import { useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  GraduationCap,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Youtube,
} from 'lucide-react';
import type { WatchedYouTubeFeed } from '@/lib/course-sync';

/**
 * Collapsible Settings panel for zero-cost Teacher Course Video Sync:
 * - Provides the signed-in user's personal Bearer Sync Token for the Chrome Extension
 *   (`tools/evolve-course-sync/`) targeting Bassthalk & Mr. Mohamed Saeed.
 * - Manages free daily YouTube channel/playlist RSS watchers checked by the cloud cron.
 */
export default function CourseSyncCard() {
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [syncToken, setSyncToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [watchedFeeds, setWatchedFeeds] = useState<WatchedYouTubeFeed[]>([]);

  const [ytUrl, setYtUrl] = useState('');
  const [folderName, setFolderName] = useState('');
  const [addingFeed, setAddingFeed] = useState(false);
  const [checkingFeeds, setCheckingFeeds] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  /** Loads the user's sync token and saved YouTube watchers from `/api/course-sync`. */
  const loadSyncConfig = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/course-sync');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load course sync config');
      setSyncToken(json.syncToken || null);
      setWatchedFeeds(Array.isArray(json.watchedFeeds) ? json.watchedFeeds : []);
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Load failed');
    } finally {
      setLoading(false);
    }
  };

  /** Copies the personal Chrome Extension token to clipboard. */
  const handleCopyToken = async () => {
    if (!syncToken) return;
    await navigator.clipboard.writeText(syncToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  /** Registers a teacher YouTube channel/playlist RSS feed for daily automatic checks. */
  const handleAddYouTubeFeed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ytUrl.trim() || addingFeed) return;
    setAddingFeed(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/course-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_youtube_feed',
          url: ytUrl.trim(),
          folderName: folderName.trim() || 'YouTube Lessons',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to add YouTube channel');
      setWatchedFeeds(json.watchedFeeds || []);
      setYtUrl('');
      setFolderName('');
      const added = json.initialSync?.totalAdded ?? 0;
      setFeedback(`Added watcher! Initial scan added ${added} new video(s) to Tasks.`);
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Failed to add feed');
    } finally {
      setAddingFeed(false);
    }
  };

  /** Runs an immediate check across all saved YouTube watchers. */
  const handleCheckNow = async () => {
    if (checkingFeeds) return;
    setCheckingFeeds(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/course-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'check_youtube' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Check failed');
      setFeedback(
        json.totalAdded > 0
          ? `Found & added ${json.totalAdded} new video(s) with durations!`
          : 'All watched YouTube channels are already up to date.'
      );
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Check failed');
    } finally {
      setCheckingFeeds(false);
    }
  };

  /** Deletes a watched YouTube feed from `user_metadata`. */
  const handleDeleteFeed = async (id: string) => {
    try {
      const res = await fetch('/api/course-sync', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (res.ok) {
        setWatchedFeeds(json.watchedFeeds || []);
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden transition-all duration-200">
      <button
        type="button"
        onClick={() => {
          const next = !isOpen;
          setIsOpen(next);
          if (next && !syncToken && !loading) {
            loadSyncConfig();
          }
        }}
        className="w-full flex items-center justify-between p-5 sm:p-6 text-left transition hover:bg-zinc-800/40 select-none"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/30 shadow-md">
            <GraduationCap size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-white">Teacher Video &amp; Course Sync</h2>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300">
                $0 Free
              </span>
            </div>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              Chrome Extension (Bassthalk &amp; Mr. Mohamed Saeed) + daily YouTube channel watcher
            </p>
          </div>
        </div>

        <div
          className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-400 transition-transform duration-200 ml-3 ${
            isOpen ? 'rotate-180 text-white' : ''
          }`}
        >
          <ChevronDown size={16} />
        </div>
      </button>

      {isOpen && (
        <div className="px-5 sm:px-6 pb-6 pt-3 space-y-5 border-t border-zinc-800/80 animate-fade-in">
          {/* 1. Chrome Extension Token */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-white">
                  1. Chrome Extension (Bassthalk &amp; Mr. Mohamed Saeed)
                </p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Load <code className="text-blue-300">tools/evolve-course-sync</code> in Chrome
                  (<code className="text-zinc-300">chrome://extensions</code> → Developer mode →
                  Load unpacked) and paste your personal token:
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyToken}
                disabled={!syncToken}
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                <span>{copied ? 'Copied Token!' : 'Copy Sync Token'}</span>
              </button>
            </div>
          </div>

          {/* 2. Daily Cloud YouTube RSS Watcher */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-white flex items-center gap-1.5">
                <Youtube size={15} className="text-rose-400" />
                <span>2. Free Daily YouTube Channel / Playlist Watcher</span>
              </p>
              {watchedFeeds.length > 0 && (
                <button
                  type="button"
                  onClick={handleCheckNow}
                  disabled={checkingFeeds}
                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50"
                >
                  {checkingFeeds ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <RefreshCw size={12} />
                  )}
                  <span>Check Now</span>
                </button>
              )}
            </div>

            <form onSubmit={handleAddYouTubeFeed} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="url"
                required
                value={ytUrl}
                onChange={(e) => setYtUrl(e.target.value)}
                placeholder="YouTube channel, @handle, or playlist URL"
                className="sm:col-span-2 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-blue-500"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  placeholder="Folder (e.g. Arabic)"
                  className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  disabled={addingFeed}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 shrink-0 disabled:opacity-50"
                >
                  {addingFeed ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                  <span>Add</span>
                </button>
              </div>
            </form>

            {watchedFeeds.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {watchedFeeds.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-zinc-200 truncate">{f.folderName}</p>
                      <p className="text-[10px] text-zinc-500 truncate">{f.url}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteFeed(f.id)}
                      className="p-1 rounded text-zinc-500 hover:text-rose-400"
                      aria-label={`Remove ${f.folderName}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {feedback && (
            <p className="text-xs text-emerald-300">{feedback}</p>
          )}
        </div>
      )}
    </div>
  );
}
