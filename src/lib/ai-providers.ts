import { GoogleGenerativeAI } from '@google/generative-ai';

export function getGeminiApiKey(): string | undefined {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_AI_API_KEY ||
    process.env.GOOGLE_GEMINI_API_KEY
  );
}

/**
 * Generates structured JSON using Groq (fast primary) with Gemini JSON-mode fallback.
 */
export async function generateStructuredJson<T = any>(
  systemPrompt: string,
  userPrompt: string,
  options: { temperature?: number; maxTokens?: number } = {}
): Promise<T> {
  const groqKey = process.env.GROQ_API_KEY;
  const geminiKey = getGeminiApiKey();
  const { temperature = 0.25, maxTokens = 2048 } = options;

  if (!groqKey && !geminiKey) {
    throw new Error('No AI API key configured.');
  }

  // 1. Try Groq
  if (groqKey) {
    const models = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'];
    for (const model of models) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${groqKey}`,
            'Content-Type': 'application/json',
          },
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
        if (res.ok) {
          const data = await res.json();
          const raw = data.choices?.[0]?.message?.content?.trim();
          if (raw) {
            const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
            return JSON.parse(cleaned) as T;
          }
        }
      } catch {
        // try next model
      }
    }
  }

  // 2. Fall back to Gemini JSON mode
  if (geminiKey) {
    const genAI = new GoogleGenerativeAI(geminiKey);
    const candidates = Array.from(
      new Set(
        [
          process.env.GEMINI_MODEL,
          'gemini-flash-lite-latest',
          'gemini-3.1-flash-lite',
          'gemini-3.5-flash-lite',
          'gemini-3.8-flash',
          'gemini-flash-latest',
        ].filter(Boolean) as string[]
      )
    );

    let lastErr: unknown = null;
    for (const modelName of candidates) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          systemInstruction: systemPrompt,
          generationConfig: { responseMimeType: 'application/json', temperature },
        });
        const result = await model.generateContent(userPrompt);
        const text = result.response.text().trim();
        const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
        return JSON.parse(cleaned) as T;
      } catch (err) {
        lastErr = err;
      }
    }
    if (lastErr) throw lastErr;
  }

  throw new Error('Failed to generate structured JSON response.');
}

/**
 * Generates a normalized 768-dimension embedding vector via Gemini (`gemini-embedding-001`).
 * Returns null gracefully if Gemini key is unavailable or embedding fails.
 */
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

    // L2 normalize for exact cosine similarity on truncated 768 dims
    let normSq = 0;
    for (const v of values) normSq += v * v;
    const norm = Math.sqrt(normSq);
    if (!Number.isFinite(norm) || norm === 0) return null;

    return values.map((v: number) => Number((v / norm).toFixed(6)));
  } catch {
    return null;
  }
}
