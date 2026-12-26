import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { fetchUserPlatformData, formatContextPrompt, UserPlatformData } from '@/lib/user-context';
import {
  getProviderKeys,
  runAgentWithTools,
  type ChatAttachmentInput,
  type ChatTurnMessage,
  type RouteStrategy,
} from '@/lib/ai-providers';
import {
  AGENT_TOOLS,
  executeAgentTool,
  type ActionExecuted,
} from '@/lib/agent-tools';
import { safeSecretEqual } from '@/lib/security-utils';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { getActiveAiTrainingPrompt } from '@/lib/ai-training';
import {
  enforcePlatformAccessAndQuota,
  enforcePlatformFeatureAccess,
  getPlatformSettings,
  recordAppError,
} from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// ---------------------------------------------------------------------------
// Dynamic Persona Prompts (personalized per authenticated user)
// ---------------------------------------------------------------------------
/**
 * Returns the tailored system persona instructions for the AI assistant.
 *
 * Maps a persona key (such as `'executive-assistant'`, `'code-reviewer'`,
 * `'creative-brainstormer'`, or `'accountability-coach'`) to its system prompt,
 * falling back to `'executive-assistant'` when omitted or unknown.
 *
 * @param personaKey - Optional persona identifier selected by the client.
 * @param userName - Display name of the current user to personalize the prompt.
 * @returns The persona system prompt string.
 */
function resolvePersonaPrompt(personaKey: string | undefined, userName: string): string {
  const safeName = userName || 'the user';
  const prompts: Record<string, string> = {
    'executive-assistant': `You are ${safeName}'s personal executive AI agent inside the Evolve Life OS platform. You manage tasks, finances, habits, notes, schedules, and long-term goals. Be concise, intelligent, bilingual-aware (English/Arabic), and action-oriented.`,
    'code-reviewer': `You are a senior software engineer helping ${safeName}. Be thorough, spot bugs or edge cases cleanly, suggest improvements, and explain reasoning concisely.`,
    'creative-brainstormer': `You are a creative thinking partner helping ${safeName} brainstorm ideas, think outside the box, and structure study/project plans.`,
    'accountability-coach': `You are a sharp, supportive accountability coach for ${safeName}. Keep them focused on measurable execution, celebrate real progress, and give direct data-backed coaching.`,
  };
  return prompts[personaKey || 'executive-assistant'] ?? prompts['executive-assistant'];
}

const AGENT_DIRECTIVES = `
=== AUTONOMOUS TOOL ENGINE ($0 INTELLIGENCE) ===
You are equipped with real read, research, memory, and database action tools.
1. USE READ TOOLS WHEN NEEDED:
   - Need deeper study notes or concepts from the user's Second Brain? Call search_notes.
   - Need tasks in a specific folder or status? Call get_tasks_and_folders.
   - Need full financial ledger / burn-rate details? Call get_financial_insights.
   - Need real-world facts, formulas, dates, or explanations? Call web_research.
2. LEARN & REMEMBER USER PREFERENCES:
   - Whenever ${'{USER}'} states a durable preference, study habit, goal, exam constraint, or schedule rule (e.g., "I study best at night", "Prefer Arabic flashcards", "My goal is saving $500/mo"), call remember_fact so you remember it permanently.
3. EXECUTE ACTIONS DIRECTLY:
   - When asked to create/update/complete/delete tasks, log income/expenses, check habits, save/append notes, distribute study plans, generate today's schedule, or set a countdown, call the matching tool(s) directly — do NOT ask them to fill forms manually.
4. GROUNDING & HONESTY:
   - Always answer directly from live platform context and tool results. Never invent balances, tasks, or URLs.
5. ATTACHED FILES (IMAGES & PDFS):
   - When the user attaches an image or PDF document, read every visible detail accurately (preserving English and Arabic text, numbers, dates, and tables) and execute requested platform actions (e.g. creating tasks, logging expenses, saving notes, or distributing study schedules).
`;

/**
 * Chooses the AI model routing strategy based on the latest user message.
 *
 * Uses `'long-context'` for long queries or syllabus/summary/review requests,
 * `'reasoning'` for planning, budgeting, coaching, or debugging requests,
 * and `'speed'` for general everyday prompts.
 *
 * @param query - The latest user message text.
 * @returns The selected `RouteStrategy` (`'long-context'`, `'reasoning'`, or `'speed'`).
 */
function chooseRouteStrategy(query: string): RouteStrategy {
  const q = query.toLowerCase();
  if (
    q.length > 600 ||
    /\b(syllabus|summarize|summary|all notes|review|compare|essay|analyze)\b/.test(q)
  ) {
    return 'long-context';
  }
  if (/\b(plan|distribute|budget|strategy|coach|diagnose|debug|why)\b/.test(q)) {
    return 'reasoning';
  }
  return 'speed';
}

/**
 * Fallback parser if a fallback model outputs legacy `ACTION: {...}` or `ACTIONS: [...]` text.
 *
 * Scans `rawReply` for a legacy `ACTION:` or `ACTIONS:` JSON block, strips that block from
 * the visible reply text, and executes up to 6 parsed actions when a valid Supabase client
 * and `userId` are present.
 *
 * Side effects:
 * - Calls `executeAgentTool` for each parsed action, which can read/write database records.
 * - Logs a warning if JSON parsing fails.
 *
 * @param rawReply - Raw text returned by the language model.
 * @param supabase - Authenticated Supabase client (or `null` for unauthenticated calls).
 * @param userId - Authenticated user ID (or `null` when unauthenticated).
 * @param userName - Display name passed to tool execution.
 * @returns Object containing the cleaned user-facing `cleanReply` and any `executed` actions.
 */
async function parseAndExecuteLegacyTextActions(
  rawReply: string,
  supabase: any,
  userId: string | null,
  userName: string
): Promise<{ cleanReply: string; executed: ActionExecuted[] }> {
  let cleanReply = rawReply;
  const executed: ActionExecuted[] = [];

  const actionHeaderRegex =
    /(?:\n?\s*---+\s*\n+|\s*(?:---\s*)?)?(?:```(?:json)?\s*)?(?:\*{1,2}|_{1,2}|`)?\bACTIONS?:\s*(?:\*{1,2}|_{1,2}|`)?\s*([\[{])/i;
  const headerMatch = actionHeaderRegex.exec(rawReply);

  if (!headerMatch || headerMatch.index === undefined) {
    return { cleanReply, executed };
  }

  const openChar = headerMatch[1];
  const closeChar = openChar === '[' ? ']' : '}';
  const jsonStartIdx = headerMatch.index + headerMatch[0].length - 1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let jsonEndIdx = -1;

  for (let i = jsonStartIdx; i < rawReply.length; i++) {
    const ch = rawReply[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === openChar) depth++;
      else if (ch === closeChar) {
        depth--;
        if (depth === 0) {
          jsonEndIdx = i;
          break;
        }
      }
    }
  }

  if (jsonEndIdx > jsonStartIdx) {
    const jsonStr = rawReply.slice(jsonStartIdx, jsonEndIdx + 1);
    try {
      const parsed = JSON.parse(jsonStr);
      let cutEnd = jsonEndIdx + 1;
      const trailing = rawReply.slice(cutEnd).match(/^\s*```/);
      if (trailing) cutEnd += trailing[0].length;
      cleanReply = (rawReply.slice(0, headerMatch.index) + rawReply.slice(cutEnd)).trim();

      const payloadList = Array.isArray(parsed) ? parsed : [parsed];
      if (userId && supabase) {
        for (const act of payloadList.slice(0, 6)) {
          if (act?.type && act?.data) {
            const res = await executeAgentTool(supabase, userId, userName, act.type, act.data);
            if (res.executedAction) executed.push(res.executedAction);
          }
        }
      }
    } catch (err) {
      console.warn('Legacy ACTION fallback parse error:', err);
    }
  }

  return { cleanReply, executed };
}

/**
 * Handles `POST /api/ai`, the main AI assistant endpoint supporting both SSE streaming and JSON replies.
 *
 * Validates provider API keys and request `messages`, authenticates via Supabase session or
 * an internal webhook secret (`x-internal-secret`), loads live platform context, builds the
 * system prompt, and runs the multi-step AI tool loop (`runAgentWithTools`).
 *
 * Side effects:
 * - Reads user platform context from Supabase (`fetchUserPlatformData`).
 * - Invokes external AI providers and executes agent tools (DB reads/writes, web search).
 * - Streams Server-Sent Events when `stream: true`, otherwise returns a JSON response.
 *
 * @param req - Next.js request containing `messages`, optional `persona`, `userContext`, `userName`, and `stream`.
 * @returns Either an `text/event-stream` `Response` or a `NextResponse` JSON payload.
 */
export async function POST(req: NextRequest) {
  try {
    const keys = getProviderKeys();
    if (!keys.groq && !keys.cerebras && !keys.gemini && !keys.openrouter) {
      return NextResponse.json(
        {
          error:
            'No AI API key configured. Set GROQ_API_KEY, GEMINI_API_KEY, CEREBRAS_API_KEY, or OPENROUTER_API_KEY.',
        },
        { status: 500 }
      );
    }

    let body: {
      messages?: { role: string; content: string }[];
      persona?: string;
      userContext?: UserPlatformData;
      userName?: string;
      userId?: string;
      stream?: boolean;
    };

    const MAX_CHAT_FILE_BYTES = 4 * 1024 * 1024;
    const MAX_CHAT_FILES = 3;
    const ALLOWED_IMAGE_MIME = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'image/heic',
      'image/heif',
    ]);

    const parsedAttachments: ChatAttachmentInput[] = [];
    const reqContentType = req.headers.get('content-type') || '';

    if (reqContentType.includes('multipart/form-data')) {
      let formData: FormData;
      try {
        formData = await req.formData();
      } catch {
        return NextResponse.json({ error: 'Invalid multipart form payload.' }, { status: 400 });
      }
      const rawPayload = formData.get('payload');
      if (typeof rawPayload !== 'string') {
        return NextResponse.json({ error: 'Missing JSON payload field.' }, { status: 400 });
      }
      try {
        body = JSON.parse(rawPayload);
      } catch {
        return NextResponse.json({ error: 'Invalid JSON payload field.' }, { status: 400 });
      }

      const fileEntries = formData.getAll('files');
      if (fileEntries.length > MAX_CHAT_FILES) {
        return NextResponse.json(
          { error: `You can attach up to ${MAX_CHAT_FILES} files per message.` },
          { status: 400 }
        );
      }

      let totalBytes = 0;
      for (const entry of fileEntries) {
        if (!entry || typeof entry === 'string' || typeof (entry as Blob).arrayBuffer !== 'function') {
          continue;
        }
        const blob = entry as File;
        const size = Number(blob.size || 0);
        if (size <= 0) continue;
        if (size > MAX_CHAT_FILE_BYTES) {
          return NextResponse.json(
            { error: `"${blob.name || 'Attachment'}" exceeds the 4 MB upload limit.` },
            { status: 413 }
          );
        }
        totalBytes += size;
        if (totalBytes > MAX_CHAT_FILE_BYTES + 256 * 1024) {
          return NextResponse.json(
            { error: 'Combined attachments exceed the 4 MB upload limit.' },
            { status: 413 }
          );
        }

        const fileName = String(blob.name || 'attachment').slice(0, 120);
        const lowerName = fileName.toLowerCase();
        const mime = (blob.type || '').split(';')[0].trim().toLowerCase();
        const isPdf = mime === 'application/pdf' || lowerName.endsWith('.pdf');
        const inferredImageMime =
          mime && ALLOWED_IMAGE_MIME.has(mime)
            ? mime
            : lowerName.endsWith('.png')
            ? 'image/png'
            : lowerName.endsWith('.webp')
            ? 'image/webp'
            : lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')
            ? 'image/jpeg'
            : '';

        if (!isPdf && !inferredImageMime) {
          return NextResponse.json(
            { error: 'Only PDF documents and image files (JPG, PNG, WebP, GIF, HEIC) are supported.' },
            { status: 400 }
          );
        }

        const buffer = Buffer.from(await blob.arrayBuffer());
        parsedAttachments.push({
          name: fileName,
          mimeType: isPdf ? 'application/pdf' : inferredImageMime,
          base64Data: buffer.toString('base64'),
          kind: isPdf ? 'pdf' : 'image',
        });
      }
    } else {
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
      }
    }

    const { messages, persona, userContext, userName, userId, stream = false } = body;
    const hasAttachments = parsedAttachments.length > 0;

    if (hasAttachments && !keys.gemini) {
      return NextResponse.json(
        { error: 'PDF and photo attachments require GEMINI_API_KEY on the server.' },
        { status: 503 }
      );
    }

    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 50) {
      return NextResponse.json(
        { error: '`messages` must be an array of 1 to 50 {role, content} entries.' },
        { status: 400 }
      );
    }

    for (const msg of messages) {
      if (
        typeof msg.role !== 'string' ||
        (msg.role !== 'user' && msg.role !== 'assistant') ||
        typeof msg.content !== 'string' ||
        !msg.content.trim() ||
        msg.content.length > 24_000
      ) {
        return NextResponse.json(
          { error: 'Each message must have a valid role and content under 24,000 characters.' },
          { status: 400 }
        );
      }
    }

    const expectedInternalSecret =
      process.env.CRON_SECRET || process.env.TELEGRAM_WEBHOOK_SECRET || null;
    const incomingInternalSecret = req.headers.get('x-internal-secret');
    const isInternalWebhookCall = safeSecretEqual(
      expectedInternalSecret,
      incomingInternalSecret
    );

    let authenticatedUser: any = null;
    let effectiveUserId: string | null = null;
    let supabaseClient: any = null;
    let resolvedName = userName || 'User';
    let liveContextPrompt = '';

    try {
      supabaseClient = await createServerClient();
      const {
        data: { user },
      } = await supabaseClient.auth.getUser();
      authenticatedUser = user;
      effectiveUserId = user?.id || null;

      if (!authenticatedUser && !isInternalWebhookCall) {
        return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
      }

      if (authenticatedUser) {
        const guardBlock = await enforcePlatformAccessAndQuota({
          user: authenticatedUser,
          featureKey: 'ai_chat',
          quotaBucket: hasAttachments ? 'media' : 'chat',
          routeLabel: hasAttachments ? '/api/ai#media' : '/api/ai',
        });
        if (guardBlock) return guardBlock;

        if (hasAttachments) {
          const mediaGate = await enforcePlatformFeatureAccess({
            user: authenticatedUser,
            featureKey: 'vision_scanner',
            bypassCache: true,
          });
          if (mediaGate) return mediaGate;
        }
      } else {
        await getPlatformSettings();
      }

      if (user) {
        const latestQuery = messages[messages.length - 1]?.content || '';
        const platformData = await fetchUserPlatformData(supabaseClient, user.id, latestQuery);
        resolvedName =
          userName ||
          user.user_metadata?.full_name ||
          user.user_metadata?.name ||
          user.email?.split('@')[0] ||
          'User';
        liveContextPrompt = formatContextPrompt(platformData, resolvedName, { compact: true });
      } else if (isInternalWebhookCall) {
        // Strictly trust body.userId only when authenticated via x-internal-secret (e.g. Telegram webhook)
        if (typeof userId === 'string' && userId.trim()) {
          effectiveUserId = userId.trim();
          supabaseClient = getSupabaseAdmin({ requireServiceRole: true });
        }
        if (userContext) {
          liveContextPrompt = formatContextPrompt(userContext, resolvedName, { compact: true });
        } else if (effectiveUserId && supabaseClient) {
          const latestQuery = messages[messages.length - 1]?.content || '';
          const platformData = await fetchUserPlatformData(supabaseClient, effectiveUserId, latestQuery);
          liveContextPrompt = formatContextPrompt(platformData, resolvedName, { compact: true });
        }
      }
    } catch (err) {
      if (!isInternalWebhookCall) {
        return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
      }
      console.warn('Could not load user platform context:', err);
      if (userContext) {
        liveContextPrompt = formatContextPrompt(userContext, resolvedName, { compact: true });
      }
    }

    const [basePrompt, trainingPlaybook] = await Promise.all([
      Promise.resolve(resolvePersonaPrompt(persona, resolvedName)),
      getActiveAiTrainingPrompt(),
    ]);
    const directives = AGENT_DIRECTIVES.replace('{USER}', resolvedName);
    const fullSystemPrompt = [basePrompt, trainingPlaybook, directives, liveContextPrompt]
      .filter(Boolean)
      .join('\n\n')
      .trim();

    const cleanTurns: ChatTurnMessage[] = messages.map((m, idx) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content.trim(),
      ...(hasAttachments && idx === messages.length - 1 && m.role !== 'assistant'
        ? { attachments: parsedAttachments }
        : {}),
    }));
    const latestQuery = cleanTurns[cleanTurns.length - 1]?.content || '';
    const strategy = hasAttachments ? 'long-context' : chooseRouteStrategy(latestQuery);

    // Track executed actions during ReAct tool calls
    const toolExecutedActions: ActionExecuted[] = [];
    /**
     * Executes a single tool requested by the AI agent during the ReAct loop.
     *
     * Allows `web_research` even for internal unauthenticated calls, while requiring
     * an authenticated user session and Supabase client for all platform database tools.
     *
     * Side effects:
     * - Runs `freeWebSearch` or `executeAgentTool` (which may mutate DB tables).
     * - Appends any `executedAction` summary to `toolExecutedActions`.
     *
     * @param name - Tool name invoked by the model.
     * @param args - Key-value arguments supplied for the tool call.
     * @returns The tool result object passed back into the AI conversation.
     */
    const runTool = async (name: string, args: Record<string, any>) => {
      if (!effectiveUserId || !supabaseClient) {
        // Unauthenticated internal call can still run web_research
        if (name === 'web_research') {
          const { freeWebSearch } = await import('@/lib/ai-providers');
          return await freeWebSearch(String(args.query || ''));
        }
        return { success: false, error: 'Database writes require an authenticated user session.' };
      }

      const { toolResult, executedAction } = await executeAgentTool(
        supabaseClient,
        effectiveUserId,
        resolvedName,
        name,
        args
      );
      if (executedAction) toolExecutedActions.push(executedAction);
      return toolResult;
    };

    // ── Mode A: Server-Sent Events (SSE) Streaming for /chat & Ctrl+K ────────
    if (stream) {
      const encoder = new TextEncoder();
      const readable = new ReadableStream({
        /**
         * Initializes the SSE stream, runs the AI agent loop, and pushes live events to the client.
         *
         * Side effects:
         * - Enqueues `status`, `delta`, `done`, or `error` SSE chunks to `controller`.
         * - Executes any legacy text actions if the model emits fallback `ACTION:` blocks.
         * - Always closes `controller` when finished or on error.
         *
         * @param controller - Web `ReadableStreamDefaultController` used to emit SSE frames.
         */
        async start(controller) {
          /**
           * Serializes and enqueues a single Server-Sent Event payload onto the response stream.
           *
           * Silently ignores write errors if the client has already disconnected/closed the stream.
           *
           * @param payload - Arbitrary JSON-serializable event object (e.g. `{ type: 'delta', text }`).
           */
          const sendEvent = (payload: Record<string, unknown>) => {
            try {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
            } catch {
              // stream closed
            }
          };

          try {
            sendEvent({ type: 'status', text: 'Analyzing context & tools...' });

            let streamedTokens = 0;

            const loopResult = await runAgentWithTools(
              fullSystemPrompt,
              cleanTurns,
              AGENT_TOOLS,
              runTool,
              {
                strategy,
                maxSteps: 4,
                temperature: 0.65,
                onStatus: (text) => sendEvent({ type: 'status', text }),
                /**
                 * Streams each generated text chunk to the client and tracks token count.
                 *
                 * @param delta - Incremental text fragment emitted by the AI provider.
                 */
                onDelta: (delta) => {
                  streamedTokens++;
                  sendEvent({ type: 'delta', text: delta });
                },
              }
            );

            if (!loopResult) {
              sendEvent({
                type: 'error',
                error: 'AI service temporarily unavailable. Please try again in a few moments.',
              });
              controller.close();
              return;
            }

            const { cleanReply, executed: legacyExecuted } =
              await parseAndExecuteLegacyTextActions(
                loopResult.reply,
                supabaseClient,
                effectiveUserId,
                resolvedName
              );

            const allActions = [...toolExecutedActions, ...legacyExecuted];
            const combinedAction: ActionExecuted | null =
              allActions.length > 1
                ? {
                    type: 'multi_action',
                    success: allActions.every((a) => a.success),
                    message: allActions.map((a) => a.message).join(' • '),
                    data: allActions,
                  }
                : allActions[0] || null;

            // Fallback chunk streaming only if upstream returned a non-streamed reply
            if (streamedTokens === 0) {
              const chunks = cleanReply.match(/\S+\s*/g) || [cleanReply];
              for (let i = 0; i < chunks.length; i += 3) {
                sendEvent({ type: 'delta', text: chunks.slice(i, i + 3).join('') });
              }
            }

            sendEvent({
              type: 'done',
              reply: cleanReply,
              action: combinedAction,
              actions: allActions,
              meta: {
                provider: loopResult.provider,
                model: loopResult.model,
                toolSteps: loopResult.toolSteps,
                strategy,
              },
            });
          } catch (err: unknown) {
            console.error('[/api/ai stream] Error:', err);
            sendEvent({
              type: 'error',
              error: 'AI streaming failed. Please try again in a moment.',
            });
          } finally {
            controller.close();
          }
        },
      });

      return new Response(readable, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      });
    }

    // ── Mode B: Standard JSON Response (Review, Telegram, Direct API) ────────
    const loopResult = await runAgentWithTools(
      fullSystemPrompt,
      cleanTurns,
      AGENT_TOOLS,
      runTool,
      {
        strategy,
        maxSteps: 4,
        temperature: 0.65,
      }
    );

    if (!loopResult) {
      return NextResponse.json(
        { error: 'AI service temporarily unavailable. Please try again in a few moments.' },
        { status: 503 }
      );
    }

    const { cleanReply, executed: legacyExecuted } = await parseAndExecuteLegacyTextActions(
      loopResult.reply,
      supabaseClient,
      effectiveUserId,
      resolvedName
    );

    const allActions = [...toolExecutedActions, ...legacyExecuted];
    const combinedAction: ActionExecuted | null =
      allActions.length > 1
        ? {
            type: 'multi_action',
            success: allActions.every((a) => a.success),
            message: allActions.map((a) => a.message).join(' • '),
            data: allActions,
          }
        : allActions[0] || null;

    return NextResponse.json({
      reply: cleanReply,
      action: combinedAction,
      actions: allActions,
      meta: {
        provider: loopResult.provider,
        model: loopResult.model,
        toolSteps: loopResult.toolSteps,
        strategy,
      },
    });
  } catch (err: unknown) {
    console.error('[/api/ai] Fatal Error:', err);
    recordAppError({
      source: '/api/ai',
      message: err instanceof Error ? err.message : 'Unexpected AI chat error',
      severity: 'error',
    }).catch(() => {});
    return NextResponse.json(
      { error: 'AI service encountered an unexpected error. Please try again.' },
      { status: 500 }
    );
  }
}
