import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate } from '../../../lib/dateFormat'
import { getAdminNotificationLink, resolveAdminNotificationLink } from '../../../lib/notificationLinks'
import { IconBell, IconBooks, IconCalendar, IconQueues, IconCheck, IconPeople } from '../components/AdminIcons'
import { AdminTablePagination } from '../components/AdminTableControls'
import { AdminTableSkeleton } from '../components/AdminSkeletons'
import '../components/admin.css'

const PAGE_SIZE = 30

function relativeTime(value) {
  const timestamp = new Date(value).getTime()
  if (Number.isNaN(timestamp)) return 'Recently'
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (seconds < 60) return 'Just now'
  const minutes = Math.floor(seconds / 60)
  if (seconds < 3600) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const hours = Math.floor(seconds / 3600)
  if (seconds < 86400) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.floor(seconds / 86400)
  if (seconds < 2592000) return `${days} day${days === 1 ? '' : 's'} ago`
  return formatDate(value)
}

function categoryFor(notification) {
  if (
    notification.type === 'account_restore_ready' ||
    notification.type === 'account_restored' ||
    notification.type === 'account_inactive' ||
    notification.ref_type === 'profile'
  ) {
    return { name: 'PEOPLE', icon: IconPeople }
  }
  if (
    notification.type === 'suggestion_received' ||
    notification.type === 'suggestion_in_batch' ||
    notification.type === 'suggestion_rejected' ||
    notification.ref_type === 'suggestion_group'
  ) {
    return { name: 'ACQUISITIONS', icon: IconQueues }
  }
  if (notification.type === 'reservation_ready' || notification.type === 'reservation_cancelled' || notification.type === 'reminder') {
    return { name: 'QUEUE', icon: IconCalendar }
  }
  if (notification.type === 'return' || notification.type === 'handover' || notification.type === 'lost') {
    return { name: 'INVENTORY', icon: IconBooks }
  }
  return { name: 'SYSTEM', icon: IconBell }
}

export function NotificationsPage({ user, profile, onNavigate }) {
  const uid = user?.id || profile?.id
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(1)
  const cacheKey = uid ? `admin:notifications:${uid}:${filter}:${page}` : ''
  const cached = getCachedView(cacheKey)
  const [notifications, setNotifications] = useState(() => cached?.notifications || [])
  const [total, setTotal] = useState(() => cached?.total || 0)
  const [unreadCount, setUnreadCount] = useState(() => cached?.unreadCount || 0)
  const [loading, setLoading] = useState(() => cached === undefined)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadNotifications = useCallback(async ({ silent = false } = {}) => {
    if (!uid) return
    const existing = getCachedView(cacheKey)
    if (existing) {
      setNotifications(existing.notifications)
      setTotal(existing.total)
      setUnreadCount(existing.unreadCount)
      setLoading(false)
    } else if (!silent) {
      setLoading(true)
    }
    setError('')
    const from = (page - 1) * PAGE_SIZE
    let query = supabase
      .from('notifications')
      .select('id, type, title, body, read_at, created_at, ref_type, ref_id', { count: 'exact' })
      .eq('uid', uid)
      .order('created_at', { ascending: false })
      .range(from, from + PAGE_SIZE - 1)
    if (filter === 'unread') query = query.is('read_at', null)

    const [listResult, unreadResult] = await Promise.all([
      query,
      supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('uid', uid).is('read_at', null),
    ])
    if (listResult.error) {
      setError('Notifications are temporarily unavailable. Please try again.')
    } else {
      const nextList = listResult.data || []
      const nextTotal = listResult.count || 0
      const nextUnread = unreadResult.error ? (existing?.unreadCount || 0) : (unreadResult.count || 0)
      setNotifications(nextList)
      setTotal(nextTotal)
      setCachedView(cacheKey, { notifications: nextList, total: nextTotal, unreadCount: nextUnread })
    }
    if (!unreadResult.error) setUnreadCount(unreadResult.count || 0)
    setLoading(false)
  }, [cacheKey, filter, page, uid])

  useEffect(() => { loadNotifications({ silent: getCachedView(cacheKey) !== undefined }) }, [loadNotifications, cacheKey])

  useEffect(() => {
    if (!uid) return undefined
    const channel = supabase
      .channel(`admin-notification-center-${uid}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `uid=eq.${uid}`,
      }, () => loadNotifications({ silent: true }))
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [loadNotifications, uid])

  useEffect(() => {
    if (!notice) return undefined
    const timer = window.setTimeout(() => setNotice(''), 3200)
    return () => window.clearTimeout(timer)
  }, [notice])

  const markRead = async (id) => {
    const timestamp = new Date().toISOString()
    const previous = notifications
    setNotifications((items) => items.map((item) => item.id === id ? { ...item, read_at: timestamp } : item))
    setUnreadCount((count) => Math.max(0, count - 1))
    const { error: updateError } = await supabase.from('notifications').update({ read_at: timestamp }).eq('id', id).eq('uid', uid).is('read_at', null)
    if (updateError) {
      setNotifications(previous)
      await loadNotifications()
      setError('The notification could not be marked as read.')
    }
  }

  const markAllRead = async () => {
    if (unreadCount === 0) return
    const timestamp = new Date().toISOString()
    const { error: updateError } = await supabase.from('notifications').update({ read_at: timestamp }).eq('uid', uid).is('read_at', null)
    if (updateError) {
      setError('Notifications could not be marked as read.')
      return
    }
    setNotice('All notifications marked as read.')
    await loadNotifications()
  }

  return (
    <section className="admin-notification-page">
      <div className="admin-notification-heading">
        <div>
          <h1>Notifications</h1>
          <p>Operational alerts, overdue notices, and reservation queue updates.</p>
        </div>
        <div className="admin-notification-toolbar">
          <div className="admin-notification-filters" data-active={filter} role="tablist" aria-label="Notification status">
            <span className="admin-notification-thumb" aria-hidden="true" />
            <button type="button" role="tab" aria-selected={filter === 'all'} className={filter === 'all' ? 'active' : ''} onClick={() => { setFilter('all'); setPage(1) }}>All</button>
            <button type="button" role="tab" aria-selected={filter === 'unread'} className={filter === 'unread' ? 'active' : ''} onClick={() => { setFilter('unread'); setPage(1) }}>Unread</button>
          </div>
          <button type="button" className="admin-notification-mark-all" onClick={markAllRead} disabled={unreadCount === 0}>
            <IconCheck size={14} /> Mark all as read
          </button>
        </div>
      </div>

      {notice && <div className="admin-notification-notice" role="status">{notice}</div>}
      {error && <div className="admin-notification-error" role="alert">{error}<button type="button" onClick={loadNotifications}>Retry</button></div>}

      <div className="admin-notification-list" aria-busy={loading}>
        {loading ? (
          <AdminTableSkeleton rows={5} padding="16px" label="Loading notifications" />
        ) : notifications.length === 0 ? (
          error ? null : (
            <div className="admin-notification-empty">
              <IconBell size={28} />
              <strong>{filter === 'unread' ? 'You have no unread notifications.' : 'You are all caught up!'}</strong>
              <span>{filter === 'unread' ? 'Choose All to review previous alerts.' : 'No notifications to show.'}</span>
            </div>
          )
        ) : notifications.map((notification) => {
          const category = categoryFor(notification)
          const Icon = category.icon
          const unread = !notification.read_at
          const link = getAdminNotificationLink(notification)
          const handleOpen = async () => {
            if (unread) markRead(notification.id)
            if (link && onNavigate) {
              const target = await resolveAdminNotificationLink(notification, supabase)
              if (target) onNavigate(target.page, target.options)
            }
          }
          return (
            <button
              type="button"
              key={notification.id}
              className={`admin-notification-card ${unread ? 'unread' : ''}`}
              onClick={handleOpen}
              aria-label={`${notification.title}. ${unread ? 'Unread.' : 'Read.'}${link ? ` ${link.label}.` : ''}`}
            >
              <span className="admin-notification-icon"><Icon size={17} /></span>
              <span className="admin-notification-copy">
                <span className="admin-notification-meta">
                  <strong>{category.name}</strong>
                  <span>•</span>
                  <time>{relativeTime(notification.created_at)}</time>
                </span>
                <strong className="admin-notification-title">{notification.title}</strong>
                <span className="admin-notification-body">{notification.body}</span>
                {link && (
                  <span className="admin-notification-link-cta">{link.label} →</span>
                )}
              </span>
              <span className="admin-notification-card-status">
                {unread ? <span className="admin-notification-dot" aria-label="Unread" /> : null}
              </span>
            </button>
          )
        })}
      </div>

      <div className="admin-table-container">
        <AdminTablePagination
          page={page}
          total={total}
          pageSize={PAGE_SIZE}
          noun="notification"
          pluralNoun="notifications"
          onPageChange={setPage}
        />
      </div>
    </section>
  )
}
