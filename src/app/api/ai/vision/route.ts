import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { getCandidateModels, getGeminiApiKey, isModelOnCooldown, markModelCooldown } from '@/lib/ai-providers';
import { createServerClient } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Handles `POST /api/ai/vision` to analyze uploaded images (receipts, syllabi, or documents) with Gemini Vision.
 *
 * Accepts either `multipart/form-data` (with an `image` file) or JSON (`image` base64 string),
 * selects a mode-specific JSON extraction prompt (`receipt`, `syllabus`, or `document`),
 * and tries candidate Gemini models sequentially while respecting cooldowns on 429/quota errors.
 *
 * Side effects:
 * - Verifies the user session via Supabase Auth.
 * - Calls Google GenAI (`ai.models.generateContent`) and marks rate-limited models on cooldown.
 *
 * @param req - Next.js request with image data and optional `mode` (`'receipt' | 'document' | 'syllabus'`).
 * @returns JSON `{ mode, data }` containing the parsed structured extraction, or an error response.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const geminiKey = getGeminiApiKey();

    if (!geminiKey) {
      return NextResponse.json(
        { error: 'Gemini API key is not configured for vision analysis.' },
        { status: 500 }
      );
    }

    let base64Data = '';
    let mimeType = 'image/jpeg';
    let mode: 'receipt' | 'document' | 'syllabus' = 'receipt';

    const contentType = req.headers.get('content-type') || '';

    const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
    const ALLOWED_IMAGE_MIME = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'image/heic',
      'image/heif',
    ]);

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('image') as Blob | null;
      mode = (formData.get('mode') as 'receipt' | 'document' | 'syllabus') || 'receipt';

      if (!file) {
        return NextResponse.json({ error: 'No image file uploaded.' }, { status: 400 });
      }
      if (file.size > MAX_IMAGE_BYTES) {
        return NextResponse.json({ error: 'Image exceeds 10 MB limit.' }, { status: 413 });
      }

      mimeType = file.type || 'image/jpeg';
      if (!ALLOWED_IMAGE_MIME.has(mimeType.toLowerCase())) {
        return NextResponse.json({ error: 'Unsupported image MIME type.' }, { status: 400 });
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      base64Data = buffer.toString('base64');
    } else {
      const body = await req.json();
      base64Data = typeof body.image === 'string' ? body.image : '';
      mimeType = typeof body.mimeType === 'string' ? body.mimeType : 'image/jpeg';
      mode = body.mode || 'receipt';
      if (!ALLOWED_IMAGE_MIME.has(mimeType.toLowerCase())) {
        return NextResponse.json({ error: 'Unsupported image MIME type.' }, { status: 400 });
      }
      if (base64Data.length > Math.ceil(MAX_IMAGE_BYTES * 1.4)) {
        return NextResponse.json({ error: 'Image payload exceeds 10 MB limit.' }, { status: 413 });
      }
    }

    if (!base64Data) {
      return NextResponse.json({ error: 'Missing image data.' }, { status: 400 });
    }

    // Clean base64 prefix if provided (e.g. data:image/png;base64,...)
    if (base64Data.includes('base64,')) {
      const parts = base64Data.split('base64,');
      base64Data = parts[1];
    }

    const ai = new GoogleGenAI({ apiKey: geminiKey });

    const candidateModels = getCandidateModels('gemini');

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
You are an academic course & syllabus extractor. Analyze this photo of a syllabus, textbook table of contents, or exam schedule.
Return ONLY a valid JSON object without markdown backticks:
{
  "folder_name": "Detected course/subject title",
  "deadline": "YYYY-MM-DD" or null,
  "lessons": [
    {
      "title": "Lesson 1: Topic title",
      "priority": "high" | "medium" | "low",
      "difficulty": "easy" | "medium" | "hard",
      "estimated_duration": 30 | 45 | 60
    }
  ]
}
Keep lessons in strict natural ascending numerical order. Maximum 25 lessons.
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

    let parsedResult = null;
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

    return NextResponse.json({
      mode,
      data: parsedResult,
    });
  } catch (err: unknown) {
    console.error('[/api/ai/vision] Fatal Error:', err);
    const message = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
