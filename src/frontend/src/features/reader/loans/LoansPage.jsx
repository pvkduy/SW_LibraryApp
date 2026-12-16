import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { api } from '../../../lib/api'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate } from '../../../lib/dateFormat'
import { formatVnd } from '../catalog/cartHelpers'
import { FinesPage } from '../fines/FinesPage.jsx'
import { BookReviewPage } from './BookReviewPage.jsx'
import { LoansSkeleton } from '../components/ReaderSkeletons.jsx'
import { BookCoverImage } from '../components/BookCoverImage.jsx'
import { StarIcon } from '../catalog/CatalogIcons.jsx'

const DAILY_FINE_RATE = 5000
const LOST_CONVERSION_DAYS = 60

function getLostConversionDate(dueDate) {
  if (!dueDate) return null
  const due = new Date(dueDate)
  if (Number.isNaN(due.getTime())) return null
  return new Date(due.getTime() + LOST_CONVERSION_DAYS * 86400000)
}

const ACTIVE_STATUSES = ['borrowed', 'overdue']
const QUOTA_STATUSES = ['awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue']
const HISTORY_STATUSES = ['returned', 'lost']
const STATUS_LABELS = {
  awaiting_payment: 'Payment due',
  payment_failed: 'Payment failed',
  ready_for_pickup: 'Ready for pickup',
}

function getDaysRemaining(dueDate, now) {
  if (!dueDate) return null
  const due = new Date(dueDate)
  const today = new Date(now)
  if (Number.isNaN(due.getTime())) return null
  due.setHours(0, 0, 0, 0)
  today.setHours(0, 0, 0, 0)
  return Math.ceil((due.getTime() - today.getTime()) / 86400000)
}

export function LoansPage({ maxItems = 3, renewalsPerLoan = 1, renewalDays = 7, onProfileRefresh, profile, user, initialTab = 'active', finesInitialTab = 'unpaid', onTabChange, onFinesTabChange, onStartFineCheckout, onStartRenewalCheckout }) {
  const uid = user?.id || profile?.id || null
  const cacheKey = uid ? `reader:loans:${uid}` : ''
  const cachedLoans = getCachedView(cacheKey)
  const [loans, setLoans] = useState(() => cachedLoans || [])
  const [loading, setLoading] = useState(() => cachedLoans === undefined)
  const [localTab, setLocalTab] = useState(initialTab)
  const activeTab = onTabChange ? initialTab : localTab
  const [reviewLoan, setReviewLoan] = useState(null)
  const [message, setMessage] = useState(null)
  const [renewingId, setRenewingId] = useState(null)
  const [paidRenewalPrompt, setPaidRenewalPrompt] = useState(null)
  const [now] = useState(() => new Date())

  const selectTab = (tab) => {
    setLocalTab(tab)
    onTabChange?.(tab)
  }

  const loadLoans = useCallback(async ({ silent = false } = {}) => {
    if (!silent && getCachedView(cacheKey) === undefined) setLoading(true)
    try {
      const { data: { user: authUser } } = await supabase.auth.getUser()
      if (!authUser) return

      const { data, error } = await supabase
        .from('loan_items')
        .select(`
          id,
          status,
          handover_at,
          due_at,
          due_date,
          returned_at,
          lost_at,
          lost_resolved_at,
          renew_count,
          payment_deadline,
          pickup_deadline,
          books (
            id,
            title,
            authors,
            collection,
            cover_path,
            replacement_price
          ),
          copies (
            id,
            barcode,
            books (
              id,
              title,
              authors,
              collection,
              cover_path,
              replacement_price
            )
          )
        `)
        .eq('uid', authUser.id)
        .order('handover_at', { ascending: false })

      if (error) throw error

      const { data: reviewRows, error: reviewError } = await supabase
        .from('book_reviews')
        .select('loan_item_id, rating, headline, comment')
        .eq('uid', authUser.id)

      if (reviewError) throw reviewError

      const reviewsByLoan = Object.fromEntries(
        (reviewRows || []).filter((review) => review.loan_item_id).map((review) => [review.loan_item_id, review]),
      )

      const nextLoans = (data || []).map((item) => ({
        ...item,
        due_date: item.due_date || item.due_at,
        review: reviewsByLoan[item.id] || null,
      }))
      setCachedView(`reader:loans:${authUser.id}`, nextLoans)
      setLoans(nextLoans)
    } catch (err) {
      console.error('Error loading loans:', err)
      setMessage({ type: 'error', text: 'Could not load your loans. Please try again.' })
    } finally {
      setLoading(false)
    }
  }, [cacheKey])

  useEffect(() => {
    loadLoans({ silent: getCachedView(cacheKey) !== undefined })
  }, [loadLoans, cacheKey])

  // Realtime subscription for own loan_items updates
  useEffect(() => {
    const uid = user?.id || profile?.id
    if (!uid) return undefined
    const channel = supabase
      .channel(`reader-loan-items-${uid}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'loan_items',
          filter: `uid=eq.${uid}`,
        },
        () => {
          loadLoans()
          onProfileRefresh?.()
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [loadLoans, onProfileRefresh, profile?.id, user?.id])

  const handleRenew = async (loanItemId) => {
    setRenewingId(loanItemId)
    setMessage(null)

    try {
      const data = await api.invoke('renew-loan', { loan_item_id: loanItemId })
      if (!data?.success) throw new Error(data?.message || 'Renewal failed.')

      setPaidRenewalPrompt(null)
      setMessage({ type: 'success', text: data.message || 'Loan renewed successfully.' })
      await loadLoans()
    } catch (err) {
      if (err.reason === 'PAYMENT_REQUIRED' && err.details) {
        const matchedLoan = loans.find((item) => item.id === loanItemId) || null
        setPaidRenewalPrompt({
          loanItemId,
          loan: matchedLoan,
          renewalFee: Number(err.details.renewal_fee || 5000),
          durationDays: Number(err.details.duration_days || renewalDays),
          idempotencyKey: crypto.randomUUID(),
        })
      } else {
        setMessage({ type: 'error', text: err.message || 'Renewal failed.' })
      }
    } finally {
      setRenewingId(null)
    }
  }

  const handleProceedPaidRenewal = () => {
    if (!paidRenewalPrompt) return
    if (onStartRenewalCheckout) {
      const payload = paidRenewalPrompt
      setPaidRenewalPrompt(null)
      onStartRenewalCheckout(payload)
      return
    }
    handleConfirmPaidRenewal()
  }

  const handleConfirmPaidRenewal = async () => {
    if (!paidRenewalPrompt) return
    setRenewingId(paidRenewalPrompt.loanItemId)
    setMessage(null)
    try {
      const data = await api.invoke('renew-loan', {
        loan_item_id: paidRenewalPrompt.loanItemId,
        pay_renewal_fee: true,
        method: 'mobile_banking',
        idempotency_key: paidRenewalPrompt.idempotencyKey,
      })
      if (!data?.success) throw new Error(data?.message || 'Renewal payment failed.')
      setPaidRenewalPrompt(null)
      setMessage({ type: 'success', text: data.message || 'Paid renewal completed.' })
      await loadLoans()
      onProfileRefresh?.()
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Renewal payment failed.' })
    } finally {
      setRenewingId(null)
    }
  }

  const handleReviewSubmit = async (loanItemId, rating, headline, comment) => {
    const data = await api.invoke('submit-book-review', {
      loan_item_id: loanItemId,
      rating,
      comment,
      headline,
    })
    if (!data?.success) throw new Error(data?.message || 'Review could not be submitted.')

    await loadLoans()
  }

  const activeLoans = loans.filter((loan) => ACTIVE_STATUSES.includes(loan.status))
  const pendingLoans = loans.filter((loan) =>
    ['awaiting_payment', 'payment_failed', 'ready_for_pickup'].includes(loan.status),
  )
  const quotaUsed = loans.filter((loan) => QUOTA_STATUSES.includes(loan.status)).length
  const overdueCount = activeLoans.filter((loan) => {
    const daysRemaining = getDaysRemaining(loan.due_date, now)
    return loan.status === 'overdue' || (daysRemaining !== null && daysRemaining < 0)
  }).length
  const hasDebt = Number(profile?.debt_outstanding || 0) > 0
  const isRestricted = profile?.status === 'restricted'
  const hasUnresolvedLost = loans.some((loan) => loan.status === 'lost' && !loan.lost_resolved_at)
  const isPendingRestoreReview = isRestricted && !hasDebt && !hasUnresolvedLost
  const isQuotaBlocked = hasDebt || isRestricted
  const historyLoans = loans.filter((loan) => HISTORY_STATUSES.includes(loan.status))
  const dueSoonCount = activeLoans.filter((loan) => {
    const daysRemaining = getDaysRemaining(loan.due_date, now)
    return daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 3
  }).length

  if (reviewLoan) {
    return (
      <BookReviewPage
        loan={reviewLoan}
        onBack={() => setReviewLoan(null)}
        onSubmit={handleReviewSubmit}
      />
    )
  }

  return (
    <div className="my-loans-page">
      {message && (
        <div className={`my-loans-message ${message.type}`} role="status">
          {message.text}
        </div>
      )}

      {paidRenewalPrompt && (
        <div className="my-loans-due-alert" role="dialog" aria-label="Confirm paid renewal" style={{ flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ flex: '1 1 220px' }}>
            <strong>Premium renewal fee required</strong>
            <small>
              Pay {formatVnd(paidRenewalPrompt.renewalFee)} to extend this Premium loan by {paidRenewalPrompt.durationDays} days.
            </small>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button
              type="button"
              className="sh-btn-primary"
              disabled={renewingId === paidRenewalPrompt.loanItemId}
              onClick={handleProceedPaidRenewal}
              style={{ padding: '7px 14px', fontSize: '12.5px' }}
            >
              {renewingId === paidRenewalPrompt.loanItemId ? 'Processing…' : `Pay ${formatVnd(paidRenewalPrompt.renewalFee)} & Renew`}
            </button>
            <button
              type="button"
              className="sh-btn-secondary"
              disabled={renewingId === paidRenewalPrompt.loanItemId}
              onClick={() => setPaidRenewalPrompt(null)}
              style={{ padding: '7px 12px', fontSize: '12.5px' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="my-loans-tabs" data-active={activeTab} role="tablist" aria-label="My loans sections">
        <span className="my-loans-tabs-thumb" aria-hidden="true" />
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'active'}
          className={activeTab === 'active' ? 'active' : ''}
          onClick={() => selectTab('active')}
        >
          Active Loans
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          className={activeTab === 'history' ? 'active' : ''}
          onClick={() => selectTab('history')}
        >
          History
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'fines'}
          className={activeTab === 'fines' ? 'active' : ''}
          onClick={() => selectTab('fines')}
        >
          Fines
        </button>
      </div>

      {activeTab === 'fines' ? (
        <FinesPage
          embedded
          profile={profile}
          user={user}
          onProfileRefresh={onProfileRefresh}
          initialTab={finesInitialTab}
          onTabChange={onFinesTabChange}
          onStartFineCheckout={onStartFineCheckout}
        />
      ) : loading ? (
        <LoansSkeleton count={2} />
      ) : activeTab === 'active' ? (
        <>
          <section className={`my-loans-quota sh-reveal ${isQuotaBlocked ? 'blocked' : ''}`} aria-label="Borrowing quota">
            <div className="my-loans-quota-head">
              <h2>Borrowing Quota</h2>
              <span className="my-loans-quota-count">
                {isQuotaBlocked
                  ? `${overdueCount} overdue ${overdueCount === 1 ? 'loan' : 'loans'}`
                  : `${quotaUsed} of ${maxItems} items in use`}
              </span>
            </div>
            <div className="my-loans-quota-meter" aria-hidden="true">
              <span style={{ width: `${isQuotaBlocked ? 100 : Math.min(100, maxItems > 0 ? (quotaUsed / maxItems) * 100 : 0)}%` }} />
            </div>
            {(isQuotaBlocked || pendingLoans.length > 0) && (
              <p className="my-loans-quota-foot">
                <span>
                  {isQuotaBlocked
                    ? (hasDebt
                      ? 'Outstanding debt must be resolved'
                      : isPendingRestoreReview
                        ? 'All charges settled — pending librarian restoration'
                        : 'Account is restricted')
                    : `${pendingLoans.length} pending payment or pickup`}
                </span>
              </p>
            )}
          </section>

          {dueSoonCount > 0 && (
            <div className="my-loans-due-alert" role="status">
              <span aria-hidden="true">!</span>
              <div><strong>Due soon</strong><small>{dueSoonCount} {dueSoonCount === 1 ? 'book is' : 'books are'} due within 3 days. Renew now to avoid fines.</small></div>
            </div>
          )}

          {activeLoans.length === 0 ? (
            <div className="my-loans-empty sh-reveal">You don’t have any active loans right now.</div>
          ) : (
            <div className="my-loans-list sh-stagger">
              {activeLoans.map((loan) => {
                const book = loan.copies?.books || loan.books
                const barcode = loan.copies?.barcode
                const daysRemaining = getDaysRemaining(loan.due_date, now)
                const isOverdue = loan.status === 'overdue' || (daysRemaining !== null && daysRemaining < 0)
                const renewCount = loan.renew_count || 0
                const renewalsLeft = Math.max(0, renewalsPerLoan - renewCount)
                const canRenew = renewalsLeft > 0 && !isOverdue && !isQuotaBlocked && loan.status === 'borrowed'
                const totalDays = loan.handover_at && loan.due_date
                  ? Math.max(1, Math.ceil((new Date(loan.due_date) - new Date(loan.handover_at)) / 86400000))
                  : 14
                const elapsedDays = loan.handover_at
                  ? Math.max(0, Math.floor((now.getTime() - new Date(loan.handover_at).getTime()) / 86400000))
                  : 0
                const progress = Math.min(100, Math.round((elapsedDays / totalDays) * 100))

                const disabledRenewLabel = isOverdue
                  ? 'Overdue — return book to desk'
                  : isQuotaBlocked
                    ? 'Renewals blocked by Debt Hold'
                    : 'No more loan renewals'

                return (
                  <article key={loan.id} className={`my-loan-card my-loan-card-active ${isOverdue ? 'overdue' : ''}`}>
                    <div className="my-loan-top">
                      <div className="my-loan-cover">
                        <BookCoverImage
                          coverPath={book?.cover_path}
                          alt={book?.title || ''}
                          fallback={<span aria-hidden="true">{book?.title?.slice(0, 1) || 'B'}</span>}
                        />
                      </div>
                      <div className="my-loan-main">
                        <div className="my-loan-heading">
                          <div className="my-loan-title-col">
                            <h2>{book?.title || 'Library book'}</h2>
                            <p>{book?.authors?.join(', ') || 'Unknown author'}</p>
                            {barcode && <div className="my-loan-barcode">{barcode}</div>}
                          </div>
                          <span className={`my-loan-status ${isOverdue ? 'overdue' : loan.status === 'borrowed' ? 'borrowed' : 'pending'}`}>
                            {isOverdue ? 'Overdue' : STATUS_LABELS[loan.status] || 'Borrowed'}
                          </span>
                        </div>
                        <div className="my-loan-due-inline">
                          <span>Due <strong>{formatDate(loan.due_date)}</strong></span>
                          <span className={isOverdue || (daysRemaining !== null && daysRemaining <= 3) ? 'urgent' : ''}>
                            {isOverdue
                              ? daysRemaining === null ? 'Overdue' : `${Math.abs(daysRemaining)} ${Math.abs(daysRemaining) === 1 ? 'day' : 'days'} overdue`
                              : daysRemaining === null ? '—' : `${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'} left`}
                          </span>
                        </div>
                        {isOverdue && (() => {
                          const overdueDays = daysRemaining !== null && daysRemaining < 0 ? Math.abs(daysRemaining) : 1
                          const cap = Number(book?.replacement_price || 150000)
                          const estFine = Math.min(overdueDays * DAILY_FINE_RATE, cap)
                          const lostDate = getLostConversionDate(loan.due_date)
                          return (
                            <div style={{ marginTop: '6px', fontSize: '12px', color: 'var(--error-red)', lineHeight: 1.45 }}>
                              <span>Est. fine: <strong>{formatVnd(estFine)}</strong> (cap: {formatVnd(cap)})</span>
                              {lostDate && (
                                <span style={{ marginLeft: '8px' }}>
                                  · Auto-lost on <strong>{formatDate(lostDate)}</strong>
                                </span>
                              )}
                            </div>
                          )
                        })()}
                      </div>
                    </div>

                    <div className="my-loan-bottom">
                      <div className="my-loan-progress-meta">
                        <span>Day {Math.min(elapsedDays, totalDays)} of {totalDays} elapsed</span>
                        <span className={renewalsLeft === 0 ? 'urgent' : ''}>
                          {renewalsLeft} {renewalsLeft === 1 ? 'renewal' : 'renewals'} remaining
                        </span>
                      </div>
                      <div className="my-loan-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                        <span style={{ width: `${progress}%` }} />
                      </div>
                      {['borrowed', 'overdue'].includes(loan.status) && (
                        <div className="my-loan-renew-wrap">
                          <button
                            type="button"
                            className="my-loan-renew-btn"
                            disabled={!canRenew || renewingId === loan.id}
                            onClick={() => handleRenew(loan.id)}
                          >
                            {renewingId === loan.id ? (
                              'Renewing…'
                            ) : canRenew ? (
                              <>
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M20 7v5h-5" />
                                  <path d="M4 17v-5h5" />
                                  <path d="M6 8a7 7 0 0 1 11-2l3 6M18 16a7 7 0 0 1-11 2l-3-6" />
                                </svg>
                                Renew Loan (+{renewalDays} days)
                              </>
                            ) : (
                              disabledRenewLabel
                            )}
                          </button>
                          {renewalsPerLoan === 1 && renewCount >= 1 && (
                            <small className="my-loan-upgrade-hint">Upgrade to Premium for one additional renewal.</small>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}

          {pendingLoans.length > 0 && (
            <section className="my-loans-pending">
              <h2>Pending checkout</h2>
              <p>These items are not on loan yet, but they count toward your borrowing limit.</p>
              {pendingLoans.map((loan) => {
                const book = loan.copies?.books || loan.books
                const pendingUntil = loan.status === 'ready_for_pickup'
                  ? loan.pickup_deadline
                  : loan.payment_deadline

                return (
                  <div key={loan.id} className="my-loans-pending-item">
                    <div className="my-loans-pending-book">
                      <div className="my-loans-pending-cover">
                        <BookCoverImage
                          coverPath={book?.cover_path}
                          alt={book?.title || ''}
                          fallback={<span aria-hidden="true">{book?.title?.slice(0, 1) || 'B'}</span>}
                        />
                      </div>
                      <div className="my-loans-pending-copy">
                        <strong>{book?.title || 'Library book'}</strong>
                        <span>{book?.authors?.join(', ') || 'Unknown author'}</span>
                      </div>
                    </div>
                    <div className="my-loans-pending-status">
                      <span>{STATUS_LABELS[loan.status]}</span>
                      {pendingUntil && <small>Until {formatDate(pendingUntil)}</small>}
                    </div>
                  </div>
                )
              })}
            </section>
          )}
        </>
      ) : historyLoans.length === 0 ? (
        <div className="my-loans-empty sh-reveal">Your returned books and reviews will appear here.</div>
      ) : (
        <div className="my-loans-list sh-stagger">
          {historyLoans.map((loan) => {
            const book = loan.copies?.books || loan.books
            return (
              <article key={loan.id} className="my-loan-card history">
                <div className="my-loan-cover">
                  <BookCoverImage
                    coverPath={book?.cover_path}
                    alt={book?.title || ''}
                    fallback={<span aria-hidden="true">{book?.title?.slice(0, 1) || 'B'}</span>}
                  />
                </div>
                <div className="my-loan-main">
                  <div className="my-loan-heading">
                    <div>
                      <h2>{book?.title || 'Library book'}</h2>
                      <p>{book?.authors?.join(', ') || 'Unknown author'}</p>
                    </div>
                    <span className={`my-loan-status ${loan.status === 'lost' ? 'overdue' : 'returned'}`}>
                      {loan.status === 'lost' ? 'Lost' : 'Returned'}
                    </span>
                  </div>
                  <div className="my-loan-due-row">
                    {loan.status === 'lost' ? (
                      <span>Marked lost {loan.lost_at ? <strong>{formatDate(loan.lost_at)}</strong> : ''}</span>
                    ) : (
                      <span>Returned <strong>{formatDate(loan.returned_at)}</strong></span>
                    )}
                    <span>{loan.copies?.barcode || ''}</span>
                  </div>
                  {(loan.status === 'returned' || loan.review) && (
                    <div className="my-loan-card-footer">
                      {loan.review ? (
                        <span className="my-loan-review-submitted">
                          Review submitted:
                          <span className="my-loan-review-rating">
                            {loan.review.rating}
                            <StarIcon size={13} />
                          </span>
                        </span>
                      ) : (
                        <span className="my-loan-review-prompt">Enjoyed this book? Share your thoughts.</span>
                      )}
                      {loan.status === 'returned' && (
                        <button type="button" onClick={() => setReviewLoan(loan)}>
                          {loan.review ? 'Edit Review' : 'Write a review'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
