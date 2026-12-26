export type SeasonalOverrideMode = 'auto' | 'force_on' | 'force_off';

/**
 * Checks whether the seasonal winter/New Year visual layer is active
 * (December 20 through January 15 inclusive), or follows a live owner override.
 */
export function isWinterHolidaySeason(
  now: Date = new Date(),
  override: SeasonalOverrideMode = 'auto'
): boolean {
  if (override === 'force_on') return true;
  if (override === 'force_off') return false;
  const month = now.getMonth(); // 0 = Jan, 11 = Dec
  const day = now.getDate();
  if (month === 11 && day >= 20) return true;
  if (month === 0 && day <= 15) return true;
  return false;
}
