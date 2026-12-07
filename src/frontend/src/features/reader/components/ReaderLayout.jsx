import { useCallback, useEffect, useRef, useState } from 'react'
import './reader.css'
import '../catalog/catalog.css'
import { supabase } from '../../../lib/supabase'
import { formatDateTime } from '../../../lib/dateFormat'
import {
  BackArrowIcon,
  BellIcon,
  CartIcon,
  HeartIcon,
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
  onLogout,
  onNotificationsBack,
  children,
}) {
  const debt = profile?.debt_outstanding || 0
  const [unreadCount, setUnreadCount] = useState(0)
  const [notifications, setNotifications] = useState([])
  const [notificationOpen, setNotificationOpen] = useState(false)
  const [notificationFilter, setNotificationFilter] = useState('all')
  const notificationRef = useRef(null)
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
        .select('id, title, body, read_at, created_at')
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

  return (
    <div className="sh-app-shell">
      {/* Debt hold notice banner if user has outstanding debt */}
      {profile?.status === 'restricted' && (
        <div
          role="status"
          style={{
            backgroundColor: '#f9ece7',
            color: '#8c3f23',
            padding: '9px 18px',
            textAlign: 'center',
            fontSize: '12.5px',
            fontWeight: 600,
            borderBottom: '1px solid #dfb9aa',
          }}
        >
          Your account is restricted. New borrowing is unavailable until the restriction is resolved.
        </div>
      )}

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

          <div className="sh-topbar-center" onClick={() => onSelectTab(activeTab === 'loans' ? 'loans' : activeTab === 'reservations' ? 'reservations' : activeTab === 'wishlist' ? 'wishlist' : 'books')}>
            {activeTab !== 'loans' && activeTab !== 'reservations' && activeTab !== 'profile' && activeTab !== 'wishlist' && <ShelfBookLogo size={24} />}
            <span>{activeTab === 'loans' ? 'My Loans' : activeTab === 'reservations' ? 'Reservations' : activeTab === 'profile' ? 'Profile' : activeTab === 'wishlist' ? 'Wishlist' : activeTab === 'notifications' ? 'Notifications' : 'ShelfHelp'}</span>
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
                    ) : visibleNotifications.map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        className={item.read_at ? '' : 'unread'}
                        onClick={() => !item.read_at && markRead(item.id)}
                      >
                        <span><strong>{item.title}</strong>{!item.read_at && <i aria-label="Unread" />}</span>
                        <span>{item.body}</span>
                        <time>{formatDateTime(item.created_at)}</time>
                      </button>
                    ))}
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
            className={`sh-bottom-nav-btn ${activeTab === 'wishlist' ? 'active' : ''}`}
            onClick={() => onSelectTab('wishlist')}
          >
            <HeartIcon size={22} filled={activeTab === 'wishlist'} />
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
            className={`sh-bottom-nav-btn ${activeTab === 'reservations' ? 'active' : ''}`}
            onClick={() => onSelectTab('reservations')}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="18" rx="2" />
              <path d="M16 2v4M8 2v4M3 10h18" />
              <path d="m9 16 2 2 4-4" />
            </svg>
            <span>Holds</span>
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
