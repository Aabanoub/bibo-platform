import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

const ALLOWED_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm']);

/**
 * POST /api/broadcasts/upload
 * Issues a signed Supabase Storage upload URL inside `broadcast-media` exclusively
 * for verified app owners so large images or MP4/WebM videos can upload directly
 * without hitting serverless body size caps.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    if (!isOwnerUser(user)) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const rawName = typeof body?.fileName === 'string' ? body.fileName : 'asset.png';
    const ext = (rawName.split('.').pop() || '').toLowerCase();

    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return NextResponse.json(
        { error: 'Unsupported file format. Upload PNG, JPG, WEBP, GIF, MP4, or WEBM.' },
        { status: 400 }
      );
    }

    const mediaKind = ext === 'mp4' || ext === 'webm' ? 'video' : 'image';
    const objectPath = `${mediaKind}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { data, error } = await admin.storage
      .from('broadcast-media')
      .createSignedUploadUrl(objectPath);

    if (error || !data?.signedUrl) {
      console.error('[api/broadcasts/upload POST] Signed URL error:', error);
      return NextResponse.json(
        { error: 'Could not initialize media upload.' },
        { status: 500 }
      );
    }

    const { data: pub } = admin.storage.from('broadcast-media').getPublicUrl(objectPath);

    return NextResponse.json({
      signedUrl: data.signedUrl,
      token: data.token,
      path: objectPath,
      publicUrl: pub.publicUrl,
      mediaKind,
    });
  } catch (err) {
    console.error('[api/broadcasts/upload POST] Error:', err);
    return NextResponse.json({ error: 'Upload preparation failed.' }, { status: 500 });
  }
}
