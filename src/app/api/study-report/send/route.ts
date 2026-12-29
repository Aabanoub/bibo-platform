import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import {
  getStudyReportBotToken,
  isValidTelegramChatId,
  sendTelegramDocument,
} from '@/lib/telegram-client';
import { getPlatformSettings, isUserAccountLocked } from '@/lib/platform-controls';
import { isOwnerUser } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB safety cap (Telegram allows up to 50 MB)

/**
 * Authenticated endpoint that sends a Daily Study Mode Report PDF via the dedicated
 * Parent Review Telegram Bot (`TELEGRAM_STUDY_BOT_TOKEN`).
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const lockState = isUserAccountLocked(user);
    if (lockState.locked) {
      return NextResponse.json(
        { error: lockState.reason || 'Your account is temporarily locked.' },
        { status: 403 }
      );
    }

    const platformSettings = await getPlatformSettings();
    if (platformSettings.maintenance_mode && !isOwnerUser(user)) {
      return NextResponse.json(
        { error: platformSettings.maintenance_message || 'Maintenance mode is active.' },
        { status: 503 }
      );
    }

    const token = getStudyReportBotToken();
    if (!token) {
      return NextResponse.json(
        {
          error:
            'Study Mode Parent Bot is not configured yet. Add TELEGRAM_STUDY_BOT_TOKEN in Vercel Environment Variables and redeploy.',
          code: 'STUDY_BOT_NOT_CONFIGURED',
        },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const { pdfBase64, filename, caption, chatIdOverride } = body as {
      pdfBase64?: string;
      filename?: string;
      caption?: string;
      chatIdOverride?: string;
    };

    if (!pdfBase64 || typeof pdfBase64 !== 'string') {
      return NextResponse.json({ error: 'Missing PDF data.' }, { status: 400 });
    }

    // Resolve target chat ID from request override or saved profile column
    let targetChatId = typeof chatIdOverride === 'string' ? chatIdOverride.trim() : '';
    if (!targetChatId) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('study_report_chat_id')
        .eq('id', user.id)
        .maybeSingle();
      targetChatId = String(profile?.study_report_chat_id || '').trim();
    }

    if (!isValidTelegramChatId(targetChatId)) {
      return NextResponse.json(
        { error: 'Enter a valid numeric Parent Telegram Chat ID first.' },
        { status: 400 }
      );
    }

    const cleanedBase64 = pdfBase64.includes(',') ? pdfBase64.split(',')[1] : pdfBase64;
    const buffer = Buffer.from(cleanedBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_PDF_BYTES) {
      return NextResponse.json(
        { error: 'PDF file size is empty or exceeds the 10 MB limit.' },
        { status: 400 }
      );
    }

    const safeFilename = String(filename || 'Evolve-Study-Report.pdf')
      .replace(/[^a-zA-Z0-9._-]/g, '-')
      .slice(0, 100);
    const finalFilename = safeFilename.toLowerCase().endsWith('.pdf')
      ? safeFilename
      : `${safeFilename}.pdf`;

    const result = await sendTelegramDocument({
      token,
      chatId: targetChatId,
      fileBuffer: buffer,
      filename: finalFilename,
      caption: typeof caption === 'string' ? caption.slice(0, 1024) : undefined,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error:
            result.error ||
            'Could not deliver PDF to Telegram. Make sure the parent tapped Start on @studymode123bot.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true, filename: finalFilename, chatId: targetChatId });
  } catch (err) {
    console.error('[/api/study-report/send] Error:', err);
    return NextResponse.json({ error: 'Unexpected error sending PDF report.' }, { status: 500 });
  }
}
