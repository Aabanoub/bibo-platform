import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerEmail, isOwnerUser } from '@/lib/admin-auth';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { getDateStrInTimeZone } from '@/lib/date-utils';
import { broadcastPlatformControlsUpdate, recordAuditLog } from '@/lib/platform-controls';
import { validatePlainTextField } from '@/lib/input-validation';

export const dynamic = 'force-dynamic';

type OwnerUserAction =
  | 'lock'
  | 'unlock'
  | 'force_signout'
  | 'verify_email'
  | 'set_tier'
  | 'reset_tour'
  | 'reset_quota'
  | 'send_telegram_dm';

/**
 * POST /api/owner/users
 * Executes per-user moderation and lifecycle actions on behalf of the app owner,
 * recording every change to `owner_audit_logs`.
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
    if (!isOwnerUser(user)) {
      return NextResponse.json({ error: 'Forbidden. Owner access required.' }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const targetUserId = typeof body.userId === 'string' ? body.userId.trim() : '';
    const action = typeof body.action === 'string' ? (body.action.trim() as OwnerUserAction) : null;

    if (!targetUserId || !action) {
      return NextResponse.json({ error: '`userId` and `action` are required.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { data: targetRes, error: fetchErr } = await admin.auth.admin.getUserById(targetUserId);
    if (fetchErr || !targetRes?.user) {
      return NextResponse.json({ error: 'Target user not found.' }, { status: 404 });
    }

    const targetUser = targetRes.user;
    const targetEmail = targetUser.email || targetUserId;
    const existingAppMeta = (targetUser.app_metadata || {}) as Record<string, unknown>;
    const actorEmail = user.email || 'owner';

    if ((action === 'lock' || action === 'force_signout') && isOwnerEmail(targetUser.email)) {
      return NextResponse.json(
        { error: 'Owner accounts cannot be locked or signed out via moderation controls.' },
        { status: 400 }
      );
    }

    switch (action) {
      case 'lock': {
        const reason =
          typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim().slice(0, 300)
            : 'Account temporarily restricted by administrator.';
        const { error } = await admin.auth.admin.updateUserById(targetUserId, {
          app_metadata: {
            ...existingAppMeta,
            is_locked: true,
            locked_reason: reason,
          },
        });
        if (error) throw error;
        await admin.rpc('revoke_user_sessions', { p_user_id: targetUserId });
        await broadcastPlatformControlsUpdate({ userId: targetUserId });
        await recordAuditLog({
          actorEmail,
          action: 'user_lock',
          targetType: 'user',
          targetId: targetUserId,
          details: { targetEmail, reason },
        });
        return NextResponse.json({ ok: true, message: `Locked ${targetEmail} and revoked active sessions.` });
      }

      case 'unlock': {
        const { error } = await admin.auth.admin.updateUserById(targetUserId, {
          app_metadata: {
            ...existingAppMeta,
            is_locked: false,
            locked_reason: '',
          },
        });
        if (error) throw error;
        await broadcastPlatformControlsUpdate({ userId: targetUserId });
        await recordAuditLog({
          actorEmail,
          action: 'user_unlock',
          targetType: 'user',
          targetId: targetUserId,
          details: { targetEmail },
        });
        return NextResponse.json({ ok: true, message: `Unlocked ${targetEmail}.` });
      }

      case 'force_signout': {
        const { error } = await admin.rpc('revoke_user_sessions', {
          p_user_id: targetUserId,
        });
        if (error) throw error;
        await broadcastPlatformControlsUpdate({ userId: targetUserId });
        await recordAuditLog({
          actorEmail,
          action: 'user_force_signout',
          targetType: 'user',
          targetId: targetUserId,
          details: { targetEmail },
        });
        return NextResponse.json({ ok: true, message: `Signed out active sessions for ${targetEmail}.` });
      }

      case 'verify_email': {
        const { error } = await admin.auth.admin.updateUserById(targetUserId, {
          email_confirm: true,
          app_metadata: {
            ...existingAppMeta,
            email_verified_by_inbox: true,
          },
        });
        if (error) throw error;
        await recordAuditLog({
          actorEmail,
          action: 'user_verify_email',
          targetType: 'user',
          targetId: targetUserId,
          details: { targetEmail },
        });
        return NextResponse.json({ ok: true, message: `Marked ${targetEmail} as verified.` });
      }

      case 'set_tier': {
        const tier =
          body.tier === 'beta' || body.tier === 'vip' ? body.tier : 'standard';
        const { error } = await admin.auth.admin.updateUserById(targetUserId, {
          app_metadata: {
            ...existingAppMeta,
            tier,
          },
        });
        if (error) throw error;
        await broadcastPlatformControlsUpdate({ userId: targetUserId });
        await recordAuditLog({
          actorEmail,
          action: 'user_set_tier',
          targetType: 'user',
          targetId: targetUserId,
          details: { targetEmail, tier },
        });
        return NextResponse.json({ ok: true, message: `Updated ${targetEmail} tier to ${tier.toUpperCase()}.` });
      }

      case 'reset_tour': {
        const marker = new Date().toISOString();
        const { error } = await admin.auth.admin.updateUserById(targetUserId, {
          app_metadata: {
            ...existingAppMeta,
            tour_reset_at: marker,
          },
        });
        if (error) throw error;
        await broadcastPlatformControlsUpdate({ userId: targetUserId });
        await recordAuditLog({
          actorEmail,
          action: 'user_reset_tour',
          targetType: 'user',
          targetId: targetUserId,
          details: { targetEmail },
        });
        return NextResponse.json({ ok: true, message: `Walkthrough tour queued to re-open for ${targetEmail}.` });
      }

      case 'reset_quota': {
        const todayDate = getDateStrInTimeZone('Africa/Cairo', new Date());
        const { error } = await admin
          .from('user_daily_ai_usage')
          .delete()
          .eq('user_id', targetUserId)
          .eq('usage_date', todayDate);
        if (error) throw error;
        await recordAuditLog({
          actorEmail,
          action: 'user_reset_quota',
          targetType: 'user',
          targetId: targetUserId,
          details: { targetEmail, date: todayDate },
        });
        return NextResponse.json({ ok: true, message: `Reset today's AI quota for ${targetEmail}.` });
      }

      case 'send_telegram_dm': {
        const rawMsg = typeof body.message === 'string' ? body.message.trim() : '';
        const msgErr = validatePlainTextField(rawMsg, 'Message');
        if (msgErr) {
          return NextResponse.json({ error: msgErr }, { status: 400 });
        }
        const botToken = process.env.TELEGRAM_BOT_TOKEN;
        if (!botToken) {
          return NextResponse.json({ error: 'TELEGRAM_BOT_TOKEN is not configured.' }, { status: 500 });
        }
        const { data: profile } = await admin
          .from('profiles')
          .select('telegram_chat_id')
          .eq('id', targetUserId)
          .maybeSingle();

        const chatId = profile?.telegram_chat_id?.trim();
        if (!chatId) {
          return NextResponse.json(
            { error: 'This user has not linked their Telegram account yet.' },
            { status: 400 }
          );
        }

        const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: rawMsg.slice(0, 3500),
          }),
        });
        if (!tgRes.ok) {
          return NextResponse.json(
            { error: 'Telegram API failed to deliver the message.' },
            { status: 502 }
          );
        }

        await recordAuditLog({
          actorEmail,
          action: 'user_telegram_dm',
          targetType: 'user',
          targetId: targetUserId,
          details: { targetEmail, length: rawMsg.length },
        });
        return NextResponse.json({ ok: true, message: `Telegram message delivered to ${targetEmail}.` });
      }

      default:
        return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
    }
  } catch (err: any) {
    console.error('[api/owner/users POST] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to apply user moderation action.' },
      { status: 500 }
    );
  }
}
