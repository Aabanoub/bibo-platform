'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Edit3,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import type { TelegramSchedule, TelegramScheduleSections } from '@/types';
import { useNavigation } from '@/context/NavigationContext';

const DEFAULT_SECTIONS: TelegramScheduleSections = {
  tasks: true,
  habits: true,
  schedule: true,
  finance: true,
  exams: true,
  ai_tip: true,
};

const SECTION_OPTIONS: Array<{ key: keyof TelegramScheduleSections; label: string }> = [
  { key: 'tasks', label: 'Tasks Due' },
  { key: 'schedule', label: 'Study Blocks' },
  { key: 'habits', label: 'Habits' },
  { key: 'finance', label: 'Finance' },
  { key: 'exams', label: 'Countdowns' },
  { key: 'ai_tip', label: 'Focus Tip' },
];

/**
 * Full-control Telegram Bot & Message Scheduler panel in Settings.
 * Lets any signed-in user connect their own Telegram Chat ID, schedule custom
 * delivery times, choose which data sections appear in each message, and freely
 * preview & edit the exact message content before sending.
 */
export default function TelegramChiefCard() {
  const { isFeatureEnabled } = useNavigation();
  const telegramEnabled = isFeatureEnabled('telegram_bot');
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [chatId, setChatId] = useState('');
  const [timezone, setTimezone] = useState('Africa/Cairo');
  const [botUsername, setBotUsername] = useState('bibo_platform1522_bot');
  const [linkUrl, setLinkUrl] = useState('https://t.me/bibo_platform1522_bot');
  const [verificationCode, setVerificationCode] = useState('');
  const [awaitingVerification, setAwaitingVerification] = useState(false);
  const [savingLink, setSavingLink] = useState(false);

  const [schedules, setSchedules] = useState<TelegramSchedule[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [label, setLabel] = useState('Morning Check-In');
  const [sendTime, setSendTime] = useState('08:00');
  const [daysMode, setDaysMode] = useState<'daily' | 'weekdays' | 'weekends' | 'once'>('daily');
  const [targetDate, setTargetDate] = useState('');
  const [sections, setSections] = useState<TelegramScheduleSections>(DEFAULT_SECTIONS);
  const [messageMode, setMessageMode] = useState<'auto' | 'custom'>('auto');
  const [customMessage, setCustomMessage] = useState('');
  const [isActive, setIsActive] = useState(true);

  const [loadingDraft, setLoadingDraft] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const hasLoadedInitialRef = useRef(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/telegram/schedule');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load Telegram settings');
      setChatId(json.chatId || '');
      setTimezone(json.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo');
      if (json.botUsername) setBotUsername(json.botUsername);
      if (json.linkUrl) setLinkUrl(json.linkUrl);
      setSchedules(Array.isArray(json.schedules) ? json.schedules : []);
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Failed to load Telegram settings');
    } finally {
      setLoading(false);
    }
  };

  const refreshDraftPreview = useCallback(async (overrideSections?: TelegramScheduleSections) => {
    setLoadingDraft(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'preview',
          include_sections: overrideSections || sections,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate preview');
      setCustomMessage(json.draft || '');
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setLoadingDraft(false);
    }
  }, [sections]);

  useEffect(() => {
    if (isOpen) {
      loadData().then(() => {
        if (!hasLoadedInitialRef.current) {
          hasLoadedInitialRef.current = true;
          void refreshDraftPreview();
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handleSaveTelegramLink = async () => {
    setSavingLink(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/schedule', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId,
          timezone,
          ...(awaitingVerification && verificationCode ? { verificationCode } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save Telegram Chat ID');
      if (json.verificationRequired) {
        setAwaitingVerification(true);
        setFeedback(json.message || 'Enter the 6-digit verification code sent to your Telegram.');
      } else {
        setAwaitingVerification(false);
        setVerificationCode('');
        setFeedback('Telegram Chat ID & timezone saved!');
      }
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingLink(false);
    }
  };

  const resetFormToNew = () => {
    setEditingId(null);
    setLabel('Custom Update');
    setSendTime('09:00');
    setDaysMode('daily');
    setTargetDate('');
    setSections(DEFAULT_SECTIONS);
    setMessageMode('auto');
    setIsActive(true);
    refreshDraftPreview(DEFAULT_SECTIONS);
  };

  const loadScheduleIntoForm = (s: TelegramSchedule) => {
    setEditingId(s.id);
    setLabel(s.label);
    setSendTime(s.send_time);
    setDaysMode(s.days_mode);
    setTargetDate(s.target_date || '');
    const mergedSections = { ...DEFAULT_SECTIONS, ...(s.include_sections || {}) };
    setSections(mergedSections);
    setMessageMode(s.message_mode);
    setIsActive(s.is_active);
    if (s.custom_message) {
      setCustomMessage(s.custom_message);
    } else {
      refreshDraftPreview(mergedSections);
    }
  };

  const handleSaveSchedule = async () => {
    setSavingSchedule(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert',
          id: editingId,
          label,
          send_time: sendTime,
          timezone,
          days_mode: daysMode,
          target_date: daysMode === 'once' ? targetDate : null,
          include_sections: sections,
          message_mode: messageMode,
          custom_message: customMessage,
          is_active: isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not save schedule');
      setFeedback(editingId ? 'Schedule updated!' : 'New Telegram schedule saved!');
      setEditingId(json.schedule?.id || null);
      await loadData();
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Save schedule failed');
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    try {
      const res = await fetch(`/api/telegram/schedule?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Delete failed');
      setSchedules((prev) => prev.filter((item) => item.id !== id));
      if (editingId === id) resetFormToNew();
      setFeedback('Schedule deleted.');
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Could not delete schedule');
    }
  };

  const handleSendNow = async () => {
    setSendingNow(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_now',
          chatId,
          include_sections: sections,
          custom_message: customMessage,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not send message');
      setFeedback('Message delivered to your Telegram!');
    } catch (err: unknown) {
      setFeedback(err instanceof Error ? err.message : 'Send failed');
    } finally {
      setSendingNow(false);
    }
  };

  useEffect(() => {
    if (!telegramEnabled && isOpen) {
      setIsOpen(false);
    }
  }, [telegramEnabled, isOpen]);

  const toggleSection = (key: keyof TelegramScheduleSections) => {
    const next = { ...sections, [key]: !sections[key] };
    setSections(next);
    if (messageMode === 'auto') {
      refreshDraftPreview(next);
    }
  };

  if (!telegramEnabled) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-sm text-zinc-400">
        Telegram Assistant &amp; Message Scheduler is currently restricted by the administrator.
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 overflow-hidden transition-all duration-200">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full flex items-center justify-between p-5 sm:p-6 text-left transition hover:bg-zinc-800/40 select-none"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400 border border-sky-500/30 shadow-md">
            <MessageSquare size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-semibold text-white">Telegram Assistant &amp; Message Scheduler</h2>
              {chatId && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                  Connected
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400 line-clamp-2 sm:truncate mt-0.5 leading-snug">
              Customize send times, choose included updates, and edit any message before it sends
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
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-zinc-400 py-4">
              <Loader2 size={14} className="animate-spin" />
              <span>Loading your Telegram scheduler...</span>
            </div>
          ) : (
            <>
              {/* 1. Link Personal Telegram Chat ID */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                    Step 1 · Connect Your Telegram
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={linkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/20 border border-sky-400/40 px-2.5 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-500/30 transition"
                    >
                      <Send size={11} />
                      <span>Connect in 1 Tap (@{botUsername})</span>
                    </a>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={chatId}
                    onChange={(e) => {
                      setChatId(e.target.value);
                      setAwaitingVerification(false);
                    }}
                    placeholder="Your Telegram Chat ID (e.g. 1137530616)"
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    placeholder="Timezone (e.g. Africa/Cairo)"
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveTelegramLink}
                    disabled={savingLink}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-3.5 py-2 text-xs font-bold text-white transition disabled:opacity-50"
                  >
                    {savingLink ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                    <span>{awaitingVerification ? 'Verify & Connect' : 'Save Connection'}</span>
                  </button>
                </div>
                {awaitingVerification && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="Enter 6-digit Telegram verification code"
                      className="sm:w-64 rounded-lg border border-amber-500/50 bg-zinc-900 px-3 py-2 text-xs text-white placeholder-zinc-400 focus:border-amber-400 focus:outline-none"
                    />
                    <span className="text-[11px] text-amber-300">
                      Check @{botUsername} on Telegram for your 6-digit code, then tap Verify &amp; Connect.
                    </span>
                  </div>
                )}
              </div>

              {/* 2. Saved Scheduled Messages List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                    <Clock size={13} className="text-sky-400" />
                    Your Scheduled Messages ({schedules.length})
                  </h3>
                  <button
                    type="button"
                    onClick={resetFormToNew}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25"
                  >
                    <Plus size={12} />
                    <span>New Schedule</span>
                  </button>
                </div>

                {schedules.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {schedules.map((s) => (
                      <div
                        key={s.id}
                        className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                          editingId === s.id
                            ? 'border-sky-500/60 bg-sky-950/25'
                            : 'border-zinc-800 bg-zinc-950/60'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">
                            {s.send_time} · {s.label}
                          </p>
                          <p className="text-[10px] text-zinc-400">
                            {s.days_mode === 'once' && s.target_date ? `Once (${s.target_date})` : s.days_mode} ·{' '}
                            {s.message_mode === 'custom' ? 'Custom edited text' : 'Live auto-update'} ·{' '}
                            {s.is_active ? 'Active' : 'Paused'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => loadScheduleIntoForm(s)}
                            aria-label="Edit schedule"
                            className="p-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:text-white"
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSchedule(s.id)}
                            aria-label="Delete schedule"
                            className="p-1.5 rounded-lg bg-zinc-800 text-rose-400 hover:bg-rose-950/50"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Interactive Schedule & Full Message Customizer */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                      Schedule Name
                    </label>
                    <input
                      type="text"
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                      Send Time ({timezone})
                    </label>
                    <input
                      type="time"
                      value={sendTime}
                      onChange={(e) => setSendTime(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                      Repeat
                    </label>
                    <select
                      value={daysMode}
                      onChange={(e) => setDaysMode(e.target.value as any)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
                    >
                      <option value="daily">Every Day</option>
                      <option value="weekdays">Weekdays</option>
                      <option value="weekends">Weekends</option>
                      <option value="once">One Specific Date</option>
                    </select>
                  </div>
                </div>

                {daysMode === 'once' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                      Target Date
                    </label>
                    <input
                      type="date"
                      value={targetDate}
                      onChange={(e) => setTargetDate(e.target.value)}
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                )}

                {/* Choose what to include */}
                <div className="space-y-2">
                  <span className="block text-[11px] font-semibold text-zinc-400">
                    Include in This Message:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {SECTION_OPTIONS.map((opt) => {
                      const active = sections[opt.key];
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => toggleSection(opt.key)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-zinc-100'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-zinc-400'
                          }`}
                        >
                          {active && <CheckCircle2 size={12} strokeWidth={1.75} className="text-[var(--accent-text)]" />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Editable Message Preview */}
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-zinc-400 mr-1">
                        Mode:
                      </span>
                      <button
                        type="button"
                        onClick={() => setMessageMode('auto')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                          messageMode === 'auto'
                            ? 'bg-sky-600 text-white'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        Auto Live Data
                      </button>
                      <button
                        type="button"
                        onClick={() => setMessageMode('custom')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                          messageMode === 'custom'
                            ? 'bg-amber-600 text-white'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        Custom Edited Text
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => refreshDraftPreview()}
                      disabled={loadingDraft}
                      className="self-start sm:self-auto inline-flex items-center gap-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 px-2.5 py-1 text-[11px] font-semibold text-zinc-200"
                    >
                      {loadingDraft ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                      <span>Refresh Draft</span>
                    </button>
                  </div>

                  <textarea
                    dir="auto"
                    rows={6}
                    value={customMessage}
                    onChange={(e) => {
                      setCustomMessage(e.target.value);
                      setMessageMode('custom');
                    }}
                    placeholder="Your editable Telegram message..."
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 p-3 text-xs text-zinc-100 leading-relaxed focus:border-sky-500 focus:outline-none"
                  />
                  <p className="text-[11px] text-zinc-500">
                    Tip: Editing the text automatically switches this schedule to send your exact custom
                    message at <strong className="text-zinc-300">{sendTime}</strong>. Switch back to{' '}
                    <strong className="text-zinc-300">Refresh Live</strong> if you want fresh tasks/habits pulled at send time.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="h-4 w-4 rounded accent-sky-500"
                    />
                    <span>Schedule Active</span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSendNow}
                      disabled={sendingNow}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {sendingNow ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                      <span>Send Now</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSchedule}
                      disabled={savingSchedule}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                    >
                      {savingSchedule ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                      <span>{editingId ? 'Update Schedule' : 'Save Schedule'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {feedback && (
                <div className="flex items-center gap-2 rounded-lg bg-sky-950/30 border border-sky-500/30 px-3 py-2 text-xs text-sky-200">
                  <CheckCircle2 size={14} className="shrink-0 text-sky-400" />
                  <span>{feedback}</span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
