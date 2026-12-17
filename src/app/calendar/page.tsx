import { redirect } from 'next/navigation';

// ---------------------------------------------------------------------------
// Calendar Route Redirect
// ---------------------------------------------------------------------------

/**
 * Legacy `/calendar` route component that immediately redirects visitors back
 * to the main dashboard (`/`).
 */
export default function CalendarPage() {
  redirect('/');
}
