/* global chrome */
// Firefox's browser.* API returns promises everywhere; Chrome's chrome.* does too.
const api = globalThis.browser ?? chrome
const input = document.getElementById('appUrl')
const status = document.getElementById('status')

api.storage.sync.get('appUrl').then(({ appUrl }) => {
  input.value = appUrl || 'http://localhost:5173'
})

document.getElementById('form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const appUrl = input.value.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(appUrl)) {
    status.textContent = 'Use an http(s) address'
    return
  }
  await api.storage.sync.set({ appUrl })
  status.textContent = 'Saved'
})
