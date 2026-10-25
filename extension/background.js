/* global chrome */
/*
 * Send to Planning: right-click a selection, link, image or page (or use the
 * toolbar button or Alt+Shift+S) and a small Planning window opens with the
 * clip ready to file into a project and tags. The clip travels in the URL
 * hash, so the extension needs no account access of its own: the window uses
 * the Planning session already signed in in this browser.
 */

// Firefox's browser.* API returns promises everywhere; Chrome's chrome.* does too.
const api = globalThis.browser ?? chrome
const DEFAULT_APP_URL = 'http://localhost:5173'
const MAX_TEXT = 200000

const MENUS = [
  { id: 'selection', title: 'Send selection to Planning', contexts: ['selection'] },
  { id: 'link', title: 'Send link to Planning', contexts: ['link'] },
  { id: 'image', title: 'Send image to Planning', contexts: ['image'] },
  { id: 'page', title: 'Send page to Planning', contexts: ['page'] },
]

api.runtime.onInstalled.addListener(() => {
  api.contextMenus.removeAll(() => MENUS.forEach((menu) => api.contextMenus.create(menu)))
})

// Runs inside the page: the selection with its line breaks (the context
// menu's selectionText flattens them) and whether it sits in a code block.
function readSelection() {
  const selection = getSelection()
  const node = selection.anchorNode
  const element = node && (node.nodeType === 1 ? node : node.parentElement)
  return { text: selection.toString(), code: Boolean(element && element.closest('pre, code')) }
}

async function selectionIn(tab) {
  try {
    const [injection] = await api.scripting.executeScript({ target: { tabId: tab.id }, func: readSelection })
    return injection && injection.result
  } catch {
    return null // browser pages, the extension store and built-in PDF viewers cannot be scripted
  }
}

async function openClip(clip) {
  const { appUrl } = await api.storage.sync.get('appUrl')
  const base = (appUrl || DEFAULT_APP_URL).replace(/\/+$/, '')
  if (clip.text) clip.text = clip.text.slice(0, MAX_TEXT)
  api.windows.create({
    url: `${base}/clip#${encodeURIComponent(JSON.stringify(clip))}`,
    type: 'popup',
    width: 520,
    height: 720,
  })
}

const isWebUrl = (url) => /^https?:\/\//i.test(url || '')

api.contextMenus.onClicked.addListener(async (info, tab) => {
  const page = { url: (tab && tab.url) || info.pageUrl || '', title: (tab && tab.title) || '' }
  if (info.menuItemId === 'selection') {
    const picked = tab && (await selectionIn(tab))
    openClip({ type: 'selection', ...page, text: (picked && picked.text) || info.selectionText || '', code: Boolean(picked && picked.code) })
  } else if (info.menuItemId === 'link') {
    openClip({ type: 'link', ...page, link: info.linkUrl, text: info.linkText || info.selectionText || '' })
  } else if (info.menuItemId === 'image' && isWebUrl(info.srcUrl)) {
    openClip({ type: 'image', ...page, src: info.srcUrl })
  } else {
    openClip({ type: 'page', ...page }) // also images embedded as data: URLs
  }
})

async function sendActiveTab(tab) {
  const picked = await selectionIn(tab)
  openClip(
    picked && picked.text
      ? { type: 'selection', url: tab.url, title: tab.title, text: picked.text, code: picked.code }
      : { type: 'page', url: tab.url, title: tab.title }
  )
}

api.action.onClicked.addListener(sendActiveTab)

api.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'send-to-planning') return
  const active = tab || (await api.tabs.query({ active: true, currentWindow: true }))[0]
  if (active) sendActiveTab(active)
})
