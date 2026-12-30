'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  FileDown,
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Copy,
  Check,
  Calendar,
  Save,
  BarChart3,
} from 'lucide-react';
import { createClient } from '@/lib/supabase';
import type { DailyScheduleItem, Task, TaskFolder } from '@/types';
import {
  buildDailyStudyReportData,
  buildStudyReportTelegramCaption,
  formatMinutesHM,
  type StudySessionEventRow,
} from '@/lib/study-report';
import {
  buildStudyReportPdfResult,
  downloadStudyReportPdf,
} from '@/lib/study-report-pdf';

interface StudyModeReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultDate: string;
  allScheduleItems: DailyScheduleItem[];
  tasks: Task[];
  folders: TaskFolder[];
}

const STUDY_BOT_USERNAME =
  (process.env.NEXT_PUBLIC_TELEGRAM_STUDY_BOT_USERNAME || 'studymode123bot').replace(/^@/, '');

export default function StudyModeReportModal({
  isOpen,
  onClose,
  defaultDate,
  allScheduleItems,
  tasks,
  folders,
}: StudyModeReportModalProps) {
  const supabase = useMemo(() => createClient(), []);
  const [selectedDate, setSelectedDate] = useState(defaultDate);
  const [events, setEvents] = useState<StudySessionEventRow[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);

  const [studentName, setStudentName] = useState('Student');
  const [parentChatId, setParentChatId] = useState('');
  const [personalChatId, setPersonalChatId] = useState('');
  const [autoSend, setAutoSend] = useState(false);
  const [sendTime, setSendTime] = useState('21:00');
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [isDownloading, setIsDownloading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [actionStatus, setActionStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedHandle, setCopiedHandle] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSelectedDate(defaultDate);
      setActionStatus(null);
      setSettingsMessage(null);
    }
  }, [isOpen, defaultDate]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const loadData = async () => {
      setLoadingEvents(true);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user || !active) return;

        const [{ data: profile }, { data: evRows }] = await Promise.all([
          supabase
            .from('profiles')
            .select(
              'full_name, telegram_chat_id, study_report_chat_id, study_report_auto_send, study_report_send_time, study_report_student_label'
            )
            .eq('id', user.id)
            .maybeSingle(),
          supabase
            .from('study_session_events')
            .select('*')
            .eq('user_id', user.id)
            .eq('event_date', selectedDate)
            .order('created_at', { ascending: true }),
        ]);

        if (!active) return;
        if (profile) {
          setStudentName(
            profile.study_report_student_label ||
              profile.full_name ||
              user.user_metadata?.full_name ||
              user.email?.split('@')[0] ||
              'Student'
          );
          setParentChatId(profile.study_report_chat_id || '');
          setPersonalChatId(profile.telegram_chat_id || '');
          setAutoSend(Boolean(profile.study_report_auto_send));
          setSendTime(profile.study_report_send_time || '21:00');
        }
        setEvents((evRows as StudySessionEventRow[]) || []);
      } catch (err) {
        console.warn('[StudyModeReportModal] Load error:', err);
      } finally {
        if (active) setLoadingEvents(false);
      }
    };
    loadData();
    return () => {
      active = false;
    };
  }, [isOpen, selectedDate, supabase]);

  const subjectLookup = useMemo(() => {
    const folderMap = new Map(folders.map((f) => [f.id, f.name]));
    const taskMap = new Map(tasks.map((t) => [t.id, t]));
    const map: Record<string, string> = {};
    for (const s of allScheduleItems) {
      if (s.task_id) {
        const t = taskMap.get(s.task_id);
        if (t?.folder_id && folderMap.get(t.folder_id)) {
          map[s.id] = folderMap.get(t.folder_id)!;
        }
      }
    }
    return map;
  }, [allScheduleItems, tasks, folders]);

  const report = useMemo(() => {
    const daySessions = allScheduleItems.filter((s) => s.date === selectedDate);
    return buildDailyStudyReportData({
      date: selectedDate,
      studentName,
      sessions: daySessions,
      events,
      subjectLookup,
    });
  }, [allScheduleItems, selectedDate, studentName, events, subjectLookup]);

  const handleSaveSettings = async () => {
    setSettingsMessage(null);
    const trimmed = parentChatId.trim();
    if (trimmed && !/^-?\d{5,20}$/.test(trimmed)) {
      setSettingsMessage({
        type: 'err',
        text: 'Chat ID must be numeric (e.g. 123456789). Ask the parent to send /id to @' + STUDY_BOT_USERNAME + '.',
      });
      return;
    }

    setIsSavingSettings(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error('Not signed in.');

      const { error } = await supabase
        .from('profiles')
        .update({
          study_report_chat_id: trimmed || null,
          study_report_auto_send: autoSend,
          study_report_send_time: sendTime || '21:00',
          study_report_student_label: studentName.trim() || null,
        })
        .eq('id', user.id);

      if (error) throw error;
      setSettingsMessage({ type: 'ok', text: 'Parent bot settings saved separately from your Daily Brief.' });
    } catch (err: any) {
      setSettingsMessage({ type: 'err', text: err?.message || 'Failed to save settings.' });
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleDownload = async () => {
    setActionStatus(null);
    setIsDownloading(true);
    try {
      await downloadStudyReportPdf(report);
      setActionStatus({ type: 'ok', text: '3-page PDF downloaded with QR code on every page.' });
    } catch (err: any) {
      setActionStatus({ type: 'err', text: err?.message || 'Failed to generate PDF.' });
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSendToBots = async () => {
    setActionStatus(null);
    const trimmed = parentChatId.trim();
    if (trimmed && !/^-?\d{5,20}$/.test(trimmed)) {
      setActionStatus({
        type: 'err',
        text: `Parent Chat ID must be numeric (from @${STUDY_BOT_USERNAME}).`,
      });
      return;
    }

    setIsSending(true);
    try {
      const { filename, base64 } = await buildStudyReportPdfResult(report);
      const caption = buildStudyReportTelegramCaption(report);
      const res = await fetch('/api/study-report/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pdfBase64: base64,
          filename,
          caption,
          chatIdOverride: trimmed || undefined,
          target: 'both',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionStatus({
          type: 'err',
          text: json?.error || 'Could not send report to Telegram.',
        });
        return;
      }
      setActionStatus({
        type: 'ok',
        text: json?.message || 'Report PDF sent to Parent Bot and Your Personal Bot.',
      });
    } catch (err: any) {
      setActionStatus({ type: 'err', text: err?.message || 'Network error sending PDF.' });
    } finally {
      setIsSending(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100000] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Study Mode Daily Report"
    >
      <div className="w-full max-w-2xl bg-[#0b1220] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-800 bg-[#070b14] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center shrink-0">
              <BarChart3 className="w-4.5 h-4.5 text-blue-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                Study Mode Daily Report
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                3-page PDF with QR code · Separate Parent Bot (@{STUDY_BOT_USERNAME})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="Close report modal"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 space-y-5 overflow-y-auto">
          {/* Date Picker + Student Name */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1.5 block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-blue-400" />
                Report Date
              </span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
            <label className="space-y-1.5 block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Name on PDF
              </span>
              <input
                type="text"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="Student name"
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
          </div>

          {/* Live Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800">
              <p className="text-[10px] font-semibold uppercase text-slate-400">Focus Score</p>
              <p className="text-lg font-bold text-white mt-0.5">
                {loadingEvents ? '...' : `${report.focusScore}/100`}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <p className="text-[10px] font-semibold uppercase text-emerald-300/80">Concentrated</p>
              <p className="text-lg font-bold text-emerald-300 mt-0.5">
                {loadingEvents ? '...' : formatMinutesHM(report.totalConcentratedMin)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
              <p className="text-[10px] font-semibold uppercase text-amber-300/80">Paused</p>
              <p className="text-lg font-bold text-amber-300 mt-0.5">
                {loadingEvents ? '...' : `${report.totalPausedMin}m (${report.totalPauseCount}x)`}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20">
              <p className="text-[10px] font-semibold uppercase text-blue-300/80">Finished</p>
              <p className="text-lg font-bold text-blue-300 mt-0.5">
                {loadingEvents ? '...' : `${report.finishedCount}/${report.totalTaskCount}`}
              </p>
            </div>
          </div>

          {!loadingEvents && !report.hasEventLogs && report.totalTaskCount > 0 && (
            <p className="text-[11px] text-slate-400 bg-slate-900/70 border border-slate-800 rounded-xl px-3.5 py-2.5 leading-relaxed">
              This date predates live pause-event logging, so the PDF uses your saved lesson plan and completion times. All new sessions started in Study Mode will automatically log every pause reason (`Manual`, `Noise Guard`, or `Webcam Away`).
            </p>
          )}

          {/* Primary PDF Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={isDownloading}
              onClick={handleDownload}
              className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {isDownloading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileDown className="w-4 h-4 text-blue-400" />
              )}
              <span>Download PDF (w/ QR)</span>
            </button>

            <button
              type="button"
              disabled={isSending}
              onClick={handleSendToBots}
              className="py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>Send to Parent &amp; My Bot</span>
            </button>
          </div>

          {actionStatus && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 border ${
                actionStatus.type === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
              }`}
            >
              {actionStatus.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              )}
              <span>{actionStatus.text}</span>
            </div>
          )}

          {/* Separate Parent Telegram Bot Setup */}
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  Telegram Delivery (Both Bots)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Sends to <span className="text-slate-200 font-medium">Parent Bot</span> ({parentChatId ? 'linked' : 'not set'}) and <span className="text-slate-200 font-medium">Your Personal Bot</span> ({personalChatId ? 'linked' : 'link in Settings'}).
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <a
                  href={`https://t.me/${STUDY_BOT_USERNAME}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-[11px] font-semibold flex items-center gap-1 transition-colors"
                >
                  <span>@{STUDY_BOT_USERNAME}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(`@${STUDY_BOT_USERNAME}`).catch(() => {});
                    setCopiedHandle(true);
                    setTimeout(() => setCopiedHandle(false), 1600);
                  }}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                  title="Copy bot username"
                >
                  {copiedHandle ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <ol className="text-[11px] text-slate-300 space-y-1 list-decimal list-inside bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
              <li>Open <span className="text-blue-300 font-semibold">@{STUDY_BOT_USERNAME}</span> on the parent&apos;s Telegram.</li>
              <li>Tap <span className="font-semibold text-white">Start</span> (or send <code className="text-blue-300">/id</code>) to receive their numeric Chat ID.</li>
              <li>Paste that Chat ID below and tap <span className="font-semibold text-white">Save Settings</span>.</li>
            </ol>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
              <label className="sm:col-span-2 space-y-1 block">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Parent Telegram Chat ID
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={parentChatId}
                  onChange={(e) => setParentChatId(e.target.value)}
                  placeholder="e.g. 987654321"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Daily Time
                </span>
                <input
                  type="time"
                  value={sendTime}
                  onChange={(e) => setSendTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoSend}
                  onChange={(e) => setAutoSend(e.target.checked)}
                  className="w-4 h-4 rounded accent-blue-600"
                />
                <span>Save preference for nightly auto-send</span>
              </label>

              <button
                type="button"
                disabled={isSavingSettings}
                onClick={handleSaveSettings}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                {isSavingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5 text-emerald-400" />}
                <span>Save Settings</span>
              </button>
            </div>

            {settingsMessage && (
              <p
                className={`text-[11px] font-medium ${
                  settingsMessage.type === 'ok' ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {settingsMessage.text}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
