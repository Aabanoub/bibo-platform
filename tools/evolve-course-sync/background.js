/**
 * Background Service Worker for Evolve Course Sync
 * Optionally runs a daily automatic scan across already-open Bassthalk /
 * Mr. Mohamed Saeed Chrome tabs without ever touching user passwords.
 */

const DAILY_ALARM_NAME = 'evolve_daily_teacher_sync';
const WATCHED_URL_PATTERNS = [
  'https://bassthalk.com/*',
  'https://*.bassthalk.com/*',
  'https://mr-mohamed-saeed.com/*',
  'https://*.mr-mohamed-saeed.com/*',
];

/** Schedules or clears the 24-hour Chrome alarm when user toggles auto-sync. */
async function syncAlarmSchedule() {
  const { autoDailySync } = await chrome.storage.local.get(['autoDailySync']);
  await chrome.alarms.clear(DAILY_ALARM_NAME);
  if (autoDailySync) {
    chrome.alarms.create(DAILY_ALARM_NAME, { periodInMinutes: 60 * 12 });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  syncAlarmSchedule();
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.autoDailySync) {
    syncAlarmSchedule();
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== DAILY_ALARM_NAME) return;
  const { syncToken, endpointUrl } = await chrome.storage.local.get(['syncToken', 'endpointUrl']);
  if (!syncToken || !endpointUrl) return;

  const tabs = await chrome.tabs.query({ url: WATCHED_URL_PATTERNS });
  for (const tab of tabs) {
    if (!tab.id) continue;
    try {
      const scan = await chrome.tabs.sendMessage(tab.id, { type: 'EVOLVE_SCAN_COURSE' });
      if (scan?.lessons?.length > 0) {
        await fetch(endpointUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${syncToken}`,
          },
          body: JSON.stringify(scan),
        });
      }
    } catch {
      // Tab may be asleep/unloaded; skip quietly
    }
  }
});
