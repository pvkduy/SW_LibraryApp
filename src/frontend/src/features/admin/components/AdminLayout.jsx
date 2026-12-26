import React, { useEffect, useRef, useState } from 'react'
import './admin.css'
import { supabase } from '../../../lib/supabase'
import { formatDateTime } from '../../../lib/dateFormat'
import { getAdminNotificationLink, resolveAdminNotificationLink } from '../../../lib/notificationLinks'
import { ShelfBookLogo } from '../../reader/catalog/CatalogIcons'
import {
  IconDashboard,
  IconReports,
  IconCirculation,
  IconBooks,
  IconAcquisitions,
  IconQueues,
  IconPeople,
  IconMoney,
  IconBell
} from './AdminIcons'

function SidebarToggleIcon({ size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M19,2H5C2.243,2,0,4.243,0,7v10c0,2.757,2.243,5,5,5h14c2.757,0,5-2.243,5-5V7c0-2.757-2.243-5-5-5ZM2,17V7c0-1.654,1.346-3,3-3h4V20H5c-1.654,0-3-1.346-3-3Zm20,0c0,1.654-1.346,3-3,3H11V4h8c1.654,0,3,1.346,3,3v10ZM7,11c0,.553-.447,1-1,1h-1c-.553,0-1-.447-1-1s.447-1,1-1h1c.553,0,1,.447,1,1Zm0,4c0,.553-.447,1-1,1h-1c-.553,0-1-.447-1-1s.447-1,1-1h1c.553,0,1,.447,1,1ZM4,7c0-.553,.447-1,1-1h1c.553,0,1,.447,1,1s-.447,1-1,1h-1c-.553,0-1-.447-1-1Z" />
    </svg>
  )
}

function DesktopMonitorIcon({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="3" width="20" height="14" rx="2.5" />
      <path d="M8 21h8" />
      <path d="M12 17v4" />
    </svg>
  )
}

const MOBILE_GATE_MEDIA = '(max-width: 767px)'
const MOBILE_GATE_STORAGE_KEY = 'shelfhelp.admin.mobileGateDismissed'

export function AdminLayout({ activePage = 'circulation', onNavigate, user, profile, onLogout, children }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem('shelfhelp.admin.sidebarCollapsed') === '1'
    } catch {
      return false
    }
  })
  const [isMobileViewport, setIsMobileViewport] = useState(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(MOBILE_GATE_MEDIA).matches
      : false
  ))
  const [mobileGateDismissed, setMobileGateDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem(MOBILE_GATE_STORAGE_KEY) === '1'
    } catch {
      return false
    }
  })
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifFilter, setNotifFilter] = useState('all') // 'all' | 'unread'
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [readyToRestoreCount, setReadyToRestoreCount] = useState(0)
  const [systemOnline, setSystemOnline] = useState(true)
  const [avatarEntry, setAvatarEntry] = useState({ path: '', url: '' })
  const notifRef = useRef(null)

  const avatarKey = profile?.avatar_path ? `${profile.avatar_path}|${profile.updated_at || ''}` : ''
  const avatarUrl = avatarKey && avatarEntry.path === avatarKey ? avatarEntry.url : ''

  useEffect(() => {
    if (!profile?.avatar_path) return undefined
    let active = true
    const key = `${profile.avatar_path}|${profile.updated_at || ''}`
    supabase.storage
      .from('avatars')
      .createSignedUrl(profile.avatar_path, 900)
      .then(({ data }) => {
        if (active) {
          setAvatarEntry({
            path: key,
            url: data?.signedUrl ? `${data.signedUrl}&t=${encodeURIComponent(profile.updated_at || '')}` : '',
          })
        }
      })
      .catch(() => {
        if (active) setAvatarEntry({ path: key, url: '' })
      })
    return () => { active = false }
  }, [profile?.avatar_path, profile?.updated_at])

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: IconDashboard },
    { id: 'circulation', label: 'Circulation', icon: IconCirculation },
    { id: 'books', label: 'Books', icon: IconBooks },
    { id: 'acquisitions', label: 'Acquisitions', icon: IconAcquisitions },
    { id: 'queues', label: 'Queues', icon: IconQueues },
    { id: 'people', label: 'People', icon: IconPeople },
    { id: 'money', label: 'Money', icon: IconMoney },
    { id: 'reports', label: 'Reports', icon: IconReports },
  ]

  useEffect(() => {
    let active = true
    const uid = user?.id || profile?.id
    if (!uid) return undefined

    async function loadReadyToRestoreCount() {
      const { data: candidates, error: candErr } = await supabase
        .from('profiles')
        .select('id')
        .eq('role', 'student')
        .eq('status', 'restricted')
        .eq('debt_outstanding', 0)
      if (candErr || !active) return
      const candidateIds = (candidates || []).map((row) => row.id)
      if (candidateIds.length === 0) {
        setReadyToRestoreCount(0)
        return
      }
      const { data: unresolvedLost, error: lostErr } = await supabase
        .from('loan_items')
        .select('uid')
        .in('uid', candidateIds)
        .eq('status', 'lost')
        .is('lost_resolved_at', null)
      if (lostErr || !active) return
      const blockedUids = new Set((unresolvedLost || []).map((row) => row.uid))
      setReadyToRestoreCount(candidateIds.filter((id) => !blockedUids.has(id)).length)
    }

    async function loadNotificationsAndHealth() {
      const [{ data, error }, { count: unreadTotal }, { error: healthErr }] = await Promise.all([
        supabase
          .from('notifications')
          .select('id, type, title, body, ref_type, ref_id, read_at, created_at')
          .eq('uid', uid)
          .order('created_at', { ascending: false })
          .limit(20),
        supabase
          .from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('uid', uid)
          .is('read_at', null),
        supabase.from('books').select('id', { count: 'exact', head: true }),
      ])

      if (!active) return
      setSystemOnline(!healthErr)
      if (!error && Array.isArray(data)) {
        setNotifications(data)
      }
      if (typeof unreadTotal === 'number') {
        setUnreadCount(unreadTotal)
      }
    }

    loadNotificationsAndHealth()
    loadReadyToRestoreCount()
    const onRestoreQueueUpdated = () => { loadReadyToRestoreCount() }
    window.addEventListener('shelfhelp:restore-queue-updated', onRestoreQueueUpdated)
    return () => {
      active = false
      window.removeEventListener('shelfhelp:restore-queue-updated', onRestoreQueueUpdated)
    }
  }, [user?.id, profile?.id, activePage])

  useEffect(() => {
    const uid = user?.id || profile?.id
    if (!uid) return undefined
    const refreshReadyToRestore = async () => {
      const { data: candidates, error: candErr } = await supabase
        .from('profiles')
        .select('id')
        .eq('role', 'student')
        .eq('status', 'restricted')
        .eq('debt_outstanding', 0)
      if (candErr) return
      const candidateIds = (candidates || []).map((row) => row.id)
      if (candidateIds.length === 0) {
        setReadyToRestoreCount(0)
        return
      }
      const { data: unresolvedLost, error: lostErr } = await supabase
        .from('loan_items')
        .select('uid')
        .in('uid', candidateIds)
        .eq('status', 'lost')
        .is('lost_resolved_at', null)
      if (lostErr) return
      const blockedUids = new Set((unresolvedLost || []).map((row) => row.uid))
      setReadyToRestoreCount(candidateIds.filter((id) => !blockedUids.has(id)).length)
    }
    const refreshPreview = async () => {
      const [{ data, error }, { count: unreadTotal }] = await Promise.all([
        supabase
          .from('notifications')
          .select('id, type, title, body, ref_type, ref_id, read_at, created_at')
          .eq('uid', uid)
          .order('created_at', { ascending: false })
          .limit(20),
        supabase
          .from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('uid', uid)
          .is('read_at', null),
      ])
      if (!error && Array.isArray(data)) setNotifications(data)
      if (typeof unreadTotal === 'number') setUnreadCount(unreadTotal)
      refreshReadyToRestore()
    }
    const channel = supabase
      .channel(`admin-notification-badge-${uid}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `uid=eq.${uid}`,
      }, refreshPreview)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'loan_items',
      }, refreshReadyToRestore)
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [profile?.id, user?.id])

  useEffect(() => {
    if (!notifOpen) return undefined
    const onDocClick = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotifOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [notifOpen])

  const visibleNotifications = notifFilter === 'unread'
    ? notifications.filter((item) => !item.read_at)
    : notifications

  const markRead = async (id) => {
    const nowIso = new Date().toISOString()
    setNotifications((prev) => prev.map((item) => (item.id === id ? { ...item, read_at: nowIso } : item)))
    setUnreadCount((c) => Math.max(0, c - 1))
    await supabase.from('notifications').update({ read_at: nowIso }).eq('id', id)
  }

  const markAllRead = async () => {
    const uid = user?.id || profile?.id
    if (!uid || unreadCount === 0) return
    const nowIso = new Date().toISOString()
    setNotifications((prev) => prev.map((item) => (item.read_at ? item : { ...item, read_at: nowIso })))
    setUnreadCount(0)
    await supabase.from('notifications').update({ read_at: nowIso }).eq('uid', uid).is('read_at', null)
  }

  const openNotificationCenter = () => {
    setNotifOpen(false)
    onNavigate?.('notifications')
  }

  const handleOpenNotification = async (item) => {
    if (!item.read_at) markRead(item.id)
    const link = getAdminNotificationLink(item)
    if (!link || !onNavigate) return
    setNotifOpen(false)
    const target = await resolveAdminNotificationLink(item, supabase)
    if (target) onNavigate(target.page, target.options)
  }

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const mql = window.matchMedia(MOBILE_GATE_MEDIA)
    const onChange = (event) => setIsMobileViewport(event.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])

  const dismissMobileGate = () => {
    setMobileGateDismissed(true)
    try {
      window.sessionStorage.setItem(MOBILE_GATE_STORAGE_KEY, '1')
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem('shelfhelp.admin.sidebarCollapsed', next ? '1' : '0')
      } catch {
        // Ignore storage errors in restricted contexts
      }
      return next
    })
  }

  return (
    <div className={`admin-layout ${sidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}>
      {/* Sidebar */}
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <div className="admin-brand-main">
            <div className="admin-brand-icon" title="ShelfHelp">
              <ShelfBookLogo size={17} color="#ffffff" />
            </div>
            <div className="admin-brand-text">
              <div className="admin-brand-title">ShelfHelp</div>
              <div className="admin-brand-sub">Archival &amp; Circulation Desk</div>
            </div>
          </div>
          <button
            type="button"
            className="admin-sidebar-toggle"
            onClick={toggleSidebar}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!sidebarCollapsed}
          >
            <SidebarToggleIcon size={17} />
          </button>
        </div>

        <nav className="admin-nav">
          {navItems.map((item) => {
            const Icon = item.icon
            const isActive = activePage === item.id
            const showRestoreDot = item.id === 'people' && readyToRestoreCount > 0
            const navTitle = showRestoreDot
              ? `${item.label} (${readyToRestoreCount} ready to restore)`
              : sidebarCollapsed
                ? item.label
                : undefined
            return (
              <button
                key={item.id}
                type="button"
                className={`admin-nav-item ${isActive ? 'active' : ''}`}
                title={navTitle}
                aria-label={showRestoreDot ? `${item.label}, ${readyToRestoreCount} ready to restore` : item.label}
                onClick={() => onNavigate && onNavigate(item.id)}
              >
                <Icon size={15} />
                <span>{item.label}</span>
                {showRestoreDot && (
                  <span
                    className="admin-notification-dot admin-nav-dot"
                    aria-hidden="true"
                  />
                )}
              </button>
            )
          })}
        </nav>

        <div className="admin-sidebar-footer">
          <div className="admin-system-status" title={systemOnline ? 'System Online — Database connected' : 'System Offline — Connection degraded'}>
            <span className="admin-system-status-label">{systemOnline ? 'System Online' : 'System Offline'}</span>
            <span
              className="admin-status-dot"
              style={{ backgroundColor: systemOnline ? '#16a34a' : 'var(--error-red)' }}
            />
          </div>
          <button
            type="button"
            className="admin-logout-button"
            title={sidebarCollapsed ? 'Sign Out' : undefined}
            aria-label="Sign Out"
            onClick={onLogout}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 17l5-5-5-5M15 12H3" />
              <path d="M14 3h7v18h-7" />
            </svg>
            <span className="admin-logout-label">Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="admin-main">
        <header className="admin-header">
          <div className="admin-header-spacer" />
          <div className="admin-header-account">
            <div ref={notifRef} className="admin-notifications-wrap">
              <button
                type="button"
                className="admin-notifications"
                aria-label={`${unreadCount} unread notifications`}
                aria-expanded={notifOpen}
                onClick={() => setNotifOpen((open) => !open)}
              >
                <IconBell size={20} color="#72685e" />
                {unreadCount > 0 && (
                  <span className="admin-notification-count">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  role="dialog"
                  aria-label="Notification Center"
                  style={{
                    position: 'absolute',
                    top: '44px',
                    left: 0,
                    width: '340px',
                    maxHeight: '400px',
                    overflowY: 'auto',
                    background: '#ffffff',
                    border: '1px solid #ede6db',
                    borderRadius: '10px',
                    boxShadow: '0 14px 30px rgba(36, 30, 25, 0.14)',
                    zIndex: 200,
                    padding: '12px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <strong style={{ fontSize: '14px', color: '#241e19' }}>Notifications ({unreadCount} unread)</strong>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        style={{ border: 'none', background: 'transparent', color: '#6e472a', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={openNotificationCenter}
                    style={{ width: '100%', border: 'none', background: 'transparent', color: '#6e472a', padding: '4px 0 8px', textAlign: 'left', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    View all notifications
                  </button>

                  <div style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
                    {['all', 'unread'].map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        className={`admin-pill-btn ${notifFilter === tab ? 'active' : ''}`}
                        onClick={() => setNotifFilter(tab)}
                        style={{ padding: '3px 10px', fontSize: '12px' }}
                      >
                        {tab === 'all' ? 'All' : 'Unread'}
                      </button>
                    ))}
                  </div>

                  {visibleNotifications.length === 0 ? (
                    <div style={{ padding: '18px 8px', textAlign: 'center', color: '#72685e', fontSize: '12px' }}>
                      {notifFilter === 'unread' ? 'No unread notifications.' : 'Your notification inbox is empty.'}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {visibleNotifications.slice(0, 5).map((item) => {
                        const link = getAdminNotificationLink(item)
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleOpenNotification(item)}
                            className="admin-notif-dropdown-item is-linkable"
                            style={{
                              width: '100%',
                              textAlign: 'left',
                              font: 'inherit',
                              padding: '10px 12px',
                              borderRadius: '6px',
                              border: '1px solid #ede6db',
                              background: item.read_at ? '#ffffff' : '#faf6f0',
                              cursor: 'pointer',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}>
                              <strong style={{ fontSize: '12px', color: '#241e19' }}>{item.title}</strong>
                              {!item.read_at && (
                                <span
                                  className="admin-notification-dot"
                                  aria-label="Unread"
                                />
                              )}
                            </div>
                            <div style={{ fontSize: '12px', color: '#72685e', marginTop: '4px', lineHeight: 1.45 }}>{item.body}</div>
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '12px',
                                marginTop: '10px',
                                paddingTop: '7px',
                                borderTop: '1px solid #efe7dc',
                              }}
                            >
                              <span style={{ fontSize: '11.5px', color: '#9d9388' }}>
                                {formatDateTime(item.created_at)}
                              </span>
                              {link && (
                                <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#6e472a', whiteSpace: 'nowrap' }}>
                                  {link.label} →
                                </span>
                              )}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigate && onNavigate('profile')}
              title="Staff Profile & Active Sessions"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                border: activePage === 'profile' || activePage === 'sessions' ? '1px solid #6e472a' : '1px solid transparent',
                background: activePage === 'profile' || activePage === 'sessions' ? '#faf6f0' : 'transparent',
                borderRadius: '10px',
                padding: '4px 8px',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <div className="admin-avatar">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={profile?.full_name || 'Staff avatar'} />
                ) : (
                  profile?.full_name ? profile.full_name.substring(0, 2).toUpperCase() : 'TH'
                )}
              </div>
              <div className="admin-account-details">
                <div className="admin-account-name">
                  {profile?.full_name || 'Librarian'}
                </div>
                <div className="admin-account-id">{profile?.student_id || profile?.email || 'Library Staff'}</div>
              </div>
            </button>
          </div>
        </header>

        <main className="admin-page-content">{children}</main>
      </div>

      {isMobileViewport && !mobileGateDismissed && (
        <div
          className="admin-mobile-gate"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-mobile-gate-title"
        >
          <div className="admin-mobile-gate-card">
            <div className="admin-mobile-gate-icon">
              <DesktopMonitorIcon size={28} />
            </div>
            <div className="admin-mobile-gate-eyebrow">ShelfHelp Admin</div>
            <h2 id="admin-mobile-gate-title" className="admin-mobile-gate-title">
              Best experienced on a desktop screen
            </h2>
            <p className="admin-mobile-gate-desc">
              The Archival &amp; Circulation Desk includes multi-column tables, barcode inspection
              drawers, and financial ledgers designed for wider screens. Switch to a desktop
              browser or rotate your tablet to landscape for the best experience.
            </p>
            <div className="admin-mobile-gate-actions">
              <button
                type="button"
                className="admin-btn-primary admin-mobile-gate-continue"
                onClick={dismissMobileGate}
              >
                Continue anyway
              </button>
              {onLogout && (
                <button
                  type="button"
                  className="admin-btn-outline admin-mobile-gate-logout"
                  onClick={onLogout}
                >
                  Sign Out
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
