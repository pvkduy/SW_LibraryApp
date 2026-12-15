import { useCallback, useEffect, useRef, useState } from 'react'
import './reader.css'
import '../catalog/catalog.css'
import { supabase } from '../../../lib/supabase'
import { formatDate, formatDateTime } from '../../../lib/dateFormat'
import { getReaderNotificationLink } from '../../../lib/notificationLinks'
import { formatVnd } from '../catalog/cartHelpers'
import {
  BackArrowIcon,
  BellIcon,
  CartIcon,
  ChevronDownIcon,
  HeartIcon,
  InfoIcon,
  LoansNavIcon,
  ReceiptIcon,
  SearchIcon,
  ShelfBookLogo,
  UserNavIcon,
} from '../catalog/CatalogIcons'

export function ReaderLayout({
  activeTab,
  onSelectTab,
  profile,
  cartCount = 0,
  wishlistCount = 0,
  onOpenCart,
  onOpenPaymentHistory,
  onOpenSuggestions,
  onOpenNotification,
  onLogout,
  onNotificationsBack,
  children,
}) {
  const debt = profile?.debt_outstanding || 0
  const [unreadCount, setUnreadCount] = useState(0)
  const [notifications, setNotifications] = useState([])
  const [notificationOpen, setNotificationOpen] = useState(false)
  const [notificationFilter, setNotificationFilter] = useState('all')
  const [expiringMembership, setExpiringMembership] = useState(null)
  const [pickupEndingSoonCount, setPickupEndingSoonCount] = useState(0)
  const [unresolvedLostCount, setUnresolvedLostCount] = useState(null)
  const [mountNow] = useState(() => Date.now())
  const [statusBubbleCollapsed, setStatusBubbleCollapsed] = useState(true)
  const [statusBubblePhase, setStatusBubblePhase] = useState('idle')
  const statusBubbleTimerRef = useRef(null)
  const notificationRef = useRef(null)

  const toggleStatusBubble = (nextCollapsed) => {
    if (statusBubbleTimerRef.current) {
      window.clearTimeout(statusBubbleTimerRef.current)
      statusBubbleTimerRef.current = null
    }
    if (nextCollapsed) {
      setStatusBubblePhase('collapsing')
      statusBubbleTimerRef.current = window.setTimeout(() => {
        setStatusBubbleCollapsed(true)
        setStatusBubblePhase('idle')
        statusBubbleTimerRef.current = null
      }, 140)
    } else {
      setStatusBubblePhase('expanding')
      statusBubbleTimerRef.current = window.setTimeout(() => {
        setStatusBubbleCollapsed(false)
        setStatusBubblePhase('idle')
        statusBubbleTimerRef.current = null
      }, 110)
    }
  }

  useEffect(() => () => {
    if (statusBubbleTimerRef.current) window.clearTimeout(statusBubbleTimerRef.current)
  }, [])

  const reservationBanUntil =
    profile?.reservation_ban_until && new Date(profile.reservation_ban_until).getTime() > mountNow
      ? profile.reservation_ban_until
      : null

  useEffect(() => {
    if (!profile?.id) return undefined
    let active = true
    const nowIso = new Date().toISOString()
    const in7DaysIso = new Date(Date.now() + 7 * 86400000).toISOString()
    const in12HoursIso = new Date(Date.now() + 12 * 3600000).toISOString()

    const checks = [
      supabase
        .from('memberships')
        .select('id, plan_name, start_date, end_date')
        .eq('uid', profile.id)
        .is('terminated_at', null)
        .gt('end_date', nowIso)
        .order('end_date', { ascending: false }),
      supabase
        .from('loan_items')
        .select('id', { count: 'exact', head: true })
        .eq('uid', profile.id)
        .eq('status', 'ready_for_pickup')
        .gt('pickup_deadline', nowIso)
        .lte('pickup_deadline', in12HoursIso),
      supabase
        .from('reservations')
        .select('id', { count: 'exact', head: true })
        .eq('uid', profile.id)
        .eq('status', 'ready_for_pickup')
        .gt('hold_until', nowIso)
        .lte('hold_until', in12HoursIso),
    ]
    if (profile.status === 'restricted') {
      checks.push(
        supabase
          .from('loan_items')
          .select('id', { count: 'exact', head: true })
          .eq('uid', profile.id)
          .eq('status', 'lost')
          .is('lost_resolved_at', null),
      )
    }

    Promise.all(checks).then(([memRes, loanPickupRes, resPickupRes, unresolvedLostRes]) => {
      if (!active) return
      const memRows = memRes.data || []
      const latest = memRows[0] || null
      if (latest && latest.start_date <= nowIso && latest.end_date <= in7DaysIso) {
        setExpiringMembership(latest)
      } else {
        setExpiringMembership(null)
      }
      setPickupEndingSoonCount((loanPickupRes.count || 0) + (resPickupRes.count || 0))
      if (profile.status === 'restricted') {
        setUnresolvedLostCount(unresolvedLostRes?.count ?? 0)
      } else {
        setUnresolvedLostCount(0)
      }
    }).catch(() => {
      // Non-critical global banner check; fail silently
    })

    return () => { active = false }
  }, [profile?.id, profile?.status, profile?.debt_outstanding])
  const loadUnreadCount = useCallback(async () => {
    if (!profile?.id) return
    const [{ count }, { data, error }] = await Promise.all([
      supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('uid', profile.id)
        .is('read_at', null),
      supabase
        .from('notifications')
        .select('id, type, title, body, ref_type, ref_id, read_at, created_at')
        .eq('uid', profile.id)
        .order('created_at', { ascending: false })
        .limit(5),
    ])
    setUnreadCount(count || 0)
    if (!error) setNotifications(data || [])
  }, [profile?.id])
  useEffect(() => { loadUnreadCount() }, [loadUnreadCount])
  useEffect(() => {
    if (!profile?.id) return undefined
    const channel = supabase
      .channel(`reader-notification-badge-${profile.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `uid=eq.${profile.id}`,
      }, loadUnreadCount)
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [loadUnreadCount, profile?.id])
  useEffect(() => {
    if (!notificationOpen) return undefined
    const close = (event) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target)) {
        setNotificationOpen(false)
      }
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [notificationOpen])

  const markRead = async (id) => {
    const timestamp = new Date().toISOString()
    setNotifications((items) => items.map((item) => item.id === id ? { ...item, read_at: timestamp } : item))
    setUnreadCount((count) => Math.max(0, count - 1))
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: timestamp })
      .eq('id', id)
      .eq('uid', profile.id)
      .is('read_at', null)
    if (error) loadUnreadCount()
  }

  const markAllRead = async () => {
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('uid', profile.id)
      .is('read_at', null)
    if (!error) loadUnreadCount()
  }

  const visibleNotifications = notificationFilter === 'unread'
    ? notifications.filter((item) => !item.read_at)
    : notifications

  const isAwaitingRestoreReview =
    profile?.status === 'restricted' && debt === 0 && unresolvedLostCount === 0

  const statusNotices = []
  // Serious account-wide restriction: show on browsing/saving tabs; skip Loans, Profile,
  // Notifications, and Reservations (when a reservation suspension banner is already shown)
  if (
    profile?.status === 'restricted' &&
    (activeTab === 'books' || activeTab === 'wishlist' || (activeTab === 'reservations' && !reservationBanUntil))
  ) {
    statusNotices.push(
      isAwaitingRestoreReview
        ? {
            id: 'restricted-pending-review',
            title: 'Pending Account Restoration',
            body: 'All fines and lost-book cases are settled. Your account is awaiting librarian verification to restore borrowing access.',
            tone: 'info',
            icon: 'clock',
            action: { label: 'View My Loans', onClick: () => onSelectTab('loans') },
          }
        : {
            id: 'restricted',
            title: 'Account Restricted',
            body: 'Your account is restricted. Settle your lost-book case and unpaid fines to become eligible for restoration.',
            tone: 'danger',
            icon: 'info',
            action: { label: 'View My Loans', onClick: () => onSelectTab('loans') },
          },
    )
  } else if (profile?.status !== 'restricted' && debt > 0 && activeTab === 'books') {
    // Contextual borrowing block: Discover only (My Loans & Profile already display debt inline)
    statusNotices.push({
      id: 'debt',
      title: `Debt Hold · ${formatVnd(debt)}`,
      body: `Debt hold active (${formatVnd(debt)} unpaid). Settle your balance in My Loans → Fines to restore borrowing.`,
      tone: 'danger',
      icon: 'clock',
      action: { label: 'View Fines', onClick: () => onSelectTab('loans') },
    })
  }
  // Reservation ban: Discover only (Reservations tab & Book Detail already display suspension notices)
  if (reservationBanUntil && activeTab === 'books') {
    statusNotices.push({
      id: 'reservation_ban',
      title: 'Reservations Suspended',
      body: `Reservation privileges are suspended until ${formatDate(reservationBanUntil)} due to uncollected holds.`,
      tone: 'danger',
      icon: 'clock',
      action: { label: 'View Reservations', onClick: () => onSelectTab('reservations') },
    })
  }
  // Expiring membership: Profile only
  if (expiringMembership && activeTab === 'profile') {
    statusNotices.push({
      id: 'expiring_membership',
      title: 'Membership Expiring',
      body: `Your ${expiringMembership.plan_name} membership expires on ${formatDate(expiringMembership.end_date)}. Renew early in Profile to keep member perks.`,
      tone: 'info',
      icon: 'info',
      action: null,
    })
  }
  // Expiring pickup window: My Loans only
  if (pickupEndingSoonCount > 0 && activeTab === 'loans') {
    statusNotices.push({
      id: 'pickup_ending',
      title: 'Pickup Ending Soon',
      body: `Pickup window ending within 12 hours for ${pickupEndingSoonCount} ready ${pickupEndingSoonCount === 1 ? 'book' : 'books'}. Visit the library desk soon.`,
      tone: 'info',
      icon: 'clock',
      action: null,
    })
  }

  const primaryNotice = statusNotices[0] || null
  const primaryIsInfoOnly = statusNotices.length > 0 && statusNotices.every((n) => n.tone === 'info')
  const extraNoticeCount = Math.max(0, statusNotices.length - 1)

  return (
    <div className="sh-app-shell">
      {/* Figma Brown Top Bar (#6E472A): Centered ShelfHelp logo + Right Bell & Cart icons */}
      <header className="sh-topbar">
        <div className="sh-topbar-inner">
          <div className="sh-topbar-left">
            {activeTab === 'books' && onOpenSuggestions && (
              <button
                type="button"
                className="sh-topbar-pill-btn"
                title="Suggest a Book"
                aria-label="Suggest a Book"
                onClick={onOpenSuggestions}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span className="sh-topbar-pill-label-full">Suggest Book</span>
                <span className="sh-topbar-pill-label-short">Suggest</span>
              </button>
            )}
            {activeTab === 'notifications' && (
              <button
                type="button"
                className="sh-icon-btn sh-icon-btn-ghost"
                title="Back"
                aria-label="Back"
                onClick={onNotificationsBack}
              >
                <BackArrowIcon size={22} />
              </button>
            )}
            {activeTab === 'loans' && onOpenPaymentHistory && (
              <button
                type="button"
                className="sh-topbar-pill-btn"
                title="Payment History"
                aria-label="Payment History"
                onClick={onOpenPaymentHistory}
              >
                <ReceiptIcon size={16} />
                <span className="sh-topbar-pill-label-full">Payment History</span>
                <span className="sh-topbar-pill-label-short">Receipts</span>
              </button>
            )}
            {activeTab === 'profile' && (
              <button
                type="button"
                className="sh-icon-btn sh-icon-btn-ghost"
                title="Borrowing Cart"
                aria-label="Open borrowing cart"
                onClick={onOpenCart}
              >
                <CartIcon size={22} />
                {cartCount > 0 && <span className="sh-cart-badge">{cartCount}</span>}
              </button>
            )}
          </div>

          <div className="sh-topbar-center" onClick={() => onSelectTab(activeTab === 'loans' ? 'loans' : (activeTab === 'wishlist' || activeTab === 'reservations') ? 'wishlist' : 'books')}>
            {activeTab !== 'loans' && activeTab !== 'reservations' && activeTab !== 'profile' && activeTab !== 'wishlist' && <ShelfBookLogo size={24} />}
            <span>{activeTab === 'loans' ? 'My Loans' : (activeTab === 'wishlist' || activeTab === 'reservations') ? 'Wishlist & Reservation' : activeTab === 'profile' ? 'Profile' : activeTab === 'notifications' ? 'Notifications' : 'ShelfHelp'}</span>
          </div>

          <div className="sh-topbar-right">
            <div ref={notificationRef} className="reader-notification-preview-wrap">
            <button
              type="button"
              className="sh-icon-btn sh-icon-btn-ghost"
              title="Notifications"
              aria-label={`${unreadCount} unread notifications`}
              aria-expanded={notificationOpen}
              onClick={() => setNotificationOpen((open) => !open)}
            >
              <BellIcon size={22} />
              {unreadCount > 0 && <span className="sh-cart-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>}
            </button>
              {notificationOpen && (
                <div className="reader-notification-preview" role="dialog" aria-label="Notification preview">
                  <div className="reader-notification-preview-head">
                    <strong>Notifications ({unreadCount} unread)</strong>
                    {unreadCount > 0 && <button type="button" onClick={markAllRead}>Mark all read</button>}
                  </div>
                  <button
                    type="button"
                    className="reader-notification-preview-view-all"
                    onClick={() => {
                      setNotificationOpen(false)
                      onSelectTab('notifications')
                    }}
                  >
                    View all notifications
                  </button>
                  <div className="reader-notification-preview-filters">
                    {['all', 'unread'].map((filter) => (
                      <button
                        type="button"
                        key={filter}
                        className={notificationFilter === filter ? 'active' : ''}
                        onClick={() => setNotificationFilter(filter)}
                      >
                        {filter === 'all' ? 'All' : 'Unread'}
                      </button>
                    ))}
                  </div>
                  <div className="reader-notification-preview-list">
                    {visibleNotifications.length === 0 ? (
                      <span className="reader-notification-preview-empty">
                        {notificationFilter === 'unread' ? 'No unread notifications.' : 'You are all caught up!'}
                      </span>
                    ) : visibleNotifications.map((item) => {
                      const link = getReaderNotificationLink(item)
                      return (
                        <button
                          type="button"
                          key={item.id}
                          className={item.read_at ? '' : 'unread'}
                          onClick={() => {
                            if (!item.read_at) markRead(item.id)
                            if (link && onOpenNotification) {
                              setNotificationOpen(false)
                              onOpenNotification(item)
                            }
                          }}
                        >
                          <span><strong>{item.title}</strong>{!item.read_at && <i aria-label="Unread" />}</span>
                          <span>{item.body}</span>
                          <span className="reader-notification-preview-meta">
                            <time>{formatDateTime(item.created_at)}</time>
                            {link && <span className="reader-notification-preview-cta">{link.label} →</span>}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            {activeTab !== 'profile' && (
              <button
                type="button"
                className="sh-icon-btn sh-icon-btn-ghost"
                title="Borrowing Cart"
                aria-label="Open borrowing cart"
                onClick={onOpenCart}
              >
                <CartIcon size={22} />
                {cartCount > 0 && <span className="sh-cart-badge">{cartCount}</span>}
              </button>
            )}
            {activeTab === 'profile' && (
              <button
                type="button"
                className="sh-icon-btn sh-icon-btn-ghost"
                title="Sign Out"
                aria-label="Sign Out"
                onClick={onLogout}
              >
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10 17l5-5-5-5M15 12H3M14 3h7v18h-7" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </header>

      <main style={{ flex: 1 }}>{children}</main>

      {/* Collapsible Persistent Reader Status Bubble (FR-GLOB-01) */}
      {primaryNotice && (
        <div className={`sh-floating-alert-wrap sh-reader-status-wrap ${activeTab === 'books' ? 'is-above-fab' : ''}`}>
          <div className="sh-floating-alert-inner">
            {statusBubbleCollapsed ? (
              <button
                type="button"
                className={`sh-debt-alert-pill ${primaryIsInfoOnly ? 'is-info' : ''} ${statusBubblePhase === 'expanding' ? 'is-expanding' : ''}`}
                onClick={() => toggleStatusBubble(false)}
                aria-expanded="false"
                aria-label={`${primaryNotice.title}${extraNoticeCount > 0 ? ` and ${extraNoticeCount} more notices` : ''}`}
              >
                {primaryNotice.icon === 'clock' ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v6l4 2" />
                  </svg>
                ) : (
                  <InfoIcon size={16} />
                )}
                <span>{primaryNotice.title}</span>
                {extraNoticeCount > 0 && (
                  <span className="sh-status-pill-count">+{extraNoticeCount}</span>
                )}
                <ChevronDownIcon size={15} rotated />
              </button>
            ) : (
              <section
                className={`sh-debt-alert sh-debt-alert-floating ${primaryIsInfoOnly ? 'is-info' : ''} ${statusBubblePhase === 'collapsing' ? 'is-collapsing' : ''}`}
                role="status"
                aria-label="Account status notices"
              >
                <span className="sh-debt-alert-icon" aria-hidden="true">
                  {primaryNotice.icon === 'clock' ? (
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v6l4 2" />
                    </svg>
                  ) : (
                    <InfoIcon size={20} />
                  )}
                </span>
                <div className="sh-debt-alert-copy">
                  <div className="sh-debt-alert-head">
                    <strong>{statusNotices.length > 1 ? `Account Notices (${statusNotices.length})` : primaryNotice.title}</strong>
                    <button
                      type="button"
                      className="sh-debt-alert-toggle"
                      onClick={() => toggleStatusBubble(true)}
                      aria-label="Collapse status alert"
                      aria-expanded="true"
                    >
                      <ChevronDownIcon size={16} />
                    </button>
                  </div>
                  <div className="sh-status-bubble-list">
                    {statusNotices.map((notice) => (
                      <div key={notice.id} className="sh-status-bubble-item">
                        {statusNotices.length > 1 && (
                          <div className="sh-status-bubble-item-title">{notice.title}</div>
                        )}
                        <p>{notice.body}</p>
                        {notice.action && (
                          <div className="sh-debt-alert-actions">
                            <button
                              type="button"
                              className="sh-debt-alert-btn"
                              onClick={() => {
                                toggleStatusBubble(true)
                                notice.action.onClick()
                              }}
                            >
                              {notice.action.label}
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {/* Figma Bottom Navigation Bar (Discover, Wishlist, My Loans, Profile) */}
      <nav className="sh-bottom-nav" aria-label="Primary reader navigation">
        <div className="sh-bottom-nav-inner">
          <button
            type="button"
            className={`sh-bottom-nav-btn ${activeTab === 'books' ? 'active' : ''}`}
            onClick={() => onSelectTab('books')}
          >
            <SearchIcon size={22} />
            <span>Discover</span>
          </button>

          <button
            type="button"
            className={`sh-bottom-nav-btn ${activeTab === 'wishlist' || activeTab === 'reservations' ? 'active' : ''}`}
            onClick={() => onSelectTab('wishlist')}
          >
            <HeartIcon size={22} filled={activeTab === 'wishlist' || activeTab === 'reservations'} />
            <span>Wishlist</span>
          </button>

          <button
            type="button"
            className={`sh-bottom-nav-btn ${activeTab === 'loans' ? 'active' : ''}`}
            onClick={() => onSelectTab('loans')}
          >
            <LoansNavIcon size={22} />
            <span>My Loans</span>
          </button>

          <button
            type="button"
            className={`sh-bottom-nav-btn ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => onSelectTab('profile')}
          >
            <UserNavIcon size={22} />
            <span>Profile</span>
            {debt > 0 && <span className="sh-bottom-nav-dot">!</span>}
          </button>
        </div>
      </nav>
    </div>
  )
}
