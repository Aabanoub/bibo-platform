/**
 * Checks whether the seasonal winter/New Year visual layer is active
 * (December 20 through January 15 inclusive).
 * Automatically returns to standard UI from January 16 onward.
 */
export function isWinterHolidaySeason(now: Date = new Date()): boolean {
  const month = now.getMonth(); // 0 = Jan, 11 = Dec
  const day = now.getDate();
  if (month === 11 && day >= 20) return true;
  if (month === 0 && day <= 15) return true;
  return false;
}
