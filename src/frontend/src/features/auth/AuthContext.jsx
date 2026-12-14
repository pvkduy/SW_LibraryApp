import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { clearPersistedAuthFlag, setAuthPersistence, supabase } from '../../lib/supabase'
import { api } from '../../lib/api'
import { clearViewCache } from '../../lib/viewCache'

const AuthContext = createContext(null)
const PROFILE_SELECT =
  'id, role, status, full_name, email, student_id, faculty, phone, avatar_path, debt_outstanding, active_items, reservation_strikes, reservation_ban_until, updated_at'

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
        clearPersistedAuthFlag()
        setIsPasswordRecovery(false)
        applySession(null)
        return
      }
      // Defer async Supabase query off the synchronous onAuthStateChange callback to avoid auth-lock deadlocks
      setTimeout(() => {
        if (active) applySession(nextSession)
      }, 0)
    })

    return () => {
      active = false
      mountedRef.current = false
      inFlightRef.current = null
      subscription.unsubscribe()
    }
  }, [applySession])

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

  // Sign out (FR-AUTH-03, UC-02 §2.2.1)
  const logout = async () => {
    authReqIdRef.current += 1
    inFlightRef.current = null
    currentUidRef.current = null
    clearViewCache()
    await supabase.auth.signOut()
    clearPersistedAuthFlag()
    setIsPasswordRecovery(false)
    setSession(null)
    setProfile(null)
    setLoading(false)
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
