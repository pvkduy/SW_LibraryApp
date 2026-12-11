import { useEffect, useState } from 'react'
import { AuthLayout } from './components/AuthLayout.jsx'
import { AuthInput } from './components/AuthInput.jsx'
import { UserIcon, LockIcon } from './components/AuthIcons.jsx'
import { useAuth } from './AuthContext.jsx'
import { DEMO_ACCOUNTS, DEMO_SHARED_PASSWORD } from './demoAccounts.js'

const DEMO_MODE_STORAGE_KEY = 'shelfhelp.login.demoMode'

function formatCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function LoginPage({ onNavigate }) {
  const { loginWithEmail, resendOtp } = useAuth()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [keepSignedIn, setKeepSignedIn] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [unverifiedEmail, setUnverifiedEmail] = useState(null)
  const [resendStatus, setResendStatus] = useState('')
  const [lockoutSeconds, setLockoutSeconds] = useState(0)
  const [demoMode, setDemoMode] = useState(() => {
    try {
      return window.localStorage.getItem(DEMO_MODE_STORAGE_KEY) === '1'
    } catch {
      return false
    }
  })
  const [selectedDemoId, setSelectedDemoId] = useState(null)

  const toggleDemoMode = () => {
    setDemoMode((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(DEMO_MODE_STORAGE_KEY, next ? '1' : '0')
      } catch {
        // Ignore storage errors in restricted contexts
      }
      return next
    })
  }

  // Live countdown timer when server returns HTTP 429 lockout (UC-02 §2.2.3)
  useEffect(() => {
    if (lockoutSeconds <= 0) return undefined
    const timer = window.setInterval(() => {
      setLockoutSeconds((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [lockoutSeconds])

  const isLocked = lockoutSeconds > 0

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (isLocked) return

    setErrorMessage('')
    setUnverifiedEmail(null)
    setResendStatus('')

    if (!identifier.trim() || !password) {
      setErrorMessage('Please enter both email/ID and password')
      return
    }

    setLoading(true)
    try {
      await loginWithEmail(identifier.trim(), password, keepSignedIn)
    } catch (err) {
      console.error('Login error:', err)
      // Always clear password field after a failed attempt (UC-02 §2.2.2)
      setPassword('')

      if (err.name === 'TypeError' || err.message?.includes('fetch') || err.message?.includes('NetworkError')) {
        setErrorMessage('Unable to connect to ShelfHelp. Check Docker and run "npm run db:start" and "npm run functions:serve".')
      } else if (err.reason === 'RATE_LIMITED' || err.status === 429) {
        const retrySecs = Number(err.details?.retry_after_seconds) || 600
        setLockoutSeconds(Math.max(1, Math.ceil(retrySecs)))
        setErrorMessage('')
      } else if (err.details?.unverified) {
        setUnverifiedEmail(err.details.email || identifier.trim())
        setErrorMessage(
          'Your email address is not yet verified. Please check your university inbox for the activation link.',
        )
      } else if (
        err.reason === 'UNAUTHENTICATED' ||
        err.status === 400 ||
        err.status === 401 ||
        err.message?.includes('Invalid login credentials') ||
        err.message?.includes('Invalid email or password') ||
        err.code === 'invalid_credentials'
      ) {
        setErrorMessage('Invalid email or password. Please try again.')
      } else {
        setErrorMessage(err.message || 'Sign in failed. Please try again.')
      }
    } finally {
      setLoading(false)
    }
  }

  const handleResendVerification = async () => {
    if (!unverifiedEmail) return
    setResendStatus('Sending verification email...')
    try {
      await resendOtp(unverifiedEmail, 'signup')
      setResendStatus('Verification email sent. Please check your inbox.')
    } catch (err) {
      setResendStatus(err.message || 'Could not resend verification email.')
    }
  }

  const fillDemoAccount = (account) => {
    setIdentifier(account.email)
    setPassword(DEMO_SHARED_PASSWORD)
    setSelectedDemoId(account.id)
    setErrorMessage('')
    setUnverifiedEmail(null)
    setResendStatus('')
  }

  const coreDemoAccounts = DEMO_ACCOUNTS.filter((a) => a.group === 'demo')
  const edgeDemoAccounts = DEMO_ACCOUNTS.filter((a) => a.group === 'edge')

  return (
    <AuthLayout
      title="Welcome Back"
      subtitle="Time to get productive"
    >
      <form onSubmit={handleSubmit} noValidate>
        <AuthInput
          label="Email"
          type="text"
          placeholder="e.g. reader@campus.edu or 80921"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          icon={UserIcon}
          autoComplete="username"
          required
        />

        <AuthInput
          label="Password"
          type="password"
          placeholder="••••••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          icon={LockIcon}
          autoComplete="current-password"
          required
        />

        {/* UC-02 §2.1 step 2 & §2.2.7: Keep me signed in (unchecked by default) + Forgot Password */}
        <div className="auth-options-row">
          <label className="auth-checkbox-label">
            <input
              type="checkbox"
              checked={keepSignedIn}
              onChange={(e) => setKeepSignedIn(e.target.checked)}
            />
            <span>Keep me signed in</span>
          </label>

          <button
            type="button"
            className="auth-link"
            onClick={() => onNavigate('forgot-password')}
          >
            Trouble signing in?
          </button>
        </div>
{/* 
        <p className="auth-keep-hint">
          Leave unchecked on shared or public devices.
        </p>
 */}
        <button
          type="submit"
          className="auth-btn-primary"
          disabled={loading || isLocked}
        >
          {isLocked
            ? `Locked (${formatCountdown(lockoutSeconds)})`
            : loading
              ? 'Signing in...'
              : 'Sign In'}
        </button>

        {isLocked && (
          <div className="auth-lockout-banner" role="alert" aria-live="polite">
            <strong>Too many failed sign-in attempts.</strong> Please try again in{' '}
            <strong>{formatCountdown(lockoutSeconds)}</strong> (10-minute temporary lockout). You may still use{' '}
            <button
              type="button"
              className="auth-link"
              style={{ textDecoration: 'underline' }}
              onClick={() => onNavigate('forgot-password')}
            >
              Forgot Password
            </button>
            .
          </div>
        )}

        {errorMessage && (
          <div className="auth-error-message" role="alert">
            {errorMessage}
            {unverifiedEmail && (
              <div style={{ marginTop: '8px' }}>
                <button
                  type="button"
                  className="auth-btn-secondary"
                  style={{ height: '36px', fontSize: '12.5px', marginTop: 0 }}
                  onClick={handleResendVerification}
                >
                  Resend Verification Email
                </button>
                {resendStatus && (
                  <p style={{ margin: '6px 0 0', fontSize: '12px', color: '#52473f' }}>{resendStatus}</p>
                )}
              </div>
            )}
          </div>
        )}

        <div className="auth-divider" />

        <p className="auth-footer-text">
          New patron?{' '}
          <button
            type="button"
            className="auth-link"
            onClick={() => onNavigate('register')}
          >
            Sign up
          </button>
        </p>

        {/* Subtle Demo Mode Toggle (OFF = clean normal user UI; ON = quick-fill account note) */}
        <div className="auth-demo-toggle-row">
          <label className="auth-demo-switch-label">
            <span className="auth-demo-switch-text">Demo mode</span>
            <button
              type="button"
              role="switch"
              aria-checked={demoMode}
              aria-label="Toggle demo mode quick-fill accounts"
              className={`auth-demo-switch ${demoMode ? 'is-on' : ''}`}
              onClick={toggleDemoMode}
            >
              <span className="auth-demo-switch-thumb" />
            </button>
          </label>
        </div>

        {demoMode && (
          <div className="auth-demo-note" aria-label="Demo quick-fill accounts">
            <div className="auth-demo-note-head">
              <strong>Demo Accounts</strong>
              <span>Click any row to autofill · Password: <code>{DEMO_SHARED_PASSWORD}</code></span>
            </div>

            <div className="auth-demo-group-label">Core Demo Workflows (W1–W5)</div>
            <div className="auth-demo-list">
              {coreDemoAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  className={`auth-demo-row ${selectedDemoId === acc.id ? 'is-selected' : ''}`}
                  onClick={() => fillDemoAccount(acc)}
                >
                  <div className="auth-demo-row-top">
                    <span className={`auth-demo-role auth-demo-role--${acc.role.toLowerCase()}`}>
                      {acc.role}
                    </span>
                    <strong className="auth-demo-name">{acc.label}</strong>
                    <span className={`auth-demo-badge auth-demo-badge--${acc.tone}`}>
                      {acc.tier === 'Staff' ? acc.status : `${acc.tier} · ${acc.status}`}
                    </span>
                  </div>
                  <div className="auth-demo-row-meta">
                    <span>{acc.summary}</span>
                    {acc.studentId && <code className="auth-demo-id">ID {acc.studentId}</code>}
                  </div>
                </button>
              ))}
            </div>

            <div className="auth-demo-group-label">Edge-Case Account States</div>
            <div className="auth-demo-list">
              {edgeDemoAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  className={`auth-demo-row ${selectedDemoId === acc.id ? 'is-selected' : ''}`}
                  onClick={() => fillDemoAccount(acc)}
                >
                  <div className="auth-demo-row-top">
                    <span className={`auth-demo-role auth-demo-role--${acc.role.toLowerCase()}`}>
                      {acc.role}
                    </span>
                    <strong className="auth-demo-name">{acc.label}</strong>
                    <span className={`auth-demo-badge auth-demo-badge--${acc.tone}`}>
                      {acc.tier} · {acc.status}
                    </span>
                  </div>
                  <div className="auth-demo-row-meta">
                    <span>{acc.summary}</span>
                    {acc.studentId && <code className="auth-demo-id">ID {acc.studentId}</code>}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </form>
    </AuthLayout>
  )
}
