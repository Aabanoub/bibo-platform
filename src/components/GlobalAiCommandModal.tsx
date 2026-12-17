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
} from 'lucide-react';
import Link from 'next/link';
import VoiceRecorderButton from '@/components/VoiceRecorderButton';
import { streamAiChat, type StreamActionItem } from '@/lib/ai-stream-client';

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

/**
 * Global quick-command palette (Ctrl/Cmd+K) for issuing multi-step AI requests.
 * Supports text or voice input, streams executive-assistant replies and tool
 * execution badges, and links to the full AI chat workspace.
 */
export default function GlobalAiCommandModal({ isOpen, onClose }: GlobalAiCommandModalProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState<string>('Thinking...');
  const [reply, setReply] = useState<string | null>(null);
  const [actions, setActions] = useState<StreamActionItem[]>([]);
  const [metaInfo, setMetaInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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
   * Streams an AI executive-assistant response for either a clicked quick prompt
   * or the current input box text, recording executed tool actions and model metadata.
   */
  const runCommand = async (promptText?: string) => {
    const query = (promptText ?? input).trim();
    if (!query || loading) return;

    setLoading(true);
    setStatusText('Thinking & checking tools...');
    setError(null);
    setReply(null);
    setActions([]);
    setMetaInfo(null);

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

  return (
    <div
      className="fixed inset-0 z-[10000] bg-black/75 backdrop-blur-md flex items-start justify-center p-3 sm:p-6 pt-14 sm:pt-20 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-3xl border border-slate-700/80 bg-[#0b1120] shadow-2xl shadow-purple-950/30 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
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
            placeholder="Ask anything or give a multi-step command (voice or text)..."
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

          {!reply && !loading && (
            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                <Command className="w-3.5 h-3.5 text-purple-400" />
                Try multi-step commands or second-brain queries:
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                {QUICK_PROMPTS.map((q) => (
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
