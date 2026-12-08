import { createContext, useContext, useEffect, useState } from 'react'
import { clearPersistedAuthFlag, setAuthPersistence, supabase } from '../../lib/supabase'
import { api } from '../../lib/api'

const AuthContext = createContext(null)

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

  // Listen for session and auth changes
  useEffect(() => {
    let active = true

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setSession(data.session ?? null)
      setLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true)
      } else if (event === 'SIGNED_OUT') {
        clearPersistedAuthFlag()
        setIsPasswordRecovery(false)
      }
      setSession(nextSession)
      if (!nextSession?.user) {
        setProfile(null)
      }
      setLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  // Load the caller's profile row whenever session user ID changes
  useEffect(() => {
    const uid = session?.user?.id
    if (!uid) return

    let active = true
    supabase
      .from('profiles')
      .select('id, role, status, full_name, email, student_id, faculty, phone, avatar_path, debt_outstanding, active_items, updated_at')
      .eq('id', uid)
      .single()
      .then(({ data, error }) => {
        if (active && !error) setProfile(data)
      })

    return () => {
      active = false
    }
  }, [session?.user?.id])

  const refreshProfile = async () => {
    const uid = session?.user?.id
    if (!uid) return null
    const { data, error } = await supabase
      .from('profiles')
      .select('id, role, status, full_name, email, student_id, faculty, phone, avatar_path, debt_outstanding, active_items, updated_at')
      .eq('id', uid)
      .single()
    if (!error && data) {
      setProfile(data)
      return data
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
    return data
  }

  // Verify 6-digit OTP code (FR-AUTH-02)
  const verifyOtp = async (email, token, type = 'signup') => {
    const res = await supabase.auth.verifyOtp({ email, token, type })
    if (res.error) throw res.error
    await refreshProfile()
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
    await supabase.auth.signOut()
    clearPersistedAuthFlag()
    setIsPasswordRecovery(false)
    setSession(null)
    setProfile(null)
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
