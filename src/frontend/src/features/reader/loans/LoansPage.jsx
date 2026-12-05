import { useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { api } from '../../../lib/api'
import { formatDate } from '../../../lib/dateFormat'
import { FinesPage } from '../fines/FinesPage.jsx'
import { BookReviewPage } from './BookReviewPage.jsx'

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

export function LoansPage({ maxItems = 3, renewalsPerLoan = 1, renewalDays = 7, onProfileRefresh, profile, user, initialTab = 'active', finesInitialTab = 'unpaid', onTabChange, onFinesTabChange, onStartFineCheckout }) {
  const [loans, setLoans] = useState([])
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState(initialTab)
  const [reviewLoan, setReviewLoan] = useState(null)
  const [message, setMessage] = useState(null)
  const [renewingId, setRenewingId] = useState(null)
  const [now] = useState(() => new Date())

  const selectTab = (tab) => {
    setActiveTab(tab)
    onTabChange?.(tab)
  }

  const loadLoans = async () => {
    setLoading(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { data, error } = await supabase
        .from('loan_items')
        .select(`
          id,
          status,
          handover_at,
          due_at,
          due_date,
          returned_at,
          renew_count,
          payment_deadline,
          pickup_deadline,
          copies (
            id,
            barcode,
            books (
              id,
              title,
              authors,
              collection,
              cover_path
            )
          )
        `)
        .eq('uid', user.id)
        .order('handover_at', { ascending: false })

      if (error) throw error

      const { data: reviewRows, error: reviewError } = await supabase
        .from('book_reviews')
        .select('loan_item_id, rating, headline, comment')
        .eq('uid', user.id)

      if (reviewError) throw reviewError

      const reviewsByLoan = Object.fromEntries(
        (reviewRows || []).filter((review) => review.loan_item_id).map((review) => [review.loan_item_id, review]),
      )

      setLoans((data || []).map((item) => ({
        ...item,
        due_date: item.due_date || item.due_at,
        review: reviewsByLoan[item.id] || null,
      })))
    } catch (err) {
      console.error('Error loading loans:', err)
      setMessage({ type: 'error', text: 'Could not load your loans. Please try again.' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadLoans()
  }, [])

  const handleRenew = async (loanItemId) => {
    setRenewingId(loanItemId)
    setMessage(null)

    try {
      const data = await api.invoke('renew-loan', { loan_item_id: loanItemId })
      if (!data?.success) throw new Error(data?.message || 'Renewal failed.')

      setMessage(null)
      await loadLoans()
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Renewal failed.' })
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

      <div className="my-loans-tabs" role="tablist" aria-label="My loans sections">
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
        <p className="my-loans-empty">Loading your loans…</p>
      ) : activeTab === 'active' ? (
        <>
          <section className={`my-loans-quota ${isQuotaBlocked ? 'blocked' : ''}`} aria-label="Borrowing quota">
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
            <p className="my-loans-quota-foot">
              <span>
                {isQuotaBlocked
                  ? (hasDebt ? 'Outstanding debt must be resolved' : 'Account is restricted')
                  : (
                    <>
                      {activeLoans.length} currently on loan
                      {pendingLoans.length > 0 && ` · ${pendingLoans.length} pending payment or pickup`}
                    </>
                  )}
              </span>
              {!isQuotaBlocked && (
                <strong>
                  {Math.max(0, maxItems - quotaUsed)} {Math.max(0, maxItems - quotaUsed) === 1 ? 'slot' : 'slots'} free
                </strong>
              )}
            </p>
          </section>

          {dueSoonCount > 0 && (
            <div className="my-loans-due-alert" role="status">
              <span aria-hidden="true">!</span>
              <div><strong>Due soon</strong><small>{dueSoonCount} {dueSoonCount === 1 ? 'book is' : 'books are'} due within 3 days. Renew now to avoid fines.</small></div>
            </div>
          )}

          {activeLoans.length === 0 ? (
            <div className="my-loans-empty">You don’t have any active loans right now.</div>
          ) : (
            <div className="my-loans-list">
              {activeLoans.map((loan) => {
                const book = loan.copies?.books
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
                        {book?.cover_path
                          ? <img src={book.cover_path} alt="" />
                          : <span aria-hidden="true">{book?.title?.slice(0, 1) || 'B'}</span>}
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
                const book = loan.copies?.books
                const pendingUntil = loan.status === 'ready_for_pickup'
                  ? loan.pickup_deadline
                  : loan.payment_deadline

                return (
                  <div key={loan.id} className="my-loans-pending-item">
                    <div>
                      <strong>{book?.title || 'Library book'}</strong>
                      <span>{book?.authors?.join(', ') || 'Unknown author'}</span>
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
        <div className="my-loans-empty">Your returned books and reviews will appear here.</div>
      ) : (
        <div className="my-loans-list">
          {historyLoans.map((loan) => {
            const book = loan.copies?.books
            return (
              <article key={loan.id} className="my-loan-card history">
                <div className="my-loan-cover">
                  {book?.cover_path
                    ? <img src={book.cover_path} alt="" />
                    : <span aria-hidden="true">{book?.title?.slice(0, 1) || 'B'}</span>}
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
                    <span>Returned <strong>{formatDate(loan.returned_at)}</strong></span>
                    <span>{loan.copies?.barcode || ''}</span>
                  </div>
                  <div className="my-loan-card-footer">
                    {loan.review ? (
                      <span className="my-loan-review-submitted">
                        ★ Review submitted · {loan.review.rating}/5
                      </span>
                    ) : (
                      <span className="my-loan-review-prompt">Enjoyed this book? Share your thoughts.</span>
                    )}
                    {!loan.review && loan.status === 'returned' && (
                      <button type="button" onClick={() => setReviewLoan(loan)}>
                        Write a review
                      </button>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
