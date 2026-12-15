import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { api } from '../../../lib/api'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate } from '../../../lib/dateFormat'
import { useCart } from '../catalog/useCart'
import { BackArrowIcon, ChevronDownIcon, ShelfBookLogo } from '../catalog/CatalogIcons'
import { BookCoverImage } from '../components/BookCoverImage'
import './reservations.css'

const MAX_ACTIVE_RESERVATIONS = 3
const MAX_QUEUE_DEPTH = 5

function formatHoldRemaining(holdUntil, nowMs) {
  if (!holdUntil) return { label: 'Ready to Pickup (48 hrs left)', urgent: false, expired: false }
  const diffMs = new Date(holdUntil).getTime() - nowMs
  if (Number.isNaN(diffMs)) return { label: 'Ready to Pickup (48 hrs left)', urgent: false, expired: false }
  if (diffMs <= 0) return { label: 'Pickup window expired', urgent: true, expired: true }
  const totalMins = Math.ceil(diffMs / 60000)
  const hrs = Math.floor(totalMins / 60)
  const mins = totalMins % 60
  if (hrs >= 1) {
    return {
      label: `Ready to Pickup (${hrs} ${hrs === 1 ? 'hr' : 'hrs'} left)`,
      urgent: hrs < 12,
      expired: false,
    }
  }
  return {
    label: `Ready to Pickup (${mins} min left)`,
    urgent: true,
    expired: false,
  }
}

function getInitials(name) {
  const cleaned = String(name || '').trim()
  if (!cleaned) return 'LM'
  return cleaned
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
}

export function ReservationsPage({
  profile,
  onOpenBook,
  onOpenQueue,
  onOpenMembership,
  onSwitchToWishlist,
  onBrowseCatalog,
  onCountChange,
}) {
  const { canReserve } = useCart()
  const cachedReservations = profile?.id ? getCachedView(`reader:reservations:${profile.id}`) : undefined
  const [reservations, setReservations] = useState(() => cachedReservations || [])
  const [loading, setLoading] = useState(() => cachedReservations === undefined)
  const [toast, setToast] = useState(null)
  const [cancelTarget, setCancelTarget] = useState(null)
  const [cancellingId, setCancellingId] = useState(null)
  const [showPast, setShowPast] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(() => setToast(null), 4000)
    return () => window.clearTimeout(timer)
  }, [toast])

  const loadReservations = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        setReservations([])
        onCountChange?.(0)
        return
      }

      const { data, error } = await supabase
        .from('reservations')
        .select(`
          id,
          book_id,
          copy_id,
          queue_position,
          status,
          hold_until,
          pickup_code,
          created_at,
          copies (
            id,
            barcode
          ),
          books (
            id,
            title,
            authors,
            cover_path,
            collection,
            shelf_location,
            queue_length,
            available_copies,
            total_copies
          )
        `)
        .eq('uid', user.id)
        .order('created_at', { ascending: false })

      if (error) throw error
      const rows = data || []
      setCachedView(`reader:reservations:${user.id}`, rows)
      setReservations(rows)
      const activeCount = rows.filter((r) => r.status === 'ready_for_pickup' || r.status === 'waiting').length
      onCountChange?.(activeCount)
    } catch (err) {
      console.error('Error loading reservations:', err)
    } finally {
      setLoading(false)
    }
  }, [onCountChange])

  useEffect(() => {
    const hasCache = Boolean(profile?.id && getCachedView(`reader:reservations:${profile.id}`) !== undefined)
    const t = window.setTimeout(() => {
      loadReservations({ silent: hasCache })
    }, 0)
    return () => window.clearTimeout(t)
  }, [loadReservations, profile?.id])

  // Real-time reservation updates (UC-14 §3.3)
  useEffect(() => {
    if (!profile?.id) return undefined
    const channel = supabase
      .channel(`reader-reservations-${profile.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservations', filter: `uid=eq.${profile.id}` },
        () => {
          loadReservations({ silent: true })
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [profile?.id, loadReservations])

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return
    setCancellingId(cancelTarget.id)
    try {
      const response = await api.invoke('cancel-reservation', {
        reservation_id: cancelTarget.id,
        reason: 'Student cancelled the request',
      })
      if (!response?.success) throw new Error(response?.message || 'Unable to cancel reservation.')
      setCancelTarget(null)
      setToast({ type: 'success', text: 'Reservation cancelled. No strike was recorded.' })
      await loadReservations({ silent: true })
    } catch (err) {
      setToast({ type: 'error', text: err?.message || 'Unable to cancel reservation.' })
    } finally {
      setCancellingId(null)
    }
  }

  const readyItems = reservations.filter((r) => r.status === 'ready_for_pickup')
  const waitingItems = reservations.filter((r) => r.status === 'waiting')
  const activeItems = [...readyItems, ...waitingItems]
  const pastItems = reservations.filter((r) => r.status !== 'ready_for_pickup' && r.status !== 'waiting')

  const isBanned = Boolean(
    profile?.reservation_ban_until && new Date(profile.reservation_ban_until).getTime() > nowMs,
  )

  if (!loading && !canReserve && activeItems.length === 0) {
    return (
      <div className="sh-res-list">
        <div className="sh-res-gate-card sh-reveal">
          <span className="sh-res-gate-badge">Premium Membership</span>
          <h3>Reservations are exclusive to library members</h3>
          <p>
            Upgrade to a Premium membership to join FIFO reservation queues when all copies are checked out, receive priority 48-hour counter holds, and hold up to 3 active reservations at once.
          </p>
          <div className="sh-res-gate-actions">
            {onOpenMembership && (
              <button
                type="button"
                className="sh-res-btn-primary"
                style={{ height: '40px', padding: '0 18px' }}
                onClick={onOpenMembership}
              >
                Become a Member
              </button>
            )}
            {onSwitchToWishlist && (
              <button
                type="button"
                className="sh-btn-outline"
                style={{ height: '40px', padding: '0 16px' }}
                onClick={onSwitchToWishlist}
              >
                Use Wishlist Instead
              </button>
            )}
          </div>
        </div>

        {pastItems.length > 0 && (
          <div className="sh-res-past-section">
            <button
              type="button"
              className="sh-res-past-toggle"
              onClick={() => setShowPast((v) => !v)}
              aria-expanded={showPast}
            >
              <span>Past Reservations ({pastItems.length})</span>
              <ChevronDownIcon size={16} rotated={showPast} />
            </button>
            {showPast && (
              <div className="sh-res-past-list sh-stagger">
                {pastItems.map((res) => (
                  <div key={res.id} className="sh-res-past-row">
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ display: 'block', fontSize: '14px', color: '#241e19' }}>
                        {res.books?.title || 'Book'}
                      </strong>
                      <span style={{ fontSize: '12px', color: '#7c736a' }}>
                        Reserved {formatDate(res.created_at)}
                      </span>
                    </div>
                    <span className="sh-res-pill muted" style={{ textTransform: 'capitalize' }}>
                      {String(res.status || '').replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div>
      {isBanned && (
        <div className="sh-res-alert" role="alert">
          <strong>Reservation privileges temporarily suspended</strong>
          Suspended until {formatDate(profile.reservation_ban_until)} due to 3 uncollected pickup strikes.
        </div>
      )}

      {!loading && (activeItems.length > 0 || Number(profile?.reservation_strikes || 0) > 0) && (
        <div className="sh-res-meta-bar">
          <span>
            <strong>{activeItems.length}</strong> of {MAX_ACTIVE_RESERVATIONS} active reservations
          </span>
          {Number(profile?.reservation_strikes || 0) > 0 && (
            <span style={{ color: 'var(--error-red)', fontWeight: 600 }}>
              {profile.reservation_strikes} / 3 strikes
            </span>
          )}
        </div>
      )}

      {loading ? (
        <div className="sh-res-list">
          {[1, 2].map((i) => (
            <div key={i} className="sh-res-card" aria-busy="true">
              <div className="sh-skeleton" style={{ width: '78px', height: '112px', borderRadius: '10px', flexShrink: 0 }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div className="sh-skeleton" style={{ width: '52%', height: '22px', borderRadius: '999px' }} />
                <div className="sh-skeleton" style={{ width: '78%', height: '18px' }} />
                <div className="sh-skeleton" style={{ width: '44%', height: '14px' }} />
                <div className="sh-skeleton" style={{ width: '100%', height: '34px', marginTop: '6px' }} />
              </div>
            </div>
          ))}
        </div>
      ) : activeItems.length === 0 ? (
        <div className="sh-res-gate-card sh-reveal">
          <h3>No active reservations</h3>
          <p>
            When all copies of a book are checked out, open its detail page and tap <strong>Reserve Book</strong> to join the FIFO waiting queue.
          </p>
          {onBrowseCatalog && (
            <div className="sh-res-gate-actions">
              <button
                type="button"
                className="sh-res-btn-primary"
                style={{ height: '40px', padding: '0 18px' }}
                onClick={onBrowseCatalog}
              >
                Browse Catalog
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="sh-res-list sh-stagger">
          {activeItems.map((res) => {
            const book = res.books
            const isReady = res.status === 'ready_for_pickup'
            const holdInfo = isReady ? formatHoldRemaining(res.hold_until, nowMs) : null
            const bookId = book?.id || res.book_id
            const authorText = Array.isArray(book?.authors) && book.authors.length > 0
              ? book.authors.join(', ')
              : 'Library Collection'
            const copyBarcode = res.copies?.barcode || book?.shelf_location || 'Main Library Desk'

            return (
              <article key={res.id} className="sh-res-card">
                <button
                  type="button"
                  className="sh-res-cover"
                  onClick={() => bookId && onOpenBook?.(bookId)}
                  aria-label={`View ${book?.title || 'book'}`}
                >
                  <BookCoverImage
                    coverPath={book?.cover_path}
                    alt={book?.title || ''}
                    fallback={<ShelfBookLogo size={34} color="rgba(255,255,255,0.9)" />}
                  />
                </button>

                <div className="sh-res-body">
                  <div className="sh-res-pills">
                    {isReady ? (
                      <span className={`sh-res-pill ${holdInfo?.urgent ? 'ready-urgent' : 'ready'}`}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm-1.2 14.3L7 12.5l1.4-1.4 2.4 2.4 5-5 1.4 1.4Z" />
                        </svg>
                        {holdInfo?.label}
                      </span>
                    ) : (
                      <span className="sh-res-pill waiting">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="12" cy="12" r="9" />
                          <line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />
                        </svg>
                        All Copies Checked Out
                      </span>
                    )}
                    {book?.collection === 'premium' && (
                      <span className="sh-res-badge-premium">Premium</span>
                    )}
                  </div>

                  <button
                    type="button"
                    className="sh-res-title"
                    onClick={() => bookId && onOpenBook?.(bookId)}
                  >
                    {book?.title || 'Reserved Book'}
                  </button>
                  <div className="sh-res-author">{authorText}</div>

                  {isReady ? (
                    <div className="sh-res-shelf-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span className="sh-res-shelf-chip" title="Assigned copy barcode">{copyBarcode}</span>
                        {res.pickup_code && (
                          <span className="sh-res-shelf-chip" title="Counter pickup code">
                            Pickup: {res.pickup_code}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="sh-res-link-cancel"
                        disabled={cancellingId === res.id}
                        onClick={() => setCancelTarget(res)}
                      >
                        Cancel Hold
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="sh-res-position">
                        You are #{res.queue_position || 1} in queue
                        {Number(book?.queue_length || 0) > 0 && (
                          <span style={{ color: '#7c736a', fontWeight: 500 }}>
                            {' '}· {Math.min(MAX_QUEUE_DEPTH, Number(book.queue_length))}/{MAX_QUEUE_DEPTH} waiting
                          </span>
                        )}
                      </div>
                      <div className="sh-res-actions">
                        <button
                          type="button"
                          className="sh-res-btn-primary"
                          onClick={() =>
                            onOpenQueue?.({
                              id: bookId,
                              title: book?.title || 'Book Queue',
                              authors: book?.authors || [],
                              cover_path: book?.cover_path || null,
                              myPosition: res.queue_position || 1,
                              totalQueue: Math.max(Number(book?.queue_length || 0), Number(res.queue_position || 1)),
                            })
                          }
                        >
                          View Queue
                        </button>
                        <button
                          type="button"
                          className="sh-res-btn-cancel"
                          disabled={cancellingId === res.id}
                          onClick={() => setCancelTarget(res)}
                        >
                          {cancellingId === res.id ? 'Cancelling…' : 'Cancel'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {pastItems.length > 0 && (
        <div className="sh-res-past-section">
          <button
            type="button"
            className="sh-res-past-toggle"
            onClick={() => setShowPast((v) => !v)}
            aria-expanded={showPast}
          >
            <span>Past Reservations ({pastItems.length})</span>
            <ChevronDownIcon size={16} rotated={showPast} />
          </button>
          {showPast && (
            <div className="sh-res-past-list sh-stagger">
              {pastItems.map((res) => (
                <div key={res.id} className="sh-res-past-row">
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: '14px', color: '#241e19' }}>
                      {res.books?.title || 'Book'}
                    </strong>
                    <span style={{ fontSize: '12px', color: '#7c736a' }}>
                      Reserved {formatDate(res.created_at)}
                    </span>
                  </div>
                  <span className="sh-res-pill muted" style={{ textTransform: 'capitalize' }}>
                    {String(res.status || '').replace(/_/g, ' ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* UC-14 §2.2.7 Cancel Reservation Confirmation Modal */}
      {cancelTarget && (
        <div
          className="sh-res-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Cancel reservation"
          onClick={() => !cancellingId && setCancelTarget(null)}
        >
          <div className="sh-res-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Cancel reservation?</h3>
            <p>
              Are you sure you want to cancel your reservation for{' '}
              <strong>{cancelTarget.books?.title || 'this book'}</strong>?
            </p>
            <ul className="sh-res-policy-list">
              <li>Cancelling voluntarily carries zero penalty and does not add a strike.</li>
              {cancelTarget.status === 'ready_for_pickup' ? (
                <li>Your held copy will be released immediately for the next reader in line.</li>
              ) : (
                <li>You will leave your #{cancelTarget.queue_position || 1} spot in the FIFO queue.</li>
              )}
            </ul>
            <div className="sh-res-modal-actions">
              <button
                type="button"
                className="sh-btn-outline"
                disabled={Boolean(cancellingId)}
                onClick={() => setCancelTarget(null)}
              >
                Keep Reservation
              </button>
              <button
                type="button"
                className="sh-btn-primary"
                style={{ backgroundColor: 'var(--error-red)' }}
                disabled={Boolean(cancellingId)}
                onClick={handleConfirmCancel}
              >
                {cancellingId ? 'Cancelling…' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className={`sh-toast ${toast.type === 'error' ? 'error' : ''}`} role="status">
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  )
}

export function ReservationQueueDetailPage({ bookInfo, profile, onBack }) {
  const bookId = bookInfo?.id || null
  const queueCacheKey = bookId ? `reader:queueDetail:${bookId}` : ''
  const cachedQueue = getCachedView(queueCacheKey)
  const [entries, setEntries] = useState(() => cachedQueue?.entries || [])
  const [bookMeta, setBookMeta] = useState(() => ({ ...(cachedQueue?.bookMeta || {}), ...(bookInfo || {}) }))
  const [avatarUrls, setAvatarUrls] = useState(() => cachedQueue?.avatarUrls || {})
  const [loading, setLoading] = useState(() => cachedQueue === undefined)

  const myPosition = bookInfo?.myPosition ?? null
  const totalQueue = bookInfo?.totalQueue ?? 0
  const myFullName = profile?.full_name || 'You'
  const myStudentId = profile?.student_id || 'MEMBER'

  const loadQueue = useCallback(async ({ silent = false } = {}) => {
    if (!bookId) return
    if (!silent && getCachedView(queueCacheKey) === undefined) setLoading(true)
    try {
      const { data, error } = await supabase.rpc('rpc_get_book_queue', {
        p_book_id: bookId,
      })
      if (!error && data?.success) {
        const list = Array.isArray(data.entries) ? data.entries : []
        setEntries(list)
        let nextBookMeta = bookInfo || null
        if (data.book) {
          nextBookMeta = { ...(bookInfo || {}), ...data.book }
          setBookMeta((prev) => ({ ...prev, ...data.book }))
        }
        // Resolve signed avatar URLs for members with avatar_path
        const paths = [...new Set(list.map((e) => e.avatar_path).filter(Boolean))]
        let resolvedAvatars = {}
        if (paths.length > 0) {
          const resolved = {}
          await Promise.all(
            paths.map(async (path) => {
              try {
                const { data: signed } = await supabase.storage.from('avatars').createSignedUrl(path, 900)
                if (signed?.signedUrl) resolved[path] = signed.signedUrl
              } catch {
                // fallback to initials
              }
            }),
          )
          resolvedAvatars = resolved
          setAvatarUrls(resolved)
        }
        setCachedView(queueCacheKey, { entries: list, bookMeta: nextBookMeta, avatarUrls: resolvedAvatars })
        return
      }
      throw error || new Error('Queue RPC unavailable')
    } catch {
      // Graceful fallback when migration 0030 hasn't been applied to local DB yet
      const total = Math.max(Number(totalQueue || 0), Number(myPosition || 0))
      const fallback = Array.from({ length: total }, (_, idx) => {
        const pos = idx + 1
        const isMe = Boolean(myPosition && pos === Number(myPosition))
        return {
          id: `slot-${pos}`,
          position: pos,
          is_me: isMe,
          full_name: isMe ? myFullName : `Member #${pos}`,
          student_id: isMe ? myStudentId : 'Queued Reader',
          avatar_path: null,
        }
      })
      setEntries(fallback)
    } finally {
      setLoading(false)
    }
  }, [bookId, bookInfo, myPosition, totalQueue, myFullName, myStudentId, queueCacheKey])

  useEffect(() => {
    const t = window.setTimeout(() => {
      loadQueue({ silent: getCachedView(queueCacheKey) !== undefined })
    }, 0)
    return () => window.clearTimeout(t)
  }, [loadQueue, queueCacheKey])

  useEffect(() => {
    if (!bookInfo?.id) return undefined
    const channel = supabase
      .channel(`book-queue-detail-${bookInfo.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservations', filter: `book_id=eq.${bookInfo.id}` },
        () => {
          loadQueue()
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [bookInfo?.id, loadQueue])

  return (
    <div className="sh-queue-screen">
      <header className="sh-queue-topbar">
        <div className="sh-queue-topbar-inner">
          <button
            type="button"
            className="sh-queue-back-btn"
            onClick={onBack}
            aria-label="Back to Wishlist & Reservation"
          >
            <BackArrowIcon size={21} color="#ffffff" />
          </button>
          <div className="sh-queue-topbar-title">Wishlist &amp; Reservation</div>
          <span aria-hidden="true" />
        </div>
      </header>

      <main className="sh-queue-content">
        <div className="sh-queue-book-header">
          <div className="sh-queue-book-cover">
            <BookCoverImage
              coverPath={bookMeta?.cover_path}
              alt={bookMeta?.title || ''}
              fallback={<ShelfBookLogo size={26} color="rgba(255,255,255,0.9)" />}
            />
          </div>
          <div className="sh-queue-book-copy">
            <h1 className="sh-queue-heading">Currently Queueing</h1>
            <p className="sh-queue-sub">
              {bookMeta?.title ? `${bookMeta.title} · ` : ''}
              {entries.length} of {MAX_QUEUE_DEPTH} in queue
            </p>
          </div>
        </div>

        {loading ? (
          <div className="sh-queue-stack">
            {[1, 2, 3].map((i) => (
              <div key={i} className="sh-queue-member-card" aria-busy="true">
                <div className="sh-skeleton" style={{ width: '56px', height: '56px', borderRadius: '10px', flexShrink: 0 }} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="sh-skeleton" style={{ width: '42%', height: '16px' }} />
                  <div className="sh-skeleton" style={{ width: '32%', height: '22px', borderRadius: '6px' }} />
                </div>
              </div>
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="sh-res-gate-card sh-reveal">
            <h3>Queue is currently empty</h3>
            <p>There are no readers currently waiting in line for this title.</p>
          </div>
        ) : (
          <div className="sh-queue-stack sh-stagger">
            {entries.map((entry) => {
              const avatarSrc = entry.avatar_path ? avatarUrls[entry.avatar_path] : ''
              return (
                <div
                  key={entry.id}
                  className={`sh-queue-member-card ${entry.is_me ? 'is-me' : ''}`}
                >
                  <div className="sh-queue-avatar">
                    {avatarSrc ? (
                      <img src={avatarSrc} alt={entry.is_me ? 'Your avatar' : entry.full_name} />
                    ) : (
                      <span>{getInitials(entry.full_name)}</span>
                    )}
                  </div>
                  <div className="sh-queue-member-info">
                    <div className="sh-queue-member-name-row">
                      <span className="sh-queue-member-name">
                        {entry.is_me ? 'You' : entry.full_name}
                      </span>
                      <span className="sh-queue-pos-tag">#{entry.position}</span>
                    </div>
                    <span className="sh-queue-id-pill">{entry.student_id || 'MEMBER'}</span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}
