import { NextResponse } from 'next/server';
import { ANDROID_APP_PACKAGE } from '@/lib/mobile-sync';

export const dynamic = 'force-dynamic';

/**
 * Serves Android Digital Asset Links (`/.well-known/assetlinks.json`) so Trusted
 * Web Activity builds signed with a configured release fingerprint launch without
 * a Chrome browser address bar.
 */
export async function GET() {
  const raw = (process.env.ANDROID_SHA256_FINGERPRINTS || '').trim();
  const fingerprints = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (fingerprints.length === 0) {
    return NextResponse.json([], {
      headers: {
        'Cache-Control': 'public, max-age=300',
      },
    });
  }

  return NextResponse.json(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: ANDROID_APP_PACKAGE,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ],
    {
      headers: {
        'Cache-Control': 'public, max-age=300',
      },
    }
  );
}
