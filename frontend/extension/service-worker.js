const API = 'http://127.0.0.1:8000';
const ALARM = 'focus-mirror-website-heartbeat';

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM) return;
  try {
    const { token } = await chrome.storage.local.get('token');
    const auth = { Authorization: `Bearer ${token || ''}` };
    const statusResponse = await fetch(`${API}/api/tracking/status`, { headers: auth });
    if (!statusResponse.ok) return;
    const { state } = await statusResponse.json();
    if (state !== 'active') return;
    const windows = await chrome.windows.getAll({ populate: false });
    if (!windows.some((window) => window.focused)) return;
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.url) return;
    const url = new URL(tab.url);
    if (!['http:', 'https:'].includes(url.protocol)) return;
    await fetch(`${API}/api/activity/heartbeat`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'website', name: url.hostname.replace(/^www\./, ''), seconds: 30 })
    });
  } catch (error) {
    // The local Focus Mirror API may be stopped; retry on the next alarm.
  }
});
