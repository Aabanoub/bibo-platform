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

export interface ChatTurnMessage {
  role: 'user' | 'assistant';
  content: string;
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

export function isModelOnCooldown(provider: ProviderId, model: string, now = Date.now()): boolean {
  const until = modelCooldownUntil.get(`${provider}:${model}`) ?? 0;
  return now < until;
}

export function markModelCooldown(
  provider: ProviderId,
  model: string,
  durationMs = 60_000,
  now = Date.now()
): void {
  modelCooldownUntil.set(`${provider}:${model}`, now + durationMs);
}

export function clearCooldownsForTest(): void {
  modelCooldownUntil.clear();
}

export function getGeminiApiKey(): string | undefined {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_AI_API_KEY ||
    process.env.GOOGLE_GEMINI_API_KEY
  );
}

export function getProviderKeys() {
  return {
    groq: process.env.GROQ_API_KEY,
    cerebras: process.env.CEREBRAS_API_KEY,
    gemini: getGeminiApiKey(),
    openrouter: process.env.OPENROUTER_API_KEY,
  };
}

export function getProviderOrder(strategy: RouteStrategy = 'speed'): ProviderId[] {
  if (strategy === 'long-context') {
    return ['gemini', 'groq', 'openrouter', 'cerebras'];
  }
  if (strategy === 'reasoning') {
    return ['groq', 'gemini', 'cerebras', 'openrouter'];
  }
  return ['groq', 'cerebras', 'gemini', 'openrouter'];
}

export function getCandidateModels(provider: ProviderId): string[] {
  if (provider === 'groq') {
    return ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'llama-3.3-70b-versatile', 'openai/gpt-oss-20b'];
  }
  if (provider === 'cerebras') {
    return ['qwen-3-32b', 'llama-3.3-70b'];
  }
  if (provider === 'openrouter') {
    return [
      'nvidia/nemotron-3-ultra-550b-a55b:free',
      'nvidia/nemotron-3.5-lightning:free',
      'openrouter/free',
    ];
  }
  return Array.from(
    new Set(
      [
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
      Object.entries(prop.properties).map(([k, v]) => [k, convertPropertyToGeminiSchema(v)])
    );
    if (prop.required?.length) schema.required = prop.required;
  }
  return schema;
}

export function convertToolsToGeminiDeclarations(tools: AgentToolSpec[]): FunctionDeclaration[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: {
      type: Type.OBJECT,
      properties: Object.fromEntries(
        Object.entries(t.parameters.properties).map(([k, v]) => [k, convertPropertyToGeminiSchema(v)])
      ),
      ...(t.parameters.required?.length ? { required: t.parameters.required } : {}),
    },
  }));
}

function shouldCooldownStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 402;
}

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
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`Timeout on Gemini model ${model}`)), 15_000)
            ),
          ]);
          const text = response.text?.trim();
          if (text) {
            const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
            return JSON.parse(cleaned) as T;
          }
        } else {
          const res = await fetch(OPENAI_COMPAT_URLS[provider], {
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
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`Timeout on Gemini ${model}`)), 15_000)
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
          const res = await fetch(OPENAI_COMPAT_URLS[provider], {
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
  const openAiTools = tools.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));

  const convMessages: any[] = [
    { role: 'system', content: systemPrompt },
    ...messages.map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    })),
  ];

  let toolSteps = 0;

  for (let step = 0; step < options.maxSteps; step++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18_000);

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
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v);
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

  const contents: Content[] = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'model' : 'user';
    const last = contents[contents.length - 1];
    if (last && last.role === role) {
      last.parts = [...(last.parts || []), { text: m.content }];
    } else {
      contents.push({ role, parts: [{ text: m.content }] });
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
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout on Gemini ${model}`)), 16_000)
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
        modelContent = { role: 'model', parts: calls.map((c) => ({ functionCall: c })) };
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
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout on Gemini ${model}`)), 16_000)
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
        parts: calls.map((c) => ({ functionCall: c })),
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

  for (const provider of getProviderOrder(strategy)) {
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
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Web search timeout')), 12_000)
          ),
        ]);

        const text = res.text?.trim();
        const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        const sources = chunks
          .map((c: any) => ({
            title: c.web?.title || 'Source',
            url: c.web?.uri || '',
          }))
          .filter((s: any) => s.url)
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
    const ddgRes = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1&skip_disambig=1`
    );
    if (ddgRes.ok) {
      const ddg = await ddgRes.json();
      const abstract = ddg.AbstractText || ddg.Answer || '';
      const related = Array.isArray(ddg.RelatedTopics)
        ? ddg.RelatedTopics.slice(0, 4)
            .map((r: any) => r?.Text || r?.Topics?.[0]?.Text)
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
export async function generateTextEmbedding768(
  text: string,
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' = 'RETRIEVAL_DOCUMENT'
): Promise<number[] | null> {
  const geminiKey = getGeminiApiKey();
  const clean = text.trim();
  if (!geminiKey || !clean) return null;

  try {
    const res = await fetch(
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
      }
    );

    if (!res.ok) return null;
    const data = await res.json();
    const values = data?.embedding?.values;
    if (!Array.isArray(values) || values.length !== 768) return null;

    let normSq = 0;
    for (const v of values) normSq += v * v;
    const norm = Math.sqrt(normSq);
    if (!Number.isFinite(norm) || norm === 0) return null;

    return values.map((v: number) => Number((v / norm).toFixed(6)));
  } catch {
    return null;
  }
}
