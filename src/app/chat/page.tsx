'use client';

import { useState, useEffect, useRef, useCallback, FormEvent } from 'react';
import { createClient } from '@/lib/supabase';
import { streamAiChat } from '@/lib/ai-stream-client';
import { ChatMessage } from '@/types';
import {
  Send,
  Trash2,
  Bot,
  User,
  Sparkles,
  CheckCircle2,
  Zap,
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
        <div className="flex items-center gap-1">
          <span className="h-2 w-2 animate-bounce rounded-full bg-zinc-400 [animation-delay:0ms]" />
          <span className="h-2 w-2 animate-bounce rounded-full bg-zinc-400 [animation-delay:150ms]" />
          <span className="h-2 w-2 animate-bounce rounded-full bg-zinc-400 [animation-delay:300ms]" />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Chat Page
// ---------------------------------------------------------------------------

/**
 * Interactive AI Assistant chat interface with persona switching, paginated
 * Supabase message history, optimistic message bubbles, voice transcription,
 * and live token streaming.
 */
export default function ChatPage() {
  const supabase = createClient();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState<string>('');
  const [streamingReply, setStreamingReply] = useState<string>('');
  const [persona, setPersona] = useState<Persona>('executive-assistant');
  const [initialLoading, setInitialLoading] = useState(true);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const suppressAutoScrollRef = useRef(false);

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

  // Load recent chat history on mount (paginated)
  useEffect(() => {
    /**
     * Fetches the most recent `PAGE_SIZE` chat messages for the authenticated
     * user in descending order, reverses them for chronological display, and
     * sets `hasOlderMessages` if an extra row exists.
     */
    async function loadHistory() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          setInitialLoading(false);
          return;
        }

        const PAGE_SIZE = 60;
        const { data, error } = await supabase
          .from('chat_messages')
          .select('id, user_id, role, content, persona, created_at')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(PAGE_SIZE + 1);

        if (error) {
          console.error('Failed to load chat history:', error);
        } else if (data) {
          const rows = data as ChatMessage[];
          setHasOlderMessages(rows.length > PAGE_SIZE);
          setMessages(rows.slice(0, PAGE_SIZE).reverse());
        }
      } catch (err) {
        console.error('Error loading chat history:', err);
      } finally {
        setInitialLoading(false);
      }
    }

    loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // -------------------------------------------------------------------------
  // History Pagination & Message Persistence Helpers
  // -------------------------------------------------------------------------

  /**
   * Loads the next older page of messages created before the earliest message
   * currently in state, suppressing auto-scroll so the viewport stays anchored.
   */
  const loadOlderMessages = useCallback(async () => {
    if (loadingOlder || !hasOlderMessages || messages.length === 0) return;
    setLoadingOlder(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const PAGE_SIZE = 60;
      const oldestCreatedAt = messages[0]?.created_at;
      if (!oldestCreatedAt) return;

      const { data, error } = await supabase
        .from('chat_messages')
        .select('id, user_id, role, content, persona, created_at')
        .eq('user_id', user.id)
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
  }, [loadingOlder, hasOlderMessages, messages, supabase]);

  /**
   * Persists a single `'user'` or `'assistant'` message to `chat_messages`
   * tagged with the active `persona` and returns the inserted database row.
   */
  const saveMessage = useCallback(
    async (role: 'user' | 'assistant', content: string) => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return null;

      const { data, error } = await supabase
        .from('chat_messages')
        .insert({ user_id: user.id, role, content, persona })
        .select()
        .single();

      if (error) {
        console.error('Failed to save message:', error);
        return null;
      }
      return data as ChatMessage;
    },
    [supabase, persona],
  );

  /**
   * Sends a user message (from form input or a quick-starter button), inserts
   * an optimistic bubble, persists it, streams the AI reply via `streamAiChat`,
   * and saves/displays the final assistant message or an error bubble.
   */
  const handleSend = useCallback(
    async (e?: FormEvent, quickText?: string) => {
      e?.preventDefault();
      const text = (quickText ?? input).trim();
      if (!text || loading) return;

      if (!quickText) setInput('');
      setLoading(true);
      setStatusText('Thinking & loading context...');
      setStreamingReply('');

      // Optimistic user bubble
      const optimisticUser: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        content: text,
        created_at: new Date().toISOString(),
        persona,
      } as ChatMessage;
      setMessages((prev) => [...prev, optimisticUser]);

      try {
        // 1. Save user message
        const savedUser = await saveMessage('user', text);
        if (savedUser) {
          setMessages((prev) =>
            prev.map((m) => (m.id === optimisticUser.id ? savedUser : m)),
          );
        }

        // 2. Keep last 16 turns (long-term memory + pgvector RAG handle deep history)
        const recentMessages = [...messages, optimisticUser].slice(-16).map((m) => ({
          role: m.role,
          content: m.content,
        }));

        // 3. Call streaming AI agent
        const result = await streamAiChat({
          messages: recentMessages,
          persona,
          onStatus: (s) => setStatusText(s),
          onDelta: (partial) => setStreamingReply(partial),
        });

        setStreamingReply('');
        setStatusText('');

        // 4. Save assistant response
        const savedAssistant = await saveMessage('assistant', result.reply);
        const assistantMsg: ChatMessage = {
          ...(savedAssistant ?? {
            id: crypto.randomUUID(),
            role: 'assistant',
            content: result.reply,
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
          content: `⚠️ Error: ${errorContent}`,
          created_at: new Date().toISOString(),
          persona,
        } as ChatMessage;
        setMessages((prev) => [...prev, errorMsg]);
      } finally {
        setLoading(false);
        inputRef.current?.focus();
      }
    },
    [input, loading, messages, persona, saveMessage],
  );

  /**
   * Confirms with the user and deletes all persisted `chat_messages` for their
   * account before clearing local message state.
   */
  const handleClearChat = useCallback(async () => {
    if (!confirm('Clear all chat messages? This cannot be undone.')) return;

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        await supabase.from('chat_messages').delete().eq('user_id', user.id);
      }
      setMessages([]);
    } catch (err) {
      console.error('Failed to clear chat:', err);
    }
  }, [supabase]);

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

  return (
    <div className="h-[calc(100dvh-11rem)] lg:h-[calc(100dvh-3.5rem)] flex flex-col rounded-2xl border border-zinc-800 bg-zinc-950/70 overflow-hidden shadow-xl text-zinc-100">
      {/* ---- Header ---- */}
      <header className="shrink-0 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-zinc-800 bg-zinc-950/80 px-3 py-2.5 backdrop-blur-md sm:px-6">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-sm">
              <Bot size={18} />
            </div>
            <h1 className="text-base sm:text-lg font-semibold tracking-tight whitespace-nowrap">
              AI Chat
            </h1>
          </div>

          <button
            onClick={handleClearChat}
            title="Clear chat"
            aria-label="Clear chat"
            className="sm:hidden flex items-center justify-center h-8 w-8 rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition hover:bg-zinc-800 hover:text-red-400"
          >
            <Trash2 size={14} />
          </button>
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

          {/* Clear chat (desktop) */}
          <button
            onClick={handleClearChat}
            title="Clear chat"
            className="hidden sm:flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 text-xs text-zinc-400 transition hover:bg-zinc-800 hover:text-red-400 hover:border-zinc-700"
          >
            <Trash2 size={14} />
            <span>Clear Chat</span>
          </button>
        </div>
      </header>

      {/* ---- Messages ---- */}
      <div ref={messagesContainerRef} className="flex-1 min-h-0 overflow-y-auto px-2 py-4 sm:px-4">
        <div className="mx-auto max-w-3xl space-y-2">
          {initialLoading ? (
            <div className="flex items-center justify-center py-32">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-blue-500" />
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-4 py-16 sm:py-24 text-center text-zinc-500">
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
                      <p dir="auto" className="whitespace-pre-wrap">{msg.content}</p>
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
        <form
          onSubmit={handleSend}
          className="mx-auto flex max-w-3xl items-end gap-2"
        >
          <VoiceRecorderButton
            onTranscribed={(text) => {
              setInput((prev) => (prev ? `${prev} ${text}` : text));
            }}
            disabled={loading}
          />
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type or speak a message..."
            aria-label="Chat message"
            rows={1}
            className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
            disabled={loading}
          />
          <button
            type="submit"
            aria-label="Send message"
            title="Send message"
            disabled={loading || !input.trim()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white transition hover:bg-blue-500 disabled:opacity-40 disabled:hover:bg-blue-600 active:scale-95"
          >
            <Send size={18} aria-hidden="true" />
          </button>
        </form>
        <p className="mx-auto mt-1.5 max-w-3xl text-center text-[10px] text-zinc-500">
          AI Actions can create tasks, log expenses, and update notes directly.
        </p>
      </footer>
    </div>
  );
}
