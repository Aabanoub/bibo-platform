import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { analyzeImageWithGeminiVision, type VisionAnalysisMode } from '@/lib/ai-media-server';
import { enforcePlatformAccessAndQuota } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Handles `POST /api/ai/vision` to analyze uploaded images (receipts, syllabi, or documents)
 * with Gemini Vision.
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

    const guardBlock = await enforcePlatformAccessAndQuota({
      user,
      featureKey: 'vision_scanner',
      quotaBucket: 'media',
      routeLabel: '/api/ai/vision',
    });
    if (guardBlock) return guardBlock;

    let base64Data = '';
    let mimeType = 'image/jpeg';
    let mode: VisionAnalysisMode = 'receipt';

    const contentType = req.headers.get('content-type') || '';
    const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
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
      mode = (formData.get('mode') as VisionAnalysisMode) || 'receipt';

      if (!file) {
        return NextResponse.json({ error: 'No image file uploaded.' }, { status: 400 });
      }
      if (file.size > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          { error: 'Image exceeds the 4 MB upload limit. Please compress or resize it first.' },
          { status: 413 }
        );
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
        return NextResponse.json(
          { error: 'Image payload exceeds the 4 MB upload limit.' },
          { status: 413 }
        );
      }
    }

    if (!base64Data) {
      return NextResponse.json({ error: 'Missing image data.' }, { status: 400 });
    }

    const parsedResult = await analyzeImageWithGeminiVision(base64Data, mimeType, mode);

    return NextResponse.json({
      mode,
      data: parsedResult,
    });
  } catch (err: unknown) {
    console.error('[/api/ai/vision] Fatal Error:', err);
    return NextResponse.json(
      { error: 'Image analysis failed right now. Please try another photo.' },
      { status: 500 }
    );
  }
}
