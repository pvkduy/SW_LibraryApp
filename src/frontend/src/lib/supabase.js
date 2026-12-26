import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing Supabase configuration. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY ' +
      'in src/frontend/.env.local (see src/frontend/.env.example).',
  )
}

const KEEP_SIGNED_IN_KEY = 'shelfhelp_keep_signed_in'
const TAB_PERSIST_MODE_KEY = 'shelfhelp_tab_persist_mode'
const REVOCATION_CHANNEL_NAME = 'shelfhelp_session_revocation'

export function extractJwtSessionId(accessToken) {
  if (!accessToken || typeof accessToken !== 'string') return null
  const parts = accessToken.split('.')
  if (parts.length !== 3) return null
  try {
    const payloadPart = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = payloadPart.padEnd(Math.ceil(payloadPart.length / 4) * 4, '=')
    const payload = JSON.parse(atob(padded))
    return typeof payload?.session_id === 'string' ? payload.session_id : null
  } catch {
    return null
  }
}

function extractStoredSessionId(rawValue) {
  if (!rawValue || typeof rawValue !== 'string') return null
  try {
    const parsed = JSON.parse(rawValue)
    return extractJwtSessionId(parsed?.access_token)
  } catch {
    return null
  }
}

function readKeepSignedInFlag() {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(KEEP_SIGNED_IN_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Sets session persistence mode before sign-in (UC-02 §2.2.7 & §3.4).
 * - keepSignedIn = true  -> persist refresh session in localStorage across browser restarts,
 *   while also pinning this tab's active session in sessionStorage so another tab signing in
 *   never overwrites this tab's session identity.
 * - keepSignedIn = false -> keep session in this tab's sessionStorage only (discarded when
 *   tab/window closes) without deleting another tab's persisted session in localStorage.
 * Passwords are NEVER stored anywhere.
 */
export function setAuthPersistence(keepSignedIn) {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(TAB_PERSIST_MODE_KEY, keepSignedIn ? 'persistent' : 'tab')
    if (keepSignedIn) {
      window.localStorage.setItem(KEEP_SIGNED_IN_KEY, '1')
    }
  } catch {
    // ignore storage quota/privacy errors
  }
}

export function clearPersistedAuthFlag() {
  if (typeof window === 'undefined') return
  try {
    const tabMode = window.sessionStorage.getItem(TAB_PERSIST_MODE_KEY)
    window.sessionStorage.setItem(TAB_PERSIST_MODE_KEY, 'tab')
    if (tabMode === 'persistent') {
      window.localStorage.removeItem(KEEP_SIGNED_IN_KEY)
    }
  } catch {
    // ignore
  }
}

/**
 * Clears ONLY the current tab's stored auth tokens (and localStorage only if
 * localStorage holds the exact same session_id), without broadcasting a global
 * sign-out to unrelated sessions in other tabs.
 */
export function clearLocalTabSessionStorage() {
  if (typeof window === 'undefined') return
  try {
    const sessionKeys = []
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i)
      if (k && k.startsWith('sb-')) sessionKeys.push(k)
    }

    const removedSessionIds = new Set()
    sessionKeys.forEach((k) => {
      const sid = extractStoredSessionId(window.sessionStorage.getItem(k))
      if (sid) removedSessionIds.add(sid)
      window.sessionStorage.removeItem(k)
    })

    window.sessionStorage.setItem(TAB_PERSIST_MODE_KEY, 'tab')

    const localKeys = []
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i)
      if (k && k.startsWith('sb-')) localKeys.push(k)
    }

    let clearedPersisted = false
    localKeys.forEach((k) => {
      const localSid = extractStoredSessionId(window.localStorage.getItem(k))
      if (removedSessionIds.size === 0 || (localSid && removedSessionIds.has(localSid))) {
        window.localStorage.removeItem(k)
        clearedPersisted = true
      }
    })
    if (clearedPersisted) {
      window.localStorage.removeItem(KEEP_SIGNED_IN_KEY)
    }
  } catch {
    // ignore
  }
}

/**
 * Notifies other open tabs in the same browser that specific session(s) were
 * revoked from Active Sessions, so a revoked tab (Machine B simulated in Tab B)
 * signs out immediately without touching Machine A (Tab A).
 */
export function broadcastSessionRevocation(payload) {
  if (typeof window === 'undefined' || typeof window.BroadcastChannel !== 'function') return
  try {
    const ch = new window.BroadcastChannel(REVOCATION_CHANNEL_NAME)
    ch.postMessage(payload)
    ch.close()
  } catch {
    // ignore unsupported BroadcastChannel contexts
  }
}

export function subscribeSessionRevocation(listener) {
  if (typeof window === 'undefined' || typeof window.BroadcastChannel !== 'function') {
    return () => {}
  }
  try {
    const ch = new window.BroadcastChannel(REVOCATION_CHANNEL_NAME)
    const handler = (event) => {
      if (event?.data) listener(event.data)
    }
    ch.addEventListener('message', handler)
    return () => {
      ch.removeEventListener('message', handler)
      ch.close()
    }
  } catch {
    return () => {}
  }
}

const adaptiveAuthStorage = {
  getItem(key) {
    if (typeof window === 'undefined') return null
    try {
      const sessionVal = window.sessionStorage.getItem(key)
      if (sessionVal !== null) return sessionVal

      const tabMode = window.sessionStorage.getItem(TAB_PERSIST_MODE_KEY)
      if (tabMode === 'tab') {
        return null
      }

      if (readKeepSignedInFlag()) {
        const localVal = window.localStorage.getItem(key)
        if (localVal !== null) {
          window.sessionStorage.setItem(key, localVal)
          window.sessionStorage.setItem(TAB_PERSIST_MODE_KEY, 'persistent')
          return localVal
        }
      }
      return null
    } catch {
      return null
    }
  },
  setItem(key, value) {
    if (typeof window === 'undefined') return
    try {
      window.sessionStorage.setItem(key, value)
      const tabMode = window.sessionStorage.getItem(TAB_PERSIST_MODE_KEY)
      const shouldPersistLocal =
        tabMode === 'persistent' || (tabMode === null && readKeepSignedInFlag())
      if (shouldPersistLocal) {
        window.localStorage.setItem(key, value)
      }
    } catch {
      // ignore
    }
  },
  removeItem(key) {
    if (typeof window === 'undefined') return
    try {
      const tabRaw = window.sessionStorage.getItem(key)
      const tabSid = extractStoredSessionId(tabRaw)
      window.sessionStorage.removeItem(key)

      const localRaw = window.localStorage.getItem(key)
      if (localRaw !== null) {
        const localSid = extractStoredSessionId(localRaw)
        if (!tabSid || !localSid || tabSid === localSid) {
          window.localStorage.removeItem(key)
        }
      }
    } catch {
      // ignore
    }
  },
}

/**
 * Browser Supabase client.
 *
 * Only the anon key is used here. It is safe in the browser because every table
 * is protected by Row Level Security. The service_role key must never appear in
 * client code (SRS NFR-06); privileged writes go through Edge Functions.
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
    storage: adaptiveAuthStorage,
  },
})
