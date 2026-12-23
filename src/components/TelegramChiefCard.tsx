'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
} from 'lucide-react';

/**
 * Collapsible Settings panel for Evolve's 2-way Morning & Evening Telegram
 * Chief of Staff. Lets the user preview a live formatted briefing using their
 * real platform data, inspect instant bot reply commands, and send a test
 * digest when server Telegram credentials are configured.
 */
export default function TelegramChiefCard() {
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<'morning' | 'evening'>('morning');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [tokenConfigured, setTokenConfigured] = useState<boolean | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  /** Loads a live Chief of Staff briefing preview from `/api/telegram/briefing`. */
  const handleLoadPreview = async (targetMode: 'morning' | 'evening' = mode) => {
    setLoadingPreview(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/telegram/briefing?mode=${targetMode}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load briefing preview');
      setPreviewText(json.briefing);
      setConfigured(Boolean(json.telegramConfigured));
      setTokenConfigured(Boolean(json.tokenConfigured));
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Preview error');
    } finally {
      setLoadingPreview(false);
    }
  };

  /** Sends a live test Chief of Staff digest to the configured Telegram chat. */
  const handleSendTest = async () => {
    setSendingTest(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const json = await res.json();
      if (json.briefing) setPreviewText(json.briefing);
      if (!res.ok) throw new Error(json.error || 'Could not send test briefing');
      setFeedback(`Sent ${mode} briefing to Telegram!`);
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Send failed');
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden transition-all duration-200">
      <button
        type="button"
        onClick={() => {
          const next = !isOpen;
          setIsOpen(next);
          if (next && !previewText) {
            handleLoadPreview(mode);
          }
        }}
        className="w-full flex items-center justify-between p-5 sm:p-6 text-left transition hover:bg-zinc-800/40 select-none"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400 border border-sky-500/30 shadow-md">
            <MessageSquare size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-white">Telegram Chief of Staff</h2>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300">
                2-Way Bot
              </span>
            </div>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              Morning &amp; evening digests + instant Telegram quick-replies (`spent`, `done`, `/status`)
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
        <div className="px-5 sm:px-6 pb-6 pt-3 space-y-4 border-t border-zinc-800/80 animate-fade-in">
          {/* Supported Quick Replies */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <Sparkles size={13} className="text-sky-400" />
              <span>Telegram Bot Superpowers (Text, Tap Buttons, Voice &amp; Photos)</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-zinc-300">
              <div><code className="text-sky-300">/tasks</code> · <code className="text-sky-300">/habits</code> — Tap-to-complete menus</div>
              <div><code className="text-sky-300">/exams</code> · <code className="text-sky-300">/dopamine</code> · <code className="text-sky-300">/plan</code> — Life OS views</div>
              <div><code className="text-sky-300">spent 45 food</code> · <code className="text-sky-300">habit Water</code> — Instant log</div>
              <div><code className="text-sky-300">remind 30m ...</code> · <code className="text-sky-300">/dump ...</code> — Alerts &amp; batch</div>
              <div>🎤 <strong>Voice Note</strong> — Auto-transcribed &amp; executed</div>
              <div>📸 <strong>Photo</strong> — Auto reads Exam Tables, Receipts, <code className="text-sky-300">note</code> &amp; <code className="text-sky-300">syllabus</code></div>
            </div>
          </div>

          {/* Mode Toggle + Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-xl bg-zinc-950 border border-zinc-800 p-1">
              {(['morning', 'evening'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    handleLoadPreview(m);
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize transition-colors ${
                    mode === m ? 'bg-sky-600 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleLoadPreview(mode)}
                disabled={loadingPreview}
                className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              >
                {loadingPreview ? <Loader2 size={13} className="animate-spin" /> : null}
                <span>Refresh Preview</span>
              </button>
              <button
                type="button"
                onClick={handleSendTest}
                disabled={sendingTest}
                className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              >
                {sendingTest ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                <span>Send to Telegram</span>
              </button>
            </div>
          </div>

          {/* Live Preview */}
          {previewText && (
            <pre className="whitespace-pre-wrap rounded-xl border border-zinc-800 bg-zinc-950 p-3.5 text-xs text-zinc-200 font-sans leading-relaxed">
              {previewText}
            </pre>
          )}

          {configured === false && (
            <p className="text-[11px] text-amber-300/90">
              {tokenConfigured ? (
                <>
                  Bot token is connected! Add{' '}
                  <code className="text-amber-200">TELEGRAM_DEFAULT_CHAT_ID</code> (send{' '}
                  <code className="text-amber-200">/start</code> to your bot to get your Chat ID) to
                  deliver Settings tests &amp; 8 AM / 9 PM digests.
                </>
              ) : (
                <>
                  Tip: Add <code className="text-amber-200">TELEGRAM_BOT_TOKEN</code>,{' '}
                  <code className="text-amber-200">TELEGRAM_WEBHOOK_SECRET</code>, and{' '}
                  <code className="text-amber-200">TELEGRAM_DEFAULT_CHAT_ID</code> in Vercel env
                  vars to deliver automatic 8 AM &amp; 9 PM Telegram digests.
                </>
              )}
            </p>
          )}

          {feedback && (
            <p className="text-xs text-sky-300 flex items-center gap-1.5">
              <CheckCircle2 size={14} />
              <span>{feedback}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
