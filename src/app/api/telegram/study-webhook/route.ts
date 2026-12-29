import { NextRequest, NextResponse } from 'next/server';
import { safeSecretEqual } from '@/lib/security-utils';
import { getStudyReportBotToken, sendTelegramMarkdown } from '@/lib/telegram-client';

export const dynamic = 'force-dynamic';

/**
 * Dedicated webhook for the Study Mode Parent Review Telegram Bot (`@studymode123bot`).
 * Strictly separate from `/api/telegram` (personal Daily Brief bot).
 *
 * When a parent sends `/start` or `/id`, it replies immediately with their numeric
 * Chat ID so the student can paste it into Study Mode -> Study Report -> Parent Bot.
 */
export async function POST(req: NextRequest) {
  const token = getStudyReportBotToken();
  if (!token) {
    return NextResponse.json(
      { ok: false, error: 'TELEGRAM_STUDY_BOT_TOKEN is not configured.' },
      { status: 503 }
    );
  }

  const webhookSecret = process.env.TELEGRAM_STUDY_WEBHOOK_SECRET?.trim();
  if (webhookSecret) {
    const provided = req.headers.get('x-telegram-bot-api-secret-token')?.trim() || '';
    if (!provided || !safeSecretEqual(provided, webhookSecret)) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === 'production') {
    console.warn('[StudyWebhook] TELEGRAM_STUDY_WEBHOOK_SECRET is not set.');
  }

  let update: any;
  try {
    update = await req.json();
  } catch {
    return NextResponse.json({ ok: true });
  }

  const message = update?.message;
  const chatId = message?.chat?.id;
  if (!chatId) {
    return NextResponse.json({ ok: true });
  }

  const firstName = String(message?.from?.first_name || 'Parent')
    .replace(/[*_`[\]]/g, '')
    .trim();
  const text = String(message?.text || '').trim().toLowerCase();

  if (text.startsWith('/start') || text.startsWith('/id') || text.length > 0) {
    const reply = [
      `👋 *Welcome to Evolve Study Mode, ${firstName}!*`,
      ``,
      `This bot delivers daily PDF study reports to parents and mentors — separate from the student's personal alerts.`,
      ``,
      `📋 *Your Parent Chat ID:*`,
      `\`${chatId}\``,
      ``,
      `Tap the ID above to copy it, then paste it inside the student's app:`,
      `*Study Mode → Study Report → Parent Telegram Chat ID*`,
      ``,
      `Send \`/id\` anytime to view this number again.`,
    ].join('\n');

    await sendTelegramMarkdown(token, chatId, reply);
  }

  return NextResponse.json({ ok: true });
}
