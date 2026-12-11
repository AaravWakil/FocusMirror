const sync = () => {
  if (document.title.toLowerCase().includes('focus')) chrome.storage.local.set({ token: localStorage.getItem('fm-token') || '' })
}
sync()
setInterval(sync, 5000)
