import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { fetchUserPlatformData, formatContextPrompt, UserPlatformData } from '@/lib/user-context';
import {
  getProviderKeys,
  runAgentWithTools,
  type ChatTurnMessage,
  type RouteStrategy,
} from '@/lib/ai-providers';
import {
  AGENT_TOOLS,
  executeAgentTool,
  type ActionExecuted,
} from '@/lib/agent-tools';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// ---------------------------------------------------------------------------
// Dynamic Persona Prompts (personalized per authenticated user)
// ---------------------------------------------------------------------------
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
`;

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
      stream?: boolean;
    };

    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }

    const { messages, persona, userContext, userName, stream = false } = body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return NextResponse.json(
        { error: '`messages` must be a non-empty array of {role, content}.' },
        { status: 400 }
      );
    }

    for (const msg of messages) {
      if (
        typeof msg.role !== 'string' ||
        typeof msg.content !== 'string' ||
        !msg.content.trim()
      ) {
        return NextResponse.json(
          { error: 'Each message must have a non-empty `role` and `content` string.' },
          { status: 400 }
        );
      }
    }

    const expectedInternalSecret = process.env.CRON_SECRET || process.env.TELEGRAM_BOT_TOKEN;
    const incomingInternalSecret = req.headers.get('x-internal-secret');
    const isInternalWebhookCall = Boolean(
      expectedInternalSecret && incomingInternalSecret === expectedInternalSecret
    );

    let authenticatedUser: any = null;
    let supabaseClient: any = null;
    let resolvedName = userName || 'User';
    let liveContextPrompt = '';

    try {
      supabaseClient = await createServerClient();
      const {
        data: { user },
      } = await supabaseClient.auth.getUser();
      authenticatedUser = user;

      if (!authenticatedUser && !isInternalWebhookCall) {
        return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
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
      } else if (userContext) {
        liveContextPrompt = formatContextPrompt(userContext, resolvedName, { compact: true });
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

    const basePrompt = resolvePersonaPrompt(persona, resolvedName);
    const directives = AGENT_DIRECTIVES.replace('{USER}', resolvedName);
    const fullSystemPrompt = `${basePrompt}\n\n${directives}\n\n${liveContextPrompt}`.trim();

    const cleanTurns: ChatTurnMessage[] = messages.map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content.trim(),
    }));
    const latestQuery = cleanTurns[cleanTurns.length - 1]?.content || '';
    const strategy = chooseRouteStrategy(latestQuery);

    // Track executed actions during ReAct tool calls
    const toolExecutedActions: ActionExecuted[] = [];
    const runTool = async (name: string, args: Record<string, any>) => {
      if (!authenticatedUser || !supabaseClient) {
        // Unauthenticated internal call can still run web_research
        if (name === 'web_research') {
          const { freeWebSearch } = await import('@/lib/ai-providers');
          return await freeWebSearch(String(args.query || ''));
        }
        return { success: false, error: 'Database writes require an authenticated user session.' };
      }

      const { toolResult, executedAction } = await executeAgentTool(
        supabaseClient,
        authenticatedUser.id,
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
        async start(controller) {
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
                authenticatedUser?.id || null,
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
          } catch (err: any) {
            sendEvent({
              type: 'error',
              error: err?.message || 'Streaming AI failure.',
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
      authenticatedUser?.id || null,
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
    const message = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
