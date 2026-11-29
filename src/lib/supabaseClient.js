import { createClient } from '@supabase/supabase-js'

// If the current window is returning from a Gmail / Outlook OAuth 2.0 callback
// (`#state=planning_mail_...&access_token=...`), capture and clear the hash
// BEFORE Supabase's GoTrueClient initializes (`detectSessionInUrl`), so
// Supabase Auth does not try to parse the mail token as a Supabase JWT.
if (typeof window !== 'undefined' && window.location.hash.includes('planning_mail_')) {
  try {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const state = params.get('state') || ''
    const accessToken = params.get('access_token')
    const error = params.get('error')
    const errorDescription = params.get('error_description') || error
    const expiresIn = Number(params.get('expires_in') || 3600)

    if (state.startsWith('planning_mail_')) {
      const provider = state.includes('outlook') ? 'outlook' : 'gmail'
      window.history.replaceState(null, '', window.location.pathname + window.location.search)

      if (accessToken) {
        const session = {
          provider,
          accessToken,
          email: '',
          connectedAt: new Date().toISOString(),
          expiresAt: Date.now() + expiresIn * 1000,
        }
        sessionStorage.setItem('planning.mail.oauth.session', JSON.stringify(session))
        localStorage.setItem('planning.mail.oauth.session', JSON.stringify(session))
        try {
          const bc = new BroadcastChannel('planning-mail-oauth')
          bc.postMessage({ type: 'PLANNING_MAIL_OAUTH_SUCCESS', provider, accessToken, expiresIn })
          bc.close()
        } catch {
          /* ignore */
        }
        if (window.opener && window.opener !== window) {
          try {
            window.opener.postMessage(
              { type: 'PLANNING_MAIL_OAUTH_SUCCESS', provider, accessToken, expiresIn },
              window.location.origin
            )
          } catch {
            /* ignore */
          }
        }
        if (window.name === 'planning-mail-oauth' || (window.opener && window.opener !== window)) {
          setTimeout(() => window.close(), 150)
        }
      } else if (error) {
        try {
          const bc = new BroadcastChannel('planning-mail-oauth')
          bc.postMessage({ type: 'PLANNING_MAIL_OAUTH_ERROR', error: errorDescription })
          bc.close()
        } catch {
          /* ignore */
        }
        if (window.name === 'planning-mail-oauth' || (window.opener && window.opener !== window)) {
          setTimeout(() => window.close(), 150)
        }
      }
    }
  } catch {
    /* ignore hash parse errors */
  }
}

/**
 * Supabase client - initialized from environment variables.
 * Ensure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set in your .env file.
 */
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// Prevent crashes with a clear error message if env vars are missing
if (!supabaseUrl || !supabaseAnonKey) {
  console.error(
    'Missing Supabase environment variables. ' +
      'Please create a .env file with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
  )
}

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key'
)

export default supabase
