import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import {
  getStudyReportBotToken,
  isValidTelegramChatId,
  sendTelegramDocument,
} from '@/lib/telegram-client';
import { resolveUserTelegramChatId } from '@/lib/telegram-notify';
import { getPlatformSettings, isUserAccountLocked } from '@/lib/platform-controls';
import { isOwnerUser } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB safety cap (Telegram allows up to 50 MB)

interface DeliveryOutcome {
  attempted: boolean;
  ok: boolean;
  chatId?: string;
  error?: string;
}

/**
 * Authenticated endpoint that sends a Daily Study Mode Report PDF to:
 *  - Parent Review Bot (`TELEGRAM_STUDY_BOT_TOKEN` -> `profiles.study_report_chat_id`)
 *  - User's Personal Daily Brief Bot (`TELEGRAM_BOT_TOKEN` -> `profiles.telegram_chat_id`)
 * Defaults to `target: 'both'` so both recipients receive the same 3-page PDF.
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

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const { pdfBase64, filename, caption, chatIdOverride, target = 'both' } = body as {
      pdfBase64?: string;
      filename?: string;
      caption?: string;
      chatIdOverride?: string;
      target?: 'both' | 'parent' | 'user';
    };

    if (!pdfBase64 || typeof pdfBase64 !== 'string') {
      return NextResponse.json({ error: 'Missing PDF data.' }, { status: 400 });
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
    const safeCaption = typeof caption === 'string' ? caption.slice(0, 1024) : undefined;

    // Fetch both chat IDs in a single read (strictly separate columns)
    const { data: profile } = await supabase
      .from('profiles')
      .select('study_report_chat_id, telegram_chat_id')
      .eq('id', user.id)
      .maybeSingle();

    const wantParent = target === 'both' || target === 'parent';
    const wantUser = target === 'both' || target === 'user';

    const parentToken = getStudyReportBotToken();
    const userToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || null;

    const parentChatId =
      (typeof chatIdOverride === 'string' && chatIdOverride.trim()) ||
      String(profile?.study_report_chat_id || '').trim();

    const userChatId = wantUser
      ? await resolveUserTelegramChatId({
          supabase,
          userId: user.id,
          userEmail: user.email,
          prefetchedChatId: profile?.telegram_chat_id || null,
        })
      : null;

    const parentResult: DeliveryOutcome = { attempted: false, ok: false };
    const userResult: DeliveryOutcome = { attempted: false, ok: false };

    const tasks: Promise<void>[] = [];

    if (wantParent) {
      if (!parentToken) {
        parentResult.error = 'TELEGRAM_STUDY_BOT_TOKEN is not configured.';
      } else if (!isValidTelegramChatId(parentChatId)) {
        parentResult.error = 'Parent Chat ID is not set yet.';
      } else {
        parentResult.attempted = true;
        parentResult.chatId = parentChatId;
        tasks.push(
          sendTelegramDocument({
            token: parentToken,
            chatId: parentChatId,
            fileBuffer: buffer,
            filename: finalFilename,
            caption: safeCaption,
          }).then((res) => {
            parentResult.ok = res.ok;
            if (!res.ok) parentResult.error = res.error;
          })
        );
      }
    }

    if (wantUser) {
      if (!userToken) {
        userResult.error = 'Personal Telegram bot token is not configured.';
      } else if (!userChatId || !isValidTelegramChatId(userChatId)) {
        userResult.error = 'Personal Telegram Chat ID is not linked in Settings yet.';
      } else {
        userResult.attempted = true;
        userResult.chatId = userChatId;
        tasks.push(
          sendTelegramDocument({
            token: userToken,
            chatId: userChatId,
            fileBuffer: buffer,
            filename: finalFilename,
            caption: safeCaption,
          }).then((res) => {
            userResult.ok = res.ok;
            if (!res.ok) userResult.error = res.error;
          })
        );
      }
    }

    if (tasks.length === 0) {
      return NextResponse.json(
        {
          error:
            'No Telegram recipient is ready yet. Link your personal Telegram in Settings and/or paste a Parent Chat ID.',
          results: { parent: parentResult, user: userResult },
        },
        { status: 400 }
      );
    }

    await Promise.all(tasks);

    const anyOk = parentResult.ok || userResult.ok;
    const sentTo: string[] = [];
    if (parentResult.ok) sentTo.push('Parent Bot');
    if (userResult.ok) sentTo.push('Your Personal Bot');

    const warnings: string[] = [];
    if (wantParent && !parentResult.ok && parentResult.error) {
      warnings.push(`Parent Bot: ${parentResult.error}`);
    }
    if (wantUser && !userResult.ok && userResult.error) {
      warnings.push(`Your Bot: ${userResult.error}`);
    }

    if (!anyOk) {
      return NextResponse.json(
        {
          error: warnings.join(' | ') || 'Could not deliver PDF to Telegram.',
          results: { parent: parentResult, user: userResult },
        },
        { status: 502 }
      );
    }

    const message =
      warnings.length === 0
        ? `Report PDF sent to ${sentTo.join(' & ')}.`
        : `Sent to ${sentTo.join(' & ')}. (${warnings.join(' · ')})`;

    return NextResponse.json({
      ok: true,
      filename: finalFilename,
      message,
      sentTo,
      results: { parent: parentResult, user: userResult },
    });
  } catch (err) {
    console.error('[/api/study-report/send] Error:', err);
    return NextResponse.json({ error: 'Unexpected error sending PDF report.' }, { status: 500 });
  }
}
