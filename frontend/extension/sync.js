// Copy the signed-in FocusMirror token to extension storage.
// Choose the matching backend for local development or the hosted app.
const host = location.hostname
const apiBase = host === 'localhost' || host === '127.0.0.1'
  ? 'http://127.0.0.1:8000'
  : 'https://focusmirror-rrdw.onrender.com'

const sync = () => {
  try {
    chrome.storage.local.set({
      token: localStorage.getItem('fm-token') || '',
      apiBase,
    })
  } catch { /* retry on the next interval */ }
}
sync()
setInterval(sync, 3000)
