import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { getReaderNotificationLink } from '../../../lib/notificationLinks'
import { BellIcon } from '../catalog/CatalogIcons'
import { NotificationsSkeleton } from '../components/ReaderSkeletons'
import './notifications.css'

const PAGE_SIZE = 30

function relativeTime(value) {
  const timestamp = new Date(value).getTime()
  if (Number.isNaN(timestamp)) return 'Recently'
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (seconds < 60) return 'Just now'
  const minutes = Math.floor(seconds / 60)
  if (seconds < 3600) return `${minutes}m ago`
  const hours = Math.floor(seconds / 3600)
  if (seconds < 86400) return `${hours}h ago`
  const days = Math.floor(seconds / 86400)
  return `${days}d ago`
}

export function ReaderNotificationsPage({ user, initialFilter = 'all', onFilterChange, onOpenNotification }) {
  const [filter, setFilter] = useState(initialFilter)
  const [page, setPage] = useState(1)
  const cacheKey = user?.id ? `reader:notifications:${user.id}:${filter}:${page}` : ''
  const cached = getCachedView(cacheKey)
  const [notifications, setNotifications] = useState(() => cached?.notifications || [])
  const [total, setTotal] = useState(() => cached?.total || 0)
  const [unreadCount, setUnreadCount] = useState(() => cached?.unreadCount || 0)
  const [loading, setLoading] = useState(() => cached === undefined)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!user?.id) return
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
      .select('id, type, title, body, ref_type, ref_id, read_at, created_at', { count: 'exact' })
      .eq('uid', user.id)
      .order('created_at', { ascending: false })
      .range(from, from + PAGE_SIZE - 1)
    if (filter === 'unread') query = query.is('read_at', null)

    const [listResult, unreadResult] = await Promise.all([
      query,
      supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('uid', user.id).is('read_at', null),
    ])
    if (listResult.error) setError('Notifications are temporarily unavailable.')
    else {
      const nextList = listResult.data || []
      const nextTotal = listResult.count || 0
      const nextUnread = unreadResult.error ? (existing?.unreadCount || 0) : (unreadResult.count || 0)
      setNotifications(nextList)
      setTotal(nextTotal)
      setCachedView(cacheKey, { notifications: nextList, total: nextTotal, unreadCount: nextUnread })
    }
    if (!unreadResult.error) setUnreadCount(unreadResult.count || 0)
    setLoading(false)
  }, [cacheKey, filter, page, user?.id])

  useEffect(() => { load({ silent: getCachedView(cacheKey) !== undefined }) }, [load, cacheKey])
  useEffect(() => {
    if (!user?.id) return undefined
    const channel = supabase
      .channel(`reader-notifications-${user.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `uid=eq.${user.id}`,
      }, () => load({ silent: true }))
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [load, user?.id])

  const markRead = async (id) => {
    const timestamp = new Date().toISOString()
    const { error: updateError } = await supabase
      .from('notifications')
      .update({ read_at: timestamp })
      .eq('id', id)
      .eq('uid', user.id)
      .is('read_at', null)
    if (updateError) setError('The notification could not be marked as read.')
    else load()
  }

  const markAllRead = async () => {
    if (unreadCount === 0) return
    const { error: updateError } = await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('uid', user.id)
      .is('read_at', null)
    if (updateError) setError('Notifications could not be marked as read.')
    else {
      setNotice('All notifications marked as read.')
      load()
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div className="reader-notifications-page">
      <div className="reader-notifications-heading">
        <p>Updates about your loans, reservations, and account.</p>
      </div>
      <div className="reader-notifications-toolbar">
        <div className="reader-notifications-tabs" data-active={filter} role="tablist" aria-label="Notification status">
          <span className="reader-notifications-thumb" aria-hidden="true" />
          <button type="button" role="tab" aria-selected={filter === 'all'} className={filter === 'all' ? 'active' : ''} onClick={() => { setFilter('all'); onFilterChange?.('all'); setPage(1) }}>All</button>
          <button type="button" role="tab" aria-selected={filter === 'unread'} className={filter === 'unread' ? 'active' : ''} onClick={() => { setFilter('unread'); onFilterChange?.('unread'); setPage(1) }}>Unread</button>
        </div>
        <button type="button" className="reader-notifications-mark-all" onClick={markAllRead} disabled={unreadCount === 0}>Mark all as read</button>
      </div>
      {notice && <div className="reader-notifications-notice" role="status">{notice}</div>}
      {error && <div className="reader-notifications-error" role="alert">{error}</div>}
      <div className={`reader-notifications-list ${!loading && notifications.length > 0 ? 'sh-stagger' : ''}`}>
        {loading ? (
          <NotificationsSkeleton count={4} />
        ) : notifications.length === 0 ? (
          error ? null : (
            <div className="reader-notifications-empty"><BellIcon size={28} /><strong>{filter === 'unread' ? 'You have no unread notifications.' : 'You are all caught up!'}</strong><span>No notifications to show.</span></div>
          )
        ) : notifications.map((item) => {
          const link = getReaderNotificationLink(item)
          return (
            <button
              type="button"
              key={item.id}
              className={`reader-notification-card ${item.read_at ? '' : 'unread'} ${link ? 'is-linkable' : ''}`}
              onClick={() => {
                if (!item.read_at) markRead(item.id)
                if (link && onOpenNotification) onOpenNotification(item)
              }}
            >
              <span className="reader-notification-icon"><BellIcon size={18} /></span>
              <span className="reader-notification-copy">
                <span><strong>{item.title}</strong><time>{relativeTime(item.created_at)}</time></span>
                <span>{item.body}</span>
                {link && <span className="reader-notification-link-cta">{link.label} →</span>}
              </span>
              {!item.read_at && <span className="reader-notification-dot" aria-label="Unread" />}
            </button>
          )
        })}
      </div>
      {notifications.length > 0 && (
        <div className="reader-notifications-pagination">
          <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page === 1}>Previous</button>
          <span>Page {page} of {pageCount}</span>
          <button type="button" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={page >= pageCount}>Next</button>
        </div>
      )}
    </div>
  )
}
