import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { validatePlainTextField } from '@/lib/input-validation';
import { sendOwnerTelegramAlert } from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';

/**
 * POST /api/feedback
 * Allows any signed-in user to submit a bug report or feature request directly
 * into the owner's Feedback Inbox on `/owner`.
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

    const body = await req.json().catch(() => null);
    const category =
      body?.category === 'feature' || body?.category === 'other' ? body.category : 'bug';
    const rawMessage = typeof body?.message === 'string' ? body.message.trim() : '';
    const pagePath = typeof body?.pagePath === 'string' ? body.pagePath.slice(0, 200) : '/';
    const viewport = typeof body?.viewport === 'string' ? body.viewport.slice(0, 60) : '';

    const msgErr = validatePlainTextField(rawMessage, 'Feedback message');
    if (msgErr) {
      return NextResponse.json({ error: msgErr }, { status: 400 });
    }
    if (rawMessage.length > 2000) {
      return NextResponse.json(
        { error: 'Feedback message must be 2000 characters or fewer.' },
        { status: 400 }
      );
    }

    const { error } = await supabase.from('user_feedback').insert({
      user_id: user.id,
      user_email: user.email || null,
      category,
      message: rawMessage,
      page_path: pagePath,
      viewport,
      status: 'new',
    });

    if (error) {
      console.error('[api/feedback POST] DB Error:', error.message);
      return NextResponse.json(
        { error: 'Could not save feedback right now.' },
        { status: 500 }
      );
    }

    sendOwnerTelegramAlert(
      `New Evolve Feedback (${category.toUpperCase()})\nFrom: ${user.email || user.id}\nPage: ${pagePath}\n${rawMessage.slice(0, 400)}`
    ).catch(() => {});

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    console.error('[api/feedback POST] Error:', err);
    return NextResponse.json({ error: 'Failed to submit feedback.' }, { status: 500 });
  }
}
