import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  clearLocalTabSessionStorage,
  clearPersistedAuthFlag,
  extractJwtSessionId,
  setAuthPersistence,
  subscribeSessionRevocation,
  supabase,
} from '../../lib/supabase'
import { api } from '../../lib/api'
import { clearViewCache } from '../../lib/viewCache'

const AuthContext = createContext(null)
const PROFILE_SELECT =
  'id, role, status, full_name, email, student_id, faculty, phone, avatar_path, debt_outstanding, active_items, reservation_strikes, reservation_ban_until, updated_at'
const SESSION_CHECK_INTERVAL_MS = 10_000

function isRevokedOrInvalidSessionError(error) {
  if (!error) return false
  if (error.name === 'AuthSessionMissingError') return true
  const code = String(error.code || '')
  if (
    code === 'session_not_found' ||
    code === 'session_expired' ||
    code === 'bad_jwt' ||
    code === 'user_not_found' ||
    code === 'user_banned'
  ) {
    return true
  }
  return error.status === 401 || error.status === 403
}

async function fetchProfileById(uid) {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select(PROFILE_SELECT)
      .eq('id', uid)
      .single()
    return !error && data ? data : null
  } catch {
    return null
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(() => {
    if (typeof window === 'undefined') return false
    return (
      window.location.pathname === '/reset-password' ||
      window.location.hash.includes('type=recovery')
    )
  })

  const mountedRef = useRef(true)
  const authReqIdRef = useRef(0)
  const currentUidRef = useRef(null)
  const inFlightRef = useRef(null)
  const signingOutRef = useRef(false)
  const checkingServerSessionRef = useRef(false)

  // Commit session and profile atomically so role-based routing never flashes Reader mode for admins
  const applySession = useCallback(async (nextSession, { forceProfileFetch = false } = {}) => {
    const nextUid = nextSession?.user?.id ?? null

    if (!nextUid) {
      authReqIdRef.current += 1
      inFlightRef.current = null
      currentUidRef.current = null
      clearViewCache()
      if (!mountedRef.current) return null
      setSession(null)
      setProfile(null)
      setLoading(false)
      return null
    }

    // Same authenticated user (e.g. TOKEN_REFRESHED): update session without refetching/flashing
    if (!forceProfileFetch && currentUidRef.current === nextUid) {
      if (!mountedRef.current) return null
      setSession(nextSession)
      setLoading(false)
      return null
    }

    // Deduplicate concurrent profile fetches for the same user (e.g. loginWithEmail + onAuthStateChange)
    if (inFlightRef.current && inFlightRef.current.uid === nextUid) {
      inFlightRef.current.session = nextSession
      return inFlightRef.current.promise
    }

    const reqId = ++authReqIdRef.current
    const entry = { uid: nextUid, session: nextSession, promise: null }
    entry.promise = (async () => {
      const nextProfile = await fetchProfileById(nextUid)
      if (inFlightRef.current === entry) {
        inFlightRef.current = null
      }
      if (!mountedRef.current || reqId !== authReqIdRef.current) return null
      if (currentUidRef.current && currentUidRef.current !== nextUid) {
        clearViewCache()
      }
      currentUidRef.current = nextUid
      setSession(entry.session)
      setProfile(nextProfile)
      setLoading(false)
      return nextProfile
    })()

    inFlightRef.current = entry
    return entry.promise
  }, [])

  const evictRevokedLocalSession = useCallback(() => {
    clearLocalTabSessionStorage()
    clearPersistedAuthFlag()
    setIsPasswordRecovery(false)
    applySession(null)
  }, [applySession])

  const verifyServerSessionAlive = useCallback(async () => {
    if (signingOutRef.current || checkingServerSessionRef.current) return
    if (!currentUidRef.current) return
    checkingServerSessionRef.current = true
    try {
      const { data } = await supabase.auth.getSession()
      const localSession = data?.session ?? null
      if (!localSession?.access_token) {
        if (mountedRef.current && currentUidRef.current) {
          evictRevokedLocalSession()
        }
        return
      }
      const { error } = await supabase.auth.getUser(localSession.access_token)
      if (!mountedRef.current) return
      if (isRevokedOrInvalidSessionError(error)) {
        evictRevokedLocalSession()
      }
    } catch {
      // Ignore transient network errors so offline blips do not sign users out
    } finally {
      checkingServerSessionRef.current = false
    }
  }, [evictRevokedLocalSession])

  // Listen for session and auth changes
  useEffect(() => {
    mountedRef.current = true
    let active = true

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      applySession(data.session ?? null)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true)
        setSession(nextSession)
        setLoading(false)
        return
      }
      if (event === 'SIGNED_OUT' || !nextSession?.user) {
        if (signingOutRef.current) {
          clearPersistedAuthFlag()
          setIsPasswordRecovery(false)
          applySession(null)
          return
        }
        // A SIGNED_OUT event can arrive via BroadcastChannel from another tab holding
        // a different session. Verify this tab's own stored session before signing out.
        setTimeout(async () => {
          if (!active) return
          try {
            const { data } = await supabase.auth.getSession()
            const ownSession = data?.session ?? null
            if (!ownSession?.access_token) {
              clearPersistedAuthFlag()
              setIsPasswordRecovery(false)
              applySession(null)
              return
            }
            const { error } = await supabase.auth.getUser(ownSession.access_token)
            if (!active) return
            if (isRevokedOrInvalidSessionError(error)) {
              evictRevokedLocalSession()
            } else {
              applySession(ownSession)
            }
          } catch {
            if (active) applySession(null)
          }
        }, 0)
        return
      }
      // Defer async Supabase query off the synchronous onAuthStateChange callback to avoid auth-lock deadlocks.
      // Always read this tab's own stored session so cross-tab SIGNED_IN broadcasts from a different
      // tab/session do not overwrite this tab's active session identity.
      setTimeout(async () => {
        if (!active) return
        try {
          const { data } = await supabase.auth.getSession()
          if (!active) return
          applySession(data?.session ?? nextSession)
        } catch {
          if (active) applySession(nextSession)
        }
      }, 0)
    })

    return () => {
      active = false
      mountedRef.current = false
      inFlightRef.current = null
      subscription.unsubscribe()
    }
  }, [applySession, evictRevokedLocalSession])

  // Watch for remote session revocation (both instant same-browser BroadcastChannel and cross-device server checks)
  useEffect(() => {
    if (!session?.access_token || isPasswordRecovery) return undefined

    const unsubscribeRevocation = subscribeSessionRevocation(async (msg) => {
      if (!msg || signingOutRef.current) return
      const { data } = await supabase.auth.getSession()
      const activeToken = data?.session?.access_token || session?.access_token
      const mySessionId = extractJwtSessionId(activeToken)
      if (!mySessionId) return

      if (msg.type === 'revoke-one' && msg.sessionId === mySessionId) {
        evictRevokedLocalSession()
      } else if (
        msg.type === 'revoke-others' &&
        msg.exceptSessionId &&
        msg.exceptSessionId !== mySessionId
      ) {
        evictRevokedLocalSession()
      }
    })

    const onWindowFocus = () => {
      verifyServerSessionAlive()
    }
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        verifyServerSessionAlive()
      }
    }
    const onAuthCheck = () => {
      verifyServerSessionAlive()
    }

    window.addEventListener('focus', onWindowFocus)
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('shelfhelp:auth-check', onAuthCheck)

    const timer = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        verifyServerSessionAlive()
      }
    }, SESSION_CHECK_INTERVAL_MS)

    return () => {
      unsubscribeRevocation()
      window.removeEventListener('focus', onWindowFocus)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('shelfhelp:auth-check', onAuthCheck)
      window.clearInterval(timer)
    }
  }, [session?.access_token, isPasswordRecovery, evictRevokedLocalSession, verifyServerSessionAlive])

  const refreshProfile = async () => {
    const uid = session?.user?.id || currentUidRef.current
    if (!uid) return null
    const nextProfile = await fetchProfileById(uid)
    if (mountedRef.current && nextProfile) {
      setProfile(nextProfile)
      return nextProfile
    }
    return null
  }

  // Registration is validated and created only by the server (FR-AUTH-01).
  const registerStudent = (registrationData) => api.invoke('register-student', registrationData)

  // Sign in via server-side lockout-enforced Edge Function (UC-02 §2.2.3, §2.2.7, §3.4, §3.5)
  const loginWithEmail = async (identifier, password, keepSignedIn = false) => {
    setAuthPersistence(Boolean(keepSignedIn))

    const res = await api.invoke('sign-in', {
      identifier: String(identifier || '').trim(),
      password,
    })

    if (!res?.session?.access_token || !res?.session?.refresh_token) {
      throw new Error('Sign in failed. Please try again.')
    }

    const { data, error } = await supabase.auth.setSession({
      access_token: res.session.access_token,
      refresh_token: res.session.refresh_token,
    })
    if (error) throw error
    await applySession(data.session, { forceProfileFetch: true })
    return data
  }

  // Verify 6-digit OTP code (FR-AUTH-02)
  const verifyOtp = async (email, token, type = 'signup') => {
    const res = await supabase.auth.verifyOtp({ email, token, type })
    if (res.error) throw res.error
    if (res.data?.session) {
      await applySession(res.data.session, { forceProfileFetch: true })
    } else {
      await refreshProfile()
    }
    return res.data
  }

  // Resend OTP code
  const resendOtp = async (email, type = 'signup') => {
    const res = await supabase.auth.resend({ type, email })
    if (res.error) throw res.error
    return res.data
  }

  // Request password reset email (FR-AUTH-04)
  const resetPassword = async (email) => {
    const res = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    if (res.error) throw res.error
    return res.data
  }

  // Update password with new password (FR-AUTH-04)
  const updatePassword = async (newPassword) => {
    const res = await supabase.auth.updateUser({ password: newPassword })
    if (res.error) throw res.error
    return res.data
  }

  const clearPasswordRecovery = () => setIsPasswordRecovery(false)

  // Sign out ONLY this device's session (`scope: 'local'`) so other signed-in devices stay active
  // unless explicitly revoked from Active Sessions (FR-AUTH-03, UC-02 §2.2.1, UC-32).
  const logout = async () => {
    signingOutRef.current = true
    authReqIdRef.current += 1
    inFlightRef.current = null
    currentUidRef.current = null
    clearViewCache()
    try {
      await supabase.auth.signOut({ scope: 'local' })
    } finally {
      clearLocalTabSessionStorage()
      clearPersistedAuthFlag()
      setIsPasswordRecovery(false)
      setSession(null)
      setProfile(null)
      setLoading(false)
      signingOutRef.current = false
    }
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        loading,
        isPasswordRecovery,
        clearPasswordRecovery,
        registerStudent,
        loginWithEmail,
        verifyOtp,
        resendOtp,
        resetPassword,
        updatePassword,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

// oxlint-disable-next-line react/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}
