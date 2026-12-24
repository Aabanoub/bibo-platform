import { GoogleGenAI } from '@google/genai';
import {
  getCandidateModels,
  getGeminiApiKey,
  isModelOnCooldown,
  markModelCooldown,
} from '@/lib/ai-providers';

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

/**
 * Transcribes an audio `Blob` using Groq Whisper (`whisper-large-v3-turbo`).
 * Shared across the web `/api/ai/transcribe` endpoint and Telegram voice-message handling.
 *
 * @param file - Audio binary (`webm`, `ogg`, `mp4`, `mp3`, `wav`, etc.).
 * @param filename - Filename hint including extension (e.g. `'voice.ogg'`).
 * @returns Trimmed transcript text.
 */
export async function transcribeAudioWithGroq(
  file: Blob,
  filename: string = 'recording.webm'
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
  groqFormData.append('model', 'whisper-large-v3-turbo');
  groqFormData.append('response_format', 'json');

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
  return data?.text?.trim() || '';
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
