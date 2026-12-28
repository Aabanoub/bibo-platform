'use client';

import { useState, useEffect, useRef, useCallback, useMemo, FormEvent } from 'react';
import { createClient } from '@/lib/supabase';
import { useNavigation } from '@/context/NavigationContext';
import { streamAiChat } from '@/lib/ai-stream-client';
import { deriveChatSessionTitle, groupChatSessionsByRecency } from '@/lib/chat-utils';
import type { ChatMessage, ChatSession } from '@/types';
import {
  Send,
  Trash2,
  Bot,
  User,
  Sparkles,
  CheckCircle2,
  Zap,
  Plus,
  History,
  X,
  Edit3,
  Check,
  Search,
  PanelLeft,
  ImagePlus,
  FileText,
  Camera,
} from 'lucide-react';
import VoiceRecorderButton from '@/components/VoiceRecorderButton';

// ---------------------------------------------------------------------------
// Types & Persona Configuration
// ---------------------------------------------------------------------------

type Persona = 'executive-assistant' | 'code-reviewer' | 'creative-brainstormer' | 'accountability-coach';

const PERSONA_OPTIONS: { id: Persona; label: string }[] = [
  { id: 'executive-assistant', label: 'Executive' },
  { id: 'accountability-coach', label: 'Coach' },
  { id: 'creative-brainstormer', label: 'Ideas' },
  { id: 'code-reviewer', label: 'Coder' },
];

const CHAT_STARTERS = [
  'What are my top priorities today and how is my budget?',
  'Remember that I study best between 5 PM and 10 PM',
  'Search the web for active recall study techniques and save a note',
  'Distribute my pending Physics lessons evenly before exam day',
];

// ---------------------------------------------------------------------------
// Clean markdown renderer – handles headings, tables, code blocks, lists,
// bold/italic, and strips any leaked internal `--- ACTION: {...}` directives.
// ---------------------------------------------------------------------------

/**
 * Strips any leaked internal `ACTION: {...}` directives from assistant output
 * and converts block-level Markdown (code fences, headings, pipe tables, rules,
 * unordered/ordered lists, and paragraphs) into React elements.
 */
function renderMarkdown(rawText: string) {
  const cleanedText = rawText
    .replace(/(?:\n?\s*---+\s*\n+|\s*(?:---\s*)?)?(?:```(?:json)?\s*)?(?:\*{1,2}|_{1,2}|`)?\bACTION:\s*(?:\*{1,2}|_{1,2}|`)?\s*\{[^\n]*\}(?:\s*```)?/gi, '')
    .replace(/(?:\n?\s*---+\s*\n+)?\s*(?:\*{1,2}|_{1,2}|`)?\bACTION:\s*(?:\*{1,2}|_{1,2}|`)?\s*\{[\s\S]*$/gi, '')
    .trim();

  const lines = cleanedText.split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trimStart().startsWith('```')) {
      const lang = line.trimStart().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      elements.push(
        <pre
          key={key++}
          className="my-2 overflow-x-auto rounded-lg bg-black/40 p-3 text-sm leading-relaxed"
        >
          <code className="text-emerald-400">{codeLines.join('\n')}</code>
          {lang && (
            <span className="mt-1 block text-[10px] uppercase tracking-wider text-zinc-500">
              {lang}
            </span>
          )}
        </pre>,
      );
      continue;
    }

    // Markdown headings (#, ##, ###)
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2];
      elements.push(
        <h3
          key={key++}
          className={`mt-2.5 mb-1 font-bold text-white ${
            level === 1 ? 'text-base' : level === 2 ? 'text-sm' : 'text-[13px]'
          }`}
        >
          {inlineMarkdown(content)}
        </h3>,
      );
      i++;
      continue;
    }

    // Markdown table (| a | b |)
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\s*\|[\s\-:|]+\|\s*$/.test(lines[i + 1])) {
      /**
       * Splits a pipe-delimited Markdown table row into trimmed cell strings.
       */
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headers = parseRow(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      elements.push(
        <div key={key++} className="my-2 overflow-x-auto rounded-lg border border-zinc-700/80">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-900/80 text-zinc-300">
              <tr>
                {headers.map((h, idx) => (
                  <th key={idx} className="px-2.5 py-1.5 font-semibold border-b border-zinc-700">
                    {inlineMarkdown(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-700/50">
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className="bg-black/15">
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="px-2.5 py-1.5 text-zinc-200">
                      {inlineMarkdown(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Horizontal rule
    if (/^\s*---+\s*$/.test(line)) {
      elements.push(<hr key={key++} className="my-2 border-zinc-700/70" />);
      i++;
      continue;
    }

    // Unordered list item
    if (/^[\s]*[-*]\s/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[\s]*[-*]\s/.test(lines[i])) {
        items.push(lines[i].replace(/^[\s]*[-*]\s/, ''));
        i++;
      }
      elements.push(
        <ul key={key++} className="my-1 list-disc space-y-0.5 pl-5">
          {items.map((item, idx) => (
            <li key={idx}>{inlineMarkdown(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list item
    if (/^[\s]*\d+\.\s/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[\s]*\d+\.\s/.test(lines[i])) {
        items.push(lines[i].replace(/^[\s]*\d+\.\s/, ''));
        i++;
      }
      elements.push(
        <ol key={key++} className="my-1 list-decimal space-y-0.5 pl-5">
          {items.map((item, idx) => (
            <li key={idx}>{inlineMarkdown(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Empty line → spacing
    if (line.trim() === '') {
      i++;
      continue;
    }

    // Regular paragraph
    elements.push(
      <p key={key++} className="my-1">
        {inlineMarkdown(line)}
      </p>,
    );
    i++;
  }

  return <>{elements}</>;
}

/**
 * Parses inline Markdown formatting (`code`, `**bold**`, and `*italic*`)
 * within a single line of text.
 */
function inlineMarkdown(text: string): React.ReactNode {
  // Split by bold and inline code markers
  const parts: React.ReactNode[] = [];
  // Regex: (`code`) or (**bold**) or (*bold*)
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`')) {
      parts.push(
        <code
          key={match.index}
          className="rounded bg-black/30 px-1 py-0.5 text-sm text-amber-300"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**')) {
      parts.push(<strong key={match.index}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*')) {
      parts.push(<em key={match.index}>{token.slice(1, -1)}</em>);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.length === 1 ? parts[0] : <>{parts}</>;
}

// ---------------------------------------------------------------------------
// Animated typing dots
// ---------------------------------------------------------------------------

/**
 * Renders three staggered bouncing dots while waiting for the first streaming
 * token or status update from the AI assistant.
 */
function TypingIndicator() {
  return (
    <div className="flex items-end gap-3 px-4 py-2">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-700">
        <Bot size={16} className="text-zinc-300" />
      </div>
      <div className="rounded-2xl rounded-bl-md bg-zinc-800 px-4 py-3">
        <div className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-zinc-400" />
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-zinc-400 [animation-delay:150ms]" />
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-zinc-400 [animation-delay:300ms]" />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Chat Page
// ---------------------------------------------------------------------------

interface StagedChatAttachment {
  id: string;
  file: File;
  name: string;
  kind: 'image' | 'pdf';
  sizeLabel: string;
  previewUrl?: string;
}

const MAX_CHAT_FILE_BYTES = 4 * 1024 * 1024;
const MAX_CHAT_FILES = 3;

function formatAttachmentBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function compressChatImageIfNeeded(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= 1.8 * 1024 * 1024 || file.type === 'image/gif') {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const cleanName = file.name.replace(/\.[^.]+$/, '') || 'photo';
            resolve(new File([blob], `${cleanName}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.85
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

function parseSavedMessageAttachments(raw: string): {
  badges: Array<{ kind: 'image' | 'pdf'; name: string }>;
  body: string;
} {
  const lines = (raw || '').split('\n');
  const badges: Array<{ kind: 'image' | 'pdf'; name: string }> = [];
  let idx = 0;
  while (idx < lines.length) {
    const imgMatch = lines[idx].match(/^\[Attached Photo:\s*(.+?)\]$/);
    const pdfMatch = lines[idx].match(/^\[Attached PDF:\s*(.+?)\]$/);
    if (imgMatch) {
      badges.push({ kind: 'image', name: imgMatch[1].trim() });
      idx++;
    } else if (pdfMatch) {
      badges.push({ kind: 'pdf', name: pdfMatch[1].trim() });
      idx++;
    } else {
      break;
    }
  }
  const body = lines.slice(idx).join('\n').replace(/^\n+/, '');
  return { badges, body };
}

/**
 * Interactive AI Assistant chat interface with persona switching, paginated
 * Supabase message history, optimistic message bubbles, voice transcription,
 * photo/PDF attachments, and live token streaming.
 */
export default function ChatPage() {
  const supabase = createClient();
  const { authReady, currentUser, isFeatureEnabled } = useNavigation();
  const attachmentsEnabled = isFeatureEnabled('vision_scanner');

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [historySearch, setHistorySearch] = useState('');
  const [showDesktopHistory, setShowDesktopHistory] = useState(true);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmClearChat, setConfirmClearChat] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState<string>('');
  const [streamingReply, setStreamingReply] = useState<string>('');
  const [persona, setPersona] = useState<Persona>('executive-assistant');
  const [initialLoading, setInitialLoading] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [stagedFiles, setStagedFiles] = useState<StagedChatAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const stagedFilesRef = useRef<StagedChatAttachment[]>([]);
  const suppressAutoScrollRef = useRef(false);

  useEffect(() => {
    stagedFilesRef.current = stagedFiles;
  }, [stagedFiles]);

  useEffect(() => {
    return () => {
      for (const item of stagedFilesRef.current) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  useEffect(() => {
    if (!attachmentsEnabled && stagedFiles.length > 0) {
      for (const item of stagedFiles) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
      setStagedFiles([]);
      setAttachmentError(null);
    }
    if (!attachmentsEnabled) {
      setAttachMenuOpen(false);
    }
  }, [attachmentsEnabled, stagedFiles]);

  useEffect(() => {
    if (!attachMenuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setAttachMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAttachMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [attachMenuOpen]);

  // Auto-scroll only the internal chat scrollbox (never the outer <main> header)
  useEffect(() => {
    if (suppressAutoScrollRef.current) {
      suppressAutoScrollRef.current = false;
      return;
    }
    const el = messagesContainerRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }
  }, [messages, loading]);

  // Load saved chat sessions list on mount while keeping current view a fresh New Chat
  useEffect(() => {
    let active = true;
    async function loadSessions() {
      const uid = currentUser?.id || (await supabase.auth.getUser()).data.user?.id;
      if (!active) return;
      if (!uid) {
        if (authReady) setSessionsLoading(false);
        return;
      }

      const { data, error } = await supabase
        .from('chat_sessions')
        .select('id, user_id, title, persona, created_at, updated_at')
        .eq('user_id', uid)
        .order('updated_at', { ascending: false })
        .limit(100);

      if (!active) return;
      if (!error && data) {
        setSessions(data as ChatSession[]);
      }
      setSessionsLoading(false);
    }

    loadSessions();
    return () => {
      active = false;
    };
  }, [supabase, authReady, currentUser?.id]);

  /** Loads messages strictly belonging to `sessionId` (isolated per conversation). */
  const selectSession = useCallback(
    async (session: ChatSession) => {
      setActiveSessionId(session.id);
      setPersona((session.persona as Persona) || 'executive-assistant');
      setInitialLoading(true);
      setHasOlderMessages(false);
      setMobileHistoryOpen(false);
      setStreamingReply('');
      setStatusText('');

      try {
        const uid = currentUser?.id || (await supabase.auth.getUser()).data.user?.id;
        if (!uid) return;

        const PAGE_SIZE = 60;
        const { data, error } = await supabase
          .from('chat_messages')
          .select('id, user_id, session_id, role, content, persona, created_at')
          .eq('user_id', uid)
          .eq('session_id', session.id)
          .order('created_at', { ascending: false })
          .limit(PAGE_SIZE + 1);

        if (!error && data) {
          const rows = data as ChatMessage[];
          setHasOlderMessages(rows.length > PAGE_SIZE);
          setMessages(rows.slice(0, PAGE_SIZE).reverse());
        }
      } finally {
        setInitialLoading(false);
      }
    },
    [currentUser?.id, supabase]
  );

  /** Resets the composer and message area into a completely fresh, non-cumulative New Chat. */
  const startNewChat = useCallback(() => {
    setActiveSessionId(null);
    setMessages([]);
    setHasOlderMessages(false);
    setStreamingReply('');
    setStatusText('');
    setMobileHistoryOpen(false);
    setTimeout(() => inputRef.current?.focus(), 50);
  }, []);

  /** Persists a renamed chat session title. */
  const handleSaveRename = useCallback(
    async (sessionId: string) => {
      const nextTitle = renameDraft.trim().slice(0, 80);
      setRenamingSessionId(null);
      if (!nextTitle) return;

      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, title: nextTitle } : s))
      );
      await supabase
        .from('chat_sessions')
        .update({ title: nextTitle })
        .eq('id', sessionId);
    },
    [renameDraft, supabase]
  );

  /** Deletes one saved chat session (and its cascaded messages) without touching other chats. */
  const handleDeleteSession = useCallback(
    async (sessionId: string, e?: React.MouseEvent) => {
      e?.stopPropagation();
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
        setMessages([]);
        setHasOlderMessages(false);
      }
      await supabase.from('chat_sessions').delete().eq('id', sessionId);
    },
    [activeSessionId, supabase]
  );

  // -------------------------------------------------------------------------
  // History Pagination & Message Persistence Helpers
  // -------------------------------------------------------------------------

  /**
   * Loads the next older page of messages inside the currently selected session.
   */
  const loadOlderMessages = useCallback(async () => {
    if (loadingOlder || !hasOlderMessages || messages.length === 0 || !activeSessionId) return;
    setLoadingOlder(true);
    try {
      const uid = currentUser?.id || (await supabase.auth.getUser()).data.user?.id;
      if (!uid) return;

      const PAGE_SIZE = 60;
      const oldestCreatedAt = messages[0]?.created_at;
      if (!oldestCreatedAt) return;

      const { data, error } = await supabase
        .from('chat_messages')
        .select('id, user_id, session_id, role, content, persona, created_at')
        .eq('user_id', uid)
        .eq('session_id', activeSessionId)
        .lt('created_at', oldestCreatedAt)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE + 1);

      if (!error && data) {
        const rows = data as ChatMessage[];
        setHasOlderMessages(rows.length > PAGE_SIZE);
        const olderBatch = rows.slice(0, PAGE_SIZE).reverse();
        if (olderBatch.length > 0) {
          suppressAutoScrollRef.current = true;
          setMessages((prev) => [...olderBatch, ...prev]);
        }
      }
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder, hasOlderMessages, messages, activeSessionId, currentUser?.id, supabase]);

  /**
   * Ensures a `chat_sessions` row exists (creating one automatically on the first
   * user prompt in a New Chat) and persists a message tied exclusively to that session.
   */
  const ensureSessionAndSaveMessage = useCallback(
    async (
      sessionId: string | null,
      role: 'user' | 'assistant',
      content: string,
      firstPromptForTitle?: string
    ): Promise<{ sessionId: string | null; message: ChatMessage | null }> => {
      const uid = currentUser?.id || (await supabase.auth.getUser()).data.user?.id;
      if (!uid) return { sessionId, message: null };

      let resolvedSessionId = sessionId;
      const nowIso = new Date().toISOString();

      if (!resolvedSessionId) {
        const title = deriveChatSessionTitle(firstPromptForTitle || content);
        const { data: createdSession, error: sErr } = await supabase
          .from('chat_sessions')
          .insert({
            user_id: uid,
            title,
            persona,
            created_at: nowIso,
            updated_at: nowIso,
          })
          .select('*')
          .single();

        if (!sErr && createdSession) {
          resolvedSessionId = createdSession.id;
          setActiveSessionId(createdSession.id);
          setSessions((prev) => [createdSession as ChatSession, ...prev]);
        }
      } else {
        await supabase
          .from('chat_sessions')
          .update({ updated_at: nowIso, persona })
          .eq('id', resolvedSessionId);
        setSessions((prev) => {
          const updated = prev.map((s) =>
            s.id === resolvedSessionId ? { ...s, updated_at: nowIso, persona } : s
          );
          return [...updated].sort(
            (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
          );
        });
      }

      const { data: savedRow, error: mErr } = await supabase
        .from('chat_messages')
        .insert({
          user_id: uid,
          session_id: resolvedSessionId,
          role,
          content,
          persona,
        })
        .select()
        .single();

      if (mErr) {
        console.error('Failed to save message:', mErr);
        return { sessionId: resolvedSessionId, message: null };
      }
      return { sessionId: resolvedSessionId, message: savedRow as ChatMessage };
    },
    [currentUser?.id, supabase, persona]
  );

  const handleStageFiles = useCallback(
    async (fileList: FileList | File[] | null) => {
      if (!fileList || !attachmentsEnabled) return;
      setAttachmentError(null);
      const candidates = Array.from(fileList);
      if (candidates.length === 0) return;

      const availableSlots = MAX_CHAT_FILES - stagedFiles.length;
      if (availableSlots <= 0) {
        setAttachmentError(`You can attach up to ${MAX_CHAT_FILES} files per message.`);
        return;
      }

      const nextItems: StagedChatAttachment[] = [];
      let runningBytes = stagedFiles.reduce((acc, item) => acc + item.file.size, 0);

      for (const rawFile of candidates.slice(0, availableSlots)) {
        const lowerName = rawFile.name.toLowerCase();
        const isPdf = rawFile.type === 'application/pdf' || lowerName.endsWith('.pdf');
        const isImage =
          rawFile.type.startsWith('image/') ||
          /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(lowerName);

        if (!isPdf && !isImage) {
          setAttachmentError('Unsupported file type. Attach a PDF document or an image.');
          continue;
        }

        const processedFile = isImage ? await compressChatImageIfNeeded(rawFile) : rawFile;
        if (processedFile.size > MAX_CHAT_FILE_BYTES) {
          setAttachmentError(
            `"${rawFile.name}" is over 4 MB${isPdf ? ' (PDF upload limit is 4 MB)' : ''}.`
          );
          continue;
        }
        if (runningBytes + processedFile.size > MAX_CHAT_FILE_BYTES + 256 * 1024) {
          setAttachmentError('Combined attachments cannot exceed 4 MB.');
          break;
        }

        runningBytes += processedFile.size;
        nextItems.push({
          id: crypto.randomUUID(),
          file: processedFile,
          name: processedFile.name,
          kind: isPdf ? 'pdf' : 'image',
          sizeLabel: formatAttachmentBytes(processedFile.size),
          previewUrl: isImage ? URL.createObjectURL(processedFile) : undefined,
        });
      }

      if (nextItems.length > 0) {
        setStagedFiles((prev) => [...prev, ...nextItems]);
      }
    },
    [attachmentsEnabled, stagedFiles]
  );

  const removeStagedFile = useCallback((id: string) => {
    setStagedFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  }, []);

  /**
   * Sends a user message inside the active chat session (auto-creating a new
   * saved chat session on the first message), keeping history isolated per chat.
   */
  const handleSend = useCallback(
    async (e?: FormEvent, quickText?: string) => {
      e?.preventDefault();
      const rawText = (quickText ?? input).trim();
      const filesToSend = quickText ? [] : stagedFiles;
      if ((!rawText && filesToSend.length === 0) || loading) return;

      const aiPromptText =
        rawText ||
        `Please analyze the attached ${
          filesToSend.some((f) => f.kind === 'pdf') ? 'PDF/file' : 'photo'
        } and summarize the key points or help me turn it into actions.`;

      const badgeHeader = filesToSend
        .map((f) => (f.kind === 'pdf' ? `[Attached PDF: ${f.name}]` : `[Attached Photo: ${f.name}]`))
        .join('\n');
      const storedDisplayContent = badgeHeader
        ? rawText
          ? `${badgeHeader}\n${rawText}`
          : badgeHeader
        : rawText;

      if (!quickText) {
        setInput('');
        setAttachmentError(null);
        for (const item of stagedFiles) {
          if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        }
        setStagedFiles([]);
      }
      setLoading(true);
      setStatusText(
        filesToSend.length > 0 ? 'Uploading attachment & analyzing...' : 'Thinking & loading context...'
      );
      setStreamingReply('');

      const optimisticUser: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        content: storedDisplayContent,
        session_id: activeSessionId,
        created_at: new Date().toISOString(),
        persona,
      } as ChatMessage;
      setMessages((prev) => [...prev, optimisticUser]);

      let targetSessionId = activeSessionId;

      try {
        // 1. Save user message (creates new chat session cleanly if starting fresh)
        const { sessionId: ensuredId, message: savedUser } = await ensureSessionAndSaveMessage(
          targetSessionId,
          'user',
          storedDisplayContent,
          rawText || filesToSend[0]?.name || 'Attachment analysis'
        );
        targetSessionId = ensuredId;

        if (savedUser) {
          setMessages((prev) =>
            prev.map((m) => (m.id === optimisticUser.id ? savedUser : m))
          );
        }

        // 2. Keep last 16 turns of THIS chat only (sending clean prompt for final turn)
        const priorTurns = messages.slice(-15).map((m) => ({
          role: m.role,
          content: m.content,
        }));
        const recentMessages = [
          ...priorTurns,
          { role: 'user', content: aiPromptText },
        ];

        // 3. Call streaming AI agent (with binary files when attached)
        const result = await streamAiChat({
          messages: recentMessages,
          persona,
          attachments: filesToSend.map((f) => f.file),
          onStatus: (s) => setStatusText(s),
          onDelta: (partial) => setStreamingReply(partial),
        });

        setStreamingReply('');
        setStatusText('');

        // 4. Save assistant response into the same isolated session
        const { message: savedAssistant } = await ensureSessionAndSaveMessage(
          targetSessionId,
          'assistant',
          result.reply
        );
        const assistantMsg: ChatMessage = {
          ...(savedAssistant ?? {
            id: crypto.randomUUID(),
            role: 'assistant',
            content: result.reply,
            session_id: targetSessionId,
            created_at: new Date().toISOString(),
            persona,
          }),
          action: result.action || null,
        } as ChatMessage;

        setMessages((prev) => [...prev, assistantMsg]);
      } catch (err: unknown) {
        setStreamingReply('');
        setStatusText('');
        const errorContent =
          err instanceof Error ? err.message : 'Something went wrong. Please try again.';
        const errorMsg: ChatMessage = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: `Error: ${errorContent}`,
          session_id: targetSessionId,
          created_at: new Date().toISOString(),
          persona,
        } as ChatMessage;
        setMessages((prev) => [...prev, errorMsg]);
      } finally {
        setLoading(false);
        inputRef.current?.focus();
      }
    },
    [input, stagedFiles, loading, messages, persona, activeSessionId, ensureSessionAndSaveMessage]
  );

  /**
   * Deletes the currently open chat session (or clears the unsaved draft back to New Chat).
   */
  const handleClearCurrentChat = useCallback(async () => {
    if (!activeSessionId) {
      setMessages([]);
      setConfirmClearChat(false);
      return;
    }
    setConfirmClearChat(false);
    await handleDeleteSession(activeSessionId);
  }, [activeSessionId, handleDeleteSession]);

  const filteredSessions = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => s.title.toLowerCase().includes(q));
  }, [sessions, historySearch]);

  const groupedSessions = useMemo(
    () => groupChatSessionsByRecency(filteredSessions),
    [filteredSessions]
  );

  /**
   * Submits the chat message when `Enter` is pressed without `Shift`, while
   * preserving `Shift+Enter` for multiline input.
   */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  /**
   * Formats an ISO timestamp into a localized `HH:MM` label for message bubbles.
   */
  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  // ------ render ------

  const historyListContent = (
    <div className="flex h-full flex-col bg-zinc-950/90">
      <div className="shrink-0 p-3 border-b border-zinc-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={startNewChat}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-3 py-2 text-xs font-bold text-white shadow-sm transition"
          >
            <Plus size={14} />
            <span>New Chat</span>
          </button>
          {mobileHistoryOpen && (
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(false)}
              aria-label="Close chats"
              className="md:hidden flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800 text-zinc-300 hover:text-white"
            >
              <X size={16} />
            </button>
          )}
        </div>
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Search saved chats..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-8 pr-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-4">
        {sessionsLoading ? (
          <div className="space-y-2 p-2">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="h-9 rounded-lg bg-zinc-900 animate-pulse" />
            ))}
          </div>
        ) : groupedSessions.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-zinc-500">
            {historySearch ? 'No matching chats.' : 'Your past conversations will appear here.'}
          </p>
        ) : (
          groupedSessions.map((group) => (
            <div key={group.label} className="space-y-1">
              <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                {group.label}
              </p>
              {group.sessions.map((s) => {
                const isActive = activeSessionId === s.id;
                const isEditing = renamingSessionId === s.id;
                return (
                  <div
                    key={s.id}
                    onClick={() => {
                      if (!isEditing) selectSession(s);
                    }}
                    className={`group flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 text-xs cursor-pointer transition ${
                      isActive
                        ? 'bg-blue-600/20 text-blue-200 border border-blue-500/30'
                        : 'text-zinc-300 hover:bg-zinc-900 border border-transparent'
                    }`}
                  >
                    {isEditing ? (
                      <div
                        className="flex flex-1 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          dir="auto"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveRename(s.id);
                            if (e.key === 'Escape') setRenamingSessionId(null);
                          }}
                          autoFocus
                          className="min-w-0 flex-1 rounded bg-zinc-800 px-1.5 py-0.5 text-xs text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveRename(s.id)}
                          className="p-1 text-emerald-400 hover:text-emerald-300"
                        >
                          <Check size={12} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <span dir="auto" className="min-w-0 flex-1 truncate font-medium">
                          {s.title}
                        </span>
                        <div className="flex items-center gap-0.5 opacity-90 lg:opacity-0 lg:group-hover:opacity-100 transition shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenamingSessionId(s.id);
                              setRenameDraft(s.title);
                            }}
                            aria-label="Rename chat"
                            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-zinc-800"
                          >
                            <Edit3 size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteSession(s.id, e)}
                            aria-label="Delete chat"
                            className="p-1 rounded text-zinc-400 hover:text-rose-400 hover:bg-zinc-800"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="h-[calc(100dvh-11rem)] lg:h-[calc(100dvh-3.5rem)] flex rounded-2xl border border-zinc-800 bg-zinc-950/70 overflow-hidden shadow-xl text-zinc-100 relative">
      {/* Desktop Collapsible Chats Sidebar */}
      {showDesktopHistory && (
        <aside className="hidden md:block w-64 shrink-0 border-r border-zinc-800 h-full overflow-hidden">
          {historyListContent}
        </aside>
      )}

      {/* Mobile Slide-Over Chats Drawer */}
      {mobileHistoryOpen && (
        <>
          <div
            data-passive-overlay="true"
            className="fixed inset-0 z-[55] bg-black/70 backdrop-blur-sm md:hidden"
            onClick={() => setMobileHistoryOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 z-[60] w-72 max-w-[82vw] h-[100dvh] border-r border-zinc-800 shadow-lg md:hidden">
            {historyListContent}
          </aside>
        </>
      )}

      {/* Main Active Chat Column */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* ---- Header ---- */}
        <header className="shrink-0 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-zinc-800 bg-zinc-950/80 px-3 py-2.5 backdrop-blur-md sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setShowDesktopHistory((prev) => !prev)}
                title={showDesktopHistory ? 'Hide chats list' : 'Show chats list'}
                className="hidden md:flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800 transition"
              >
                <PanelLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => setMobileHistoryOpen(true)}
                className="md:hidden inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
              >
                <History size={14} className="text-blue-400" />
                <span>Chats</span>
                {sessions.length > 0 && (
                  <span className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-400">
                    {sessions.length}
                  </span>
                )}
              </button>

              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-sm">
                <Bot size={17} />
              </div>
              <h1 className="text-sm sm:text-base font-semibold tracking-tight truncate">
                {activeSessionId
                  ? sessions.find((s) => s.id === activeSessionId)?.title || 'Saved Chat'
                  : 'New Chat'}
              </h1>
            </div>

            <div className="flex items-center gap-1.5 sm:hidden shrink-0">
              <button
                type="button"
                onClick={startNewChat}
                title="New Chat"
                className="flex items-center gap-1 rounded-lg bg-blue-600/20 border border-blue-500/40 px-2 py-1.5 text-[11px] font-bold text-blue-200"
              >
                <Plus size={13} />
                <span>New</span>
              </button>
              {activeSessionId && (
                confirmClearChat ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleClearCurrentChat}
                      className="rounded-lg bg-red-600 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-red-500"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearChat(false)}
                      className="rounded-lg bg-zinc-800 px-2 py-1.5 text-[11px] text-zinc-300"
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(true)}
                    title="Delete chat"
                    aria-label="Delete chat"
                    className="flex items-center justify-center h-9 w-9 rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition hover:bg-zinc-800 hover:text-red-400"
                  >
                    <Trash2 size={14} />
                  </button>
                )
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 justify-between sm:justify-end">
            {/* Persona Switcher */}
            <div className="flex flex-1 sm:flex-none items-center justify-around sm:justify-start gap-0.5 sm:gap-1 rounded-xl border border-zinc-800 bg-zinc-900/80 p-0.5 overflow-x-auto">
              {PERSONA_OPTIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPersona(p.id)}
                  className={`flex-1 sm:flex-none rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition ${
                    persona === p.id
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={startNewChat}
              className="hidden sm:flex items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-600/20 hover:bg-blue-600/30 px-2.5 py-1.5 text-xs font-semibold text-blue-200 transition shrink-0"
            >
              <Plus size={14} />
              <span>New Chat</span>
            </button>

            {activeSessionId && (
              confirmClearChat ? (
                <div className="hidden sm:flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleClearCurrentChat}
                    className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-red-500"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(false)}
                    className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearChat(true)}
                  title="Delete this chat"
                  aria-label="Delete this chat"
                  className="hidden sm:flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 text-xs text-zinc-400 transition hover:bg-zinc-800 hover:text-red-400 hover:border-zinc-700 shrink-0"
                >
                  <Trash2 size={14} />
                </button>
              )
            )}
          </div>
        </header>

        {/* ---- Messages ---- */}
        <div ref={messagesContainerRef} className="flex-1 min-h-0 overflow-y-auto px-2 py-4 sm:px-4">
          <div className="mx-auto max-w-4xl space-y-2">
            {initialLoading ? (
              <div className="flex items-center justify-center py-32">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-blue-500" />
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-4 pt-8 pb-8 sm:py-16 text-center text-zinc-500">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-zinc-900 border border-zinc-800">
                <Sparkles size={28} className="text-blue-500" />
              </div>
              <div className="space-y-1">
                <p className="text-lg font-medium text-zinc-200">
                  Evolve Autonomous AI Agent
                </p>
                <p className="max-w-md text-xs sm:text-sm text-zinc-400">
                  Ask anything, remember long-term study habits, search the live web, or manage tasks & finances directly.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-xl w-full pt-2">
                {CHAT_STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => handleSend(undefined, starter)}
                    className="text-left px-3.5 py-2.5 rounded-xl border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-800/80 hover:border-blue-500/40 text-xs text-zinc-300 transition flex items-center gap-2"
                  >
                    <Zap size={13} className="text-blue-400 shrink-0" />
                    <span className="line-clamp-2">{starter}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {hasOlderMessages && (
                <div className="flex justify-center pb-2">
                  <button
                    type="button"
                    onClick={loadOlderMessages}
                    disabled={loadingOlder}
                    className="rounded-full border border-zinc-800 bg-zinc-900/80 px-3.5 py-1 text-[11px] font-medium text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-50 transition"
                  >
                    {loadingOlder ? 'Loading earlier messages...' : 'Load earlier messages'}
                  </button>
                </div>
              )}
              {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex items-end gap-3 ${isUser ? 'flex-row-reverse' : ''}`}
                >
                  {/* Avatar */}
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${isUser
                        ? 'bg-gradient-to-br from-blue-600 to-blue-500'
                        : 'bg-zinc-700'
                      }`}
                  >
                    {isUser ? (
                      <User size={16} className="text-white" />
                    ) : (
                      <Bot size={16} className="text-zinc-300" />
                    )}
                  </div>

                  {/* Bubble */}
                  <div
                    className={`group relative max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed sm:max-w-[70%] ${isUser
                        ? 'rounded-br-md bg-blue-600 text-white'
                        : 'rounded-bl-md bg-zinc-800 text-zinc-100'
                      }`}
                  >
                    {isUser ? (
                      (() => {
                        const { badges, body } = parseSavedMessageAttachments(msg.content);
                        return (
                          <div className="space-y-2">
                            {badges.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {badges.map((b, bIdx) => (
                                  <span
                                    key={`${b.name}-${bIdx}`}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-black/20 px-2.5 py-1 text-xs font-medium text-blue-100"
                                  >
                                    {b.kind === 'pdf' ? (
                                      <FileText size={13} strokeWidth={1.75} className="shrink-0" />
                                    ) : (
                                      <ImagePlus size={13} strokeWidth={1.75} className="shrink-0" />
                                    )}
                                    <span className="max-w-[180px] truncate">{b.name}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                            {body && <p dir="auto" className="whitespace-pre-wrap">{body}</p>}
                          </div>
                        );
                      })()
                    ) : (
                      <>
                        <div dir="auto" className="prose-invert">{renderMarkdown(msg.content)}</div>
                        {msg.action && msg.action.success && (
                          <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-300">
                            <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
                            <span>
                              <strong>Action Executed:</strong> {msg.action.message}
                            </span>
                          </div>
                        )}
                      </>
                    )}

                    {/* Timestamp */}
                    {msg.created_at && (
                      <span
                        className={`mt-1 block text-[10px] ${isUser ? 'text-blue-200' : 'text-zinc-500'
                          }`}
                      >
                        {formatTime(msg.created_at)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            </>
          )}

          {loading && streamingReply && (
            <div className="flex items-end gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-700">
                <Bot size={16} className="text-zinc-300" />
              </div>
              <div
                dir="auto"
                className="max-w-[80%] rounded-2xl rounded-bl-md bg-zinc-800 px-4 py-2.5 text-sm leading-relaxed text-zinc-100 sm:max-w-[70%]"
              >
                <div className="prose-invert">{renderMarkdown(streamingReply)}</div>
              </div>
            </div>
          )}

          {loading && !streamingReply && (
            <div className="space-y-1">
              {statusText && (
                <p className="pl-11 text-[11px] font-mono text-indigo-400 animate-pulse">
                  {statusText}
                </p>
              )}
              <TypingIndicator />
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* ---- Input ---- */}
      <footer className="shrink-0 border-t border-zinc-800 bg-zinc-950/95 px-2.5 pt-2.5 pb-6 lg:pb-2.5 backdrop-blur-md sm:px-4">
        {attachmentError && (
          <div className="mx-auto mb-2 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
            <span>{attachmentError}</span>
            <button
              type="button"
              onClick={() => setAttachmentError(null)}
              aria-label="Dismiss attachment notice"
              className="rounded p-0.5 text-rose-300 hover:bg-rose-500/20"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {stagedFiles.length > 0 && (
          <div className="mx-auto mb-2 flex max-w-3xl flex-wrap items-center gap-2">
            {stagedFiles.map((item) => (
              <div
                key={item.id}
                className="flex max-w-full items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200"
              >
                {item.kind === 'image' && item.previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.previewUrl}
                    alt={item.name}
                    className="h-7 w-7 shrink-0 rounded-md object-cover border border-zinc-700"
                  />
                ) : (
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-rose-500/15 text-rose-300">
                    <FileText size={14} strokeWidth={1.75} />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="max-w-[140px] truncate font-medium text-zinc-100 sm:max-w-[200px]">
                    {item.name}
                  </p>
                  <p className="text-[10px] text-zinc-400">
                    {item.kind === 'pdf' ? 'PDF' : 'Photo'} · {item.sizeLabel}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeStagedFile(item.id)}
                  aria-label={`Remove ${item.name}`}
                  className="ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
        )}

        <form
          onSubmit={handleSend}
          className="mx-auto flex max-w-3xl items-end gap-1.5 sm:gap-2"
        >
          {attachmentsEnabled && (
            <>
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handleStageFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void handleStageFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={pdfInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => {
                  void handleStageFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <div ref={attachMenuRef} className="relative shrink-0">
                {attachMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Attachment options"
                    className="absolute bottom-full left-0 z-30 mb-2 w-48 overflow-hidden rounded-xl border border-zinc-700/80 bg-zinc-900 p-1.5 shadow-xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        cameraInputRef.current?.click();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 hover:text-white"
                    >
                      <Camera size={15} strokeWidth={1.75} className="shrink-0 text-zinc-400" />
                      <span>Take photo</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        photoInputRef.current?.click();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 hover:text-white"
                    >
                      <ImagePlus size={15} strokeWidth={1.75} className="shrink-0 text-zinc-400" />
                      <span>Photo library</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        pdfInputRef.current?.click();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 hover:text-white"
                    >
                      <FileText size={15} strokeWidth={1.75} className="shrink-0 text-zinc-400" />
                      <span>PDF document</span>
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setAttachMenuOpen((prev) => !prev)}
                  disabled={loading || stagedFiles.length >= MAX_CHAT_FILES}
                  title="Attach camera photo, image, or PDF"
                  aria-label="Add attachment"
                  aria-expanded={attachMenuOpen}
                  aria-haspopup="menu"
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition disabled:opacity-40 sm:h-11 sm:w-11 ${
                    attachMenuOpen
                      ? 'border-blue-500/60 bg-zinc-800 text-white'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-zinc-600 hover:bg-zinc-800 hover:text-white'
                  }`}
                >
                  <Plus
                    size={18}
                    strokeWidth={1.9}
                    className={`transition-transform duration-150 ${attachMenuOpen ? 'rotate-45' : ''}`}
                  />
                </button>
              </div>
            </>
          )}

          <VoiceRecorderButton
            onTranscribed={(text) => {
              setInput((prev) => (prev ? `${prev} ${text}` : text));
            }}
            disabled={loading}
            className="!h-9 !w-9 sm:!h-11 sm:!w-11"
          />
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={(e) => {
              if (!attachmentsEnabled) return;
              const items = e.clipboardData?.files;
              if (items && items.length > 0) {
                const hasSupported = Array.from(items).some(
                  (f) => f.type.startsWith('image/') || f.type === 'application/pdf'
                );
                if (hasSupported) {
                  e.preventDefault();
                  void handleStageFiles(items);
                }
              }
            }}
            placeholder={
              stagedFiles.length > 0
                ? 'Instructions for file (optional)...'
                : 'Message or attach...'
            }
            aria-label="Chat message"
            rows={1}
            className="max-h-32 min-h-[40px] sm:min-h-[44px] min-w-0 flex-1 resize-none rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 sm:py-2.5 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-blue-600 focus:ring-1 focus:ring-blue-600 sm:px-3.5"
            disabled={loading}
          />
          <button
            type="submit"
            aria-label="Send message"
            title="Send message"
            disabled={loading || (!input.trim() && stagedFiles.length === 0)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white transition hover:bg-blue-500 disabled:opacity-40 disabled:hover:bg-blue-600 active:scale-95 sm:h-11 sm:w-11"
          >
            <Send size={18} aria-hidden="true" />
          </button>
        </form>
        <p className="mx-auto mt-1.5 max-w-3xl text-center text-[10px] text-zinc-500">
          Each New Chat starts fresh. Past conversations stay saved in Chats.
        </p>
      </footer>
      </div>
    </div>
  );
}
