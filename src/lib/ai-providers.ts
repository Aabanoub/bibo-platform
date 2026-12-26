import {
  GoogleGenAI,
  Type,
  createPartFromFunctionResponse,
  type Content,
  type FunctionDeclaration,
  type Schema,
} from '@google/genai';

export type ProviderId = 'groq' | 'cerebras' | 'gemini' | 'openrouter';
export type RouteStrategy = 'speed' | 'reasoning' | 'long-context';

export interface AgentJsonSchemaProperty {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  description?: string;
  enum?: string[];
  items?: AgentJsonSchemaProperty;
  properties?: Record<string, AgentJsonSchemaProperty>;
  required?: string[];
}

export interface AgentToolSpec {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, AgentJsonSchemaProperty>;
    required?: string[];
  };
}

export interface ChatAttachmentInput {
  name: string;
  mimeType: string;
  base64Data: string;
  kind: 'image' | 'pdf';
}

export interface ChatTurnMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachmentInput[];
}

export interface AgentToolLoopResult {
  reply: string;
  provider: ProviderId;
  model: string;
  toolSteps: number;
}

// ---------------------------------------------------------------------------
// In-memory 429 / Transient Failure Cooldown Circuit Breaker (warm lambda)
// ---------------------------------------------------------------------------
const modelCooldownUntil = new Map<string, number>();

/**
 * Checks whether a specific `(provider, model)` pair is temporarily cooled down
 * due to a recent rate-limit (`429`) or transient server failure.
 *
 * @param provider - AI provider identifier.
 * @param model - Model name within that provider.
 * @param now - Current epoch timestamp in milliseconds (defaults to `Date.now()`).
 * @returns True if the model is still within its cooldown window.
 */
export function isModelOnCooldown(provider: ProviderId, model: string, now = Date.now()): boolean {
  const until = modelCooldownUntil.get(`${provider}:${model}`) ?? 0;
  return now < until;
}

/**
 * Places a `(provider, model)` pair on temporary cooldown in the warm lambda cache
 * so subsequent requests skip straight to healthy fallback models/providers.
 *
 * @param provider - AI provider identifier.
 * @param model - Model name to temporarily bypass.
 * @param durationMs - Cooldown duration in milliseconds (defaults to 60,000 ms).
 * @param now - Current epoch timestamp in milliseconds (defaults to `Date.now()`).
 */
export function markModelCooldown(
  provider: ProviderId,
  model: string,
  durationMs = 60_000,
  now = Date.now()
): void {
  modelCooldownUntil.set(`${provider}:${model}`, now + durationMs);
}

/**
 * Clears all active model cooldown entries (intended for unit test isolation).
 */
export function clearCooldownsForTest(): void {
  modelCooldownUntil.clear();
}

/**
 * Resolves the Google Gemini API key from any of the supported environment variable aliases.
 *
 * @returns Gemini API key string if configured, otherwise `undefined`.
 */
export function getGeminiApiKey(): string | undefined {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_AI_API_KEY ||
    process.env.GOOGLE_GEMINI_API_KEY
  );
}

/**
 * Reads API keys for all four supported zero-cost AI providers from environment variables.
 *
 * @returns Object mapping each `ProviderId` to its configured API key (or `undefined`).
 */
export function getProviderKeys() {
  return {
    groq: process.env.GROQ_API_KEY,
    cerebras: process.env.CEREBRAS_API_KEY,
    gemini: getGeminiApiKey(),
    openrouter: process.env.OPENROUTER_API_KEY,
  };
}

export interface RuntimeAiOverrides {
  providerOrder?: ProviderId[] | null;
  geminiModel?: string | null;
  groqModel?: string | null;
  openrouterModel?: string | null;
}

let runtimeAiOverrides: RuntimeAiOverrides | null = null;

/**
 * Sets or clears runtime AI provider-priority and pinned-model overrides
 * controlled dynamically from Owner Controls (`/owner`).
 */
export function setRuntimeAiOverrides(overrides: RuntimeAiOverrides | null): void {
  runtimeAiOverrides = overrides;
}

/**
 * Returns the prioritized fallback chain of AI providers tailored to a routing strategy,
 * honoring any live owner provider-order override first when present.
 *
 * @param strategy - Routing preference: `'speed'`, `'reasoning'`, or `'long-context'`.
 * @returns Ordered array of `ProviderId`s to try from first to last.
 */
export function getProviderOrder(strategy: RouteStrategy = 'speed'): ProviderId[] {
  const defaultOrder: ProviderId[] =
    strategy === 'long-context'
      ? ['gemini', 'groq', 'openrouter', 'cerebras']
      : strategy === 'reasoning'
      ? ['groq', 'gemini', 'cerebras', 'openrouter']
      : ['groq', 'cerebras', 'gemini', 'openrouter'];

  if (runtimeAiOverrides?.providerOrder && runtimeAiOverrides.providerOrder.length > 0 && strategy !== 'long-context') {
    const combined = [...runtimeAiOverrides.providerOrder];
    for (const p of defaultOrder) {
      if (!combined.includes(p)) combined.push(p);
    }
    return combined;
  }
  return defaultOrder;
}

/**
 * Lists the ordered fallback models to try for a given AI provider,
 * deduplicating any optional live owner model override or environment override.
 *
 * @param provider - Target AI provider identifier.
 * @returns Array of model identifiers in descending preference order.
 */
export function getCandidateModels(provider: ProviderId): string[] {
  if (provider === 'groq') {
    return Array.from(
      new Set(
        [
          runtimeAiOverrides?.groqModel,
          'openai/gpt-oss-120b',
          'qwen/qwen3.8-27b',
          'llama-3.3-70b-versatile',
          'openai/gpt-oss-20b',
        ].filter(Boolean) as string[]
      )
    );
  }
  if (provider === 'cerebras') {
    return ['qwen-3-32b', 'llama-3.3-70b'];
  }
  if (provider === 'openrouter') {
    return Array.from(
      new Set(
        [
          runtimeAiOverrides?.openrouterModel,
          'nvidia/nemotron-3-ultra-550b-a55b:free',
          'nvidia/nemotron-3.5-lightning:free',
          'openrouter/free',
        ].filter(Boolean) as string[]
      )
    );
  }
  return Array.from(
    new Set(
      [
        runtimeAiOverrides?.geminiModel,
        process.env.GEMINI_MODEL,
        'gemini-3.8-flash',
        'gemini-flash-lite-latest',
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
        'gemini-flash-latest',
      ].filter(Boolean) as string[]
    )
  );
}

const OPENAI_COMPAT_URLS: Record<'groq' | 'cerebras' | 'openrouter', string> = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  cerebras: 'https://api.cerebras.ai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
};

/**
 * Builds HTTP headers for OpenAI-compatible chat completion providers,
 * adding required OpenRouter attribution headers when targeting OpenRouter.
 *
 * @param provider - OpenAI-compatible provider (`'groq' | 'cerebras' | 'openrouter'`).
 * @param apiKey - Bearer API key for the selected provider.
 * @returns Key-value map of HTTP request headers.
 */
function buildOpenAiHeaders(provider: 'groq' | 'cerebras' | 'openrouter', apiKey: string) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = process.env.NEXT_PUBLIC_SITE_URL || 'https://bibo-platform.vercel.app';
    headers['X-Title'] = 'Evolve Personal AI Platform';
  }
  return headers;
}

/**
 * Maps a JSON Schema primitive type string to the `@google/genai` `Type` enum.
 *
 * @param t - JSON Schema property type.
 * @returns Corresponding Gemini `Type` enum member.
 */
function toGeminiType(t: AgentJsonSchemaProperty['type']): Type {
  switch (t) {
    case 'number':
      return Type.NUMBER;
    case 'integer':
      return Type.INTEGER;
    case 'boolean':
      return Type.BOOLEAN;
    case 'array':
      return Type.ARRAY;
    case 'object':
      return Type.OBJECT;
    default:
      return Type.STRING;
  }
}

/**
 * Recursively converts a generic `AgentJsonSchemaProperty` definition (including nested
 * array items and object properties) into a `@google/genai` `Schema`.
 *
 * @param prop - Tool parameter property schema in JSON Schema format.
 * @returns Equivalent Gemini `Schema` object.
 */
export function convertPropertyToGeminiSchema(prop: AgentJsonSchemaProperty): Schema {
  const schema: Schema = {
    type: toGeminiType(prop.type),
    ...(prop.description ? { description: prop.description } : {}),
    ...(prop.enum ? { enum: prop.enum } : {}),
  };
  if (prop.type === 'array' && prop.items) {
    schema.items = convertPropertyToGeminiSchema(prop.items);
  }
  if (prop.type === 'object' && prop.properties) {
    schema.properties = Object.fromEntries(
      Object.entries(prop.properties).map(
        /**
         * Recursively converts an object property's schema entry to Gemini format.
         * @param entry - `[propertyName, propertySchema]` pair.
         * @returns `[propertyName, convertedGeminiSchema]` pair.
         */
        ([k, v]) => [k, convertPropertyToGeminiSchema(v)]
      )
    );
    if (prop.required?.length) schema.required = prop.required;
  }
  return schema;
}

/**
 * Converts provider-agnostic `AgentToolSpec` definitions into Gemini `FunctionDeclaration[]`
 * so the same tool registry works across both OpenAI-compatible and Gemini SDK endpoints.
 *
 * @param tools - List of agent tool specifications.
 * @returns Array of Gemini `FunctionDeclaration` objects.
 */
export function convertToolsToGeminiDeclarations(tools: AgentToolSpec[]): FunctionDeclaration[] {
  return tools.map(
    /**
     * Transforms a single `AgentToolSpec` into a Gemini `FunctionDeclaration`.
     * @param t - Provider-agnostic tool specification.
     * @returns Gemini function declaration with converted parameter schema.
     */
    (t) => ({
      name: t.name,
      description: t.description,
      parameters: {
        type: Type.OBJECT,
        properties: Object.fromEntries(
          Object.entries(t.parameters.properties).map(
            /**
             * Converts a top-level tool parameter property into a Gemini `Schema`.
             * @param entry - `[paramName, paramSchema]` tuple.
             * @returns `[paramName, geminiSchema]` tuple.
             */
            ([k, v]) => [k, convertPropertyToGeminiSchema(v)]
          )
        ),
        ...(t.parameters.required?.length ? { required: t.parameters.required } : {}),
      },
    })
  );
}

/**
 * Determines whether an HTTP status code warrants cooling down the failing model
 * (rate limits, payment/quota caps, or upstream gateway unavailability).
 *
 * @param status - HTTP response status code.
 * @returns True for `429`, `502`, `503`, or `402`.
 */
function shouldCooldownStatus(status: number): boolean {
  return (
    status === 429 ||
    status === 502 ||
    status === 503 ||
    status === 402 ||
    status === 404 ||
    status === 400
  );
}

/** Performs `fetch()` bounded by an `AbortController` timeout so stalled upstreams fail fast. */
async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Inspects a thrown error message for rate-limit, quota exhaustion, or temporary
 * overload indicators that should trigger a model cooldown.
 *
 * @param err - Caught error or rejection value.
 * @returns True if the error indicates transient quota/rate-limit pressure.
 */
function isCooldownError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('resource_exhausted') ||
    msg.includes('503')
  );
}

// ---------------------------------------------------------------------------
// 1. Structured JSON Generator ($0 4-Provider Chain)
// ---------------------------------------------------------------------------

/**
 * Generates and parses a strictly JSON-formatted response by cascading across configured
 * providers and candidate models until one returns valid JSON.
 *
 * @param systemPrompt - System instructions guiding schema and tone.
 * @param userPrompt - User prompt payload.
 * @param options - Optional temperature, max token limit, and routing strategy.
 * @returns Promise resolving to the parsed JSON object typed as `T`.
 */
export async function generateStructuredJson<T = any>(
  systemPrompt: string,
  userPrompt: string,
  options: { temperature?: number; maxTokens?: number; strategy?: RouteStrategy } = {}
): Promise<T> {
  const keys = getProviderKeys();
  const { temperature = 0.25, maxTokens = 2048, strategy = 'speed' } = options;

  if (!keys.groq && !keys.cerebras && !keys.gemini && !keys.openrouter) {
    throw new Error('No AI API key configured.');
  }

  let lastErr: unknown = null;

  // Walk providers in strategy order, then candidate models within each provider, skipping cooled-down models
  for (const provider of getProviderOrder(strategy)) {
    const apiKey = keys[provider];
    if (!apiKey) continue;

    for (const model of getCandidateModels(provider)) {
      if (isModelOnCooldown(provider, model)) continue;

      try {
        if (provider === 'gemini') {
          const ai = new GoogleGenAI({ apiKey });
          const response = await Promise.race([
            ai.models.generateContent({
              model,
              contents: userPrompt,
              config: {
                systemInstruction: systemPrompt,
                responseMimeType: 'application/json',
                temperature,
              },
            }),
            new Promise<never>(
              /**
               * Rejects the race if Gemini does not respond within 15 seconds so fallback can proceed.
               * @param _ - Unused resolve callback.
               * @param reject - Promise rejection callback.
               */
              (_, reject) =>
                setTimeout(
                  /**
                   * Fires the timeout rejection for a stalled Gemini JSON call.
                   */
                  () => reject(new Error(`Timeout on Gemini model ${model}`)),
                  15_000
                )
            ),
          ]);
          const text = response.text?.trim();
          if (text) {
            // Strip optional markdown code fences in case a model wraps JSON despite responseMimeType
            const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
            return JSON.parse(cleaned) as T;
          }
        } else {
          const res = await fetchWithTimeout(OPENAI_COMPAT_URLS[provider], {
            method: 'POST',
            headers: buildOpenAiHeaders(provider, apiKey),
            body: JSON.stringify({
              model,
              messages: [
                { role: 'system', content: `${systemPrompt}\n\nReturn ONLY raw valid JSON.` },
                { role: 'user', content: userPrompt },
              ],
              temperature,
              max_tokens: maxTokens,
              response_format: { type: 'json_object' },
            }),
          });
          if (!res.ok) {
            if (shouldCooldownStatus(res.status)) markModelCooldown(provider, model);
            lastErr = new Error(`${provider}:${model} HTTP ${res.status}`);
            continue;
          }
          const data = await res.json();
          const raw = data.choices?.[0]?.message?.content?.trim();
          if (raw) {
            const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
            return JSON.parse(cleaned) as T;
          }
        }
      } catch (err) {
        lastErr = err;
        if (isCooldownError(err)) markModelCooldown(provider, model);
      }
    }
  }

  if (lastErr instanceof Error) throw lastErr;
  throw new Error('Failed to generate structured JSON response.');
}

// ---------------------------------------------------------------------------
// 2. Plain Text Generator (shared by daily-summary, lib/ai.ts, etc.)
// ---------------------------------------------------------------------------

/**
 * Generates a plain-text completion across the 4-provider fallback chain,
 * returning both the generated text and the winning `(provider, model)` metadata.
 *
 * @param systemPrompt - System prompt instructions (can be empty).
 * @param userPrompt - User prompt content.
 * @param options - Optional temperature, max tokens, and routing strategy.
 * @returns Promise resolving to `{ text, provider, model }`.
 */
export async function generatePlainText(
  systemPrompt: string,
  userPrompt: string,
  options: { temperature?: number; maxTokens?: number; strategy?: RouteStrategy } = {}
): Promise<{ text: string; provider: ProviderId; model: string }> {
  const keys = getProviderKeys();
  const { temperature = 0.7, maxTokens = 2048, strategy = 'speed' } = options;

  if (!keys.groq && !keys.cerebras && !keys.gemini && !keys.openrouter) {
    throw new Error('No AI API key configured.');
  }

  let lastErr: unknown = null;

  for (const provider of getProviderOrder(strategy)) {
    const apiKey = keys[provider];
    if (!apiKey) continue;

    for (const model of getCandidateModels(provider)) {
      if (isModelOnCooldown(provider, model)) continue;

      try {
        if (provider === 'gemini') {
          const ai = new GoogleGenAI({ apiKey });
          const response = await Promise.race([
            ai.models.generateContent({
              model,
              contents: userPrompt,
              config: {
                ...(systemPrompt ? { systemInstruction: systemPrompt } : {}),
                temperature,
              },
            }),
            new Promise<never>(
              /**
               * Rejects the race if Gemini plain-text generation exceeds 15 seconds.
               * @param _ - Unused resolve callback.
               * @param reject - Promise rejection callback.
               */
              (_, reject) =>
                setTimeout(
                  /**
                   * Fires the timeout error for a stalled Gemini text call.
                   */
                  () => reject(new Error(`Timeout on Gemini ${model}`)),
                  15_000
                )
            ),
          ]);
          const text = response.text?.trim();
          if (text) return { text, provider, model };
        } else {
          const messages = systemPrompt
            ? [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
              ]
            : [{ role: 'user', content: userPrompt }];
          const res = await fetchWithTimeout(OPENAI_COMPAT_URLS[provider], {
            method: 'POST',
            headers: buildOpenAiHeaders(provider, apiKey),
            body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
          });
          if (!res.ok) {
            if (shouldCooldownStatus(res.status)) markModelCooldown(provider, model);
            lastErr = new Error(`${provider}:${model} HTTP ${res.status}`);
            continue;
          }
          const data = await res.json();
          const text = data.choices?.[0]?.message?.content?.trim();
          if (text) return { text, provider, model };
        }
      } catch (err) {
        lastErr = err;
        if (isCooldownError(err)) markModelCooldown(provider, model);
      }
    }
  }

  if (lastErr instanceof Error) throw lastErr;
  throw new Error('Failed to generate AI text response.');
}

// ---------------------------------------------------------------------------
// 3. Multi-Step Native Tool Calling ReAct Loop ($0 across 4 Providers)
// ---------------------------------------------------------------------------
/**
 * Runs a multi-step ReAct tool-calling loop against OpenAI-compatible providers
 * (Groq, Cerebras, or OpenRouter), supporting both streaming SSE deltas and standard JSON responses.
 *
 * @param provider - OpenAI-compatible provider ID.
 * @param apiKey - Provider API key.
 * @param model - Model identifier to invoke.
 * @param systemPrompt - System instructions for the agent.
 * @param messages - Prior conversation turns (`user` and `assistant`).
 * @param tools - Available tool specifications.
 * @param executeTool - Callback that runs a requested tool and returns its output payload.
 * @param options - Loop configuration (`maxSteps`, `temperature`, optional `onStatus` and `onDelta` callbacks).
 * @returns Promise resolving to `{ reply, provider, model, toolSteps }`, or `null` if the model failed or returned empty content.
 */
async function runOpenAiCompatToolLoop(
  provider: 'groq' | 'cerebras' | 'openrouter',
  apiKey: string,
  model: string,
  systemPrompt: string,
  messages: ChatTurnMessage[],
  tools: AgentToolSpec[],
  executeTool: (name: string, args: Record<string, any>) => Promise<any>,
  options: {
    maxSteps: number;
    temperature: number;
    onStatus?: (msg: string) => void;
    onDelta?: (delta: string) => void;
  }
): Promise<AgentToolLoopResult | null> {
  const openAiTools = tools.map(
    /**
     * Converts an internal `AgentToolSpec` into the OpenAI `tools` function-calling schema.
     * @param t - Internal tool spec.
     * @returns OpenAI-formatted tool descriptor.
     */
    (t) => ({
      type: 'function' as const,
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    })
  );

  const convMessages: any[] = [
    { role: 'system', content: systemPrompt },
    ...messages.map(
      /**
       * Normalizes conversation history turns to OpenAI `user` / `assistant` roles.
       * @param m - Chat turn message.
       * @returns OpenAI message object.
       */
      (m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })
    ),
  ];

  let toolSteps = 0;

  for (let step = 0; step < options.maxSteps; step++) {
    const controller = new AbortController();
    const timer = setTimeout(
      /**
       * Aborts stalled OpenAI-compatible HTTP requests after 18 seconds so the fallback chain can continue.
       */
      () => controller.abort(),
      18_000
    );

    const shouldStream = Boolean(options.onDelta);
    let res: Response;
    try {
      res = await fetch(OPENAI_COMPAT_URLS[provider], {
        method: 'POST',
        headers: buildOpenAiHeaders(provider, apiKey),
        signal: controller.signal,
        body: JSON.stringify({
          model,
          messages: convMessages,
          tools: openAiTools,
          tool_choice: 'auto',
          temperature: options.temperature,
          max_tokens: 2048,
          ...(shouldStream ? { stream: true } : {}),
        }),
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      if (shouldCooldownStatus(res.status)) markModelCooldown(provider, model);
      console.warn(`[${provider}] Model ${model} returned status ${res.status}`);
      return null;
    }

    let msgContent = '';
    let toolCalls: any[] = [];

    if (shouldStream && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      // Accumulate chunked tool-call deltas keyed by their stream index
      const toolCallMap = new Map<
        number,
        { id: string; type: 'function'; function: { name: string; arguments: string } }
      >();

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;

          try {
            const parsed = JSON.parse(payload);
            const delta = parsed?.choices?.[0]?.delta;
            if (!delta) continue;

            if (typeof delta.content === 'string' && delta.content.length > 0) {
              msgContent += delta.content;
              options.onDelta?.(delta.content);
            }

            if (Array.isArray(delta.tool_calls)) {
              for (const tc of delta.tool_calls) {
                const idx = typeof tc.index === 'number' ? tc.index : 0;
                const prev = toolCallMap.get(idx) ?? {
                  id: tc.id || `call_${idx}_${Date.now()}`,
                  type: 'function' as const,
                  function: { name: '', arguments: '' },
                };
                if (tc.id) prev.id = tc.id;
                if (tc.function?.name) prev.function.name += tc.function.name;
                if (tc.function?.arguments) prev.function.arguments += tc.function.arguments;
                toolCallMap.set(idx, prev);
              }
            }
          } catch {
            // Skip malformed SSE line
          }
        }
      }

      toolCalls = Array.from(toolCallMap.entries())
        .sort(
          /**
           * Reassembles streamed tool calls in ascending index order.
           * @param a - First `[index, toolCall]` entry.
           * @param b - Second `[index, toolCall]` entry.
           * @returns Index difference.
           */
          (a, b) => a[0] - b[0]
        )
        .map(
          /**
           * Extracts the assembled tool-call object from its `[index, toolCall]` tuple.
           * @param entry - Sorted map entry.
           * @returns Complete tool-call descriptor.
           */
          ([, v]) => v
        );
    } else {
      const data = await res.json();
      const msg = data.choices?.[0]?.message;
      if (!msg) return null;
      msgContent = typeof msg.content === 'string' ? msg.content : '';
      toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    }

    if (toolCalls.length === 0) {
      const content = msgContent.trim();
      return content ? { reply: content, provider, model, toolSteps } : null;
    }

    convMessages.push({
      role: 'assistant',
      content: msgContent || null,
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls) {
      const toolName = tc.function?.name;
      if (!toolName) continue;
      toolSteps++;
      options.onStatus?.(`Running ${toolName.replace(/_/g, ' ')}...`);

      let parsedArgs: Record<string, any> = {};
      try {
        parsedArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        parsedArgs = {};
      }

      let toolOutput: any;
      try {
        toolOutput = await executeTool(toolName, parsedArgs);
      } catch (err: any) {
        toolOutput = { success: false, error: err?.message || 'Tool execution failed' };
      }

      convMessages.push({
        role: 'tool',
        tool_call_id: tc.id,
        name: toolName,
        content: JSON.stringify(toolOutput),
      });
    }
  }

  return null;
}

/**
 * Runs a multi-step ReAct tool-calling loop using the `@google/genai` SDK,
 * merging consecutive same-role messages (required by Gemini's turn alternation rules)
 * and supporting both streaming (`generateContentStream`) and unary (`generateContent`) modes.
 *
 * @param apiKey - Google Gemini API key.
 * @param model - Gemini model ID.
 * @param systemPrompt - System instruction text.
 * @param messages - Prior user/assistant messages.
 * @param tools - Tool specifications converted to Gemini `FunctionDeclaration`s.
 * @param executeTool - Callback that executes a tool call and returns its result.
 * @param options - Loop configuration (`maxSteps`, `temperature`, optional `onStatus` and `onDelta` callbacks).
 * @returns Promise resolving to `{ reply, provider: 'gemini', model, toolSteps }`, or `null` if empty/exhausted.
 */
async function runGeminiToolLoop(
  apiKey: string,
  model: string,
  systemPrompt: string,
  messages: ChatTurnMessage[],
  tools: AgentToolSpec[],
  executeTool: (name: string, args: Record<string, any>) => Promise<any>,
  options: {
    maxSteps: number;
    temperature: number;
    onStatus?: (msg: string) => void;
    onDelta?: (delta: string) => void;
  }
): Promise<AgentToolLoopResult | null> {
  const ai = new GoogleGenAI({ apiKey });
  const functionDeclarations = convertToolsToGeminiDeclarations(tools);

  // Merge adjacent turns with the same role because Gemini requires strict user/model alternation
  const hasAttachments = messages.some(
    (m) => Array.isArray(m.attachments) && m.attachments.length > 0
  );
  const timeoutMs = hasAttachments ? 45_000 : 16_000;

  const buildPartsForTurn = (m: ChatTurnMessage) => {
    const parts: Array<
      | { text: string }
      | { inlineData: { data: string; mimeType: string } }
    > = [{ text: m.content }];
    if (Array.isArray(m.attachments)) {
      for (const att of m.attachments) {
        if (att?.base64Data && att?.mimeType) {
          parts.push({
            inlineData: {
              data: att.base64Data,
              mimeType: att.mimeType,
            },
          });
        }
      }
    }
    return parts;
  };

  const contents: Content[] = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'model' : 'user';
    const turnParts = buildPartsForTurn(m);
    const last = contents[contents.length - 1];
    if (last && last.role === role) {
      last.parts = [...(last.parts || []), ...turnParts];
    } else {
      contents.push({ role, parts: turnParts });
    }
  }

  let toolSteps = 0;

  for (let step = 0; step < options.maxSteps; step++) {
    let calls: any[] | undefined;
    let modelContent: Content | undefined;
    let collectedText = '';

    if (options.onDelta) {
      const stream = await Promise.race([
        ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction: systemPrompt,
            tools: [{ functionDeclarations }],
            temperature: options.temperature,
          },
        }),
        new Promise<never>(
          /**
           * Rejects the stream setup if Gemini fails to open a response within 16 seconds.
           * @param _ - Unused resolve callback.
           * @param reject - Promise rejection callback.
           */
          (_, reject) =>
            setTimeout(
              /**
               * Fires the timeout error for a stalled Gemini streaming tool loop.
               */
              () => reject(new Error(`Timeout on Gemini ${model}`)),
              timeoutMs
            )
        ),
      ]);

      const collectedCalls: any[] = [];
      for await (const chunk of stream) {
        if (chunk.functionCalls && chunk.functionCalls.length > 0) {
          collectedCalls.push(...chunk.functionCalls);
        }
        if (chunk.text) {
          collectedText += chunk.text;
          options.onDelta(chunk.text);
        }
        if (chunk.candidates?.[0]?.content && !modelContent) {
          modelContent = chunk.candidates[0].content;
        }
      }
      calls = collectedCalls.length > 0 ? collectedCalls : undefined;
      if (calls && modelContent) {
        modelContent = {
          role: 'model',
          parts: calls.map(
            /**
             * Wraps a Gemini function call object into a `Part` for conversation replay.
             * @param c - Gemini function call descriptor.
             * @returns `Part` containing `functionCall`.
             */
            (c) => ({ functionCall: c })
          ),
        };
      }
    } else {
      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction: systemPrompt,
            tools: [{ functionDeclarations }],
            temperature: options.temperature,
          },
        }),
        new Promise<never>(
          /**
           * Rejects unary Gemini tool-loop generation if it stalls past 16 seconds.
           * @param _ - Unused resolve callback.
           * @param reject - Promise rejection callback.
           */
          (_, reject) =>
            setTimeout(
              /**
               * Fires the timeout error for a stalled unary Gemini tool call.
               */
              () => reject(new Error(`Timeout on Gemini ${model}`)),
              timeoutMs
            )
        ),
      ]);
      calls = response.functionCalls;
      modelContent = response.candidates?.[0]?.content;
      collectedText = response.text || '';
    }

    if (!calls || calls.length === 0) {
      const text = collectedText.trim();
      return text ? { reply: text, provider: 'gemini', model, toolSteps } : null;
    }
    if (modelContent) {
      contents.push(modelContent);
    } else {
      contents.push({
        role: 'model',
        parts: calls.map(
          /**
           * Wraps each raw Gemini function call into a `functionCall` part when candidate content is missing.
           * @param c - Gemini function call object.
           * @returns `Part` containing `functionCall`.
           */
          (c) => ({ functionCall: c })
        ),
      });
    }

    const responseParts = [];
    for (const call of calls) {
      const toolName = call.name || '';
      if (!toolName) continue;
      toolSteps++;
      options.onStatus?.(`Running ${toolName.replace(/_/g, ' ')}...`);

      let toolOutput: Record<string, unknown>;
      try {
        const res = await executeTool(toolName, (call.args as Record<string, any>) || {});
        toolOutput =
          res && typeof res === 'object' && !Array.isArray(res) ? res : { result: res };
      } catch (err: any) {
        toolOutput = { success: false, error: err?.message || 'Tool failed' };
      }

      responseParts.push(createPartFromFunctionResponse(call.id || toolName, toolName, toolOutput));
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  return null;
}

/**
 * Orchestrates multi-step tool-calling agent execution across all configured AI providers
 * and candidate models, automatically falling back on errors, empty responses, or rate limits.
 *
 * @param systemPrompt - Agent system prompt.
 * @param messages - Conversation history turns.
 * @param tools - Tool definitions exposed to the model.
 * @param executeTool - Host tool executor function.
 * @param options - Optional routing strategy, step cap, temperature, and progress callbacks.
 * @returns Promise resolving to the first successful `AgentToolLoopResult`, or `null` if all providers fail.
 */
export async function runAgentWithTools(
  systemPrompt: string,
  messages: ChatTurnMessage[],
  tools: AgentToolSpec[],
  executeTool: (name: string, args: Record<string, any>) => Promise<any>,
  options: {
    strategy?: RouteStrategy;
    maxSteps?: number;
    temperature?: number;
    onStatus?: (msg: string) => void;
    onDelta?: (delta: string) => void;
  } = {}
): Promise<AgentToolLoopResult | null> {
  const keys = getProviderKeys();
  const { strategy = 'speed', maxSteps = 4, temperature = 0.65, onStatus, onDelta } = options;
  const hasAttachments = messages.some(
    (m) => Array.isArray(m.attachments) && m.attachments.length > 0
  );

  for (const provider of getProviderOrder(strategy)) {
    // Only Gemini natively reads inline PDF and image attachments alongside agent tools
    if (hasAttachments && provider !== 'gemini') continue;
    const apiKey = keys[provider];
    if (!apiKey) continue;

    for (const model of getCandidateModels(provider)) {
      if (isModelOnCooldown(provider, model)) continue;

      onStatus?.(`Thinking (${provider})...`);

      try {
        if (provider === 'gemini') {
          const result = await runGeminiToolLoop(
            apiKey,
            model,
            systemPrompt,
            messages,
            tools,
            executeTool,
            { maxSteps, temperature, onStatus, onDelta }
          );
          if (result) return result;
        } else {
          const result = await runOpenAiCompatToolLoop(
            provider,
            apiKey,
            model,
            systemPrompt,
            messages,
            tools,
            executeTool,
            { maxSteps, temperature, onStatus, onDelta }
          );
          if (result) return result;
        }
      } catch (err) {
        console.warn(`[${provider}:${model}] Tool loop failed:`, err);
        if (isCooldownError(err)) markModelCooldown(provider, model);
      }
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// 4. Free Live Web Search (Gemini Google Search Grounding + DuckDuckGo fallback)
// ---------------------------------------------------------------------------

/**
 * Performs a zero-cost live web search using Gemini Google Search grounding first,
 * falling back to the DuckDuckGo Instant Answer JSON API if Gemini is unavailable or fails.
 *
 * @param query - Search query string.
 * @returns Promise resolving to a factual summary, up to 5 source links, and the engine used.
 */
export async function freeWebSearch(query: string): Promise<{
  summary: string;
  sources: { title: string; url: string }[];
  engine: 'gemini-search' | 'duckduckgo';
}> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return { summary: 'Empty search query.', sources: [], engine: 'duckduckgo' };
  }

  const geminiKey = getGeminiApiKey();
  if (geminiKey) {
    const searchModels = ['gemini-3.8-flash', 'gemini-flash-latest', 'gemini-flash-lite-latest'];
    const ai = new GoogleGenAI({ apiKey: geminiKey });

    for (const model of searchModels) {
      if (isModelOnCooldown('gemini', model)) continue;
      try {
        const res = await Promise.race([
          ai.models.generateContent({
            model,
            contents: `Search the web and provide a crisp, accurate factual summary for: "${cleanQuery}"`,
            config: {
              tools: [{ googleSearch: {} }],
              temperature: 0.2,
            },
          }),
          new Promise<never>(
            /**
             * Rejects the search race if Gemini grounding takes longer than 12 seconds.
             * @param _ - Unused resolve callback.
             * @param reject - Promise rejection callback.
             */
            (_, reject) =>
              setTimeout(
                /**
                 * Fires the timeout error for a stalled Gemini web search request.
                 */
                () => reject(new Error('Web search timeout')),
                12_000
              )
          ),
        ]);

        const text = res.text?.trim();
        const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        const sources = chunks
          .map(
            /**
             * Extracts `{ title, url }` metadata from a Gemini grounding chunk.
             * @param c - Raw grounding chunk object.
             * @returns Normalized source descriptor.
             */
            (c: any) => ({
              title: c.web?.title || 'Source',
              url: c.web?.uri || '',
            })
          )
          .filter(
            /**
             * Filters out grounding chunks that lack a valid source URL.
             * @param s - Normalized source descriptor.
             * @returns True if `s.url` is non-empty.
             */
            (s: any) => s.url
          )
          .slice(0, 5);

        if (text) {
          return { summary: text, sources, engine: 'gemini-search' };
        }
      } catch (err) {
        if (isCooldownError(err)) markModelCooldown('gemini', model);
      }
    }
  }

  // Zero-cost DuckDuckGo Instant Answer API fallback
  try {
    const ddgRes = await fetchWithTimeout(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1&skip_disambig=1`,
      {},
      10_000
    );
    if (ddgRes.ok) {
      const ddg = await ddgRes.json();
      const abstract = ddg.AbstractText || ddg.Answer || '';
      const related = Array.isArray(ddg.RelatedTopics)
        ? ddg.RelatedTopics.slice(0, 4)
            .map(
              /**
               * Extracts the descriptive text from a DuckDuckGo related topic or nested topic group.
               * @param r - Raw DuckDuckGo `RelatedTopics` entry.
               * @returns Topic summary text or `undefined`.
               */
              (r: any) => r?.Text || r?.Topics?.[0]?.Text
            )
            .filter(Boolean)
            .join('\n- ')
        : '';
      const summary = [abstract, related ? `Related:\n- ${related}` : ''].filter(Boolean).join('\n\n');
      const sources = ddg.AbstractURL
        ? [{ title: ddg.Heading || cleanQuery, url: ddg.AbstractURL }]
        : [];
      if (summary) {
        return { summary, sources, engine: 'duckduckgo' };
      }
    }
  } catch {
    // ignore fallback error
  }

  return {
    summary: `No live search results returned right now for "${cleanQuery}". Answer carefully from reliable general knowledge and note any uncertainty.`,
    sources: [],
    engine: 'duckduckgo',
  };
}

// ---------------------------------------------------------------------------
// 5. Normalized 768-dim Embeddings (pgvector Second Brain RAG)
// ---------------------------------------------------------------------------

/**
 * Generates an L2-normalized 768-dimensional embedding vector for a note or search query
 * using `gemini-embedding-001` so pgvector cosine similarity queries stay accurate.
 *
 * @param text - Input text to embed (truncated to 8,000 characters).
 * @param taskType - Gemini embedding task hint (`'RETRIEVAL_DOCUMENT'` or `'RETRIEVAL_QUERY'`).
 * @returns Promise resolving to a unit-length 768-element number array, or `null` on error/missing key.
 */
export async function generateTextEmbedding768(
  text: string,
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' = 'RETRIEVAL_DOCUMENT'
): Promise<number[] | null> {
  const geminiKey = getGeminiApiKey();
  const clean = text.trim();
  if (!geminiKey || !clean) return null;

  try {
    const res = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${encodeURIComponent(
        geminiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'models/gemini-embedding-001',
          content: { parts: [{ text: clean.slice(0, 8000) }] },
          taskType,
          outputDimensionality: 768,
        }),
      },
      12_000
    );

    if (!res.ok) return null;
    const data = await res.json();
    const values = data?.embedding?.values;
    if (!Array.isArray(values) || values.length !== 768) return null;

    // L2-normalize the vector (||v|| = 1) because Matryoshka/truncated 768-d embeddings are not unit-length by default
    let normSq = 0;
    for (const v of values) normSq += v * v;
    const norm = Math.sqrt(normSq);
    if (!Number.isFinite(norm) || norm === 0) return null;

    return values.map(
      /**
       * Divides a single embedding component by the L2 norm and rounds to 6 decimal places.
       * @param v - Raw embedding dimension value.
       * @returns Normalized coordinate value.
       */
      (v: number) => Number((v / norm).toFixed(6))
    );
  } catch {
    return null;
  }
}
