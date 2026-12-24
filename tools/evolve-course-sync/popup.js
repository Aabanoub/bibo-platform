const DEFAULT_ENDPOINT = 'https://bibo-platform.vercel.app/api/course-sync';

document.addEventListener('DOMContentLoaded', async () => {
  const tokenInput = document.getElementById('token');
  const endpointInput = document.getElementById('endpoint');
  const autoSyncCheckbox = document.getElementById('autoSync');
  const syncBtn = document.getElementById('syncBtn');
  const previewEl = document.getElementById('preview');
  const statusEl = document.getElementById('status');

  const saved = await chrome.storage.local.get(['syncToken', 'endpointUrl', 'autoDailySync']);
  if (saved.syncToken) tokenInput.value = saved.syncToken;
  endpointInput.value = saved.endpointUrl || DEFAULT_ENDPOINT;
  autoSyncCheckbox.checked = Boolean(saved.autoDailySync);

  tokenInput.addEventListener('change', () => {
    chrome.storage.local.set({ syncToken: tokenInput.value.trim() });
  });
  endpointInput.addEventListener('change', () => {
    chrome.storage.local.set({ endpointUrl: endpointInput.value.trim() || DEFAULT_ENDPOINT });
  });
  autoSyncCheckbox.addEventListener('change', () => {
    chrome.storage.local.set({ autoDailySync: autoSyncCheckbox.checked });
  });

  syncBtn.addEventListener('click', async () => {
    const token = tokenInput.value.trim();
    const endpoint = endpointInput.value.trim() || DEFAULT_ENDPOINT;
    if (!token) {
      statusEl.className = 'status err';
      statusEl.textContent = 'Paste your Evolve Sync Token first (Settings → Course Sync).';
      return;
    }

    await chrome.storage.local.set({ syncToken: token, endpointUrl: endpoint });

    syncBtn.disabled = true;
    statusEl.className = 'status';
    statusEl.textContent = 'Scanning active page for lessons & video durations...';
    previewEl.style.display = 'none';

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error('No active tab found.');

      let scan = null;
      try {
        scan = await chrome.tabs.sendMessage(tab.id, { type: 'EVOLVE_SCAN_COURSE' });
      } catch {
        // Inject content script dynamically if tab was already open before installing extension
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
        scan = await chrome.tabs.sendMessage(tab.id, { type: 'EVOLVE_SCAN_COURSE' });
      }

      if (!scan || !Array.isArray(scan.lessons) || scan.lessons.length === 0) {
        throw new Error(
          'No video lessons found on this tab yet. Make sure your course chapters/accordion are expanded or open an inside-course lesson page!'
        );
      }

      previewEl.style.display = 'block';
      previewEl.innerHTML =
        `<strong>${scan.courseName}</strong> (${scan.lessons.length} detected)<br><br>` +
        scan.lessons
          .slice(0, 12)
          .map((l) => `• ${l.title} (${l.durationMinutes}m)`)
          .join('<br>');

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(scan),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Sync failed (${res.status})`);

      statusEl.textContent =
        json.addedCount > 0
          ? `✅ Synced ${json.addedCount} new video(s) (${json.totalMinutesAdded} min) into "${json.folderName}"!`
          : `✅ Already up to date! All ${scan.lessons.length} videos were already in Evolve.`;
    } catch (err) {
      statusEl.className = 'status err';
      statusEl.textContent = err?.message || 'Sync failed.';
    } finally {
      syncBtn.disabled = false;
    }
  });
});
