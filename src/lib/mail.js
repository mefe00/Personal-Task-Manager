import { supabase } from './supabaseClient'

/**
 * Direct OAuth 2.0 Mail Integration (Gmail REST API & Microsoft Graph API)
 *
 * Design principles (Workflow 2):
 *  - Zero-effort end-user UX: user simply selects Gmail or Outlook, signs in
 *    via the standard OAuth 2.0 popup, approves read-only permission, and
 *    views their last 5 days of emails in-app.
 *  - Zero database bloat: emails are NEVER stored in Supabase PostgreSQL.
 *  - Strict 5-day window: only emails received within the last 5 days are
 *    fetched from the provider's API.
 *  - Never redirects the browser to a raw Supabase JSON 400 error page if a
 *    provider is not enabled on Supabase Auth.
 */

export const MAIL_RETENTION_DAYS = 5
export const MAIL_CHANGED_EVENT = 'planning:mail-changed'

const SESSION_TOKEN_KEY = 'planning.mail.oauth.session'
const CONFIG_STORAGE_KEY = 'planning.mail.config'
const CACHE_STORAGE_KEY = 'planning.mail.cache.5d'
const OAUTH_CHANNEL = 'planning-mail-oauth'
const DEFAULT_GOOGLE_CLIENT_ID =
  '2567230426-n20tgg4drv3u1o6t4vce10v6aaeagb0a.apps.googleusercontent.com'

export const MAIL_PROVIDERS = {
  gmail: {
    id: 'gmail',
    name: 'Google Gmail',
    badge: 'Google Hesabı ile Bağlan',
    scope: 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/userinfo.email',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    supabaseProvider: 'google',
  },
  outlook: {
    id: 'outlook',
    name: 'Microsoft Outlook',
    badge: 'Microsoft Hesabı ile Bağlan',
    scope: 'https://graph.microsoft.com/Mail.Read https://graph.microsoft.com/User.Read',
    authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    supabaseProvider: 'azure',
  },
}

/** Cutoff Date object for the 5-day history rule. */
export function getFiveDayCutoff(now = new Date()) {
  return new Date(now.getTime() - MAIL_RETENTION_DAYS * 24 * 60 * 60 * 1000)
}

/** Read non-sensitive mail configuration (selected provider, AI permission). */
export function getMailConfig() {
  try {
    return {
      provider: 'gmail',
      aiAccessEnabled: true,
      ...JSON.parse(localStorage.getItem(CONFIG_STORAGE_KEY) || '{}'),
    }
  } catch {
    return {
      provider: 'gmail',
      aiAccessEnabled: true,
    }
  }
}

export function saveMailConfig(patch) {
  const next = { ...getMailConfig(), ...patch }
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(MAIL_CHANGED_EVENT))
  return next
}

/** Read the active OAuth token session (automatically cleared when expired). */
export function getMailSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_TOKEN_KEY) || localStorage.getItem(SESSION_TOKEN_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.accessToken) return null
    if (parsed.expiresAt && Date.now() >= parsed.expiresAt) {
      clearMailSession()
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function saveMailSession({ provider, accessToken, email = '', expiresIn = 3600 }) {
  const session = {
    provider,
    accessToken,
    email,
    connectedAt: new Date().toISOString(),
    expiresAt: Date.now() + Number(expiresIn || 3600) * 1000,
  }
  try {
    sessionStorage.setItem(SESSION_TOKEN_KEY, JSON.stringify(session))
    localStorage.setItem(SESSION_TOKEN_KEY, JSON.stringify(session))
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(MAIL_CHANGED_EVENT))
  return session
}

export function clearMailSession() {
  try {
    sessionStorage.removeItem(SESSION_TOKEN_KEY)
    localStorage.removeItem(SESSION_TOKEN_KEY)
    sessionStorage.removeItem(CACHE_STORAGE_KEY)
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(MAIL_CHANGED_EVENT))
}

/** Revoke token with provider and clear local session & ephemeral cache. */
export async function disconnectMailAccount() {
  const session = getMailSession()
  if (session?.provider === 'gmail' && session?.accessToken) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(session.accessToken)}`, {
        method: 'POST',
      })
    } catch {
      /* ignore network errors on revoke */
    }
  }
  clearMailSession()
}

/**
 * Capture OAuth 2.0 access_token if the current window was opened as an OAuth
 * callback popup or redirect.
 */
export function captureMailOAuthCallbackFromUrl() {
  if (typeof window === 'undefined') return null
  const hash = window.location.hash || ''
  if (!hash.includes('access_token=')) return null
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const accessToken = params.get('access_token')
  const state = params.get('state') || ''
  const expiresIn = Number(params.get('expires_in') || 3600)
  if (!accessToken || !state.startsWith('planning_mail_')) return null

  const provider = state.includes('outlook') ? 'outlook' : 'gmail'
  if (window.opener && window.opener !== window) {
    window.opener.postMessage(
      {
        type: 'PLANNING_MAIL_OAUTH_SUCCESS',
        provider,
        accessToken,
        expiresIn,
      },
      window.location.origin
    )
    window.close()
    return { provider, accessToken }
  }

  const saved = saveMailSession({ provider, accessToken, expiresIn })
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
  return saved
}

/**
 * Check whether a social OAuth provider ('google' or 'azure') is actually enabled
 * on the current Supabase project before ever redirecting the browser.
 * Prevents the raw `{"code":400,"error_code":"validation_failed","msg":"Unsupported provider: provider is not enabled"}` page!
 */
async function isSupabaseOAuthProviderEnabled(supabaseProviderName) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!supabaseUrl || !supabaseAnonKey) return false
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: supabaseAnonKey },
    })
    if (!res.ok) return false
    const settings = await res.json()
    return Boolean(settings?.external?.[supabaseProviderName])
  } catch {
    return false
  }
}

/**
 * Open a popup OAuth window and wait for the access token callback.
 * Listens across BroadcastChannel, localStorage storage events, and postMessage
 * so it succeeds even when Cross-Origin-Opener-Policy severs `window.opener`.
 */
function openOAuthPopupWindow(url, providerId) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now()
    const popup = window.open(url, 'planning-mail-oauth', 'width=520,height=660,popup=1')
    if (!popup) {
      reject(new Error('Pop-up penceresi engellendi. Lütfen tarayıcınızdan bu site için pop-up izni verin.'))
      return
    }

    let settled = false
    let bc = null

    const finishSuccess = (session) => {
      if (settled) return
      settled = true
      cleanup()
      try {
        popup.close()
      } catch {
        /* ignore */
      }
      window.dispatchEvent(new Event(MAIL_CHANGED_EVENT))
      resolve(session)
    }

    const finishError = (message) => {
      if (settled) return
      settled = true
      cleanup()
      try {
        popup.close()
      } catch {
        /* ignore */
      }
      reject(new Error(message))
    }

    const handlePayload = (data) => {
      if (!data || settled) return
      if (data.type === 'PLANNING_MAIL_OAUTH_SUCCESS' && data.accessToken) {
        const session = saveMailSession({
          provider: data.provider || providerId,
          accessToken: data.accessToken,
          expiresIn: data.expiresIn,
        })
        finishSuccess(session)
      } else if (data.type === 'PLANNING_MAIL_OAUTH_ERROR') {
        finishError(data.error || 'OAuth girişi iptal edildi veya reddedildi.')
      }
    }

    const onMessage = (e) => {
      if (e.origin !== window.location.origin) return
      handlePayload(e.data)
    }

    const onStorage = (e) => {
      if (e.key === SESSION_TOKEN_KEY && e.newValue) {
        const s = getMailSession()
        if (s?.accessToken) finishSuccess(s)
      }
    }

    try {
      bc = new BroadcastChannel(OAUTH_CHANNEL)
      bc.onmessage = (e) => handlePayload(e.data)
    } catch {
      /* BroadcastChannel unavailable */
    }

    window.addEventListener('message', onMessage)
    window.addEventListener('storage', onStorage)

    const timer = setInterval(() => {
      // Check if localStorage received a fresh session from the callback window
      const current = getMailSession()
      if (current?.accessToken && new Date(current.connectedAt).getTime() >= startedAt - 2000) {
        finishSuccess(current)
        return
      }
      if (popup.closed && !settled) {
        finishError('Giriş penceresi tamamlanmadan kapatıldı.')
      }
    }, 500)

    function cleanup() {
      window.removeEventListener('message', onMessage)
      window.removeEventListener('storage', onStorage)
      clearInterval(timer)
      try {
        bc?.close()
      } catch {
        /* ignore */
      }
    }
  })
}

/**
 * Launch OAuth 2.0 Authentication for the chosen mail provider.
 */
export async function authenticateMailProvider(providerId) {
  const provider = MAIL_PROVIDERS[providerId] || MAIL_PROVIDERS.gmail
  const clientId =
    provider.id === 'gmail'
      ? (import.meta.env.VITE_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID).trim()
      : (import.meta.env.VITE_MICROSOFT_CLIENT_ID || '').trim()

  // Path 1: Direct Google / Microsoft OAuth 2.0 popup via env Client ID
  if (clientId) {
    const redirectUri = `${window.location.origin}/settings`
    const state = `planning_mail_${provider.id}_${Math.random().toString(36).slice(2, 10)}`
    const url = new URL(provider.authUrl)
    url.searchParams.set('client_id', clientId)
    url.searchParams.set('redirect_uri', redirectUri)
    url.searchParams.set('response_type', 'token')
    url.searchParams.set('scope', provider.scope)
    url.searchParams.set('state', state)
    if (provider.id === 'gmail') {
      url.searchParams.set('include_granted_scopes', 'true')
      url.searchParams.set('prompt', 'consent select_account')
    } else {
      url.searchParams.set('prompt', 'select_account')
    }
    return openOAuthPopupWindow(url.toString(), provider.id)
  }

  // Path 2: Check if active Supabase session already has a provider_token
  const { data: sessionData } = await supabase.auth.getSession()
  if (sessionData?.session?.provider_token) {
    return saveMailSession({
      provider: provider.id,
      accessToken: sessionData.session.provider_token,
      email: sessionData.session.user?.email || '',
      expiresIn: 3600,
    })
  }

  // Path 3: Verify if the provider is enabled in Supabase Auth before redirecting!
  const enabledOnSupabase = await isSupabaseOAuthProviderEnabled(provider.supabaseProvider)
  if (!enabledOnSupabase) {
    const envVarName = provider.id === 'gmail' ? 'VITE_GOOGLE_CLIENT_ID' : 'VITE_MICROSOFT_CLIENT_ID'
    const err = new Error(
      `${provider.name} ile giriş yapabilmek için proje yapılandırmasında (${envVarName}) veya Supabase Auth -> Providers -> ${provider.supabaseProvider === 'google' ? 'Google' : 'Azure'} bölümünde OAuth sağlayıcısının aktif edilmesi gerekiyor.`
    )
    err.code = 'OAUTH_NOT_CONFIGURED'
    err.providerId = provider.id
    throw err
  }

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: provider.supabaseProvider,
    options: {
      redirectTo: `${window.location.origin}/settings#mail`,
      scopes: provider.scope,
      skipBrowserRedirect: true,
      queryParams: {
        access_type: 'online',
        prompt: 'consent',
      },
    },
  })

  if (error || !data?.url) {
    throw new Error(error?.message || `${provider.name} giriş sayfası açılamadı.`)
  }

  window.location.assign(data.url)
  return null
}

// --- Base64URL UTF-8 decoder for Gmail MIME parts ---------------------------

function decodeBase64Url(base64Url = '') {
  try {
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/')
    const pad = base64.length % 4 ? '='.repeat(4 - (base64.length % 4)) : ''
    const binary = atob(base64 + pad)
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    return new TextDecoder('utf-8').decode(bytes)
  } catch {
    return ''
  }
}

function stripEmailHtml(html = '') {
  if (!html) return ''
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    doc.querySelectorAll('style, script, head, noscript').forEach((n) => n.remove())
    return (doc.body.textContent || '').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  }
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

function extractGmailBody(payload) {
  if (!payload) return ''
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data)
  }
  if (payload.parts?.length) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body?.data) {
        return decodeBase64Url(part.body.data)
      }
    }
    for (const part of payload.parts) {
      if (part.mimeType === 'text/html' && part.body?.data) {
        return stripEmailHtml(decodeBase64Url(part.body.data))
      }
      if (part.parts?.length) {
        const nested = extractGmailBody(part)
        if (nested) return nested
      }
    }
  }
  if (payload.body?.data) {
    return stripEmailHtml(decodeBase64Url(payload.body.data))
  }
  return ''
}

/**
 * Fetch emails from the last 5 days directly from Gmail REST API.
 */
async function fetchGmailRecent(accessToken, maxResults = 25) {
  const cutoff = getFiveDayCutoff()
  const afterEpochSec = Math.floor(cutoff.getTime() / 1000)

  const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages')
  listUrl.searchParams.set('q', `after:${afterEpochSec}`)
  listUrl.searchParams.set('maxResults', String(maxResults))

  const listRes = await fetch(listUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (listRes.status === 401 || listRes.status === 403) {
    clearMailSession()
    throw new Error('Mail oturumunun süresi doldu veya izin reddedildi. Lütfen tekrar giriş yapın.')
  }
  if (!listRes.ok) {
    throw new Error(`Gmail API hatası (${listRes.status})`)
  }
  const listData = await listRes.json()
  const messages = listData.messages || []

  let accountEmail = ''
  try {
    const profRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (profRes.ok) {
      const prof = await profRes.json()
      accountEmail = prof.emailAddress || ''
    }
  } catch {
    /* ignore */
  }

  const details = await Promise.all(
    messages.slice(0, maxResults).map(async (m) => {
      const msgRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(m.id)}?format=full`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      )
      if (!msgRes.ok) return null
      const msg = await msgRes.json()
      const headers = msg.payload?.headers || []
      const getHeader = (name) =>
        headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || ''

      const internalDate = Number(msg.internalDate || 0)
      const dateObj = internalDate ? new Date(internalDate) : new Date(getHeader('Date') || Date.now())
      if (dateObj < cutoff) return null

      const bodyText = extractGmailBody(msg.payload) || msg.snippet || ''
      return {
        id: msg.id,
        provider: 'gmail',
        sender: getHeader('From') || 'Bilinmeyen Gönderen',
        subject: getHeader('Subject') || '(Konu yok)',
        date: dateObj.toISOString(),
        snippet: (msg.snippet || bodyText.slice(0, 220)).trim(),
        body: bodyText.slice(0, 8000).trim(),
        unread: Array.isArray(msg.labelIds) && msg.labelIds.includes('UNREAD'),
      }
    })
  )

  return {
    accountEmail,
    emails: details.filter(Boolean).sort((a, b) => b.date.localeCompare(a.date)),
  }
}

/**
 * Fetch emails from the last 5 days directly from Microsoft Graph API.
 */
async function fetchOutlookRecent(accessToken, maxResults = 25) {
  const cutoff = getFiveDayCutoff()
  const cutoffIso = cutoff.toISOString()

  const url = new URL('https://graph.microsoft.com/v1.0/me/messages')
  url.searchParams.set('$filter', `receivedDateTime ge ${cutoffIso}`)
  url.searchParams.set('$orderby', 'receivedDateTime desc')
  url.searchParams.set('$top', String(maxResults))
  url.searchParams.set('$select', 'id,subject,from,receivedDateTime,bodyPreview,body,isRead')

  const res = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Prefer: 'outlook.body-content-type="text"',
    },
  })
  if (res.status === 401 || res.status === 403) {
    clearMailSession()
    throw new Error('Outlook oturumunun süresi doldu veya izin reddedildi. Lütfen tekrar giriş yapın.')
  }
  if (!res.ok) {
    throw new Error(`Microsoft Graph API hatası (${res.status})`)
  }
  const data = await res.json()

  let accountEmail = ''
  try {
    const meRes = await fetch('https://graph.microsoft.com/v1.0/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (meRes.ok) {
      const me = await meRes.json()
      accountEmail = me.mail || me.userPrincipalName || ''
    }
  } catch {
    /* ignore */
  }

  const emails = (data.value || [])
    .map((item) => {
      const dateObj = new Date(item.receivedDateTime)
      if (dateObj < cutoff) return null
      const fromName = item.from?.emailAddress?.name || ''
      const fromAddr = item.from?.emailAddress?.address || ''
      const sender = fromName && fromAddr ? `${fromName} <${fromAddr}>` : fromAddr || fromName || 'Bilinmeyen'
      const rawBody =
        item.body?.contentType === 'html'
          ? stripEmailHtml(item.body?.content || '')
          : item.body?.content || item.bodyPreview || ''
      return {
        id: item.id,
        provider: 'outlook',
        sender,
        subject: item.subject || '(Konu yok)',
        date: dateObj.toISOString(),
        snippet: (item.bodyPreview || rawBody.slice(0, 220)).trim(),
        body: rawBody.slice(0, 8000).trim(),
        unread: item.isRead === false,
      }
    })
    .filter(Boolean)

  return { accountEmail, emails }
}

/**
 * Read cached 5-day emails from sessionStorage (pruning anything older than 5 days).
 */
export function getCachedRecentEmails() {
  try {
    const raw = sessionStorage.getItem(CACHE_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    const cutoffIso = getFiveDayCutoff().toISOString()
    return (parsed.emails || []).filter((e) => e.date >= cutoffIso)
  } catch {
    return []
  }
}

/**
 * Fetch the user's emails from the last 5 days directly from the connected
 * provider API. Nothing is written to the database.
 */
export async function fetchRecentEmails({ force = false } = {}) {
  let session = getMailSession()

  if (!session) {
    const { data } = await supabase.auth.getSession()
    if (data?.session?.provider_token) {
      const cfg = getMailConfig()
      session = saveMailSession({
        provider: cfg.provider || 'gmail',
        accessToken: data.session.provider_token,
        email: data.session.user?.email || '',
        expiresIn: 3600,
      })
    }
  }

  if (!session?.accessToken) {
    return { connected: false, emails: [], accountEmail: '' }
  }

  if (!force) {
    try {
      const cached = JSON.parse(sessionStorage.getItem(CACHE_STORAGE_KEY) || 'null')
      if (cached && Date.now() - cached.fetchedAt < 120000) {
        const cutoffIso = getFiveDayCutoff().toISOString()
        return {
          connected: true,
          accountEmail: cached.accountEmail || session.email || '',
          emails: (cached.emails || []).filter((e) => e.date >= cutoffIso),
        }
      }
    } catch {
      /* fetch fresh */
    }
  }

  const result =
    session.provider === 'outlook'
      ? await fetchOutlookRecent(session.accessToken)
      : await fetchGmailRecent(session.accessToken)

  if (result.accountEmail && result.accountEmail !== session.email) {
    saveMailSession({
      provider: session.provider,
      accessToken: session.accessToken,
      email: result.accountEmail,
      expiresIn: Math.max(60, Math.floor((session.expiresAt - Date.now()) / 1000)),
    })
  }

  try {
    sessionStorage.setItem(
      CACHE_STORAGE_KEY,
      JSON.stringify({
        fetchedAt: Date.now(),
        accountEmail: result.accountEmail || session.email || '',
        emails: result.emails,
      })
    )
  } catch {
    /* ignore quota errors */
  }

  window.dispatchEvent(new Event(MAIL_CHANGED_EVENT))
  return {
    connected: true,
    accountEmail: result.accountEmail || session.email || '',
    emails: result.emails,
  }
}

/**
 * Provide recent 5-day emails for the AI Assistant when the user has enabled
 * AI mail access (`aiAccessEnabled`).
 */
export async function getEmailsForAiAssistant() {
  const config = getMailConfig()
  if (!config.aiAccessEnabled) return []
  const session = getMailSession()
  if (!session?.accessToken) return []
  const cached = getCachedRecentEmails()
  if (cached.length > 0) return cached
  try {
    const { emails } = await fetchRecentEmails()
    return emails || []
  } catch {
    return []
  }
}
