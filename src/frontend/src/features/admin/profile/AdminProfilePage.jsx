import { useCallback, useEffect, useState } from 'react'
import { isValidPassword } from '@shelfhelp/shared'
import { api } from '../../../lib/api'
import { broadcastSessionRevocation, extractJwtSessionId, supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDateTime } from '../../../lib/dateFormat'
import { useSlidingIndicator } from '../../../lib/useSlidingIndicator'
import { AdminAvatarEditor } from './AdminAvatarEditor'
import { AdminTableSkeleton } from '../components/AdminSkeletons'

const PHONE_PATTERN = /^[0-9+\s().-]{9,15}$/

function formatRelativeTime(value) {
  if (!value) return 'Unknown'
  const ts = new Date(value).getTime()
  if (Number.isNaN(ts)) return 'Unknown'
  const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)} minute${Math.floor(seconds / 60) === 1 ? '' : 's'} ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hour${Math.floor(seconds / 3600) === 1 ? '' : 's'} ago`
  return `${Math.floor(seconds / 86400)} day${Math.floor(seconds / 86400) === 1 ? '' : 's'} ago`
}

export function AdminProfilePage({ user, profile, initialTab = 'profile', onProfileChange, onLogout }) {
  const [activeTab, setActiveTab] = useState(initialTab === 'sessions' ? 'sessions' : 'profile')
  const [fullName, setFullName] = useState(profile?.full_name || '')
  const [phone, setPhone] = useState(profile?.phone || '')
  const [faculty, setFaculty] = useState(profile?.faculty || '')
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileMsg, setProfileMsg] = useState(null)

  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' })
  const [savingPassword, setSavingPassword] = useState(false)
  const [passwordMsg, setPasswordMsg] = useState(null)

  const sessionsCacheKey = user?.id ? `admin:sessions:${user.id}` : 'admin:sessions:self'
  const cachedSessions = getCachedView(sessionsCacheKey)
  const [sessions, setSessions] = useState(() => cachedSessions || [])
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [sessionsError, setSessionsError] = useState(null)
  const profileTabsSlider = useSlidingIndicator(activeTab, String(sessions.length))
  const [sessionMsg, setSessionMsg] = useState(null)
  const [revokingId, setRevokingId] = useState(null)
  const [confirmDialog, setConfirmDialog] = useState(null) // { type: 'one', session } | { type: 'others', count }
  const [showSecurityTip, setShowSecurityTip] = useState(false)

  useEffect(() => {
    setActiveTab(initialTab === 'sessions' ? 'sessions' : 'profile')
  }, [initialTab])

  useEffect(() => {
    setFullName(profile?.full_name || '')
    setPhone(profile?.phone || '')
    setFaculty(profile?.faculty || '')
  }, [profile?.full_name, profile?.phone, profile?.faculty])

  const loadSessions = useCallback(async () => {
    if (getCachedView(sessionsCacheKey) === undefined) setSessionsLoading(true)
    setSessionsError(null)
    try {
      const res = await api.invoke('list-sessions', {})
      const nextSessions = Array.isArray(res?.sessions) ? res.sessions : []
      setCachedView(sessionsCacheKey, nextSessions)
      setSessions(nextSessions)
    } catch (err) {
      setSessionsError(err?.message || 'Unable to load active sessions right now.')
    } finally {
      setSessionsLoading(false)
    }
  }, [sessionsCacheKey])

  useEffect(() => {
    if (activeTab === 'sessions') {
      loadSessions()
    }
  }, [activeTab, loadSessions])

  const handleSaveProfile = async (e) => {
    e.preventDefault()
    setProfileMsg(null)
    const trimmedName = fullName.trim()
    const trimmedPhone = phone.trim()
    const trimmedFaculty = faculty.trim()

    if (!trimmedName) {
      setProfileMsg({ type: 'error', text: 'Full name is required.' })
      return
    }
    if (trimmedPhone && !PHONE_PATTERN.test(trimmedPhone)) {
      setProfileMsg({ type: 'error', text: 'Phone number must be 9–15 digits or standard phone characters.' })
      return
    }

    setSavingProfile(true)
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: trimmedName,
          phone: trimmedPhone || null,
          faculty: trimmedFaculty || null,
        })
        .eq('id', user.id)

      if (error) throw error
      setProfileMsg({ type: 'success', text: 'Staff profile updated successfully.' })
      if (onProfileChange) await onProfileChange()
    } catch (err) {
      setProfileMsg({ type: 'error', text: err?.message || 'Unable to save profile.' })
    } finally {
      setSavingProfile(false)
    }
  }

  const handleChangePassword = async (e) => {
    e.preventDefault()
    setPasswordMsg(null)

    if (!passwords.current) {
      setPasswordMsg({ type: 'error', text: 'Enter your current password.' })
      return
    }
    if (!isValidPassword(passwords.next)) {
      setPasswordMsg({ type: 'error', text: 'New password must be at least 8 characters and include letters and numbers.' })
      return
    }
    if (passwords.next !== passwords.confirm) {
      setPasswordMsg({ type: 'error', text: 'New password confirmation does not match.' })
      return
    }

    setSavingPassword(true)
    try {
      const { error: verifyErr } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: passwords.current,
      })
      if (verifyErr) {
        setPasswordMsg({ type: 'error', text: 'Current password is incorrect.' })
        return
      }

      const { error: updateErr } = await supabase.auth.updateUser({ password: passwords.next })
      if (updateErr) throw updateErr

      setPasswords({ current: '', next: '', confirm: '' })
      setPasswordMsg({
        type: 'success',
        text: 'Password updated successfully. Consider signing out other active sessions from the Active Sessions tab.',
      })
    } catch (err) {
      setPasswordMsg({ type: 'error', text: err?.message || 'Unable to change password.' })
    } finally {
      setSavingPassword(false)
    }
  }

  useEffect(() => {
    if (!confirmDialog) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setConfirmDialog(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirmDialog])

  const handleRevokeOne = async (sessionId) => {
    setRevokingId(sessionId)
    setSessionMsg(null)
    try {
      await api.invoke('revoke-session', { session_id: sessionId })
      broadcastSessionRevocation({ type: 'revoke-one', sessionId })
      setConfirmDialog(null)
      setShowSecurityTip(true)
      setSessionMsg({ type: 'success', text: 'That device has been signed out.' })
      await loadSessions()
    } catch (err) {
      setConfirmDialog(null)
      setSessionMsg({ type: 'error', text: err?.message || 'We could not sign out that device. Please try again.' })
    } finally {
      setRevokingId(null)
    }
  }

  const handleRevokeOthers = async () => {
    setRevokingId('others')
    setSessionMsg(null)
    try {
      await api.invoke('revoke-other-sessions', {})
      const currentRow = sessions.find((s) => s.is_current)
      const { data: sessionData } = await supabase.auth.getSession()
      const currentSid = currentRow?.id || extractJwtSessionId(sessionData?.session?.access_token)
      if (currentSid) {
        broadcastSessionRevocation({ type: 'revoke-others', exceptSessionId: currentSid })
      }
      setConfirmDialog(null)
      setShowSecurityTip(true)
      setSessionMsg({ type: 'success', text: 'All other devices have been signed out.' })
      await loadSessions()
    } catch (err) {
      setConfirmDialog(null)
      setSessionMsg({ type: 'error', text: err?.message || 'Failed to sign out other sessions. Please try again.' })
    } finally {
      setRevokingId(null)
    }
  }

  const otherSessionsCount = sessions.filter((s) => !s.is_current).length

  return (
    <div className="admin-ledger-page">
      <div className="admin-page-title-row">
        <div>
          <h1 className="admin-page-title">Staff Profile</h1>
          <div className="admin-page-desc">
            Manage account details, password security, and signed-in devices.
          </div>
        </div>
      </div>

      <div className="admin-ledger-tabs has-ink" role="tablist" ref={profileTabsSlider.containerRef}>
        <span className="admin-tab-ink" ref={profileTabsSlider.indicatorRef} aria-hidden="true" />
        <button
          type="button"
          className={`admin-ledger-tab ${activeTab === 'profile' ? 'active' : ''}`}
          onClick={() => setActiveTab('profile')}
        >
          Profile & Password
        </button>
        <button
          type="button"
          className={`admin-ledger-tab ${activeTab === 'sessions' ? 'active' : ''}`}
          onClick={() => setActiveTab('sessions')}
        >
          Active Sessions ({sessions.length || '…'})
        </button>
      </div>

      {activeTab === 'profile' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '18px' }}>
          <section className="admin-ledger-card" style={{ padding: '20px' }}>
            <h2 style={{ margin: '0 0 12px', fontSize: '16px', color: '#241e19' }}>Account Details</h2>
            <AdminAvatarEditor
              userId={user?.id}
              profile={profile}
              onUpdated={onProfileChange}
              onNotify={setProfileMsg}
            />
            {profileMsg && (
              <div
                role="alert"
                style={{
                  padding: '8px 12px', borderRadius: '8px', marginBottom: '12px', fontSize: '13px', fontWeight: 600,
                  background: profileMsg.type === 'error' ? 'var(--error-red-bg-strong)' : '#dcfce7',
                  color: profileMsg.type === 'error' ? 'var(--error-red-hover)' : '#166534',
                }}
              >
                {profileMsg.text}
              </div>
            )}
            <form noValidate onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Email (read-only)
                <input
                  type="email"
                  value={profile?.email || user?.email || ''}
                  disabled
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #ede6db', background: '#faf6f0', color: '#6e665e' }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Role & Status
                <input
                  type="text"
                  value={`Librarian (${profile?.status || 'active'})`}
                  disabled
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #ede6db', background: '#faf6f0', color: '#6e665e' }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Full Name*
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value)
                    if (profileMsg?.type === 'error') setProfileMsg(null)
                  }}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: profileMsg?.type === 'error' && !fullName.trim() ? '1px solid var(--error-red-border)' : '1px solid #d6cec3',
                    backgroundColor: profileMsg?.type === 'error' && !fullName.trim() ? 'var(--error-red-bg)' : undefined,
                  }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Phone Number
                <input
                  type="tel"
                  placeholder="0901 234 567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Department / Desk
                <input
                  type="text"
                  placeholder="Central Library Desk"
                  value={faculty}
                  onChange={(e) => setFaculty(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                />
              </label>
              <div>
                <button type="submit" className="admin-btn-primary" disabled={savingProfile}>
                  {savingProfile ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          </section>

          <section className="admin-ledger-card" style={{ padding: '20px' }}>
            <h2 style={{ margin: '0 0 12px', fontSize: '16px', color: '#241e19' }}>Change Password</h2>
            {passwordMsg && (
              <div
                role="alert"
                style={{
                  padding: '8px 12px', borderRadius: '8px', marginBottom: '12px', fontSize: '13px', fontWeight: 600,
                  background: passwordMsg.type === 'error' ? 'var(--error-red-bg-strong)' : '#dcfce7',
                  color: passwordMsg.type === 'error' ? 'var(--error-red-hover)' : '#166534',
                }}
              >
                {passwordMsg.text}
              </div>
            )}
            <form noValidate onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Current Password*
                <input
                  type="password"
                  required
                  value={passwords.current}
                  onChange={(e) => {
                    setPasswords((p) => ({ ...p, current: e.target.value }))
                    if (passwordMsg?.type === 'error') setPasswordMsg(null)
                  }}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: passwordMsg?.type === 'error' && !passwords.current ? '1px solid var(--error-red-border)' : '1px solid #d6cec3',
                    backgroundColor: passwordMsg?.type === 'error' && !passwords.current ? 'var(--error-red-bg)' : undefined,
                  }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                New Password*
                <input
                  type="password"
                  required
                  value={passwords.next}
                  onChange={(e) => {
                    setPasswords((p) => ({ ...p, next: e.target.value }))
                    if (passwordMsg?.type === 'error') setPasswordMsg(null)
                  }}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: passwordMsg?.type === 'error' && !passwords.next ? '1px solid var(--error-red-border)' : '1px solid #d6cec3',
                    backgroundColor: passwordMsg?.type === 'error' && !passwords.next ? 'var(--error-red-bg)' : undefined,
                  }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Confirm New Password*
                <input
                  type="password"
                  required
                  value={passwords.confirm}
                  onChange={(e) => {
                    setPasswords((p) => ({ ...p, confirm: e.target.value }))
                    if (passwordMsg?.type === 'error') setPasswordMsg(null)
                  }}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: passwordMsg?.type === 'error' && !passwords.confirm ? '1px solid var(--error-red-border)' : '1px solid #d6cec3',
                    backgroundColor: passwordMsg?.type === 'error' && !passwords.confirm ? 'var(--error-red-bg)' : undefined,
                  }}
                />
              </label>
              <div>
                <button type="submit" className="admin-btn-primary" disabled={savingPassword}>
                  {savingPassword ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : (
        <section className="admin-ledger-card" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '16px', color: '#241e19' }}>Signed-In Devices</h2>
              <div style={{ fontSize: '13px', color: '#6e665e' }}>
                Review and revoke active staff sessions across browsers or workstations.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" className="admin-btn-outline" onClick={loadSessions} disabled={sessionsLoading}>
                ↻ Refresh
              </button>
              {otherSessionsCount > 0 && (
                <button
                  type="button"
                  className="admin-btn-outline"
                  style={{ borderColor: 'var(--error-red-soft-border)', color: 'var(--error-red)' }}
                  onClick={() => setConfirmDialog({ type: 'others', count: otherSessionsCount })}
                  disabled={revokingId === 'others'}
                >
                  {revokingId === 'others' ? 'Signing out...' : `Sign Out All Other Sessions (${otherSessionsCount})`}
                </button>
              )}
            </div>
          </div>

          {sessionMsg && (
            <div
              role="alert"
              style={{
                padding: '8px 12px', borderRadius: '8px', marginBottom: '12px', fontSize: '13px', fontWeight: 600,
                background: sessionMsg.type === 'error' ? 'var(--error-red-bg-strong)' : '#dcfce7',
                color: sessionMsg.type === 'error' ? 'var(--error-red-hover)' : '#166534',
              }}
            >
              {sessionMsg.text}
            </div>
          )}

          {showSecurityTip && (
            <div style={{ padding: '10px 12px', borderRadius: '8px', marginBottom: '12px', background: '#faf6f0', border: '1px solid #ede6db', fontSize: '13px', color: '#52473f', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span>Did not recognize that device? Update your password immediately to keep your account secure.</span>
              <button type="button" className="admin-btn-outline" style={{ fontSize: '12px', padding: '4px 10px' }} onClick={() => setActiveTab('profile')}>
                Change Password
              </button>
            </div>
          )}

          {sessionsLoading ? (
            <AdminTableSkeleton rows={3} padding="4px 0" label="Loading active sessions" />
          ) : sessionsError ? (
            /* EC-39 / UC-32 §2.2.6 fallback when session service is unavailable */
            <div style={{ padding: '16px', borderRadius: '10px', background: 'var(--error-red-bg)', border: '1px solid var(--error-red-soft-border)' }}>
              <div style={{ fontWeight: 700, color: 'var(--error-red-hover)', marginBottom: '6px' }}>Active sessions are temporarily unavailable. You can still sign out of this device.</div>
              <div style={{ fontSize: '13px', color: 'var(--error-red-hover)', marginBottom: '12px' }}>{sessionsError}</div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="admin-btn-outline" onClick={loadSessions}>Retry</button>
                <button type="button" className="admin-btn-primary" style={{ backgroundColor: 'var(--error-red)' }} onClick={onLogout}>
                  Sign Out This Device
                </button>
              </div>
            </div>
          ) : sessions.length === 0 ? (
            <p style={{ color: '#6e665e' }}>No active sessions reported.</p>
          ) : (
            <div role="list" aria-label="Active sessions" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {sessions.map((s) => {
                const deviceName = s.user_agent || 'Unknown device'
                const locationLabel = s.approximate_ip || s.ip || 'Unknown location'
                const lastActive = s.last_active_at || s.updated_at || s.refreshed_at || s.created_at
                return (
                  <div
                    role="listitem"
                    key={s.id}
                    style={{
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px',
                      padding: '12px 14px', borderRadius: '10px', border: '1px solid #ede6db',
                      background: s.is_current ? '#faf6f0' : '#fff',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, fontSize: '14px', color: '#241e19' }}>
                        <span>{deviceName}</span>
                        {s.is_current && (
                          <span className="admin-badge admin-badge-success">
                            This device
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '12px', color: '#6e665e', marginTop: '3px' }}>
                        Signed in: {formatDateTime(s.created_at)} · Last active: {formatRelativeTime(lastActive)} · {locationLabel}
                      </div>
                    </div>
                    <div>
                      {s.is_current ? (
                        <button type="button" className="admin-btn-outline" onClick={onLogout}>
                          Sign Out This Device
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="admin-btn-outline"
                          aria-label={`Sign out ${deviceName} signed in at ${formatDateTime(s.created_at)}`}
                          style={{ borderColor: 'var(--error-red-soft-border)', color: 'var(--error-red)' }}
                          disabled={revokingId === s.id}
                          onClick={() => setConfirmDialog({ type: 'one', session: s })}
                        >
                          {revokingId === s.id ? 'Signing out...' : 'Sign Out'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* Confirmation Dialog for Session Revocation (UC-32 §2.1 Step 5, §2.2.1 Step 2, §3.5) */}
      {confirmDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm session sign out"
          style={{
            position: 'fixed', inset: 0, background: 'rgba(36,30,25,0.48)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px',
          }}
        >
          <div style={{ background: '#fff', borderRadius: '12px', padding: '22px', width: '100%', maxWidth: '440px' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: '17px', color: '#241e19' }}>
              {confirmDialog.type === 'others' ? 'Sign Out All Other Sessions?' : 'Sign Out This Session?'}
            </h2>
            {confirmDialog.type === 'others' ? (
              <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#52473f' }}>
                This will sign out <strong>{confirmDialog.count}</strong> other active session{confirmDialog.count === 1 ? '' : 's'}. Your current session on this device will remain active.
              </p>
            ) : (
              <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#52473f' }}>
                Sign out <strong>{confirmDialog.session.user_agent || 'Unknown device'}</strong> (signed in {formatDateTime(confirmDialog.session.created_at)})? That device will need to sign in again.
              </p>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                autoFocus
                className="admin-btn-outline"
                disabled={Boolean(revokingId)}
                onClick={() => setConfirmDialog(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-btn-primary"
                style={{ backgroundColor: 'var(--error-red)' }}
                disabled={Boolean(revokingId)}
                onClick={() => (
                  confirmDialog.type === 'others'
                    ? handleRevokeOthers()
                    : handleRevokeOne(confirmDialog.session.id)
                )}
              >
                {revokingId ? 'Signing out...' : 'Confirm Sign Out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
