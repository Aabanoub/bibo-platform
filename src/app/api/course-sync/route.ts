import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import {
  createUserCourseSyncToken,
  resolveYouTubeRssUrlAsync,
  verifyUserCourseSyncToken,
  type WatchedYouTubeFeed,
} from '@/lib/course-sync';
import {
  checkWatchedYouTubeFeedsForUser,
  syncCourseLessonsForUser,
} from '@/lib/course-sync-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

/** Wraps `NextResponse.json` with CORS headers so the local Chrome Extension can call `/api/course-sync`. */
function jsonWithCors(data: any, status = 200) {
  return NextResponse.json(data, { status, headers: CORS_HEADERS });
}

/** Resolves the authenticated `userId` and Supabase client from Bearer token OR browser session cookies. */
async function resolveCallerContext(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const tokenUserId = verifyUserCourseSyncToken(token);
    if (!tokenUserId) {
      return { userId: null, supabase: null };
    }
    const admin = getSupabaseAdmin({ requireServiceRole: true });
    return { userId: tokenUserId, supabase: admin, isAdmin: true };
  }

  const sessionClient = await createServerClient();
  const {
    data: { user },
  } = await sessionClient.auth.getUser();
  if (!user) return { userId: null, supabase: null };
  return { userId: user.id, supabase: sessionClient, user, isAdmin: false };
}

/** Handles CORS preflight checks from the Evolve Course Sync Chrome Extension. */
export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * Returns the signed-in user's personal Chrome Extension sync token, endpoint URL,
 * and saved YouTube course feeds (`GET /api/course-sync`).
 */
export async function GET(req: NextRequest) {
  try {
    const sessionClient = await createServerClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();
    if (!user) {
      return jsonWithCors({ error: 'Unauthorized.' }, 401);
    }

    const syncToken = createUserCourseSyncToken(user.id);
    const watchedFeeds: WatchedYouTubeFeed[] = Array.isArray(
      user.user_metadata?.watched_youtube_feeds
    )
      ? user.user_metadata.watched_youtube_feeds
      : [];

    const origin =
      process.env.NEXT_PUBLIC_SITE_URL?.trim()?.replace(/\/+$/, '') || req.nextUrl.origin;

    return jsonWithCors({
      syncToken,
      endpointUrl: `${origin}/api/course-sync`,
      watchedFeeds,
    });
  } catch (err: unknown) {
    console.error('[GET /api/course-sync] Error:', err);
    return jsonWithCors({ error: 'Failed to load course sync config.' }, 500);
  }
}

/**
 * Handles `POST /api/course-sync` for:
 * - Syncing scraped teacher lessons + durations from the Chrome Extension (`{ platform, courseName, lessons }`)
 * - Adding a free YouTube channel/playlist watcher (`{ action: 'add_youtube_feed', url, folderName }`)
 * - Running an immediate check across all saved YouTube feeds (`{ action: 'check_youtube' }`)
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await resolveCallerContext(req);
    if (!ctx.userId || !ctx.supabase) {
      return jsonWithCors({ error: 'Unauthorized.' }, 401);
    }

    const body = await req.json().catch(() => ({}));

    // Action A: Add a free public YouTube channel/playlist watcher
    if (body?.action === 'add_youtube_feed') {
      const rawUrl = String(body?.url || '').trim();
      const folderName = String(body?.folderName || 'YouTube Lessons').trim().slice(0, 80);
      const feedUrl = await resolveYouTubeRssUrlAsync(rawUrl);

      if (!feedUrl) {
        return jsonWithCors(
          { error: 'Could not resolve a YouTube channel or playlist RSS feed from that URL.' },
          400
        );
      }

      const admin = getSupabaseAdmin({ requireServiceRole: true });
      const { data: userRes } = await admin.auth.admin.getUserById(ctx.userId);
      const existing: WatchedYouTubeFeed[] = Array.isArray(
        userRes?.user?.user_metadata?.watched_youtube_feeds
      )
        ? userRes.user.user_metadata.watched_youtube_feeds
        : [];

      const newFeed: WatchedYouTubeFeed = {
        id: crypto.randomUUID(),
        url: rawUrl,
        feedUrl,
        folderName,
        addedAt: new Date().toISOString(),
      };

      const deduped = [
        newFeed,
        ...existing.filter((f) => f.feedUrl !== feedUrl),
      ].slice(0, 12);

      await admin.auth.admin.updateUserById(ctx.userId, {
        user_metadata: {
          ...(userRes?.user?.user_metadata || {}),
          watched_youtube_feeds: deduped,
        },
      });

      const syncRes = await checkWatchedYouTubeFeedsForUser(admin, ctx.userId, [newFeed]);
      return jsonWithCors({
        ok: true,
        watchedFeeds: deduped,
        initialSync: syncRes,
      });
    }

    // Action B: Check all watched YouTube feeds right now
    if (body?.action === 'check_youtube') {
      const admin = getSupabaseAdmin({ requireServiceRole: true });
      const { data: userRes } = await admin.auth.admin.getUserById(ctx.userId);
      const feeds: WatchedYouTubeFeed[] = Array.isArray(
        userRes?.user?.user_metadata?.watched_youtube_feeds
      )
        ? userRes.user.user_metadata.watched_youtube_feeds
        : [];

      const syncRes = await checkWatchedYouTubeFeedsForUser(admin, ctx.userId, feeds);
      return jsonWithCors({ ok: true, ...syncRes });
    }

    // Action C: Sync lessons from Evolve Chrome Extension (Bassthalk / Mr. Mohamed Saeed / any course)
    const lessons = Array.isArray(body?.lessons) ? body.lessons : [];
    if (lessons.length === 0) {
      return jsonWithCors({ error: '`lessons` array must contain at least one lesson.' }, 400);
    }

    const summary = await syncCourseLessonsForUser(ctx.supabase, ctx.userId, {
      folderName: body.courseName || body.folderName || body.platform || 'Course Videos',
      platform: body.platform || 'Course Platform',
      lessons,
      notifyTelegram: true,
    });

    return jsonWithCors({ ok: true, ...summary });
  } catch (err: unknown) {
    console.error('[POST /api/course-sync] Error:', err);
    return jsonWithCors({ error: 'Course sync failed.' }, 500);
  }
}

/** Removes a saved YouTube channel/playlist feed (`DELETE /api/course-sync`). */
export async function DELETE(req: NextRequest) {
  try {
    const sessionClient = await createServerClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();
    if (!user) {
      return jsonWithCors({ error: 'Unauthorized.' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const id = String(body?.id || '').trim();
    if (!id) return jsonWithCors({ error: 'Missing feed id.' }, 400);

    const admin = getSupabaseAdmin({ requireServiceRole: true });
    const { data: userRes } = await admin.auth.admin.getUserById(user.id);
    const existing: WatchedYouTubeFeed[] = Array.isArray(
      userRes?.user?.user_metadata?.watched_youtube_feeds
    )
      ? userRes.user.user_metadata.watched_youtube_feeds
      : [];

    const next = existing.filter((f) => f.id !== id);
    await admin.auth.admin.updateUserById(user.id, {
      user_metadata: {
        ...(userRes?.user?.user_metadata || {}),
        watched_youtube_feeds: next,
      },
    });

    return jsonWithCors({ ok: true, watchedFeeds: next });
  } catch (err: unknown) {
    console.error('[DELETE /api/course-sync] Error:', err);
    return jsonWithCors({ error: 'Failed to delete YouTube watcher.' }, 500);
  }
}
