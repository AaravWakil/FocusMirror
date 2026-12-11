// Content script copies the signed-in FocusMirror token to extension storage.
// Runs only on the FocusMirror frontend origin(s) declared in manifest.json.
const sync = () => {
  try {
    chrome.storage.local.set({
      token: localStorage.getItem('fm-token') || '',
      apiBase: 'https://focusmirror-rrdw.onrender.com',
    })
  } catch { /* retry on the next interval */ }
}
sync()
setInterval(sync, 3000)
