'use client';

import { useState } from 'react';
import { X, Send, CheckCircle2, AlertCircle, Bug, Lightbulb, HelpCircle } from 'lucide-react';
import { usePathname } from 'next/navigation';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Lightweight modal allowing signed-in users to report bugs or suggest features
 * directly into the Owner Control Center feedback inbox.
 */
export default function FeedbackModal({ isOpen, onClose }: FeedbackModalProps) {
  const pathname = usePathname();
  const [category, setCategory] = useState<'bug' | 'feature' | 'other'>('bug');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const viewport =
        typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '';
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          message: message.trim(),
          pagePath: pathname || '/',
          viewport,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not submit feedback.');
      }
      setSubmitted(true);
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setSubmitted(false);
    setError(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Send feedback"
      className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto overscroll-contain bg-black/75 p-3 backdrop-blur-sm sm:p-4"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-lg my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Send feedback</h2>
            <p className="text-xs text-zinc-400">
              Report an issue or suggest an improvement to the owner.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close feedback modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-[var(--bg-elevated)] hover:text-zinc-100"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        {submitted ? (
          <div className="space-y-4 py-6 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
              <CheckCircle2 size={22} strokeWidth={1.75} />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-100">Feedback received</p>
              <p className="text-xs text-zinc-400">
                Thank you. Your report has been delivered directly to the platform owner.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="w-full rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'bug' as const, label: 'Bug', icon: <Bug size={14} strokeWidth={1.75} /> },
                { id: 'feature' as const, label: 'Feature', icon: <Lightbulb size={14} strokeWidth={1.75} /> },
                { id: 'other' as const, label: 'Other', icon: <HelpCircle size={14} strokeWidth={1.75} /> },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCategory(opt.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-medium transition-colors ${
                    category === opt.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-zinc-100'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.icon}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="feedbackMessage" className="mb-1.5 block text-xs font-medium text-zinc-300">
                Details
              </label>
              <textarea
                id="feedbackMessage"
                rows={4}
                required
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe what happened or what you would like to see..."
                className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm text-zinc-100 placeholder-zinc-500 focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-200"
              >
                <AlertCircle size={15} strokeWidth={1.75} className="shrink-0 text-red-400" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-[var(--bg-elevated)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !message.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Send size={13} strokeWidth={1.75} />
                <span>{submitting ? 'Sending...' : 'Send feedback'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
