'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  X,
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Command,
  ArrowRight,
  Zap,
  RotateCcw,
  CheckSquare,
  Wallet,
  StickyNote,
} from 'lucide-react';
import Link from 'next/link';
import VoiceRecorderButton from '@/components/VoiceRecorderButton';
import { useNavigation } from '@/context/NavigationContext';
import { streamAiChat, type StreamActionItem } from '@/lib/ai-stream-client';
import type { CreatedBrainDumpRecord } from '@/app/api/ai/brain-dump/route';

interface GlobalAiCommandModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const QUICK_PROMPTS = [
  'What should I finish next right now based on my tasks & deadlines?',
  'Remember that my best deep-study hours are 6 PM to 10 PM',
  'Search the web for spaced repetition intervals and save a summary note',
  'Check my financial balance, burn rate, and today’s habits',
];

const BRAIN_DUMP_SAMPLE =
  'Remind me to revise Chapter 4 tomorrow, spent 45 food lunch, and save note that key formulas are in the appendix';

/**
 * Global quick-command palette (Ctrl/Cmd+K) for issuing multi-step AI requests
 * or multi-target Voice Brain-Dumps across `/tasks`, `/finance`, and `/notes`.
 */
export default function GlobalAiCommandModal({ isOpen, onClose }: GlobalAiCommandModalProps) {
  const { isFeatureEnabled } = useNavigation();
  const aiChatEnabled = isFeatureEnabled('ai_chat');
  const [mode, setMode] = useState<'assistant' | 'brain_dump'>('assistant');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [statusText, setStatusText] = useState<string>('Thinking...');
  const [reply, setReply] = useState<string | null>(null);
  const [actions, setActions] = useState<StreamActionItem[]>([]);
  const [brainDumpCreated, setBrainDumpCreated] = useState<CreatedBrainDumpRecord[]>([]);
  const [brainDumpNotice, setBrainDumpNotice] = useState<string | null>(null);
  const [metaInfo, setMetaInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && !aiChatEnabled) {
      onClose();
    }
  }, [isOpen, aiChatEnabled, onClose]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    /**
     * Closes the command modal when the user presses the Escape key.
     */
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // Guard: hide modal when closed
  if (!isOpen) return null;

  /**
   * Executes either the multi-target Voice Brain-Dump router (`POST /api/ai/brain-dump`)
   * or the streaming AI executive assistant (`streamAiChat`).
   */
  const runCommand = async (promptText?: string) => {
    const query = (promptText ?? input).trim();
    if (!query || loading) return;

    setLoading(true);
    setStatusText(mode === 'brain_dump' ? 'Routing items across Evolve...' : 'Thinking & checking tools...');
    setError(null);
    setReply(null);
    setActions([]);
    setBrainDumpCreated([]);
    setBrainDumpNotice(null);
    setMetaInfo(null);

    if (mode === 'brain_dump') {
      try {
        const res = await fetch('/api/ai/brain-dump', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: query }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Brain-dump routing failed');

        const created: CreatedBrainDumpRecord[] = json.created || [];
        setBrainDumpCreated(created);
        if (created.length === 0) {
          setBrainDumpNotice('No actionable tasks, expenses, or notes were detected. Try mentioning "spent 50 food", "remind me to...", or "save note that...".');
        } else {
          setBrainDumpNotice(`Routed ${created.length} item${created.length === 1 ? '' : 's'} into your workspace.`);
        }
        if (!promptText) setInput('');
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Brain-dump failed');
      } finally {
        setLoading(false);
      }
      return;
    }

    try {
      const result = await streamAiChat({
        messages: [{ role: 'user', content: query }],
        persona: 'executive-assistant',
        onStatus: (s) => setStatusText(s),
        onDelta: (partial) => setReply(partial),
      });

      setReply(result.reply);
      setActions(result.actions);
      if (result.meta?.provider && result.meta?.model) {
        setMetaInfo(
          `${result.meta.provider} (${result.meta.model})${
            result.meta.toolSteps ? ` • ${result.meta.toolSteps} tool call${result.meta.toolSteps > 1 ? 's' : ''}` : ''
          }`
        );
      }
      if (!promptText) setInput('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Command failed');
    } finally {
      setLoading(false);
    }
  };

  /** Reverts all database items created by the most recent Brain-Dump batch. */
  const handleUndoBrainDump = async () => {
    if (brainDumpCreated.length === 0 || undoing) return;
    setUndoing(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/brain-dump', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: brainDumpCreated.map((c) => ({ table: c.table, id: c.id })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Undo failed');
      setBrainDumpCreated([]);
      setBrainDumpNotice(`Undone! Removed ${json.revertedCount ?? 0} item(s).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Undo failed');
    } finally {
      setUndoing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[10000] bg-black/75 backdrop-blur-md flex items-start justify-center p-3 sm:p-6 pt-14 sm:pt-20 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg overflow-hidden animate-in fade-in duration-150"
      >
        {/* Top Command Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runCommand();
          }}
          className="flex items-center gap-2.5 p-3.5 sm:p-4 border-b border-slate-800 bg-slate-900/70"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600/30 to-purple-600/30 border border-purple-500/40 text-purple-300">
            <Sparkles className="w-4 h-4" />
          </div>

          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              mode === 'brain_dump'
                ? 'Voice or type brain dump: task + expense + note...'
                : 'Ask anything or give a multi-step command (voice or text)...'
            }
            className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder-slate-500 outline-none"
            disabled={loading}
          />

          <VoiceRecorderButton
            onTranscribed={(text) => {
              setInput(text);
              runCommand(text);
            }}
            disabled={loading}
          />

          <button
            type="submit"
            disabled={!input.trim() || loading}
            aria-label="Send AI command"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white transition active:scale-95"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI command bar"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </form>

        {/* Mode Switcher Strip */}
        <div className="px-4 py-2 border-b border-slate-800/80 bg-slate-950/60 flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-900 border border-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setMode('assistant')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                mode === 'assistant'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              AI Assistant
            </button>
            <button
              type="button"
              onClick={() => setMode('brain_dump')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                mode === 'brain_dump'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Voice Brain-Dump Router
            </button>
          </div>
          <span className="text-[10px] text-slate-500 hidden sm:inline">
            {mode === 'brain_dump'
              ? 'Splits 1 sentence → Tasks + Finance + Notes + Undo'
              : 'Streaming AI tools'}
          </span>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 max-h-[65vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-red-950/50 border border-red-800/70 text-red-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading && !reply && (
            <div className="py-6 flex flex-col items-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-purple-400" />
              <span>{statusText}</span>
            </div>
          )}

          {/* Brain-Dump Routing Results + 1-Click Undo */}
          {brainDumpNotice && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{brainDumpNotice}</span>
                </p>
                {brainDumpCreated.length > 0 && (
                  <button
                    type="button"
                    onClick={handleUndoBrainDump}
                    disabled={undoing}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-[11px] font-semibold flex items-center gap-1 transition disabled:opacity-50"
                  >
                    {undoing ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3 h-3" />
                    )}
                    <span>Undo All</span>
                  </button>
                )}
              </div>

              {brainDumpCreated.length > 0 && (
                <div className="space-y-1.5">
                  {brainDumpCreated.map((item) => (
                    <div
                      key={item.id}
                      className="p-2.5 rounded-xl border border-slate-800 bg-slate-900/80 text-xs flex items-center gap-2.5 text-slate-200"
                    >
                      {item.target === 'task' && (
                        <span className="px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-300 text-[10px] font-bold flex items-center gap-1 shrink-0">
                          <CheckSquare className="w-3 h-3" /> Task
                        </span>
                      )}
                      {item.target === 'finance' && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[10px] font-bold flex items-center gap-1 shrink-0">
                          <Wallet className="w-3 h-3" /> Finance
                        </span>
                      )}
                      {item.target === 'note' && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px] font-bold flex items-center gap-1 shrink-0">
                          <StickyNote className="w-3 h-3" /> Note
                        </span>
                      )}
                      <span className="truncate">{item.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {actions.length > 0 && (
            <div className="space-y-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1">
                <Zap className="w-3 h-3" /> Executed Platform Actions ({actions.length})
              </p>
              <div className="space-y-1.5">
                {actions.map((act, i) => (
                  <div
                    key={i}
                    className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                      act.success
                        ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-200'
                        : 'bg-amber-950/40 border-amber-500/30 text-amber-200'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                    <span className="flex-1">{act.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {reply && (
            <div
              dir="auto"
              className="p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 text-xs sm:text-sm text-slate-200 whitespace-pre-wrap leading-relaxed"
            >
              {reply}
              {metaInfo && (
                <div className="mt-2.5 pt-2 border-t border-slate-800/70 text-[10px] font-mono text-slate-500">
                  Engine: {metaInfo}
                </div>
              )}
            </div>
          )}

          {!reply && !loading && !brainDumpNotice && (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                <Command className="w-3.5 h-3.5 text-purple-400" />
                {mode === 'brain_dump'
                  ? 'Tap mic and say one sentence covering Tasks + Finance + Notes:'
                  : 'Try multi-step commands or second-brain queries:'}
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                {(mode === 'brain_dump' ? [BRAIN_DUMP_SAMPLE] : QUICK_PROMPTS).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => runCommand(q)}
                    className="text-left px-3 py-2 rounded-xl bg-slate-900/70 hover:bg-slate-800/90 border border-slate-800 hover:border-purple-500/40 text-xs text-slate-300 flex items-center justify-between gap-2 transition"
                  >
                    <span className="truncate">{q}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-slate-800/80 bg-slate-950/50 flex items-center justify-between text-[11px] text-slate-500">
          <span>Multi-step tools • Long-term memory • Live web search</span>
          <Link
            href="/chat"
            onClick={onClose}
            className="text-purple-400 hover:text-purple-300 font-semibold flex items-center gap-1"
          >
            <span>Open Full Chat</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>
      </div>
    </div>
  );
}
