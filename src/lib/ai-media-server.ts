import { GoogleGenAI } from '@google/genai';
import {
  generatePlainText,
  generateStructuredJson,
  getCandidateModels,
  getGeminiApiKey,
  isModelOnCooldown,
  markModelCooldown,
} from '@/lib/ai-providers';
import { normalizeNewYearBlueprint, type NewYearPlanBlueprint } from '@/lib/new-year';

export type VisionAnalysisMode = 'receipt' | 'document' | 'syllabus' | 'exam_table' | 'auto';

const GROQ_SUPPORTED_AUDIO_EXTS = new Set([
  'flac',
  'mp3',
  'mp4',
  'mpeg',
  'mpga',
  'm4a',
  'ogg',
  'opus',
  'wav',
  'webm',
]);

/**
 * Normalizes audio filenames for Groq Whisper compatibility — specifically
 * rewriting Telegram's `.oga` Ogg/Opus voice-note extension to `.ogg`.
 *
 * @param filename - Raw filename or extension hint.
 * @returns Groq-compatible filename guaranteed to end with a supported audio extension.
 */
export function normalizeGroqAudioFilename(filename: string): string {
  const clean = (filename || 'recording.webm').trim();
  const ext = clean.split('.').pop()?.toLowerCase() || '';
  if (ext === 'oga') return clean.replace(/\.oga$/i, '.ogg');
  if (GROQ_SUPPORTED_AUDIO_EXTS.has(ext)) return clean;
  return 'voice.ogg';
}

export type AudioTranscriptionOptions = {
  /** Known folder names for the active user to improve code-switching spelling. */
  folderNames?: string[];
  /** Optional Whisper conditioning prompt when calling Groq directly. */
  prompt?: string;
  /** Optional Groq Whisper model override (`'whisper-large-v3'` or `'whisper-large-v3-turbo'`). */
  model?: string;
};

/**
 * Infers a clean audio MIME type from a filename extension or fallback `Blob.type`.
 *
 * @param filename - Audio filename or extension hint.
 * @param fallbackType - Existing `Blob.type` value if already populated.
 * @returns Standard audio MIME string supported by Gemini and Groq.
 */
export function inferAudioMimeType(filename: string, fallbackType?: string): string {
  const cleanFallback = (fallbackType || '').split(';')[0].trim().toLowerCase();
  if (cleanFallback.startsWith('audio/')) {
    if (cleanFallback === 'audio/oga' || cleanFallback === 'audio/opus') return 'audio/ogg';
    return cleanFallback;
  }

  const ext = (filename || '').trim().split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'mp3':
    case 'mpeg':
    case 'mpga':
      return 'audio/mpeg';
    case 'm4a':
    case 'mp4':
      return 'audio/mp4';
    case 'wav':
      return 'audio/wav';
    case 'webm':
      return 'audio/webm';
    case 'flac':
      return 'audio/flac';
    case 'oga':
    case 'ogg':
    case 'opus':
    default:
      return 'audio/ogg';
  }
}

/**
 * Removes surrounding quotes or markdown wrappers accidentally returned by transcription models.
 *
 * @param raw - Raw transcript string from Gemini or Whisper.
 * @returns Cleaned single-block transcript string.
 */
export function normalizeTranscriptOutput(raw: string): string {
  let cleaned = (raw || '').trim();
  if (!cleaned) return '';
  cleaned = cleaned.replace(/^```(?:\w+)?\s*/i, '').replace(/\s*```$/i, '').trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned.replace(/\s+/g, ' ').trim();
}

/**
 * Builds bilingual (Arabic + English code-switching) system and conditioning prompts
 * tailored to Evolve Life OS vocabulary and the user's task folder names.
 *
 * @param folderNames - Optional list of active task folder names for contextual recognition.
 * @returns Prompt pair containing `geminiSystemPrompt` and concise `whisperPrompt`.
 */
export function buildBilingualAudioPrompt(folderNames?: string[]): {
  geminiSystemPrompt: string;
  whisperPrompt: string;
} {
  const uniqueFolders = Array.from(
    new Set(
      (folderNames || [])
        .map((name) => name.trim())
        .filter((name) => name.length > 0)
    )
  ).slice(0, 25);

  const folderContextLine =
    uniqueFolders.length > 0
      ? `\nKnown user task folders (match exact spelling/casing when spoken): ${uniqueFolders.join(', ')}.`
      : '';

  const geminiSystemPrompt = `You are a professional verbatim speech-to-text transcriber for Evolve Life OS.
The speaker naturally code-switches between English and Arabic (including Egyptian Arabic and Modern Standard Arabic) within the same sentence.

CRITICAL SCRIPT & ACCURACY RULES:
1. Transcribe the exact spoken words verbatim without translating, summarizing, or adding commentary.
2. Keep English words in English Latin script (e.g., add, folder, task, video, lesson, lecture, duration, minutes, min, priority, high, urgent, due, Arabic, English, Physics, Chemistry, Math).
3. Keep Arabic words and titles in clean Arabic script (e.g., مراجعة نحو, حصة, درس, فيزياء, كيمياء, امتحان).
4. NEVER transliterate English words into Arabic letters (never write فولدر or فيديو or ديوريشن or ارابيك when the speaker spoke English), and NEVER transliterate spoken Arabic phrases into Latin letters.
5. Preserve numbers, durations, times, and amounts as digits (e.g., 71 minutes, 45 min, 200 EGP).
6. Return ONLY the clean transcript text with natural punctuation and no quotes or markdown.${folderContextLine}`;

  const whisperFolders =
    uniqueFolders.length > 0 ? ` Folders: ${uniqueFolders.slice(0, 12).join(', ')}.` : '';

  const whisperPrompt = `Bilingual Arabic and English code-switching voice command for Evolve Life OS. Keep English words in English and Arabic titles in Arabic script. Example: Add to the Arabic folder a video called مراجعة نحو and its duration is 71 minutes. سجل مهمة جديدة في folder الفيزياء.${whisperFolders}`;

  return { geminiSystemPrompt, whisperPrompt };
}

/**
 * Repairs Groq Whisper bilingual code-switching output when phonetic Arabic transliterations
 * replace spoken English domain words, while keeping true Arabic titles intact.
 *
 * @param rawTranscript - Raw transcript returned by Whisper.
 * @param folderNames - Optional list of user folder names for exact spelling recovery.
 * @returns Cleaned bilingual transcript, or `rawTranscript` on bypass/fallback.
 */
export async function repairBilingualTranscript(
  rawTranscript: string,
  folderNames?: string[]
): Promise<string> {
  const baseline = normalizeTranscriptOutput(rawTranscript);
  if (!baseline || !/[\u0600-\u06FF]/.test(baseline)) {
    return baseline;
  }

  const uniqueFolders = Array.from(
    new Set(
      (folderNames || [])
        .map((name) => name.trim())
        .filter((name) => name.length > 0)
    )
  ).slice(0, 25);

  const systemPrompt = `You fix speech-to-text transcripts where a user spoke mixed English + Arabic (Egyptian Arabic/MSA) and Whisper phonetically transliterated English words into Arabic letters.

RULES:
- Restore words that were clearly spoken in English back into proper English words (for example: أرابيك/ارابيك -> Arabic, فولدر -> folder, تاسك -> task, فيديو -> video, ديوريشن -> duration, مينتس/مينيت -> minutes, أد/أضف if phonetic "اد" -> add, ليسون -> lesson, بريورتي -> priority, هاي -> high, أرجنت -> urgent).
- Keep genuine Arabic words, names, and lesson/task titles in natural Arabic script (e.g., مراجعة نحو, حصة كيمياء, الفصل الأول).
- Keep numbers and durations as digits.
- Do NOT translate pure Arabic sentences into English, and do NOT invent extra words.
- Return ONLY the repaired single-line transcript with no explanation.${
    uniqueFolders.length > 0 ? `\nUser task folders: ${uniqueFolders.join(', ')}.` : ''
  }`;

  try {
    const { text } = await generatePlainText(systemPrompt, baseline, {
      temperature: 0.1,
      maxTokens: 512,
      strategy: 'speed',
    });
    const repaired = normalizeTranscriptOutput(text);
    if (!repaired || repaired.length > baseline.length * 3 + 40) {
      return baseline;
    }
    return repaired;
  } catch {
    return baseline;
  }
}

/**
 * Transcribes an audio `Blob` using Gemini native multimodal audio across candidate models
 * with automatic 429 cooldown failover. Excels at Arabic + English code-switching.
 *
 * @param file - Audio binary (`ogg`, `webm`, `mp4`, `mp3`, `wav`, etc.).
 * @param filename - Filename hint including extension.
 * @param options - Optional transcription options (such as user `folderNames`).
 * @returns Clean verbatim bilingual transcript.
 */
export async function transcribeAudioWithGemini(
  file: Blob,
  filename: string = 'voice.ogg',
  options?: AudioTranscriptionOptions
): Promise<string> {
  const geminiKey = getGeminiApiKey();
  if (!geminiKey) {
    throw new Error('Gemini API key is not configured for audio transcription.');
  }
  if (file.size > 19 * 1024 * 1024) {
    throw new Error('Audio clip exceeds Gemini inline audio limit (19 MB).');
  }

  const mimeType = inferAudioMimeType(filename, file.type);
  const arrayBuffer = await file.arrayBuffer();
  const base64Audio = Buffer.from(arrayBuffer).toString('base64');
  if (!base64Audio) {
    throw new Error('Missing audio payload.');
  }

  const { geminiSystemPrompt } = buildBilingualAudioPrompt(options?.folderNames);
  const ai = new GoogleGenAI({ apiKey: geminiKey });
  const candidateModels = getCandidateModels('gemini');
  let lastError: unknown = null;

  for (const modelName of candidateModels) {
    if (isModelOnCooldown('gemini', modelName)) continue;

    try {
      const audioPart = {
        inlineData: {
          data: base64Audio,
          mimeType,
        },
      };

      const result = await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents: [geminiSystemPrompt, audioPart],
          config: { temperature: 0.1 },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout on Gemini audio ${modelName}`)), 20_000)
        ),
      ]);

      const cleaned = normalizeTranscriptOutput(result.text || '');
      if (cleaned) return cleaned;
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '').toLowerCase();
      if (
        msg.includes('429') ||
        msg.includes('quota') ||
        msg.includes('rate') ||
        msg.includes('resource_exhausted')
      ) {
        markModelCooldown('gemini', modelName);
      }
      console.warn(`[Gemini Audio] Model ${modelName} failed:`, err);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to transcribe audio with Gemini');
}

/**
 * Transcribes an audio `Blob` using Groq Whisper (`whisper-large-v3` by default, or an override).
 * Supports optional bilingual conditioning prompts for improved Arabic/English recognition.
 *
 * @param file - Audio binary (`webm`, `ogg`, `mp4`, `mp3`, `wav`, etc.).
 * @param filename - Filename hint including extension (e.g. `'voice.ogg'`).
 * @param options - Optional conditioning `prompt` and `model` override.
 * @returns Trimmed transcript text.
 */
export async function transcribeAudioWithGroq(
  file: Blob,
  filename: string = 'recording.webm',
  options?: AudioTranscriptionOptions
): Promise<string> {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey) {
    throw new Error('GROQ_API_KEY is not configured for voice transcription.');
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('Audio clip exceeds 25 MB limit.');
  }

  const normalizedName = normalizeGroqAudioFilename(filename);
  const groqFormData = new FormData();
  groqFormData.append('file', file, normalizedName);
  groqFormData.append('model', options?.model || 'whisper-large-v3');
  groqFormData.append('response_format', 'json');
  if (options?.prompt) {
    groqFormData.append('prompt', options.prompt);
  }

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${groqKey}`,
    },
    body: groqFormData,
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Transcription failed (${res.status}): ${errorText || res.statusText}`);
  }

  const data = await res.json();
  return normalizeTranscriptOutput(data?.text || '');
}

/**
 * Smart multi-engine voice transcription router optimized for mixed Arabic + English
 * code-switching at zero extra cost:
 * 1. **Primary (`Gemini Native Audio`)**: Sends raw audio directly to Gemini with script & folder hints.
 * 2. **Fallback (`Groq Whisper large-v3` -> `large-v3-turbo`)**: Uses a bilingual prompt + automatic
 *    LLM code-switching repair when Arabic/English transliteration artifacts occur.
 *
 * @param file - Audio binary (`ogg`, `webm`, `mp4`, `mp3`, `wav`, etc.).
 * @param filename - Filename hint including extension (e.g. `'voice.ogg'`).
 * @param options - Optional context such as user `folderNames`.
 * @returns Clean, verbatim bilingual transcript ready for command/AI execution.
 */
export async function transcribeAudioSmart(
  file: Blob,
  filename: string = 'recording.webm',
  options?: AudioTranscriptionOptions
): Promise<string> {
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('Audio clip exceeds 25 MB limit.');
  }

  if (getGeminiApiKey()) {
    try {
      const geminiText = await transcribeAudioWithGemini(file, filename, options);
      if (geminiText) return geminiText;
    } catch (err) {
      console.warn('[Smart Audio] Gemini native transcription failed, falling back to Groq Whisper:', err);
    }
  }

  const { whisperPrompt } = buildBilingualAudioPrompt(options?.folderNames);
  const whisperModels = ['whisper-large-v3', 'whisper-large-v3-turbo'];
  let lastGroqError: unknown = null;

  for (const model of whisperModels) {
    try {
      const rawText = await transcribeAudioWithGroq(file, filename, {
        ...options,
        model,
        prompt: options?.prompt || whisperPrompt,
      });
      if (rawText) {
        return await repairBilingualTranscript(rawText, options?.folderNames);
      }
    } catch (err) {
      lastGroqError = err;
      console.warn(`[Smart Audio] Groq ${model} failed:`, err);
    }
  }

  throw lastGroqError instanceof Error
    ? lastGroqError
    : new Error('Voice transcription failed across all available providers.');
}

/**
 * Analyzes an image (`base64`) using Gemini Vision across candidate models with
 * automatic quota/429 cooldown fallback. Supports receipts, notes/documents,
 * and course syllabi.
 *
 * @param rawBase64 - Raw base64 or data-URI image payload.
 * @param mimeType - Image MIME type (e.g. `'image/jpeg'`).
 * @param mode - Extraction schema mode (`'receipt' | 'document' | 'syllabus'`).
 * @returns Parsed JSON object conforming to the requested mode schema.
 */
export async function analyzeImageWithGeminiVision(
  rawBase64: string,
  mimeType: string = 'image/jpeg',
  mode: VisionAnalysisMode = 'receipt'
): Promise<any> {
  const geminiKey = getGeminiApiKey();
  if (!geminiKey) {
    throw new Error('Gemini API key is not configured for vision analysis.');
  }

  let base64Data = rawBase64;
  if (base64Data.includes('base64,')) {
    base64Data = base64Data.split('base64,')[1];
  }
  if (!base64Data) {
    throw new Error('Missing image data.');
  }

  let systemPrompt = '';
  if (mode === 'receipt') {
    systemPrompt = `
You are an expert financial receipt scanner. Analyze this receipt or bill image and extract the key financial data.
Return ONLY a valid JSON object matching this schema without any markdown backticks or commentary:
{
  "vendor": "Merchant or store name",
  "amount": 25.50,
  "currency": "$",
  "date": "YYYY-MM-DD",
  "category": "Food" | "Transport" | "Shopping" | "Entertainment" | "Bills" | "Health" | "Education" | "Salary" | "Freelance" | "Other",
  "description": "Short description of items purchased",
  "tax": null or number
}
CRITICAL RULES:
- "amount" MUST be a pure positive number (float, e.g. 25.50, NEVER a string or including currency symbols like "$").
- "date" MUST be in strict YYYY-MM-DD format. If no date is found or unclear, use today's date.
If any field cannot be found, make a reasonable estimate or leave it null.
`;
  } else if (mode === 'syllabus') {
    systemPrompt = `
You are an academic course, video playlist, & syllabus extractor (English and Arabic supported).
Analyze this photo of a syllabus, textbook table of contents, or teacher course video list (e.g. Bassthalk, Mr. Mohamed Saeed).
Return ONLY a valid JSON object without markdown backticks:
{
  "folder_name": "Detected course/subject title",
  "deadline": "YYYY-MM-DD" or null,
  "lessons": [
    {
      "title": "Lesson 1: Topic title",
      "priority": "high" | "medium" | "low",
      "difficulty": "easy" | "medium" | "hard",
      "estimated_duration": 43
    }
  ]
}
CRITICAL RULES:
- Convert any visible video duration next to a lesson (like 42:15, 1:10:00, ٤٥ دقيقة, or 45 min) accurately into whole integer minutes for estimated_duration.
- Keep lessons in strict natural ascending numerical order. Maximum 25 lessons.
`;
  } else if (mode === 'exam_table') {
    systemPrompt = `
You are an expert academic exam timetable & schedule OCR reader (English and Arabic supported).
Carefully inspect this exam schedule image/table and extract EVERY exam row accurately.
Return ONLY valid JSON without markdown backticks:
{
  "detected_type": "exam_table",
  "table_title": "Detected schedule title (e.g. Final Exam Schedule)",
  "exams": [
    {
      "subject": "Subject or course name",
      "date": "YYYY-MM-DD",
      "start_time": "09:00",
      "duration_minutes": 120,
      "location": "Room/Hall/Building or null",
      "notes": "Seat number, paper code, or null"
    }
  ]
}
CRITICAL RULES:
- Convert Arabic/Hindu numerals (٠١٢٣٤٥٦٧٨٩) and month names (English or Arabic) into strict YYYY-MM-DD dates and 24-hour HH:MM start_time (convert 1:00 PM or ١:٠٠ م to 13:00).
- Preserve subject names accurately in the language written on the table.
- Include every visible exam row cleanly.
`;
  } else if (mode === 'auto') {
    systemPrompt = `
Inspect this image carefully and determine what type of document it is:
- "exam_table": An academic exam timetable, test schedule, or date/subject/time matrix (English or Arabic).
- "receipt": A store bill, restaurant receipt, invoice, or payment proof.
- "syllabus": A course syllabus, textbook table of contents, or list of chapters/lessons to study.
- "document": A study page, handwritten notes, whiteboard, or general document.

Return ONLY valid JSON without markdown backticks matching the schema for detected_type:
1) If "exam_table":
{ "detected_type": "exam_table", "table_title": "...", "exams": [{ "subject": "...", "date": "YYYY-MM-DD", "start_time": "HH:MM", "duration_minutes": 120, "location": null, "notes": null }] }
2) If "receipt":
{ "detected_type": "receipt", "vendor": "...", "amount": 25.50, "currency": "$", "date": "YYYY-MM-DD", "category": "Food|Transport|Shopping|Entertainment|Bills|Health|Education|Salary|Freelance|Other", "description": "...", "tax": null }
3) If "syllabus":
{ "detected_type": "syllabus", "folder_name": "...", "deadline": null, "lessons": [{ "title": "...", "priority": "high|medium|low", "difficulty": "easy|medium|hard", "estimated_duration": 30 }] }
4) If "document":
{ "detected_type": "document", "title": "...", "summary": "...", "action_items": [], "tags": [], "markdown_content": "..." }
`;
  } else {
    systemPrompt = `
You are an intelligent document reader. Analyze this document, page, or whiteboard note and extract structured notes.
Return ONLY a valid JSON object matching this schema without any markdown backticks or commentary:
{
  "title": "Concise descriptive title of document",
  "summary": "Executive summary of the document",
  "action_items": ["Action item 1", "Action item 2"],
  "tags": ["tag1", "tag2"],
  "markdown_content": "Full formatted markdown notes capturing all critical information from the document"
}
`;
  }

  const ai = new GoogleGenAI({ apiKey: geminiKey });
  const candidateModels = getCandidateModels('gemini');
  let parsedResult: any = null;
  let lastError: any = null;

  for (const modelName of candidateModels) {
    if (isModelOnCooldown('gemini', modelName)) continue;
    try {
      const imagePart = {
        inlineData: {
          data: base64Data,
          mimeType,
        },
      };
      const result = await ai.models.generateContent({
        model: modelName,
        contents: [systemPrompt, imagePart],
        config: { responseMimeType: 'application/json' },
      });
      const responseText = (result.text || '').trim();
      try {
        parsedResult = JSON.parse(responseText);
        if (parsedResult) break;
      } catch {
        const cleaned = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
        parsedResult = JSON.parse(cleaned);
        if (parsedResult) break;
      }
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('429') || msg.includes('quota')) {
        markModelCooldown('gemini', modelName);
      }
      console.warn(`[Gemini Vision] Model ${modelName} failed:`, err);
    }
  }

  if (!parsedResult) {
    throw lastError || new Error('Failed to analyze image with Gemini Vision');
  }

  return parsedResult;
}

/**
 * Extracts a structured {@link NewYearPlanBlueprint} (folders, concrete tasks with
 * durations/due dates, and recurring daily/weekly habits) directly from an external
 * AI-generated or personal Year Plan PDF using Gemini native PDF multimodal reading.
 * Supports English, Arabic, and bilingual PDFs cleanly.
 *
 * @param rawBase64 - Raw base64 or data-URI PDF payload (`<= 15 MB`).
 * @param extraInstructions - Optional user caption/preferences to emphasize when extracting.
 * @returns Normalized {@link NewYearPlanBlueprint}.
 */
export async function parseNewYearPlanPdfWithGemini(
  rawBase64: string,
  extraInstructions?: string
): Promise<NewYearPlanBlueprint> {
  const geminiKey = getGeminiApiKey();
  if (!geminiKey) {
    throw new Error('Gemini API key is not configured for PDF analysis.');
  }

  let base64Data = rawBase64;
  if (base64Data.includes('base64,')) {
    base64Data = base64Data.split('base64,')[1];
  }
  if (!base64Data) {
    throw new Error('Missing PDF data.');
  }

  const extraLine = extraInstructions?.trim()
    ? `\nUser's extra preferences/notes: ${extraInstructions.trim().slice(0, 500)}`
    : '';

  const systemPrompt = `You are an expert New Year 2027 Transformation Architect for Evolve Life OS.
Read the attached PDF carefully (it may come from ChatGPT, Claude, Gemini, Notion, or personal notes, in English, Arabic, or mixed Arabic+English).
Extract EVERY major goal theme, actionable step/milestone, and recurring routine into a structured JSON execution plan for 2027.

Return ONLY valid JSON matching this exact schema (no markdown fences or commentary):
{
  "vision_title": "Concise inspiring title for their 2027 plan",
  "mantra": "One memorable sentence summarizing their 2027 direction",
  "ai_coach_note": "2-3 sentences analyzing the PDF plan and suggesting how to execute it sustainably in Evolve",
  "identity_shifts": ["Identity shift 1", "Identity shift 2"],
  "folders": [
    {
      "name": "Goal Area / Pillar name (concise, 2-5 words)",
      "color": "blue" | "purple" | "emerald" | "amber" | "rose" | "cyan",
      "icon": "book" | "graduation-cap" | "folder" | "file-text" | "award",
      "description": "What success in this folder looks like in 2027",
      "due_date": "YYYY-MM-DD" or null,
      "tasks": [
        {
          "title": "Specific concrete action step (preserve Arabic/English language as written)",
          "priority": "urgent" | "high" | "medium" | "low",
          "difficulty": "easy" | "medium" | "hard",
          "estimated_duration": 30,
          "due_date": "YYYY-MM-DD" or null,
          "description": "Optional helpful context"
        }
      ]
    }
  ],
  "habits": [
    {
      "name": "Recurring daily or weekly habit name",
      "frequency": "daily" | "weekly",
      "color": "emerald" | "blue" | "purple" | "amber" | "rose" | "cyan",
      "icon": "🔥",
      "description": "Why/when to do this habit"
    }
  ]
}

Rules:
- Convert high-level resolutions into concrete, measurable tasks inside logical folders (up to 8 folders, up to 40 total tasks) and recurring daily/weekly habits (up to 15 habits).
- Preserve the user's original language (Arabic names/tasks stay in crisp Arabic, English stays in English).
- Use realistic 2027 dates (starting from January 2027) if timeframes/months/quarters are mentioned in the PDF.${extraLine}`;

  const ai = new GoogleGenAI({ apiKey: geminiKey });
  const candidateModels = getCandidateModels('gemini');
  let parsedResult: any = null;
  let lastError: unknown = null;

  for (const modelName of candidateModels) {
    if (isModelOnCooldown('gemini', modelName)) continue;
    try {
      const pdfPart = {
        inlineData: {
          data: base64Data,
          mimeType: 'application/pdf',
        },
      };
      const result = await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents: [systemPrompt, pdfPart],
          config: { responseMimeType: 'application/json' },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout on Gemini PDF ${modelName}`)), 35_000)
        ),
      ]);

      const responseText = (result.text || '').trim();
      try {
        parsedResult = JSON.parse(responseText);
        if (parsedResult) break;
      } catch {
        const cleaned = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
        parsedResult = JSON.parse(cleaned);
        if (parsedResult) break;
      }
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('429') || msg.includes('quota') || msg.includes('resource_exhausted')) {
        markModelCooldown('gemini', modelName);
      }
      console.warn(`[Gemini PDF] Model ${modelName} failed:`, err);
    }
  }

  if (!parsedResult) {
    throw lastError instanceof Error
      ? lastError
      : new Error('Failed to parse Year Plan PDF with Gemini');
  }

  return normalizeNewYearBlueprint(parsedResult);
}

export interface ExtractedCurriculumMaterial {
  title: string;
  topics: string[];
  extracted_text: string;
}

/**
 * Extracts dense, quiz-ready study notes, definitions, rules, formulas, and chapter
 * topics from an uploaded PDF, textbook/slide photo, or pasted curriculum text.
 * Supports Arabic, English, French, and mixed-script academic materials.
 *
 * @param input - Uploaded file payload (`pdf` / `image` / `text`) plus subject hint.
 * @returns Structured `{ title, topics, extracted_text }`.
 */
export async function extractCurriculumMaterialWithGemini(input: {
  kind: 'pdf' | 'image' | 'text';
  fileName: string;
  mimeType: string;
  base64Data?: string;
  rawText?: string;
  subjectName?: string;
  customTitle?: string;
}): Promise<ExtractedCurriculumMaterial> {
  const fallbackTitle =
    (input.customTitle || '').trim() ||
    input.fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() ||
    'Study Material';

  const systemPrompt = `You are an academic curriculum extractor for Evolve Life OS.
Extract ALL concrete examinable knowledge from the provided ${
    input.subjectName ? `"${input.subjectName}" ` : ''
  }study material (${input.kind === 'pdf' ? 'PDF document' : input.kind === 'image' ? 'book/note photo' : 'study text'}).

Return ONLY valid JSON matching this schema:
{
  "title": "Clean concise chapter or document title (preserve original language)",
  "topics": ["Topic 1", "Topic 2"],
  "extracted_text": "Dense, well-organized study summary preserving exact definitions, formulas, vocabulary, grammar rules, dates, examples, and key facts directly from the source."
}

CRITICAL RULES:
- Preserve the source language faithfully (English, Arabic, French, etc.).
- Capture specific testable facts, distinctions, equations, vocabulary, and steps — NOT vague generalizations.
- Cap "topics" at up to 10 concise labels and keep "extracted_text" thorough (up to ~11,000 characters).`;

  if (input.kind === 'text') {
    const raw = (input.rawText || '').trim();
    if (!raw) {
      throw new Error('Curriculum text cannot be empty.');
    }
    try {
      const parsed = await generateStructuredJson<Partial<ExtractedCurriculumMaterial>>(
        systemPrompt,
        `File name: "${input.fileName}"\n\nContent:\n${raw.slice(0, 18_000)}`,
        { strategy: 'long-context', temperature: 0.15, maxTokens: 3500 }
      );
      return {
        title: (input.customTitle || parsed?.title || fallbackTitle).trim().slice(0, 140),
        topics: Array.isArray(parsed?.topics)
          ? parsed.topics.map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
          : [],
        extracted_text: (parsed?.extracted_text || raw).trim().slice(0, 14_000),
      };
    } catch {
      return {
        title: fallbackTitle.slice(0, 140),
        topics: [],
        extracted_text: raw.slice(0, 14_000),
      };
    }
  }

  const geminiKey = getGeminiApiKey();
  if (!geminiKey) {
    throw new Error('Gemini API key is required to read curriculum PDFs and photos.');
  }

  let cleanBase64 = input.base64Data || '';
  if (cleanBase64.includes('base64,')) {
    cleanBase64 = cleanBase64.split('base64,')[1];
  }
  if (!cleanBase64) {
    throw new Error('Missing uploaded file content.');
  }

  const ai = new GoogleGenAI({ apiKey: geminiKey });
  const candidateModels = getCandidateModels('gemini');
  let parsedResult: Partial<ExtractedCurriculumMaterial> | null = null;
  let lastError: unknown = null;

  for (const modelName of candidateModels) {
    if (isModelOnCooldown('gemini', modelName)) continue;
    try {
      const mediaPart = {
        inlineData: {
          data: cleanBase64,
          mimeType: input.mimeType,
        },
      };
      const result = await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents: [systemPrompt, mediaPart],
          config: { responseMimeType: 'application/json' },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout on Gemini curriculum ${modelName}`)), 35_000)
        ),
      ]);

      const responseText = (result.text || '').trim();
      const cleaned = responseText.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
      parsedResult = JSON.parse(cleaned) as Partial<ExtractedCurriculumMaterial>;
      if (parsedResult) break;
    } catch (err: unknown) {
      lastError = err;
      const msg = String(err instanceof Error ? err.message : err).toLowerCase();
      if (msg.includes('429') || msg.includes('quota') || msg.includes('resource_exhausted')) {
        markModelCooldown('gemini', modelName);
      }
      console.warn(`[Gemini Curriculum] Model ${modelName} failed:`, err);
    }
  }

  if (!parsedResult || !(parsedResult.extracted_text || '').trim()) {
    throw lastError instanceof Error
      ? lastError
      : new Error('Could not extract readable study content from that file.');
  }

  return {
    title: (input.customTitle || parsedResult.title || fallbackTitle).trim().slice(0, 140),
    topics: Array.isArray(parsedResult.topics)
      ? parsedResult.topics.map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
      : [],
    extracted_text: String(parsedResult.extracted_text).trim().slice(0, 14_000),
  };
}
