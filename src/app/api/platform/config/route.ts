import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase-server';
import { isOwnerUser } from '@/lib/admin-auth';
import {
  buildResolvedFeatureMap,
  getPlatformSettings,
  isUserAccountLocked,
  resolveUserTier,
} from '@/lib/platform-controls';

export const dynamic = 'force-dynamic';

/**
 * GET /api/platform/config
 * Returns non-secret runtime platform configuration (maintenance status,
 * signup availability, seasonal override, feature rollout map, and user
 * lock/tier flags) tailored to the active session.
 */
export async function GET() {
  try {
    let user: any = null;
    try {
      const supabase = await createServerClient();
      const { data } = await supabase.auth.getUser();
      user = data.user;
    } catch {
      user = null;
    }

    const settings = await getPlatformSettings({ bypassCache: true });
    const owner = isOwnerUser(user);
    const lockInfo = isUserAccountLocked(user);
    const tier = resolveUserTier(user);

    return NextResponse.json(
      {
        authenticated: Boolean(user),
        maintenanceMode: owner ? false : settings.maintenance_mode,
        rawMaintenanceMode: settings.maintenance_mode,
        maintenanceMessage: settings.maintenance_message,
        maintenanceEta: settings.maintenance_eta,
        signupMode: settings.signup_mode,
        seasonalOverride: settings.seasonal_override,
        userLocked: owner ? false : lockInfo.locked,
        lockedReason: lockInfo.reason,
        isOwner: owner,
        tier,
        tourResetAt:
          typeof user?.app_metadata?.tour_reset_at === 'string'
            ? user.app_metadata.tour_reset_at
            : '',
        features: buildResolvedFeatureMap(settings, user),
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        },
      }
    );
  } catch (err) {
    console.error('[api/platform/config GET] Error:', err);
    return NextResponse.json(
      {
        authenticated: false,
        maintenanceMode: false,
        rawMaintenanceMode: false,
        maintenanceMessage: '',
        maintenanceEta: '',
        signupMode: 'open',
        seasonalOverride: 'auto',
        userLocked: false,
        lockedReason: '',
        isOwner: false,
        tier: 'standard',
        tourResetAt: '',
        features: {},
      },
      { status: 200 }
    );
  }
}
