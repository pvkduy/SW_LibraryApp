import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { api } from '../../../lib/api'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { useCart } from './useCart'
import { BOOK_SAFE_COLUMNS, BOOK_SAFE_COLUMNS_WITH_PAGES } from './cartHelpers'
import {
  BackArrowIcon,
  CartIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  CloseXIcon,
  HeartIcon,
  InfoIcon,
  ShelfBookLogo,
  StarIcon,
} from './CatalogIcons'
import { formatDate } from '../../../lib/dateFormat'
import { BookDetailSkeleton } from '../components/ReaderSkeletons'
import { BookCoverImage } from '../components/BookCoverImage'
import './catalog.css'
import '../reservations/reservations.css'

/**
 * Figma Screen 3 (Book Detail) + Screen 4 (Add book to cart - Select Variant Sheet).
 * Implements R-09, UC-06, UC-08, UC-09 (FR-SRCH-05, FR-SRCH-06, FR-CART-01, SC-004).
 */
export function BookDetailPage({
  bookId,
  profile,
  onBack,
  onOpenCart,
  onNavigateLoans,
  onNavigateFines,
  onNavigateWishlist,
  onNavigateReservations,
  onNavigateMembership,
  onOpenQueueDetail,
  onSuggestBook,
}) {
  const {
    cartItems,
    cartCount,
    wishlistIds,
    activeLoansCount,
    activeLoanBookIds,
    maxItems,
    canReserve,
    addToCart,
    toggleWishlist,
    refreshCartState,
  } = useCart()

  const profileId = profile?.id || null
  const detailCacheKey = bookId ? `reader:bookDetail:${bookId}:${profileId || 'anon'}` : ''
  const initialDetail = getCachedView(detailCacheKey)

  const [book, setBook] = useState(() => initialDetail?.book ?? null)
  const [copies, setCopies] = useState(() => initialDetail?.copies ?? [])
  const [reviews, setReviews] = useState(() => initialDetail?.reviews ?? [])
  const [reviewsTotalCount, setReviewsTotalCount] = useState(
    () => initialDetail?.reviewsTotalCount ?? initialDetail?.reviews?.length ?? 0,
  )
  const [myReservations, setMyReservations] = useState(() => initialDetail?.myReservations ?? [])
  const [loading, setLoading] = useState(() => !initialDetail)
  const [notFound, setNotFound] = useState(false)
  const [expandedSynopsis, setExpandedSynopsis] = useState(false)
  const [synopsisOverflows, setSynopsisOverflows] = useState(false)
  const [expandedToc, setExpandedToc] = useState(false)
  const [blockAlertCollapsed, setBlockAlertCollapsed] = useState(false)
  const [blockAlertPhase, setBlockAlertPhase] = useState('idle') // 'idle' | 'collapsing' | 'expanding'
  const [showVariantSheet, setShowVariantSheet] = useState(false)
  const [showReserveConfirm, setShowReserveConfirm] = useState(false)
  const [selectedCopyId, setSelectedCopyId] = useState(() => (
    initialDetail?.copies?.find((c) => c.status === 'available')?.id ?? null
  ))
  const [actionToast, setActionToast] = useState(null)
  const [heartPopping, setHeartPopping] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [nowMs] = useState(() => Date.now())
  const prevAvailableRef = useRef(
    initialDetail?.copies ? initialDetail.copies.filter((c) => c.status === 'available').length : null,
  )
  const synopsisRef = useRef(null)
  const alertAnimTimerRef = useRef(null)
  const heartTimerRef = useRef(null)

  const loadBookDetail = useCallback(async ({ silent = false } = {}) => {
    if (!bookId) return
    const hasCached = Boolean(getCachedView(detailCacheKey))
    if (!silent && !hasCached) setLoading(true)
    setNotFound(false)

    try {
      let { data: bookRow, error: bookErr } = await supabase
        .from('books')
        .select(BOOK_SAFE_COLUMNS_WITH_PAGES)
        .eq('id', bookId)
        .eq('status', 'active')
        .single()

      // Fallback if migration 0005 (`pages` column) has not been applied yet
      if (bookErr && String(bookErr.message || '').toLowerCase().includes('pages')) {
        const retry = await supabase
          .from('books')
          .select(BOOK_SAFE_COLUMNS)
          .eq('id', bookId)
          .eq('status', 'active')
          .single()
        bookRow = retry.data
        bookErr = retry.error
      }

      if (bookErr || !bookRow) {
        setNotFound(true)
        setLoading(false)
        return
      }
      setBook(bookRow)

      const [{ data: copyRows }, { data: reviewRows, count: reviewCountExact }, { data: myResRows }] = await Promise.all([
        supabase
          .from('copies')
          .select('id, barcode, status, shelf_location, condition, held_until')
          .eq('book_id', bookId)
          .neq('status', 'retired')
          .order('barcode', { ascending: true }),
        supabase
          .from('book_reviews')
          .select('id, rating, headline, comment, created_at, profiles ( full_name )', { count: 'exact' })
          .eq('book_id', bookId)
          .order('created_at', { ascending: false })
          .limit(100),
        profileId
          ? supabase
              .from('reservations')
              .select('id, book_id, status, queue_position, hold_until')
              .eq('uid', profileId)
              .in('status', ['waiting', 'ready_for_pickup'])
          : Promise.resolve({ data: [] }),
      ])

      const activeCopies = copyRows || []
      const nextAvailCount = activeCopies.filter((c) => c.status === 'available').length
      if (prevAvailableRef.current !== null && prevAvailableRef.current > 0 && nextAvailCount === 0) {
        setShowVariantSheet(false)
        setActionToast({
          type: 'error',
          text: 'Stock updated: The last available copy of this title was just claimed by another patron.',
        })
      }
      prevAvailableRef.current = nextAvailCount
      setCopies(activeCopies)
      const firstAvail = activeCopies.find((c) => c.status === 'available')
      setSelectedCopyId((prev) =>
        activeCopies.some((c) => c.id === prev && c.status === 'available')
          ? prev
          : firstAvail?.id ?? null,
      )
      const nextReviews = reviewRows || []
      const nextReviewsTotal = typeof reviewCountExact === 'number' ? reviewCountExact : nextReviews.length
      const nextMyRes = myResRows || []
      setReviews(nextReviews)
      setReviewsTotalCount(nextReviewsTotal)
      setMyReservations(nextMyRes)
      setCachedView(detailCacheKey, {
        book: bookRow,
        copies: activeCopies,
        reviews: nextReviews,
        reviewsTotalCount: nextReviewsTotal,
        myReservations: nextMyRes,
      })
    } catch {
      if (!getCachedView(detailCacheKey)) setNotFound(true)
    } finally {
      setLoading(false)
    }
  }, [bookId, profileId, detailCacheKey])

  useEffect(() => {
    const t = window.setTimeout(() => {
      loadBookDetail({ silent: Boolean(getCachedView(detailCacheKey)) })
    }, 0)
    return () => window.clearTimeout(t)
  }, [loadBookDetail, detailCacheKey])

  // Real-time availability & queue subscription (FR-SRCH-05, UC-14 §3.3)
  useEffect(() => {
    if (!bookId) return
    const channel = supabase
      .channel(`book-copies-${bookId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'copies', filter: `book_id=eq.${bookId}` },
        () => {
          loadBookDetail({ silent: true })
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservations', filter: `book_id=eq.${bookId}` },
        () => {
          loadBookDetail()
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [bookId, loadBookDetail])

  const availableCopies = useMemo(
    () => copies.filter((c) => c.status === 'available'),
    [copies],
  )
  const circulatingCopiesCount = useMemo(
    () => copies.filter((c) => c.status !== 'retired' && c.status !== 'lost').length,
    [copies],
  )
  const onLoanCount = useMemo(
    () => copies.filter((c) => c.status === 'borrowed' || c.status === 'held').length,
    [copies],
  )
  const totalCopiesCount = copies.length > 0 ? copies.length : book?.total_copies ?? 0
  const onShelfCount = copies.length > 0 ? availableCopies.length : book?.available_copies ?? 0

  const isWishlisted = book ? wishlistIds.includes(book.id) : false
  const isInCart = book ? cartItems.some((c) => c.book_id === book.id) : false
  const isAlreadyBorrowed = book ? activeLoanBookIds.includes(book.id) : false
  const myBookReservation = useMemo(
    () => (book ? myReservations.find((r) => r.book_id === book.id) || null : null),
    [book, myReservations],
  )
  const myActiveReservationCount = myReservations.length
  const bookQueueLength = Math.max(
    Number(book?.queue_length || 0),
    myBookReservation?.status === 'waiting' ? Number(myBookReservation.queue_position || 1) : 0,
  )
  const isReservationBanned = Boolean(
    profile?.reservation_ban_until && new Date(profile.reservation_ban_until).getTime() > nowMs,
  )
  const isNonCirculating = copies.length > 0
    ? circulatingCopiesCount === 0
    : totalCopiesCount === 0

  // Plain-language blocking reason check (FR-SRCH-05, UC-09, UC-14)
  const blockInfo = useMemo(() => {
    if (!book) return null
    if (profile?.status === 'restricted') {
      const hasUnpaidDebt = Number(profile?.debt_outstanding || 0) > 0
      return {
        kind: 'restricted',
        title: hasUnpaidDebt ? 'Account Restricted' : 'Pending Account Restoration',
        reason: hasUnpaidDebt
          ? 'Account restricted — settle unresolved fees first.'
          : 'All fines settled — awaiting librarian verification to restore borrowing.',
        infoOnly: false,
      }
    }
    if ((profile?.debt_outstanding || 0) > 0) {
      return {
        kind: 'debt',
        title: 'Account under Debt Hold',
        reason: `Outstanding balance (${profile.debt_outstanding.toLocaleString('vi-VN')}₫) blocks borrowing and reservations.`,
        infoOnly: false,
      }
    }
    if (isAlreadyBorrowed) {
      return {
        kind: 'already_borrowed',
        title: 'Already Borrowed',
        reason: 'You already have an active loan or pickup request for this book.',
        infoOnly: true,
      }
    }
    if (onShelfCount > 0) {
      if (isInCart) {
        return {
          kind: 'in_cart',
          title: 'In Cart',
          reason: 'Already in your borrowing cart.',
          infoOnly: true,
        }
      }
      if (activeLoansCount + cartItems.length >= maxItems) {
        return {
          kind: 'borrow_limit',
          title: 'Borrowing Limit Reached',
          reason: `You have reached your limit of ${maxItems} items.`,
          infoOnly: false,
        }
      }
      return null
    }

    // Out of stock -> UC-14 reservation eligibility checks (POL-07 precedence)
    if (myBookReservation) return null
    if (isReservationBanned) {
      return {
        kind: 'reservation_ban',
        title: 'Reservation Privileges Suspended',
        reason: `Suspended until ${formatDate(profile.reservation_ban_until)} due to 3 uncollected pickup strikes.`,
        infoOnly: false,
      }
    }
    if (!canReserve) {
      return {
        kind: 'not_member',
        title: 'Members-Only Feature',
        reason: 'Reservations are exclusive to library members. Upgrade to Premium or use Wishlist for free availability alerts.',
        infoOnly: true,
      }
    }
    if (isNonCirculating) {
      return {
        kind: 'non_circulating',
        title: 'Not Currently Circulating',
        reason: 'All copies of this title are retired or lost. You may submit an acquisition suggestion instead.',
        infoOnly: true,
      }
    }
    if (myActiveReservationCount >= 3) {
      return {
        kind: 'res_limit',
        title: 'Reservation Limit Reached',
        reason: 'You have reached your limit of 3 concurrent active reservations. Cancel an existing reservation to join this queue.',
        infoOnly: false,
      }
    }
    if (bookQueueLength >= 5) {
      return {
        kind: 'queue_full',
        title: 'Reservation Queue Full',
        reason: 'Reservation queue is full (5/5 members in line). Check back later or add to your wishlist.',
        infoOnly: true,
      }
    }
    return null
  }, [
    book,
    profile,
    isAlreadyBorrowed,
    onShelfCount,
    isInCart,
    activeLoansCount,
    cartItems.length,
    maxItems,
    myBookReservation,
    isReservationBanned,
    canReserve,
    isNonCirculating,
    myActiveReservationCount,
    bookQueueLength,
  ])

  const blockReason = blockInfo?.reason || null

  const handleToggleWishlist = async () => {
    if (!book) return
    if (profile?.status === 'restricted') {
      setActionToast({
        type: 'error',
        text: 'Your account is restricted. Wishlist and notification features are unavailable until restrictions are resolved.',
      })
      return
    }
    const res = await toggleWishlist(book.id)
    if (res.ok && res.wishlisted) {
      if (heartTimerRef.current) window.clearTimeout(heartTimerRef.current)
      setHeartPopping(false)
      window.requestAnimationFrame(() => {
        setHeartPopping(true)
        heartTimerRef.current = window.setTimeout(() => setHeartPopping(false), 460)
      })
    }
    setActionToast({
      type: res.ok ? 'success' : 'error',
      text: res.ok
        ? res.wishlisted
          ? 'Added to wishlist. You will be notified when copies are available!'
          : 'Removed from your wishlist.'
        : res.error,
      showWishlistLink: !res.ok && String(res.error || '').toLowerCase().includes('50'),
    })
  }

  const handleOpenAddSheet = () => {
    if (blockReason) {
      setActionToast({ type: 'error', text: blockReason })
      return
    }
    if (availableCopies.length === 0) return
    if (!selectedCopyId) setSelectedCopyId(availableCopies[0].id)
    setShowVariantSheet(true)
  }

  const handleConfirmVariant = async () => {
    if (!book) return
    setSubmitting(true)
    const chosenCopy = availableCopies.find((c) => c.id === selectedCopyId) || availableCopies[0] || null
    const res = await addToCart(book, chosenCopy, 7)
    setSubmitting(false)
    setShowVariantSheet(false)
    if (res.ok) {
      setActionToast({
        type: 'success',
        text: `Added "${book.title}" (${chosenCopy?.barcode || 'Copy'}) to cart!`,
        showCartLink: true,
      })
    } else {
      setActionToast({ type: 'error', text: res.error })
    }
  }

  const handleReserveBook = async () => {
    if (!book) return
    setSubmitting(true)
    setActionToast(null)
    try {
      const data = await api.invoke('reserve-book', { book_id: book.id })
      if (!data?.success) throw new Error(data?.message || 'Could not place reservation.')
      setShowReserveConfirm(false)
      setActionToast({
        type: 'success',
        text: data.message || `Reservation placed! You are #${data.queue_position || 1} in line.`,
        showReservationsLink: true,
      })
      await Promise.all([loadBookDetail(), refreshCartState?.()])
    } catch (err) {
      setShowReserveConfirm(false)
      setActionToast({ type: 'error', text: err.message || 'Reservation failed.' })
    } finally {
      setSubmitting(false)
    }
  }

  // Derive rating stats strictly from actual book_reviews rows so titles
  // with zero reviews never display stale or placeholder rating totals.
  const reviewCount = reviews.length === 0 ? 0 : Math.max(reviews.length, reviewsTotalCount)
  const reviewAvg = useMemo(() => {
    if (reviewCount === 0 || reviews.length === 0) return null
    if (reviews.length >= reviewCount) {
      const total = reviews.reduce((sum, r) => sum + Number(r.rating || 0), 0)
      return total / reviews.length
    }
    const persistedAvg = Number(book?.rating_avg || 0)
    if (persistedAvg > 0) return persistedAvg
    const total = reviews.reduce((sum, r) => sum + Number(r.rating || 0), 0)
    return total / reviews.length
  }, [reviews, reviewCount, book?.rating_avg])
  const hasReviews = reviewCount > 0 && reviewAvg !== null

  // Review distribution percentages (5..1)
  const ratingDistribution = useMemo(() => {
    if (reviews.length === 0) {
      return [5, 4, 3, 2, 1].map((star) => ({ star, pct: 0 }))
    }
    return [5, 4, 3, 2, 1].map((star) => {
      const count = reviews.filter((r) => Number(r.rating) === star).length
      return { star, pct: Math.round((count / reviews.length) * 100) }
    })
  }, [reviews])

  const synopsisText = book?.description || 'No synopsis available for this title.'

  useEffect(() => {
    setExpandedSynopsis(false)
    setBlockAlertCollapsed(false)
    setBlockAlertPhase('idle')
    setActionToast(null)
  }, [bookId])

  useEffect(() => () => {
    if (alertAnimTimerRef.current) window.clearTimeout(alertAnimTimerRef.current)
    if (heartTimerRef.current) window.clearTimeout(heartTimerRef.current)
  }, [])

  const toggleBlockAlert = (collapse) => {
    if (blockAlertPhase !== 'idle') return
    const reduced = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    if (reduced) {
      setBlockAlertCollapsed(collapse)
      return
    }
    setBlockAlertPhase(collapse ? 'collapsing' : 'expanding')
    alertAnimTimerRef.current = window.setTimeout(() => {
      setBlockAlertCollapsed(collapse)
      setBlockAlertPhase('idle')
    }, collapse ? 150 : 120)
  }

  useEffect(() => {
    if (!actionToast) return undefined
    const timer = window.setTimeout(() => setActionToast(null), 4500)
    return () => window.clearTimeout(timer)
  }, [actionToast])

  useEffect(() => {
    const el = synopsisRef.current
    if (!el) return
    const measure = () => {
      const lineHeight = parseFloat(window.getComputedStyle(el).lineHeight) || 21.6
      setSynopsisOverflows(el.scrollHeight > lineHeight * 3 + 2)
    }
    measure()
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure)
      ro.observe(el)
      return () => ro.disconnect()
    }
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [synopsisText, expandedSynopsis, loading])

  return (
    <div className="sh-app-shell">
      {/* Top Brown Header matching Figma Screen 3 */}
      <header className="sh-topbar">
        <div className="sh-topbar-inner">
          <div className="sh-topbar-left">
            <button
              type="button"
              className="sh-icon-btn sh-icon-btn-ghost"
              onClick={onBack}
              aria-label="Back to catalog"
            >
              <BackArrowIcon size={22} />
            </button>
          </div>
          <div className="sh-topbar-center" onClick={onBack}>
            <ShelfBookLogo size={24} />
            <span>ShelfHelp</span>
          </div>
          <div className="sh-topbar-right">
            <button
              type="button"
              className="sh-icon-btn sh-icon-btn-ghost"
              onClick={onOpenCart}
              aria-label="Open borrowing cart"
            >
              <CartIcon size={22} />
              {cartCount > 0 && <span className="sh-cart-badge">{cartCount}</span>}
            </button>
          </div>
        </div>
      </header>

      <main className="sh-container sh-container-narrow">
        {loading ? (
          <BookDetailSkeleton />
        ) : notFound || !book ? (
          <div className="sh-card sh-reveal" style={{ textAlign: 'center', padding: '40px 20px' }}>
            <h3 style={{ margin: '0 0 8px' }}>Book Not Found (404)</h3>
            <p style={{ margin: '0 0 18px', fontSize: '13.5px', color: '#7c736a' }}>
              This title is unavailable or still in draft status.
            </p>
            <button type="button" className="sh-btn-primary" onClick={onBack}>
              Back to Catalogue
            </button>
          </div>
        ) : (
          <div className="sh-stagger">
            {/* Hero Card (Figma Screen 3) */}
            <section className="sh-detail-hero">
              <div className="sh-detail-cover">
                <BookCoverImage
                  coverPath={book.cover_path}
                  alt={book.title}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '12px' }}
                  fallback={<ShelfBookLogo size={38} color="rgba(255,255,255,0.88)" />}
                />
              </div>

              <div className="sh-detail-info">
                <div className="sh-detail-badges">
                  {book.collection === 'premium' && (
                    <span className="sh-badge-premium">Premium</span>
                  )}
                  {book.category && <span className="sh-badge-tag">{book.category}</span>}
                  {book.field && <span className="sh-badge-tag">{book.field}</span>}
                </div>
                <h1 className="sh-detail-title">{book.title}</h1>
                <p className="sh-detail-author">{book.authors?.join(', ') || 'Unknown Author'}</p>
                <p className="sh-detail-edition">
                  {book.publisher ? `${book.publisher} ` : ''}
                  {book.year ? `(${book.year})` : ''}
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                  {hasReviews ? (
                    <>
                      <StarIcon size={15} filled />
                      <strong>{reviewAvg.toFixed(1)}</strong>
                      <span style={{ color: '#82786e' }}>({reviewCount})</span>
                    </>
                  ) : (
                    <>
                      <StarIcon size={15} filled={false} color="#b5aaa0" />
                      <span style={{ color: '#82786e' }}>No ratings yet</span>
                    </>
                  )}
                  {book.collection === 'premium' && (
                    <span
                      style={{
                        marginLeft: 'auto',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        color: canReserve ? '#2e6930' : '#6e472a',
                      }}
                    >
                      {canReserve ? 'Free (Member)' : '5.000₫ / 7 days'}
                    </span>
                  )}
                </div>
              </div>
            </section>

            {/* Availability Status (Figma Screen 3) */}
            <section className="sh-card">
              <div className="sh-card-head">
                <h4>
                  <span
                    aria-hidden="true"
                    style={{
                      width: '9px',
                      height: '9px',
                      borderRadius: '50%',
                      backgroundColor: onShelfCount > 0 ? '#2e6930' : 'var(--error-red)',
                      flexShrink: 0,
                    }}
                  />
                  Availability Status
                </h4>
                <span className={`sh-status-pill ${onShelfCount > 0 ? 'available' : 'unavailable'}`}>
                  {onShelfCount > 0 ? 'Available for Loan' : 'All Copies On Loan'}
                </span>
              </div>
              <div className="sh-stat-grid-3">
                <div className="sh-stat-box">
                  <strong>{onShelfCount}</strong>
                  <span>On Shelf</span>
                </div>
                <div className="sh-stat-box">
                  <strong>{onLoanCount}</strong>
                  <span>On Loan</span>
                </div>
                <div className="sh-stat-box">
                  <strong>{totalCopiesCount}</strong>
                  <span>Total Copies</span>
                </div>
              </div>
              {(onShelfCount === 0 || bookQueueLength > 0 || myBookReservation) && (
                <div className="sh-detail-queue-strip">
                  <div className="sh-detail-queue-meta">
                    {myBookReservation ? (
                      myBookReservation.status === 'ready_for_pickup' ? (
                        <span className="sh-res-pill ready">Ready for Pickup</span>
                      ) : (
                        <span className="sh-res-pill waiting">
                          You are #{myBookReservation.queue_position || 1} in queue
                        </span>
                      )
                    ) : (
                      <span>
                        Reservation Queue: <strong>{Math.min(5, bookQueueLength)} / 5</strong> waiting
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    {bookQueueLength > 0 && onOpenQueueDetail && (
                      <button
                        type="button"
                        className="sh-detail-queue-link"
                        onClick={() =>
                          onOpenQueueDetail({
                            id: book.id,
                            title: book.title,
                            authors: book.authors || [],
                            cover_path: book.cover_path || null,
                            myPosition: myBookReservation?.status === 'waiting' ? myBookReservation.queue_position : null,
                            totalQueue: bookQueueLength,
                          })
                        }
                      >
                        View Queue
                      </button>
                    )}
                    {myBookReservation && onNavigateReservations && (
                      <button
                        type="button"
                        className="sh-detail-queue-link"
                        onClick={onNavigateReservations}
                      >
                        My Reservations
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Publication Details (Figma Screen 3) */}
            <section className="sh-card">
              <div className="sh-card-head">
                <h4>Publication Details</h4>
              </div>
              <div className="sh-pub-grid">
                <div className="sh-pub-item">
                  <small>Publisher</small>
                  <strong>{book.publisher || 'University Press'}</strong>
                </div>
                <div className="sh-pub-item">
                  <small>ISBN-13</small>
                  <strong>{book.isbn13 || book.isbn10 || 'N/A'}</strong>
                </div>
                <div className="sh-pub-item">
                  <small>Length</small>
                  <strong>{book.pages ? `${book.pages} Pages` : `${book.year || 'N/A'}`}</strong>
                </div>
                <div className="sh-pub-item">
                  <small>Language</small>
                  <strong>{book.language || 'English'}</strong>
                </div>
              </div>
            </section>

            {/* Overview & Synopsis (Figma Screen 3) */}
            <section className="sh-card">
              <div className="sh-card-head">
                <h4>Overview &amp; Synopsis</h4>
              </div>
              <p
                ref={synopsisRef}
                className={expandedSynopsis ? 'sh-synopsis' : 'sh-synopsis clamped'}
              >
                {synopsisText}
              </p>
              {synopsisOverflows && (
                <button
                  type="button"
                  onClick={() => setExpandedSynopsis((v) => !v)}
                  style={{
                    marginTop: '8px',
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: '#6e472a',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <span>{expandedSynopsis ? 'Show less' : 'Read more'}</span>
                  <ChevronDownIcon size={15} rotated={expandedSynopsis} />
                </button>
              )}

              {book.toc && (
                <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid #ede6db' }}>
                  <button
                    type="button"
                    onClick={() => setExpandedToc((v) => !v)}
                    aria-expanded={expandedToc}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: '#241e19',
                      fontSize: '13px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                    }}
                  >
                    <span>Table of Contents</span>
                    <span
                      style={{
                        color: '#6e472a',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <span>{expandedToc ? 'Hide' : 'Expand'}</span>
                      <ChevronDownIcon size={15} rotated={expandedToc} />
                    </span>
                  </button>
                  {expandedToc && (
                    <pre
                      style={{
                        margin: '10px 0 0',
                        fontFamily: 'inherit',
                        fontSize: '12.5px',
                        lineHeight: 1.65,
                        color: '#4d443d',
                        whiteSpace: 'pre-wrap',
                      }}
                    >
                      {book.toc}
                    </pre>
                  )}
                </div>
              )}
            </section>

            {/* Physical Copies List (Figma Screen 3) */}
            <section className="sh-card">
              <div className="sh-card-head">
                <h4>Copies</h4>
                <span style={{ fontSize: '12px', color: '#82786e' }}>
                  {copies.length} total registered
                </span>
              </div>
              {copies.length === 0 ? (
                <p style={{ margin: 0, fontSize: '13px', color: '#7c736a' }}>No physical copies registered yet.</p>
              ) : (
                copies.map((copy, index) => {
                  const statusClass =
                    copy.status === 'available'
                      ? 'available'
                      : copy.status === 'held'
                        ? 'held'
                        : 'on-loan'
                  const statusLabel =
                    copy.status === 'available'
                      ? '✓ Available'
                      : copy.status === 'held'
                        ? 'Held'
                        : 'On Loan'

                  return (
                    <div key={copy.id} className="sh-copy-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                        <span className="sh-copy-index">#{index + 1}</span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#241e19' }}>
                            {copy.barcode}
                          </div>
                          <div style={{ fontSize: '11.5px', color: '#7c736a' }}>
                            {copy.status === 'borrowed'
                              ? 'Currently checked out'
                              : copy.shelf_location || book.shelf_location || 'Main Library Shelf'}
                          </div>
                        </div>
                      </div>
                      <span className={`sh-status-pill ${statusClass}`}>{statusLabel}</span>
                    </div>
                  )
                })
              )}
            </section>

            {/* Reader Reviews (Figma Screen 3) */}
            <section className="sh-card">
              <div className="sh-card-head">
                <h4>Reader Reviews</h4>
                <span style={{ fontSize: '12px', color: '#82786e' }}>
                  {reviewCount === 1 ? '1 review' : `${reviewCount} reviews`}
                </span>
              </div>

              {!hasReviews ? (
                <div
                  style={{
                    textAlign: 'center',
                    padding: '18px 12px',
                    borderRadius: '12px',
                    background: '#faf8f5',
                    border: '1px dashed #e3d9cb',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '3px', marginBottom: '6px' }}>
                    {[1, 2, 3, 4, 5].map((s) => (
                      <StarIcon key={s} size={14} filled={false} color="#cfc5b9" />
                    ))}
                  </div>
                  <p style={{ margin: '0 0 4px', fontSize: '13.5px', fontWeight: 600, color: '#3b332c' }}>
                    No reader reviews yet for this title.
                  </p>
                  <p style={{ margin: 0, fontSize: '12px', color: '#82786e' }}>
                    Borrow and return this book to be the first to leave a rating and review.
                  </p>
                </div>
              ) : (
                <>
                  <div className="sh-review-summary">
                    <div className="sh-review-score">
                      <strong>{reviewAvg.toFixed(1)}</strong>
                      <div style={{ display: 'flex', justifyContent: 'center', gap: '2px', margin: '4px 0' }}>
                        {[1, 2, 3, 4, 5].map((s) => {
                          const filled = s <= Math.round(reviewAvg)
                          return (
                            <StarIcon
                              key={s}
                              size={12}
                              filled={filled}
                              color={filled ? '#d9822b' : '#cfc5b9'}
                            />
                          )
                        })}
                      </div>
                      <small style={{ fontSize: '11px', color: '#82786e' }}>
                        {reviewCount === 1 ? '1 review' : `${reviewCount} reviews`}
                      </small>
                    </div>

                    <div className="sh-review-bars">
                      {ratingDistribution.map((row) => (
                        <div key={row.star} className="sh-review-bar-row">
                          <span style={{ width: '18px' }}>{row.star}★</span>
                          <div className="sh-review-bar-track">
                            <div className="sh-review-bar-fill" style={{ width: `${row.pct}%` }} />
                          </div>
                          <span style={{ width: '32px', textAlign: 'right' }}>{row.pct}%</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {reviews.map((rev) => {
                    const name = rev.profiles?.full_name || 'ShelfHelp Reader'
                    const revRating = Math.max(0, Math.min(5, Number(rev.rating || 0)))
                    return (
                      <div
                        key={rev.id}
                        style={{
                          background: '#faf8f5',
                          border: '1px solid #ede6db',
                          borderRadius: '12px',
                          padding: '12px',
                          marginBottom: '8px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <span
                              style={{
                                width: '24px',
                                height: '24px',
                                borderRadius: '50%',
                                background: '#6e472a',
                                color: '#fff',
                                fontSize: '11px',
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {name[0]}
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <strong style={{ display: 'block', fontSize: '13px', lineHeight: 1.25 }}>{name}</strong>
                              {rev.created_at && (
                                <span style={{ fontSize: '11px', color: '#8c8277' }}>
                                  {formatDate(rev.created_at)}
                                </span>
                              )}
                            </div>
                          </div>
                          <div
                            aria-label={`Rated ${revRating} out of 5 stars`}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}
                          >
                            {[1, 2, 3, 4, 5].map((s) => {
                              const filled = s <= revRating
                              return (
                                <StarIcon
                                  key={s}
                                  size={11}
                                  filled={filled}
                                  color={filled ? '#d9822b' : '#cfc5b9'}
                                />
                              )
                            })}
                          </div>
                        </div>
                        {rev.headline && (
                          <strong style={{ display: 'block', margin: '4px 0 4px', fontSize: '13px', color: '#241e19' }}>
                            {rev.headline}
                          </strong>
                        )}
                        {rev.comment && (
                          <p style={{ margin: 0, fontSize: '12.5px', color: '#5b524a', lineHeight: 1.45 }}>
                            &ldquo;{rev.comment}&rdquo;
                          </p>
                        )}
                      </div>
                    )
                  })}
                </>
              )}
            </section>

          </div>
        )}
      </main>

      {/* Floating Action Toast + Collapsible Blocking / Debt Hold Alert right above sticky bar */}
      {book && (() => {
        const isRestricted = blockInfo?.kind === 'restricted'
        const hasDebt = blockInfo?.kind === 'debt'
        const showFloatingBlock = Boolean(blockInfo) && !(isInCart && blockInfo?.kind === 'in_cart')
        const isInfoOnly = Boolean(blockInfo?.infoOnly)
        const blockTitle = blockInfo?.title || 'Action Unavailable'
        const useClockIcon = hasDebt || blockInfo?.kind === 'reservation_ban'

        if (!actionToast && !showFloatingBlock) return null

        return (
          <div className="sh-floating-alert-wrap">
            <div className="sh-floating-alert-inner">
              {actionToast && (
                <div
                  className={`sh-floating-toast ${actionToast.type === 'error' ? 'is-error' : 'is-success'}`}
                  role={actionToast.type === 'error' ? 'alert' : 'status'}
                >
                  <div className="sh-floating-toast-copy">
                    {actionToast.type !== 'error' && <CheckCircleIcon size={18} color="#2e6930" />}
                    <span>{actionToast.text}</span>
                  </div>
                  {actionToast.showCartLink && (
                    <button type="button" className="sh-floating-toast-btn" onClick={onOpenCart}>
                      View Cart
                    </button>
                  )}
                  {actionToast.showWishlistLink && onNavigateWishlist && (
                    <button type="button" className="sh-floating-toast-btn" onClick={onNavigateWishlist}>
                      Manage Wishlist
                    </button>
                  )}
                  {actionToast.showReservationsLink && onNavigateReservations && (
                    <button type="button" className="sh-floating-toast-btn" onClick={onNavigateReservations}>
                      View Reservations
                    </button>
                  )}
                </div>
              )}

              {showFloatingBlock && (
                blockAlertCollapsed ? (
                  <button
                    type="button"
                    className={`sh-debt-alert-pill ${isInfoOnly ? 'is-info' : ''} ${blockAlertPhase === 'expanding' ? 'is-expanding' : ''}`}
                    onClick={() => toggleBlockAlert(false)}
                    aria-expanded="false"
                  >
                    {useClockIcon ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 7v6l4 2" />
                      </svg>
                    ) : (
                      <InfoIcon size={16} />
                    )}
                    <span>{blockTitle}</span>
                    <ChevronDownIcon size={15} rotated />
                  </button>
                ) : (
                  <section
                    className={`sh-debt-alert sh-debt-alert-floating ${isInfoOnly ? 'is-info' : ''} ${blockAlertPhase === 'collapsing' ? 'is-collapsing' : ''}`}
                    role="alert"
                  >
                    <span className="sh-debt-alert-icon" aria-hidden="true">
                      {useClockIcon ? (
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
                        <strong>{blockTitle}</strong>
                        <button
                          type="button"
                          className="sh-debt-alert-toggle"
                          onClick={() => toggleBlockAlert(true)}
                          aria-label="Collapse alert"
                          aria-expanded="true"
                        >
                          <ChevronDownIcon size={16} />
                        </button>
                      </div>
                      <p>{blockReason}</p>
                      {(
                        (isAlreadyBorrowed && onNavigateLoans) ||
                        (hasDebt && onNavigateFines) ||
                        (blockInfo?.kind === 'not_member' && onNavigateMembership) ||
                        (blockInfo?.kind === 'res_limit' && onNavigateReservations) ||
                        (blockInfo?.kind === 'non_circulating' && onSuggestBook)
                      ) && (
                        <div className="sh-debt-alert-actions">
                          {isAlreadyBorrowed && onNavigateLoans && (
                            <button type="button" className="sh-debt-alert-btn" onClick={onNavigateLoans}>
                              View My Loans
                            </button>
                          )}
                          {hasDebt && onNavigateFines && (
                            <button type="button" className="sh-debt-alert-btn" onClick={onNavigateFines}>
                              Pay Fines
                            </button>
                          )}
                          {blockInfo?.kind === 'not_member' && onNavigateMembership && (
                            <button type="button" className="sh-debt-alert-btn" onClick={onNavigateMembership}>
                              Become a Member
                            </button>
                          )}
                          {blockInfo?.kind === 'res_limit' && onNavigateReservations && (
                            <button type="button" className="sh-debt-alert-btn" onClick={onNavigateReservations}>
                              Manage Reservations
                            </button>
                          )}
                          {blockInfo?.kind === 'non_circulating' && onSuggestBook && (
                            <button
                              type="button"
                              className="sh-debt-alert-btn"
                              onClick={() =>
                                onSuggestBook({
                                  title: book.title || '',
                                  author: Array.isArray(book.authors) ? book.authors.join(', ') : '',
                                  isbn: book.isbn13 || book.isbn10 || '',
                                  reason: `Requesting new copies of "${book.title}" (currently not circulating).`,
                                })
                              }
                            >
                              Suggest Book
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </section>
                )
              )}
            </div>
          </div>
        )
      })()}

      {/* Sticky Bottom Action Bar (Figma Screen 3: ♡ Wishlist | Add to Cart / Reserve Book) */}
      {book && (() => {
        const canOpenCartFromCta = isInCart && profile?.status !== 'restricted' && (profile?.debt_outstanding || 0) <= 0 && !isAlreadyBorrowed
        return (
          <div className="sh-sticky-bar">
            <div className="sh-sticky-bar-inner">
              <button
                type="button"
                className={`sh-btn-outline ${isWishlisted ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={handleToggleWishlist}
              >
                <span className={`sh-heart-wrap ${heartPopping ? 'is-popping' : ''}`}>
                  <HeartIcon size={17} filled={isWishlisted} />
                </span>
                {isWishlisted ? 'Wishlisted' : 'Wishlist'}
              </button>

              {canOpenCartFromCta ? (
                <button
                  type="button"
                  className="sh-btn-primary"
                  style={{ flex: 1.4 }}
                  onClick={onOpenCart}
                >
                  <CartIcon size={17} />
                  View in Cart
                </button>
              ) : onShelfCount > 0 ? (
                <button
                  type="button"
                  className="sh-btn-primary"
                  style={{ flex: 1.4 }}
                  disabled={Boolean(blockReason) || submitting}
                  onClick={handleOpenAddSheet}
                >
                  <CartIcon size={17} />
                  {isInCart ? 'In Cart' : 'Add to Cart'}
                </button>
              ) : myBookReservation ? (
                <button
                  type="button"
                  className="sh-btn-primary"
                  style={{ flex: 1.4 }}
                  onClick={onNavigateReservations}
                >
                  {myBookReservation.status === 'ready_for_pickup'
                    ? 'Ready — View Pickup'
                    : `In Queue (#${myBookReservation.queue_position || 1})`}
                </button>
              ) : (
                <button
                  type="button"
                  className="sh-btn-primary"
                  style={{ flex: 1.4 }}
                  disabled={Boolean(blockReason) || submitting}
                  onClick={() => setShowReserveConfirm(true)}
                >
                  {submitting
                    ? 'Reserving…'
                    : blockInfo?.kind === 'queue_full'
                      ? 'Queue Full (5/5)'
                      : blockInfo?.kind === 'non_circulating'
                        ? 'Not Circulating'
                        : 'Reserve Book'}
                </button>
              )}
            </div>
          </div>
        )
      })()}

      {/* UC-14 §2.1 Step 5: Reservation Confirmation Modal */}
      {showReserveConfirm && book && (
        <div
          className="sh-res-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm book reservation"
          onClick={() => !submitting && setShowReserveConfirm(false)}
        >
          <div className="sh-res-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Reserve this book?</h3>
            <p>
              Join the FIFO reservation queue for <strong>{book.title}</strong>.
            </p>
            <ul className="sh-res-policy-list">
              <li>
                Estimated queue position: <strong>#{Math.min(5, bookQueueLength + 1)} in line</strong> ({Math.min(5, bookQueueLength)}/5 currently waiting).
              </li>
              <li>
                Once a copy is returned, it will be held for you at the counter for <strong>48 hours</strong> and you will be notified immediately.
              </li>
              <li>
                Failing to collect a held book within 48 hours records a strike (3 strikes trigger a 30-day reservation suspension). Cancelling voluntarily carries zero penalty.
              </li>
            </ul>
            <div className="sh-res-modal-actions">
              <button
                type="button"
                className="sh-btn-outline"
                disabled={submitting}
                onClick={() => setShowReserveConfirm(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="sh-btn-primary"
                disabled={submitting}
                onClick={handleReserveBook}
              >
                {submitting ? 'Placing Reservation…' : 'Confirm Reservation'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Figma Screen 4: Select Variant Bottom Sheet */}
      {showVariantSheet && (
        <div
          className="sh-sheet-overlay"
          onClick={() => setShowVariantSheet(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Select Variant"
        >
          <div className="sh-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="sh-sheet-header">
              <h3>Select Variant</h3>
              <button
                type="button"
                onClick={() => setShowVariantSheet(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6e665e', padding: 0, width: '32px', height: '32px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                aria-label="Close variant picker"
              >
                <CloseXIcon size={22} />
              </button>
            </div>

            <div style={{ maxHeight: '260px', overflowY: 'auto', marginBottom: '14px' }}>
              {availableCopies.map((copy) => {
                const isSelected = selectedCopyId === copy.id
                return (
                  <button
                    key={copy.id}
                    type="button"
                    className={`sh-variant-option ${isSelected ? 'selected' : ''}`}
                    onClick={() => setSelectedCopyId(copy.id)}
                  >
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#241e19' }}>
                        {copy.barcode}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#7c736a', marginTop: '2px' }}>
                        {copy.shelf_location || book?.shelf_location || 'Main Library Shelf'} • Condition: {copy.condition}
                      </div>
                    </div>
                    {isSelected && <CheckCircleIcon size={20} color="#6e472a" />}
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              className="sh-btn-primary"
              style={{ width: '100%' }}
              disabled={!selectedCopyId || submitting}
              onClick={handleConfirmVariant}
            >
              {submitting ? 'Adding...' : 'Confirm Selection'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
