import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { IconBell, IconBooks, IconCalendar, IconQueues, IconCheck } from '../components/AdminIcons'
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
  return new Date(value).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
}

function categoryFor(notification) {
  if (notification.type === 'reservation_ready' || notification.type === 'reservation_cancelled') {
    return { name: 'ACQUISITIONS', icon: IconQueues }
  }
  if (notification.type === 'reminder') {
    return { name: 'QUEUE', icon: IconCalendar }
  }
  if (notification.type === 'return' || notification.type === 'handover' || notification.type === 'lost') {
    return { name: 'INVENTORY', icon: IconBooks }
  }
  return { name: 'SYSTEM', icon: IconBell }
}

export function NotificationsPage({ user, profile }) {
  const uid = user?.id || profile?.id
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [notifications, setNotifications] = useState([])
  const [total, setTotal] = useState(0)
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadNotifications = useCallback(async () => {
    if (!uid) return
    setLoading(true)
    setError('')
    const from = (page - 1) * PAGE_SIZE
    let query = supabase
      .from('notifications')
      .select('id, type, title, body, read_at, created_at, ref_type', { count: 'exact' })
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
      setNotifications(listResult.data || [])
      setTotal(listResult.count || 0)
    }
    if (!unreadResult.error) setUnreadCount(unreadResult.count || 0)
    setLoading(false)
  }, [filter, page, uid])

  useEffect(() => { loadNotifications() }, [loadNotifications])

  useEffect(() => {
    if (!uid) return undefined
    const channel = supabase
      .channel(`admin-notification-center-${uid}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `uid=eq.${uid}`,
      }, loadNotifications)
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

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const firstItem = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1
  const lastItem = Math.min(page * PAGE_SIZE, total)

  return (
    <section className="admin-notification-page">
      <div className="admin-notification-heading">
        <div>
          <h1>Notifications</h1>
          <p>System alerts, queue bottlenecks, and book authorizations.</p>
        </div>
        <div className="admin-notification-toolbar">
          <div className="admin-notification-filters" role="tablist" aria-label="Notification status">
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
          <div className="admin-notification-empty">Loading notifications…</div>
        ) : notifications.length === 0 ? (
          <div className="admin-notification-empty">
            <IconBell size={28} />
            <strong>{filter === 'unread' ? 'You have no unread notifications.' : 'You are all caught up!'}</strong>
            <span>{filter === 'unread' ? 'Choose All to review previous alerts.' : 'No notifications to show.'}</span>
          </div>
        ) : notifications.map((notification) => {
          const category = categoryFor(notification)
          const Icon = category.icon
          const unread = !notification.read_at
          return (
            <button
              type="button"
              key={notification.id}
              className={`admin-notification-card ${unread ? 'unread' : ''}`}
              onClick={() => unread && markRead(notification.id)}
              aria-label={`${notification.title}. ${unread ? 'Unread. Mark as read.' : 'Read.'}`}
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
              </span>
              <span className="admin-notification-card-status">
                {unread ? <><span className="admin-notification-dot" />Mark read</> : 'Read'}
              </span>
            </button>
          )
        })}
      </div>

      <footer className="admin-notification-pagination">
        <span>Showing {firstItem}–{lastItem} of {total} notifications · {unreadCount} unread</span>
        <div>
          <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page === 1}>Previous</button>
          <span className="admin-notification-page-number">{page}</span>
          <button type="button" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={page >= pageCount}>Next</button>
        </div>
      </footer>
    </section>
  )
}
