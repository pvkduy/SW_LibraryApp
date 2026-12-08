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
 * - keepSignedIn = true  -> persist refresh session in localStorage across browser restarts.
 * - keepSignedIn = false -> keep session in sessionStorage only (discarded when tab/window closes).
 * Passwords are NEVER stored anywhere.
 */
export function setAuthPersistence(keepSignedIn) {
  if (typeof window === 'undefined') return
  try {
    if (keepSignedIn) {
      window.localStorage.setItem(KEEP_SIGNED_IN_KEY, '1')
    } else {
      window.localStorage.removeItem(KEEP_SIGNED_IN_KEY)
      // Remove any previously persisted Supabase auth tokens from localStorage
      const keysToRemove = []
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i)
        if (k && k.startsWith('sb-')) keysToRemove.push(k)
      }
      keysToRemove.forEach((k) => window.localStorage.removeItem(k))
    }
  } catch {
    // ignore storage quota/privacy errors
  }
}

export function clearPersistedAuthFlag() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(KEEP_SIGNED_IN_KEY)
  } catch {
    // ignore
  }
}

const adaptiveAuthStorage = {
  getItem(key) {
    if (typeof window === 'undefined') return null
    try {
      const sessionVal = window.sessionStorage.getItem(key)
      if (sessionVal !== null) return sessionVal
      if (readKeepSignedInFlag()) {
        return window.localStorage.getItem(key)
      }
      return null
    } catch {
      return null
    }
  },
  setItem(key, value) {
    if (typeof window === 'undefined') return
    try {
      if (readKeepSignedInFlag()) {
        window.localStorage.setItem(key, value)
        window.sessionStorage.removeItem(key)
      } else {
        window.sessionStorage.setItem(key, value)
        window.localStorage.removeItem(key)
      }
    } catch {
      // ignore
    }
  },
  removeItem(key) {
    if (typeof window === 'undefined') return
    try {
      window.localStorage.removeItem(key)
      window.sessionStorage.removeItem(key)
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
