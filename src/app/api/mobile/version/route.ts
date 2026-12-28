import { NextResponse } from 'next/server';
import {
  APK_DOWNLOAD_URL,
  APK_RELEASES_PAGE_URL,
  LATEST_APK_VERSION_CODE,
  LATEST_APK_VERSION_NAME,
} from '@/lib/mobile-sync';

export const dynamic = 'force-dynamic';

/**
 * GET /api/mobile/version
 * Returns live web deployment identifier and latest Android APK release metadata
 * so both the web app and Android app can check for updates cleanly.
 */
export async function GET() {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const rawAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  const hasRealSupabase =
    Boolean(rawUrl) &&
    Boolean(rawAnon) &&
    !rawUrl.includes('placeholder') &&
    !rawAnon.includes('placeholder');

  return NextResponse.json(
    {
      webBuildId: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 8) || 'live-web',
      latestApkVersionCode: LATEST_APK_VERSION_CODE,
      latestApkVersionName: LATEST_APK_VERSION_NAME,
      apkDownloadUrl: APK_DOWNLOAD_URL,
      releasesPageUrl: APK_RELEASES_PAGE_URL,
      supabaseUrl: hasRealSupabase ? rawUrl : null,
      supabaseAnonKey: hasRealSupabase ? rawAnon : null,
      checkedAt: new Date().toISOString(),
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
