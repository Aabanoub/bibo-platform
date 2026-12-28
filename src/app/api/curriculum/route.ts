import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { extractCurriculumMaterialWithGemini } from '@/lib/ai-media-server';
import {
  ALLOWED_CURRICULUM_IMAGE_MIMES,
  CURRICULUM_STORAGE_BUCKET,
  MAX_CURRICULUM_UPLOAD_BYTES,
  buildCurriculumStoragePath,
} from '@/lib/curriculum-helpers';
import { enforcePlatformAccessAndQuota } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function inferImageMimeFromName(fileName: string, rawMime: string): string | null {
  const clean = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (ALLOWED_CURRICULUM_IMAGE_MIMES.has(clean)) return clean;
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.heif')) return 'image/heif';
  return null;
}

/**
 * GET /api/curriculum?folderId=<uuid>
 * Lists uploaded curriculum files and extracted topic metadata for the signed-in user.
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const folderId = req.nextUrl.searchParams.get('folderId')?.trim() || '';

    let query = supabase
      .from('curriculum_materials')
      .select(
        'id, user_id, folder_id, title, file_name, file_type, mime_type, file_size, storage_path, topics, extracted_text, created_at, updated_at'
      )
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(100);

    if (folderId) {
      query = query.eq('folder_id', folderId);
    }

    const { data, error } = await query;
    if (error) {
      console.error('[GET /api/curriculum] Query error:', error);
      return NextResponse.json({ error: 'Failed to load curriculum files.' }, { status: 500 });
    }

    const materials = (data || []).map((row) => ({
      ...row,
      preview: String(row.extracted_text || '').slice(0, 260),
      extracted_length: String(row.extracted_text || '').length,
      extracted_text: String(row.extracted_text || '').slice(0, 600),
    }));

    return NextResponse.json({ materials });
  } catch (err: unknown) {
    console.error('[GET /api/curriculum] Fatal:', err);
    return NextResponse.json({ error: 'Failed to load curriculum files.' }, { status: 500 });
  }
}

/**
 * POST /api/curriculum
 * Uploads a curriculum PDF, textbook/note photo, or study text to a subject folder,
 * extracts structured quiz-ready study material via Gemini, and stores metadata in Supabase.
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
      featureKey: 'curriculum_builder',
      quotaBucket: 'media',
      routeLabel: '/api/curriculum',
    });
    if (guardBlock) return guardBlock;

    const formData = await req.formData();
    const folderId = String(formData.get('folderId') || '').trim();
    const customTitle = String(formData.get('title') || '').trim();
    const pastedText = String(formData.get('pastedText') || '').trim();
    const uploadedFile = formData.get('file') as File | null;

    if (!folderId) {
      return NextResponse.json({ error: 'Subject folder (`folderId`) is required.' }, { status: 400 });
    }

    const { data: folder, error: folderErr } = await supabase
      .from('task_folders')
      .select('id, name')
      .eq('id', folderId)
      .eq('user_id', user.id)
      .single();

    if (folderErr || !folder) {
      return NextResponse.json({ error: 'Subject folder not found.' }, { status: 404 });
    }

    let kind: 'pdf' | 'image' | 'text' = 'text';
    let fileName = `${(customTitle || folder.name || 'curriculum-notes').slice(0, 48)}.txt`;
    let mimeType = 'text/plain';
    let fileSize = 0;
    let base64Data: string | undefined;
    let rawText: string | undefined;
    let storagePath: string | null = null;
    let fileBuffer: Buffer | null = null;

    if (uploadedFile && typeof uploadedFile.arrayBuffer === 'function' && uploadedFile.size > 0) {
      if (uploadedFile.size > MAX_CURRICULUM_UPLOAD_BYTES) {
        return NextResponse.json(
          { error: 'File exceeds the 4 MB limit. Please upload a smaller PDF or compressed photo.' },
          { status: 413 }
        );
      }

      fileName = uploadedFile.name || 'curriculum-file';
      fileSize = uploadedFile.size;
      const lowerName = fileName.toLowerCase();
      const rawMime = (uploadedFile.type || '').split(';')[0].trim().toLowerCase();

      const isPdf = rawMime === 'application/pdf' || lowerName.endsWith('.pdf');
      const isText =
        rawMime === 'text/plain' ||
        rawMime === 'text/markdown' ||
        lowerName.endsWith('.txt') ||
        lowerName.endsWith('.md');
      const inferredImageMime = inferImageMimeFromName(fileName, rawMime);

      fileBuffer = Buffer.from(await uploadedFile.arrayBuffer());

      if (isPdf) {
        kind = 'pdf';
        mimeType = 'application/pdf';
        base64Data = fileBuffer.toString('base64');
      } else if (isText) {
        kind = 'text';
        mimeType = 'text/plain';
        rawText = fileBuffer.toString('utf8');
      } else if (inferredImageMime) {
        kind = 'image';
        mimeType = inferredImageMime;
        base64Data = fileBuffer.toString('base64');
      } else {
        return NextResponse.json(
          { error: 'Unsupported file type. Upload a PDF, photo (JPG/PNG/WebP), or .txt file.' },
          { status: 400 }
        );
      }
    } else if (pastedText) {
      kind = 'text';
      mimeType = 'text/plain';
      rawText = pastedText;
      fileSize = Buffer.byteLength(pastedText, 'utf8');
    } else {
      return NextResponse.json(
        { error: 'Attach a PDF/photo or paste your curriculum text first.' },
        { status: 400 }
      );
    }

    if (fileBuffer) {
      const candidatePath = buildCurriculumStoragePath(
        user.id,
        folder.id,
        fileName,
        crypto.randomUUID().slice(0, 8)
      );
      const { error: uploadErr } = await supabase.storage
        .from(CURRICULUM_STORAGE_BUCKET)
        .upload(candidatePath, fileBuffer, {
          contentType: mimeType,
          upsert: false,
        });

      if (uploadErr) {
        console.warn('[POST /api/curriculum] Storage upload notice:', uploadErr.message);
      } else {
        storagePath = candidatePath;
      }
    }

    let extracted;
    try {
      extracted = await extractCurriculumMaterialWithGemini({
        kind,
        fileName,
        mimeType,
        base64Data,
        rawText,
        subjectName: folder.name,
        customTitle: customTitle || undefined,
      });
    } catch (extractErr) {
      if (storagePath) {
        await supabase.storage.from(CURRICULUM_STORAGE_BUCKET).remove([storagePath]).catch(() => {});
      }
      throw extractErr;
    }

    const { data: inserted, error: insertErr } = await supabase
      .from('curriculum_materials')
      .insert({
        user_id: user.id,
        folder_id: folder.id,
        title: extracted.title,
        file_name: fileName.slice(0, 200),
        file_type: kind,
        mime_type: mimeType,
        file_size: fileSize,
        storage_path: storagePath,
        extracted_text: extracted.extracted_text,
        topics: extracted.topics,
      })
      .select()
      .single();

    if (insertErr || !inserted) {
      if (storagePath) {
        await supabase.storage.from(CURRICULUM_STORAGE_BUCKET).remove([storagePath]).catch(() => {});
      }
      console.error('[POST /api/curriculum] Insert error:', insertErr);
      return NextResponse.json({ error: 'Failed to save curriculum material.' }, { status: 500 });
    }

    return NextResponse.json(
      {
        material: {
          ...inserted,
          preview: String(inserted.extracted_text || '').slice(0, 260),
          extracted_length: String(inserted.extracted_text || '').length,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    console.error('[POST /api/curriculum] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Curriculum upload failed.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/curriculum?id=<uuid>
 * Removes an uploaded curriculum file from Storage and deletes its DB record.
 */
export async function DELETE(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }

    const materialId = req.nextUrl.searchParams.get('id')?.trim() || '';
    if (!materialId) {
      return NextResponse.json({ error: 'Material `id` is required.' }, { status: 400 });
    }

    const { data: existing, error: fetchErr } = await supabase
      .from('curriculum_materials')
      .select('id, storage_path')
      .eq('id', materialId)
      .eq('user_id', user.id)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'Curriculum material not found.' }, { status: 404 });
    }

    if (existing.storage_path) {
      await supabase.storage
        .from(CURRICULUM_STORAGE_BUCKET)
        .remove([existing.storage_path])
        .catch(() => {});
    }

    const { error: delErr } = await supabase
      .from('curriculum_materials')
      .delete()
      .eq('id', materialId)
      .eq('user_id', user.id);

    if (delErr) {
      return NextResponse.json({ error: 'Failed to delete curriculum file.' }, { status: 500 });
    }

    return NextResponse.json({ deleted: true, id: materialId });
  } catch (err: unknown) {
    console.error('[DELETE /api/curriculum] Error:', err);
    return NextResponse.json({ error: 'Failed to delete curriculum file.' }, { status: 500 });
  }
}
