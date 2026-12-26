import { useEffect, useRef, useState } from 'react'
import { isValidPassword } from '@shelfhelp/shared'
import { api } from '../../../lib/api'
import { broadcastSessionRevocation, extractJwtSessionId, supabase } from '../../../lib/supabase'
import { clearViewCache, getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate as formatNumericDate, formatDateTime } from '../../../lib/dateFormat'
import { BackArrowIcon, ReceiptIcon, ShelfBookLogo } from '../catalog/CatalogIcons'
import { SessionsSkeleton } from '../components/ReaderSkeletons'
import './profile.css'

const EMPTY_PASSWORDS = { current: '', next: '', confirm: '' }
const PHONE_PATTERN = /^[0-9+\s().-]{9,15}$/
const AVATAR_URL_TTL_MS = 10 * 60 * 1000

function Icon({ name, size = 18 }) {
  const paths = {
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    edit: <><path d="m5 15-1 5 5-1L20 8l-4-4Z" /><path d="m14.5 5.5 4 4" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    chevron: <path d="m9 18 6-6-6-6" />,
    arrow: <><path d="M19 12H5" /><path d="m11 18-6-6 6-6" /></>,
    phone: <path d="M7 3H4a1 1 0 0 0-1 1 17 17 0 0 0 17 17 1 1 0 0 0 1-1v-3l-5-1-2 3a14 14 0 0 1-9-9l3-2Z" />,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
    home: <><path d="m3 11 9-8 9 8" /><path d="M5 10v11h14V10M9 21v-7h6v7" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
    card: <><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20M6 15h4" /></>,
    shield: <path d="M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5Z" />,
    book: <><path d="M4 3h6a3 3 0 0 1 3 3v15a3 3 0 0 0-3-3H4Z" /><path d="M20 3h-4a3 3 0 0 0-3 3v15a3 3 0 0 1 3-3h4Z" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v6l4 2" /></>,
    refresh: <><path d="M20 7v5h-5" /><path d="M4 17v-5h5" /><path d="M6 8a7 7 0 0 1 11-2l3 6M18 16a7 7 0 0 1-11 2l-3-6" /></>,
    eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M14 3h7v18h-7" /></>,
    receipt: <><path d="M5 2h14v20l-3-2-4 2-4-2-3 2Z" /><path d="M8 7h8M8 11h8M8 15h5" /></>,
    cap: <><path d="m2 9 10-5 10 5-10 5Z" /><path d="M6 11v5c3 3 9 3 12 0v-5M21 10v6" /></>,
    bell: <><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M10 21h4" /></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 7.5-2M12 14v3" /></>,
    bookmark: <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z" />,
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  )
}

function CameraIcon({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M19,4h-.508L16.308,1.168A3.023,3.023,0,0,0,13.932,0H10.068A3.023,3.023,0,0,0,7.692,1.168L5.508,4H5A5.006,5.006,0,0,0,0,9V19a5.006,5.006,0,0,0,5,5H19a5.006,5.006,0,0,0,5-5V9A5.006,5.006,0,0,0,19,4ZM9.276,2.39A1.006,1.006,0,0,1,10.068,2h3.864a1.008,1.008,0,0,1,.792.39L15.966,4H8.034ZM22,19a3,3,0,0,1-3,3H5a3,3,0,0,1-3-3V9A3,3,0,0,1,5,6H19a3,3,0,0,1,3,3Z" />
      <path d="M12,8a6,6,0,1,0,6,6A6.006,6.006,0,0,0,12,8Zm0,10a4,4,0,1,1,4-4A4,4,0,0,1,12,18Z" />
    </svg>
  )
}

function formatDate(value, options = {}) {
  return options.timeStyle ? formatDateTime(value, 'N/A') : formatNumericDate(value, 'N/A')
}

function initials(name) {
  return (name || 'Reader').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
}

function relativeTime(value, now) {
  if (!value) return 'N/A'
  const seconds = Math.max(0, Math.floor((now - new Date(value).getTime()) / 1000))
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)} minutes ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hours ago`
  return `${Math.floor(seconds / 86400)} days ago`
}

function parseSessionAgent(session) {
  const ua = String(session?.user_agent || '')
  let device = session?.device || ''
  let browser = session?.browser || ''

  if (!device && ua) {
    if (/iPhone/i.test(ua)) device = 'iPhone'
    else if (/iPad/i.test(ua)) device = 'iPad'
    else if (/Android/i.test(ua)) device = 'Android device'
    else if (/Windows/i.test(ua)) device = 'Windows PC'
    else if (/Macintosh|Mac OS X/i.test(ua)) device = 'Mac'
    else if (/Linux/i.test(ua)) device = 'Linux computer'
  }

  if (!browser && ua) {
    if (/Edg\//i.test(ua)) browser = 'Microsoft Edge'
    else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera'
    else if (/Firefox\//i.test(ua)) browser = 'Firefox'
    else if (/Chrome\//i.test(ua)) browser = 'Chrome'
    else if (/Safari\//i.test(ua)) browser = 'Safari'
  }

  return {
    device: device || 'Unknown device',
    browser: browser || 'Unknown browser',
    location: session?.location || session?.approximate_ip || 'Unknown location',
  }
}

async function makeAvatar(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG, or WebP image.')
  }
  if (file.size > 5 * 1024 * 1024) throw new Error('Avatar must be smaller than 5 MB.')
  const source = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const side = Math.min(source.width, source.height)
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const context = canvas.getContext('2d')
  context.drawImage(
    source,
    (source.width - side) / 2,
    (source.height - side) / 2,
    side,
    side,
    0,
    0,
    512,
    512,
  )
  for (const quality of [0.88, 0.78, 0.68, 0.58, 0.48]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (blob?.size <= 300 * 1024) return new File([blob], 'avatar.jpg', { type: 'image/jpeg' })
  }
  throw new Error('The processed avatar is still larger than 300 KB.')
}

function MembershipTier({ membership, onOpenPlans, loading = false }) {
  const isMember = Boolean(membership)
  return (
    <section className="profile-card profile-membership-card">
      <div className="profile-section-heading">
        <h2>Membership Tier</h2>
      </div>
      {loading ? (
        <div className="profile-tier-panel profile-tier-skeleton" aria-busy="true">
          <div className="profile-tier-badge">
            <div className="profile-skeleton profile-skeleton-icon" />
            <div className="profile-tier-badge-copy" style={{ flex: 1 }}>
              <div className="profile-skeleton" style={{ width: '48%', height: '16px' }} />
              <div className="profile-skeleton" style={{ width: '66%', height: '12px', marginTop: '6px' }} />
            </div>
          </div>
          <div className="profile-benefits-grid profile-membership-facts">
            <div className="profile-skeleton" style={{ width: '82%', height: '14px' }} />
            <div className="profile-skeleton" style={{ width: '86%', height: '14px' }} />
            <div className="profile-skeleton" style={{ width: '78%', height: '14px' }} />
            <div className="profile-skeleton" style={{ width: '74%', height: '14px' }} />
            <div className="profile-skeleton" style={{ width: '58%', height: '14px', gridColumn: '1 / -1' }} />
          </div>
        </div>
      ) : (
        <div className={`profile-tier-panel ${isMember ? 'member' : ''}`}>
          <div className="profile-tier-badge">
            <div className="profile-tier-icon"><Icon name={isMember ? 'cap' : 'book'} size={23} /></div>
            <div className="profile-tier-badge-copy">
              <strong>{isMember ? 'Premium Membership' : 'Standard Reader'}</strong>
              <span>{isMember ? `Valid until ${formatDate(membership.end_date)}` : 'Standard benefits and service access'}</span>
            </div>
          </div>
          <div className="profile-benefits-grid profile-membership-facts">
            <span><Icon name="book" size={15} /> {isMember ? '7 concurrent loans' : '3 concurrent loans'}</span>
            <span><Icon name="calendar" size={15} /> {isMember ? '7–14 days loan period' : '7 days loan period'}</span>
            <span><Icon name="refresh" size={15} /> {isMember ? '2 renewals per loan' : '1 renewal per loan'}</span>
            <span><Icon name={isMember ? 'bookmark' : 'bell'} size={15} /> {isMember ? 'Book reservation' : 'Wishlist notifications'}</span>
            <span><Icon name="cap" size={15} /> {isMember ? 'Free premium books' : '5,000₫ / 7 days premium loans'}</span>
          </div>
        </div>
      )}
      <div className="profile-membership-actions">
        <button type="button" className="profile-primary-button profile-membership-information" onClick={onOpenPlans} disabled={loading}>
          Membership Information
        </button>
      </div>
    </section>
  )
}

function BorrowingQuota({ membership, quota, profile, compact = false, loading = false }) {
  const max = membership ? Number(membership.privileges_snapshot?.max_items || 7) : 3
  const used = Number(quota?.total || 0)
  const free = Math.max(0, max - used)
  const maxLoanDays = membership ? 14 : 7
  const hasDebt = Number(quota?.debt || profile?.debt_outstanding || 0) > 0
  const isRestricted = profile?.status === 'restricted'
  const blocked = hasDebt || isRestricted
  const fillPct = blocked ? 100 : Math.min(100, (used / max) * 100)
  return (
    <section className={`${compact ? 'profile-quota-card profile-quota-compact' : 'profile-card profile-quota-card'} ${!loading && blocked ? 'blocked' : ''}`}>
      <div className="profile-section-heading">
        <h2>Borrowing Quota</h2>
        {!loading && blocked && <span className="profile-quota-blocked">Borrowing Blocked</span>}
      </div>
      {loading ? (
        <>
          <div className="profile-quota-track">
            <span className="profile-skeleton" style={{ width: '100%', display: 'block', height: '100%' }} />
          </div>
          <p>
            <span className="profile-skeleton" style={{ width: '160px', height: '13px', display: 'inline-block' }} />
            <span className="profile-skeleton" style={{ width: '78px', height: '13px', display: 'inline-block' }} />
          </p>
        </>
      ) : (
        <>
          <div className="profile-quota-track">
            <span style={{ width: `${fillPct}%` }} />
          </div>
          <p>
            <span>
              {blocked
                ? (hasDebt
                  ? 'Outstanding debt must be resolved'
                  : 'Restricted — pending librarian verification')
                : `Maximum loan period: ${maxLoanDays} days`}
            </span>
            <strong>
              {blocked
                ? `${quota?.overdue || 0} overdue ${(quota?.overdue || 0) === 1 ? 'loan' : 'loans'}`
                : `${free} slots free`}
            </strong>
          </p>
        </>
      )}
    </section>
  )
}

function ProfileOverview({ user, profile, membership, avatarUrl, quota, loading, onEdit, onPassword, onSessions, onMembership }) {
  const showAvatarSkeleton = loading && Boolean(profile?.avatar_path) && !avatarUrl
  return (
    <div className="profile-page-content sh-stagger">
      {Number(profile?.debt_outstanding || 0) > 0 && (
        <section className="sh-debt-alert" role="alert">
          <span className="sh-debt-alert-icon"><Icon name="clock" size={20} /></span>
          <div className="sh-debt-alert-copy">
            <strong>Account under Debt Hold</strong>
            <p>All services are suspended until you have resolved your outstanding fines in My Loans &gt; Fines</p>
          </div>
        </section>
      )}
      <section className="profile-card profile-identity-card">
        <button type="button" className="profile-avatar-edit" onClick={onEdit} aria-label="Edit profile picture">
          {avatarUrl
            ? <img src={avatarUrl} alt="" />
            : showAvatarSkeleton
              ? <span className="profile-skeleton profile-skeleton-avatar" aria-hidden="true" />
              : <span>{initials(profile?.full_name)}</span>}
          <span className="profile-edit-camera"><CameraIcon size={12} /></span>
        </button>
        <div className="profile-identity-copy">
          <div className="profile-name-row">
            <h1>{profile?.full_name || 'ShelfHelp Reader'}</h1>
            <button type="button" className="profile-icon-button" onClick={onEdit} aria-label="Edit profile"><Icon name="edit" size={19} /></button>
          </div>
          <span className="profile-student-id">{profile?.student_id || 'Library member'}</span>
        </div>

        <BorrowingQuota membership={membership} quota={quota} profile={profile} compact loading={loading} />

        <div className="profile-details-list">
          <div><Icon name="phone" size={16} /><span>Phone</span><strong>{profile?.phone || 'Not provided'}</strong></div>
          <div><Icon name="mail" size={16} /><span>Email</span><strong>{profile?.email || user?.email}</strong></div>
          <div><Icon name="cap" size={16} /><span>Department</span><strong>{profile?.faculty || 'Not provided'}</strong></div>
          <div><Icon name="calendar" size={16} /><span>Admission year</span><strong>{profile?.student_id?.startsWith('24') ? 'Class of 2024' : 'N/A'}</strong></div>
        </div>
      </section>

      <MembershipTier membership={membership} onOpenPlans={onMembership} loading={loading} />

      <section className="profile-card profile-security-card">
        <h2>Account Security</h2>
        <button type="button" onClick={onPassword}>
          <span className="profile-security-icon"><Icon name="shield" size={18} /></span>
          <span><strong>Change Password</strong><small>Protect your ShelfHelp account</small></span>
          <Icon name="chevron" size={18} />
        </button>
        <button type="button" onClick={onSessions}>
          <span className="profile-security-icon"><Icon name="card" size={18} /></span>
          <span><strong>Active Sessions</strong><small>Review devices signed in to your account</small></span>
          <Icon name="chevron" size={18} />
        </button>
      </section>

    </div>
  )
}

function EditProfile({ profile, avatarUrl, onBack, onSaved }) {
  const [form, setForm] = useState({
    full_name: profile?.full_name || '',
    phone: profile?.phone || '',
    faculty: profile?.faculty || '',
  })
  const [avatar, setAvatar] = useState(null)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef(null)

  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview])

  const chooseAvatar = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    setError('')
    try {
      const processed = await makeAvatar(file)
      setAvatar(processed)
      setPreview(URL.createObjectURL(processed))
    } catch (err) {
      setError(err.message)
    }
  }

  const save = async (event) => {
    event.preventDefault()
    setError('')
    if (!form.full_name.trim()) return setError('Full name is required.')
    if (form.phone && !PHONE_PATTERN.test(form.phone.trim())) return setError('Please enter a valid phone number.')
    setBusy(true)
    try {
      const updates = { full_name: form.full_name.trim(), phone: form.phone.trim() || null, faculty: form.faculty.trim() || null }
      if (avatar) {
        const avatarPath = `${profile.id}/avatar.jpg`
        const { error: uploadError } = await supabase.storage.from('avatars').upload(avatarPath, avatar, {
          contentType: 'image/jpeg',
          upsert: true,
        })
        if (uploadError) throw uploadError
        updates.avatar_path = avatarPath
      }
      const { error: updateError } = await supabase.from('profiles').update(updates).eq('id', profile.id)
      if (updateError) throw updateError
      await onSaved(Boolean(avatar))
    } catch (err) {
      setError(err.message || 'Profile could not be saved. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="profile-edit-screen">
      <header className="sh-topbar">
        <div className="sh-topbar-inner">
          <div className="sh-topbar-left">
            <button type="button" className="sh-icon-btn sh-icon-btn-ghost" onClick={onBack} aria-label="Back to profile">
              <BackArrowIcon size={22} />
            </button>
          </div>
          <div className="sh-topbar-center">Edit Profile</div>
          <div className="sh-topbar-right" />
        </div>
      </header>

      <div className="profile-page-content">
        <section className="profile-card profile-form-card">
          <form onSubmit={save}>
            <div className="profile-avatar-picker">
              {preview || avatarUrl
                ? <img src={preview || avatarUrl} alt="Profile avatar" />
                : <span>{initials(form.full_name)}</span>}
              <button type="button" onClick={() => fileRef.current?.click()}><CameraIcon size={15} /> Upload photo</button>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={chooseAvatar} />
              <small>We support JPEG, PNG, or WebP (max 5MB)</small>
            </div>
            <label>Full name<input value={form.full_name} onChange={(event) => setForm({ ...form, full_name: event.target.value })} /></label>
            <label>Email<input value={profile?.email || ''} readOnly /></label>
            <label>Student ID<input value={profile?.student_id || ''} readOnly /></label>
            <label>Phone number<input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} inputMode="tel" /></label>
            <label>Faculty / Department<input value={form.faculty} onChange={(event) => setForm({ ...form, faculty: event.target.value })} /></label>
            {error && <div className="profile-message error" role="alert">{error}</div>}
            <button className="profile-primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
          </form>
        </section>
      </div>
    </div>
  )
}

function ChangePassword({ user, onBack, onSuccess }) {
  const [form, setForm] = useState(EMPTY_PASSWORDS)
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const rules = [
    form.next.length >= 8,
    /[A-Za-z]/.test(form.next),
    /[0-9]/.test(form.next),
  ]

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (!isValidPassword(form.next)) return setError('Password must be at least 8 characters and include at least 1 letter and 1 number.')
    if (form.next !== form.confirm) return setError('New passwords do not match.')
    setBusy(true)
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({ email: user.email, password: form.current })
      if (authError) throw new Error('Incorrect current password.')
      const { error: updateError } = await supabase.auth.updateUser({ password: form.next })
      if (updateError) throw updateError
      await api.invoke('revoke-other-sessions')
      const { data: sessionData } = await supabase.auth.getSession()
      const currentSid = extractJwtSessionId(sessionData?.session?.access_token)
      if (currentSid) {
        broadcastSessionRevocation({ type: 'revoke-others', exceptSessionId: currentSid })
      }
      onSuccess()
    } catch (err) {
      setError(err.message || 'Password could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="profile-page-content profile-narrow-content">
      <section className="profile-card profile-password-card">
        <button type="button" onClick={onBack} className="profile-back-button" aria-label="Back to profile"><BackArrowIcon size={22} /></button>
        <div className="profile-lock-illustration"><Icon name="shield" size={28} /></div>
        <h1>Set a new password</h1>
        <p>Your new password keeps your ShelfHelp account secure.</p>
        <form onSubmit={submit}>
          <label>Current password<div className="profile-password-input"><input type={show ? 'text' : 'password'} value={form.current} autoComplete="current-password" onChange={(e) => setForm({ ...form, current: e.target.value })} /><button type="button" onClick={() => setShow(!show)} aria-label="Show password"><Icon name="eye" /></button></div></label>
          <label>New password<div className="profile-password-input"><input type={show ? 'text' : 'password'} value={form.next} autoComplete="new-password" onChange={(e) => setForm({ ...form, next: e.target.value })} /><button type="button" onClick={() => setShow(!show)} aria-label="Show password"><Icon name="eye" /></button></div></label>
          <div className="profile-password-rules">
            <span className={rules[0] ? 'met' : ''}><Icon name="check" size={13} /> 8+ characters</span>
            <span className={rules[1] ? 'met' : ''}><Icon name="check" size={13} /> At least 1 letter</span>
            <span className={rules[2] ? 'met' : ''}><Icon name="check" size={13} /> At least 1 number</span>
          </div>
          <label>Confirm password<div className="profile-password-input"><input type={show ? 'text' : 'password'} value={form.confirm} autoComplete="new-password" onChange={(e) => setForm({ ...form, confirm: e.target.value })} /></div></label>
          {error && <div className="profile-message error" role="alert">{error}</div>}
          <button className="profile-primary-button" disabled={busy}>{busy ? 'Updating password…' : 'Update Password'}</button>
        </form>
      </section>
    </div>
  )
}

function MembershipPreview({ current, history, onBack, onCheckout }) {
  const [plans, setPlans] = useState([])
  const [error, setError] = useState('')
  const [now] = useState(() => Date.now())
  const [tab, setTab] = useState('perks')
  useEffect(() => {
    supabase.from('membership_plans').select('*').eq('active', true).order('price', { ascending: true })
      .then(({ data, error: queryError }) => {
        if (queryError) setError(queryError.message)
        else setPlans(data || [])
      })
  }, [])
  const premium = plans.find((plan) => plan.tier === 'yearly_premium')
  const blockedUntil = current ? new Date(new Date(current.end_date).getTime() - 30 * 86400000) : null
  const canRenew = !current || blockedUntil.getTime() <= now

  return (
    <div className="profile-membership-screen">
      <header className="sh-topbar">
        <div className="sh-topbar-inner">
          <div className="sh-topbar-left">
            <button type="button" className="sh-icon-btn sh-icon-btn-ghost" onClick={onBack} aria-label="Back to profile">
              <BackArrowIcon size={22} />
            </button>
          </div>
          <div className="sh-topbar-center">
            <ShelfBookLogo size={24} />
            <span>ShelfHelp</span>
          </div>
          <div className="sh-topbar-right" />
        </div>
      </header>
      <div className="profile-page-content">
      <div className="profile-membership-tabs" data-active={tab} role="tablist" aria-label="Membership details">
        <span className="profile-membership-thumb" aria-hidden="true" />
        <button type="button" role="tab" aria-selected={tab === 'perks'} className={tab === 'perks' ? 'active' : ''} onClick={() => setTab('perks')}>Membership Perks</button>
        <button type="button" role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>History</button>
      </div>
      <h1 className="profile-benefits-page-title">{tab === 'history' ? 'Membership History' : 'Benefits Preview'}</h1>
      {tab === 'perks' ? (
        <section className="profile-card profile-member-preview">
          <div className="profile-perk-membership-card">
            <div className="profile-plan-badge"><Icon name="cap" size={23} /></div>
            <div className="profile-perk-membership-copy">
              <h2>Premium Membership</h2>
              <p>Full academic lending privileges, reserve unavailable books and more!</p>
            </div>
            <div className="profile-plan-shine" aria-hidden="true" />
          </div>
          <div className="profile-perks-grid">
            <div><Icon name="book" size={17} /><strong>7 active loans</strong></div>
            <div><Icon name="clock" size={17} /><strong>14 days loan period</strong></div>
            <div><Icon name="refresh" size={17} /><strong>2 renewals per loan</strong></div>
            <div><Icon name="cap" size={17} /><strong>Free premium loans</strong></div>
            <div className="profile-perk-wide"><Icon name="lock" size={17} /><strong>Exclusive Perk: Book Reservation Queue</strong></div>
          </div>
          <div className="profile-plan-price">
            <strong>{(premium?.price || 150000).toLocaleString('vi-VN')}₫</strong>
            <span>Valid for 1 year from purchase</span>
          </div>
          {error && <div className="profile-message error">{error}</div>}
          <button type="button" className="profile-primary-button" onClick={() => onCheckout(premium)} disabled={!premium || !canRenew}>
            {!canRenew ? 'You have already subscribed' : current ? 'Renew Membership' : 'Upgrade Now'}
          </button>
          {current && (
            <div className="profile-membership-expiry-summary">
              <span>{Math.max(0, Math.ceil((new Date(current.end_date).getTime() - now) / 86400000))} days remaining until expiration</span>
              <div><span style={{ width: `${Math.min(100, Math.max(0, (1 - Math.max(0, Math.ceil((new Date(current.end_date).getTime() - now) / 86400000)) / 365) * 100))}%` }} /></div>
            </div>
          )}
        </section>
      ) : (
        <MembershipHistory history={history} />
      )}
      </div>
    </div>
  )
}

function MembershipCheckout({ plan, profile, user, onBack, onPaid }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [payment, setPayment] = useState(null)
  const [paymentMethod, setPaymentMethod] = useState('mobile_banking')

  const handleConfirm = async () => {
    setBusy(true)
    setError('')
    try {
      let currentPayment = payment
      if (!currentPayment?.payment_id) {
        currentPayment = await api.invoke('purchase-membership', {
          plan_id: plan.id,
          idempotency_key: `membership:${profile.id}:${new Date().toISOString().slice(0, 10)}`,
        })
        setPayment(currentPayment)
      }
      const result = await api.invoke('complete-simulated-payment', {
        payment_id: currentPayment.payment_id,
        outcome: 'succeed',
      })
      onPaid({ ...result, payment_method: paymentMethod })
    } catch (err) {
      setError(err.message || 'Payment could not be completed. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="profile-membership-checkout-screen">
      <header className="sh-topbar">
        <div className="sh-topbar-inner">
          <div className="sh-topbar-left">
            <button type="button" className="sh-icon-btn sh-icon-btn-ghost" onClick={onBack} aria-label="Back">
              <BackArrowIcon size={22} />
            </button>
          </div>
          <div className="sh-topbar-center">Checkout</div>
          <div className="sh-topbar-right" />
        </div>
      </header>

      <div className="sh-container sh-container-narrow">
        {/* Premium Member Hero Card matching Membership checkout reference.png */}
        <section className="profile-checkout-hero">
          <div className="profile-checkout-hero-head">
            <div className="profile-checkout-hero-icon">
              <ShelfBookLogo size={26} color="#6e472a" />
            </div>
            <div>
              <h2>Premium Member</h2>
              <span>Valid for 365 days after purchase</span>
            </div>
          </div>
          <div className="profile-checkout-hero-perks">
            <span><Icon name="book" size={15} /> 7 concurrent loans</span>
            <span><Icon name="clock" size={15} /> 2 weeks loan period</span>
            <span><Icon name="refresh" size={15} /> 2 renewals per loan</span>
            <span><Icon name="bookmark" size={15} /> Book reservation</span>
            <span className="profile-checkout-hero-wide"><Icon name="cap" size={15} /> Free premium loans</span>
          </div>
        </section>

        {error && <div className="profile-message error" role="alert">{error}</div>}

        {/* Payment Method (reusing Borrowing Checkout styles) */}
        <h3 style={{ margin: '20px 0 12px', fontSize: '16px', fontWeight: 700, color: '#241e19' }}>
          Payment Method
        </h3>
        <div role="radiogroup" aria-label="Payment method">
          {[
            {
              id: 'mobile_banking',
              title: 'Mobile Banking',
              sub: 'Instant scan with any Vietnamese banking app',
            },
            {
              id: 'card',
              title: 'Credit / Debit Card',
              sub: 'Card ending with ** 4242',
            },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={paymentMethod === opt.id}
              className={`sh-payment-option ${paymentMethod === opt.id ? 'selected' : ''}`}
              onClick={() => setPaymentMethod(opt.id)}
            >
              <span className="sh-radio-dot" />
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#241e19' }}>{opt.title}</div>
                <div style={{ fontSize: '12.5px', color: '#7c736a', marginTop: '2px' }}>{opt.sub}</div>
              </div>
            </button>
          ))}
        </div>

        {/* Patron Details (reusing Borrowing Checkout styles) */}
        <h3 style={{ margin: '20px 0 12px', fontSize: '16px', fontWeight: 700, color: '#241e19' }}>
          Patron Details
        </h3>
        <div className="sh-card">
          <div className="sh-pub-grid">
            <div>
              <small style={{ display: 'block', fontSize: '11.5px', color: '#8c8277' }}>Patron Name</small>
              <strong style={{ fontSize: '13.5px' }}>{profile?.full_name || 'Student Reader'}</strong>
            </div>
            <div>
              <small style={{ display: 'block', fontSize: '11.5px', color: '#8c8277' }}>Student ID</small>
              <strong style={{ fontSize: '13.5px' }}>{profile?.student_id || '—'}</strong>
            </div>
            <div>
              <small style={{ display: 'block', fontSize: '11.5px', color: '#8c8277' }}>Phone Number</small>
              <strong style={{ fontSize: '13.5px' }}>{profile?.phone || 'Not provided'}</strong>
            </div>
            <div>
              <small style={{ display: 'block', fontSize: '11.5px', color: '#8c8277' }}>Email</small>
              <strong style={{ fontSize: '13px', wordBreak: 'break-all' }}>{profile?.email || user?.email}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky Bottom Subtotal + Confirm Bar (reusing Borrowing Checkout styles) */}
      <div className="sh-sticky-bar">
        <div className="sh-sticky-bar-inner">
          <div>
            <div style={{ fontSize: '12px', color: '#7c736a' }}>Subtotal</div>
            <div style={{ fontSize: '28px', fontWeight: 700, lineHeight: 1.1, color: '#6e472a' }}>
              {Number(plan.price).toLocaleString('vi-VN')}₫
            </div>
          </div>

          <button
            type="button"
            className="sh-btn-primary"
            style={{ minWidth: '148px' }}
            disabled={busy}
            onClick={handleConfirm}
          >
            {busy ? 'Confirming…' : 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  )
}

function MembershipSuccess({ result, onDone }) {
  return (
    <div className="profile-success-screen">
      <div className="profile-success-check"><Icon name="check" size={31} /></div>
      <h1>Transaction Complete</h1>
      <p>Your Premium membership is now active. Everything is ready for the new term.</p>
      <section className="profile-card profile-receipt-card">
        <h2><ReceiptIcon size={18} /> Receipt</h2>
        <div><span>Reference</span><strong>{result.reference_code || result.membership_id || result.number || 'SH-MEMBER'}</strong></div>
        <div><span>Amount</span><strong>{Number(result.amount || 150000).toLocaleString('vi-VN')}₫</strong></div>
        <div><span>Method</span><strong>{result.payment_method === 'card' ? 'Credit / debit card' : 'Mobile banking'}</strong></div>
        <div><span>Receipt</span><strong>{result.receipt_number || result.number || 'Issued'}</strong></div>
      </section>
      <button type="button" className="profile-primary-button" onClick={onDone}>Return to Profile</button>
    </div>
  )
}

function MembershipHistory({ history }) {
  return (
    <section className="profile-card profile-history-card">
      {!history.length && <p className="profile-empty-copy">No membership purchases yet.</p>}
      {history.map((item, index) => (
        <div className="profile-history-entry" key={item.id}>
          <span>
            <strong>{index === history.length - 1 ? 'First membership subscription' : 'Membership renewal'}</strong>
            <small>{formatDate(item.created_at)}</small>
          </span>
          <b>{Number(item.amount).toLocaleString('vi-VN')}₫</b>
        </div>
      ))}
    </section>
  )
}

function Sessions({ userId, onBack, onSignOutCurrent }) {
  const [renderedAt] = useState(() => Date.now())
  const cacheKey = userId ? `reader:sessions:${userId}` : 'reader:sessions:self'
  const cachedSessions = getCachedView(cacheKey)
  const [sessions, setSessions] = useState(() => cachedSessions || [])
  const [loading, setLoading] = useState(() => cachedSessions === undefined)
  const [error, setError] = useState('')
  const [revokeError, setRevokeError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(null)

  const load = async ({ silent = false } = {}) => {
    if (!silent && getCachedView(cacheKey) === undefined) setLoading(true)
    setError('')
    try {
      const data = await api.invoke('list-sessions')
      const rows = data.sessions || []
      setCachedView(cacheKey, rows)
      setSessions(rows)
    } catch {
      setError('Active sessions are temporarily unavailable. You can still sign out of this device.')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load({ silent: getCachedView(cacheKey) !== undefined }) }, [])

  const revoke = async () => {
    const all = pending === 'all'
    const targetSessionId = all ? null : pending?.id
    setBusyConfirm(true)
    setRevokeError('')
    setNotice('')
    try {
      await api.invoke(all ? 'revoke-other-sessions' : 'revoke-session', all ? {} : { session_id: targetSessionId })
      if (all) {
        const currentRow = sessions.find((s) => s.is_current)
        const { data: sessionData } = await supabase.auth.getSession()
        const currentSid = currentRow?.id || extractJwtSessionId(sessionData?.session?.access_token)
        if (currentSid) {
          broadcastSessionRevocation({ type: 'revoke-others', exceptSessionId: currentSid })
        }
      } else if (targetSessionId) {
        broadcastSessionRevocation({ type: 'revoke-one', sessionId: targetSessionId })
      }
      setNotice(all ? 'All other devices have been signed out.' : 'That device has been signed out.')
      setPending(null)
      await load({ silent: true })
    } catch (err) {
      setPending(null)
      setRevokeError(err.message || 'We could not sign out that device. Please try again.')
    } finally {
      setBusyConfirm(false)
    }
  }
  const [busyConfirm, setBusyConfirm] = useState(false)

  return (
    <div className="profile-page-content">
      <div className="profile-page-heading">
        <button type="button" onClick={onBack} className="profile-back-button" aria-label="Back to profile"><BackArrowIcon size={22} /></button>
        <div><span>Account security</span><h1>Active Sessions</h1></div>
      </div>
      {notice && <div className="profile-message success" role="status">{notice}</div>}
      {revokeError && <div className="profile-message error" role="alert">{revokeError}</div>}
      {error && (
        <section className="profile-card profile-session-error" role="alert">
          <p>{error}</p>
          <div><button type="button" className="profile-secondary-button" onClick={load}>Retry</button><button type="button" className="profile-danger-button" onClick={onSignOutCurrent}>Sign Out This Device</button></div>
        </section>
      )}
      {!error && (
        <section className="profile-card profile-sessions-card">
          <div className="profile-session-intro">
            <Icon name="shield" size={22} />
            <p>Review every device signed in to your account. If you do not recognize one, sign it out and change your password.</p>
          </div>
          {loading && <SessionsSkeleton count={2} />}
          {!loading && sessions.map((session) => {
            const parsed = parseSessionAgent(session)
            return (
              <article className="profile-session-row" key={session.id}>
                <div className="profile-device-icon">{session.is_current ? <Icon name="check" /> : <Icon name="card" />}</div>
                <div>
                  <div><strong>{parsed.device}</strong>{session.is_current && <span className="profile-device-badge">This device</span>}</div>
                  <span>{parsed.browser} · {parsed.location}</span>
                  <small>Signed in {formatDate(session.created_at, { dateStyle: 'medium', timeStyle: 'short' })}</small>
                  <small>Last active {session.last_active_relative || relativeTime(session.last_active_at, renderedAt)}</small>
                </div>
                {!session.is_current && <button type="button" onClick={() => setPending({ ...session, device: parsed.device })}>Sign Out</button>}
              </article>
            )
          })}
          {!loading && sessions.filter((session) => !session.is_current).length > 0 && (
            <button type="button" className="profile-danger-outline-button" onClick={() => setPending('all')}>Sign Out All Other Sessions</button>
          )}
        </section>
      )}
      {pending && (
        <div className="profile-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="session-confirm-title" onKeyDown={(e) => e.key === 'Escape' && setPending(null)}>
          <div className="profile-modal-card">
            <div className="profile-modal-icon"><Icon name="logout" size={24} /></div>
            <h2 id="session-confirm-title">{pending === 'all' ? 'Sign out other sessions?' : 'Sign out selected device?'}</h2>
            <p>
              {pending === 'all'
                ? `This will sign out ${sessions.filter((s) => !s.is_current).length} other signed-in session(s). This device stays active.`
                : `${pending.device || 'That device'} will need to sign in again. Your current session on this device stays active.`}
            </p>
            <div>
              <button type="button" className="profile-secondary-button" onClick={() => setPending(null)} disabled={busyConfirm}>Cancel</button>
              <button type="button" className="profile-danger-button" onClick={revoke} disabled={busyConfirm}>{busyConfirm ? 'Signing out…' : 'Sign Out'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function ProfilePage({ user, profile, initialScreen = 'overview', onRefreshProfile, onLogout }) {
  const cached = profile?.id ? getCachedView(`reader:account:${profile.id}`) : null
  const [screen, setScreen] = useState(initialScreen)
  const [membership, setMembership] = useState(() => cached?.membership ?? null)
  const [history, setHistory] = useState(() => cached?.history ?? [])
  const [quota, setQuota] = useState(() => cached?.quota ?? {
    total: 0,
    borrowed: 0,
    pending: 0,
    overdue: 0,
    debt: profile?.debt_outstanding || 0,
  })
  const [avatarUrl, setAvatarUrl] = useState(() => (
    cached && cached.avatarPath === profile?.avatar_path && cached.avatarExpiresAt > Date.now()
      ? cached.avatarUrl
      : ''
  ))
  const [accountReady, setAccountReady] = useState(() => Boolean(cached))
  const [notice, setNotice] = useState('')
  const [checkoutPlan, setCheckoutPlan] = useState(null)
  const [paymentResult, setPaymentResult] = useState(null)

  const loadAccount = async ({ forceAvatar = false, profileOverride = null, isCancelled = () => false } = {}) => {
    const activeProfile = profileOverride || profile
    if (!activeProfile?.id) return
    const now = new Date().toISOString()
    const existing = getCachedView(`reader:account:${activeProfile.id}`)
    const canReuseAvatar = (
      !forceAvatar
      && Boolean(activeProfile.avatar_path)
      && existing?.avatarPath === activeProfile.avatar_path
      && existing?.avatarUpdatedAt === activeProfile.updated_at
      && existing?.avatarExpiresAt > Date.now()
      && Boolean(existing?.avatarUrl)
    )

    const avatarPromise = !activeProfile.avatar_path
      ? Promise.resolve('')
      : canReuseAvatar
        ? Promise.resolve(existing.avatarUrl)
        : supabase.storage.from('avatars').createSignedUrl(activeProfile.avatar_path, 900).then(({ data }) => data?.signedUrl || '')

    const [membershipQuery, receiptQuery, loanQuery, resolvedAvatarUrl] = await Promise.all([
      supabase.from('memberships')
        .select('*, membership_plans ( name, tier )')
        .eq('uid', activeProfile.id)
        .is('terminated_at', null)
        .lte('start_date', now)
        .gt('end_date', now)
        .order('end_date', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from('receipts')
        .select('id, number, amount, method, type, notes, created_at')
        .eq('type', 'membership')
        .order('created_at', { ascending: false }),
      supabase.from('loan_items')
        .select('status')
        .in('status', ['awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue']),
      avatarPromise,
    ])

    const nextMembership = !membershipQuery.error ? membershipQuery.data : (existing?.membership ?? null)
    const nextHistory = !receiptQuery.error ? (receiptQuery.data || []) : (existing?.history ?? [])
    let nextQuota = existing?.quota ?? {
      total: 0,
      borrowed: 0,
      pending: 0,
      overdue: 0,
      debt: activeProfile?.debt_outstanding || 0,
    }
    if (!loanQuery.error) {
      const statuses = loanQuery.data?.map((item) => item.status) || []
      const pending = statuses.filter((status) => ['awaiting_payment', 'payment_failed', 'ready_for_pickup'].includes(status)).length
      nextQuota = {
        total: statuses.length,
        borrowed: statuses.length - pending,
        pending,
        overdue: statuses.filter((status) => status === 'overdue').length,
        debt: activeProfile?.debt_outstanding || 0,
      }
    }

    setCachedView(`reader:account:${activeProfile.id}`, {
      membership: nextMembership,
      history: nextHistory,
      quota: nextQuota,
      avatarUrl: resolvedAvatarUrl,
      avatarPath: activeProfile.avatar_path || '',
      avatarUpdatedAt: activeProfile.updated_at || '',
      avatarExpiresAt: canReuseAvatar ? existing.avatarExpiresAt : Date.now() + AVATAR_URL_TTL_MS,
    })

    if (isCancelled()) return

    setMembership(nextMembership)
    setHistory(nextHistory)
    setQuota(nextQuota)
    setAvatarUrl(resolvedAvatarUrl)
    setAccountReady(true)
  }

  useEffect(() => {
    let cancelled = false
    if (!profile?.id) return undefined
    if (!getCachedView(`reader:account:${profile.id}`)) setAccountReady(false)
    loadAccount({ isCancelled: () => cancelled })
    return () => { cancelled = true }
  }, [profile?.id, profile?.avatar_path, profile?.updated_at, profile?.debt_outstanding])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [screen])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  if (screen === 'edit') {
    return (
      <EditProfile
        profile={profile}
        avatarUrl={avatarUrl}
        onBack={() => setScreen('overview')}
        onSaved={async (avatarChanged) => {
          const refreshed = await onRefreshProfile()
          await loadAccount({ forceAvatar: Boolean(avatarChanged), profileOverride: refreshed })
          setScreen('overview')
        }}
      />
    )
  }
  if (screen === 'password') {
    return <ChangePassword user={user} onBack={() => setScreen('overview')} onSuccess={() => { setScreen('overview'); setNotice('Password updated. Other devices have been signed out.'); }} />
  }
  if (screen === 'sessions') {
    return (
      <Sessions
        userId={profile?.id || user?.id}
        onBack={() => setScreen('overview')}
        onSignOutCurrent={() => {
          clearViewCache()
          onLogout()
        }}
      />
    )
  }
  if (screen === 'membership') {
    return (
      <MembershipPreview
        current={membership}
        history={history}
        onBack={() => setScreen('overview')}
        onCheckout={(plan) => { setCheckoutPlan(plan); setScreen('checkout') }}
      />
    )
  }
  if (screen === 'checkout' && checkoutPlan) {
    return <MembershipCheckout plan={checkoutPlan} profile={profile} user={user} onBack={() => setScreen('membership')} onPaid={(result) => { setPaymentResult(result); setScreen('success') }} />
  }
  if (screen === 'success') {
    return <MembershipSuccess result={paymentResult || {}} onDone={async () => {
      await loadAccount()
      window.dispatchEvent(new CustomEvent('shelfhelp:membership-changed'))
      setScreen('overview')
      setNotice('')
    }} />
  }

  return (
    <>
      {notice && <div className="profile-toast" role="status"><Icon name="check" size={17} /> {notice}</div>}
      <ProfileOverview
        user={user}
        profile={profile}
        membership={membership}
        avatarUrl={avatarUrl}
        quota={quota}
        loading={!accountReady}
        onEdit={() => setScreen('edit')}
        onPassword={() => setScreen('password')}
        onSessions={() => setScreen('sessions')}
        onMembership={() => setScreen('membership')}
      />
    </>
  )
}
