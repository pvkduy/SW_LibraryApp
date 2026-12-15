import { useState, useEffect } from 'react'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate } from '../../../lib/dateFormat'
import { useSlidingIndicator } from '../../../lib/useSlidingIndicator'
import { formatVnd } from '../catalog/cartHelpers'
import { BackArrowIcon } from '../catalog/CatalogIcons.jsx'
import { ReceiptDetailView } from '../payments/ReceiptDetailView.jsx'
import { receiptLabel } from '../payments/receiptExport'
import { FinesSkeleton, ReceiptListSkeleton } from '../components/ReaderSkeletons.jsx'
import { BookCoverImage } from '../components/BookCoverImage.jsx'
import { FineCheckoutPage } from './FineCheckoutPage.jsx'

const FINE_RECEIPT_TYPES = new Set(['fine', 'overdue_fine', 'damage', 'damage_fee', 'loss', 'loss_fee'])

function chargeTypeText(type) {
  switch (type) {
    case 'overdue_fine':
      return 'Overdue fine'
    case 'damage_fee':
      return 'Damage fee'
    case 'loss_fee':
      return 'Lost book fee'
    case 'borrow_fee':
      return 'Borrow fee'
    default:
      return 'Library fine'
  }
}

function getChargeMeta(charge) {
  if (charge.type !== 'overdue_fine') {
    return `${chargeTypeText(charge.type)} · ${formatDate(charge.created_at)}`
  }
  const rate = Number(charge.rate || 5000)
  let days = null
  if (charge.days_from && charge.days_to) {
    const diff = Math.round((new Date(charge.days_to).getTime() - new Date(charge.days_from).getTime()) / 86400000)
    if (diff > 0) days = diff
  } else if (rate > 0 && Number(charge.amount) > 0) {
    days = Math.max(1, Math.round(Number(charge.amount) / rate))
  }
  if (days && rate > 0) {
    return `${days} ${days === 1 ? 'day' : 'days'} (${formatVnd(rate)}/day)`
  }
  if (rate > 0) {
    return `${formatVnd(rate)}/day`
  }
  return `Overdue · ${formatDate(charge.created_at)}`
}

export function FinesPage({
  onProfileRefresh,
  embedded = false,
  profile,
  user,
  initialTab = 'unpaid',
  onTabChange,
  onStartFineCheckout,
}) {
  const uid = user?.id || profile?.id || null
  const cacheKey = uid ? `reader:fines:${uid}` : ''
  const cachedFines = getCachedView(cacheKey)
  const [charges, setCharges] = useState(() => cachedFines?.charges || [])
  const [receipts, setReceipts] = useState(() => cachedFines?.receipts || [])
  const [loading, setLoading] = useState(() => cachedFines === undefined)
  const [selectedChargeIds, setSelectedChargeIds] = useState([])
  const [selectedReceipt, setSelectedReceipt] = useState(null)
  const [inlineCheckoutCharges, setInlineCheckoutCharges] = useState(null)
  const [activeTab, setActiveTab] = useState(initialTab) // unpaid | history
  const [unresolvedLostCount, setUnresolvedLostCount] = useState(0)
  const finesTabsSlider = useSlidingIndicator(activeTab, `${charges.length}:${receipts.length}`)

  useEffect(() => {
    setActiveTab(initialTab)
  }, [initialTab])

  const loadData = async ({ silent = false } = {}) => {
    if (!silent && getCachedView(cacheKey) === undefined) setLoading(true)
    try {
      const { data: { user: authUser } } = await supabase.auth.getUser()
      if (!authUser) return

      const [{ data: chData }, { data: rcData }, { count: lostCount }] = await Promise.all([
        supabase
          .from('charges')
          .select(`
            id,
            type,
            amount,
            status,
            rate,
            days_from,
            days_to,
            notes,
            created_at,
            loan_item_id,
            loan_items (
              id,
              status,
              due_at,
              due_date,
              returned_at,
              books (
                id,
                title,
                authors,
                cover_path,
                replacement_price
              ),
              copies (
                barcode,
                books (
                  id,
                  title,
                  authors,
                  cover_path,
                  replacement_price
                )
              )
            )
          `)
          .eq('uid', authUser.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('receipts')
          .select('*')
          .eq('uid', authUser.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('loan_items')
          .select('id', { count: 'exact', head: true })
          .eq('uid', authUser.id)
          .eq('status', 'lost')
          .is('lost_resolved_at', null),
      ])

      const nextCharges = chData || []
      const nextReceipts = (rcData || []).filter((receipt) => FINE_RECEIPT_TYPES.has(receipt.type))
      setCachedView(`reader:fines:${authUser.id}`, { charges: nextCharges, receipts: nextReceipts })
      setCharges(nextCharges)
      setReceipts(nextReceipts)
      setUnresolvedLostCount(lostCount || 0)
    } catch (err) {
      console.error('Error loading fines:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData({ silent: getCachedView(cacheKey) !== undefined })
  }, [])

  const selectTab = (tab) => {
    setActiveTab(tab)
    onTabChange?.(tab)
  }

  const unpaidCharges = charges.filter((c) => c.status === 'unpaid')
  const totalUnpaid = unpaidCharges.reduce((sum, c) => sum + (Number(c.amount) || 0), 0)
  const selectedChargesToPay = unpaidCharges.filter((c) => selectedChargeIds.includes(c.id))
  const selectedTotal = selectedChargesToPay.reduce((sum, c) => sum + (Number(c.amount) || 0), 0)
  const hasPartialSelection = selectedChargesToPay.length > 0 && selectedChargesToPay.length < unpaidCharges.length
  const allSelected = unpaidCharges.length > 0 && selectedChargesToPay.length === unpaidCharges.length

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedChargeIds(unpaidCharges.map((c) => c.id))
    } else {
      setSelectedChargeIds([])
    }
  }

  const handleToggleSelect = (id) => {
    setSelectedChargeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const handleSettleClick = () => {
    const targetCharges = hasPartialSelection ? selectedChargesToPay : unpaidCharges
    if (targetCharges.length === 0) return
    if (onStartFineCheckout) {
      onStartFineCheckout(targetCharges)
    } else {
      setInlineCheckoutCharges(targetCharges)
    }
  }

  if (inlineCheckoutCharges) {
    return (
      <FineCheckoutPage
        charges={inlineCheckoutCharges}
        profile={profile}
        user={user}
        onBack={() => setInlineCheckoutCharges(null)}
        onProfileRefresh={onProfileRefresh}
        onViewPaidReceipts={async () => {
          setInlineCheckoutCharges(null)
          setSelectedChargeIds([])
          await loadData()
          selectTab('history')
        }}
        onBackToHome={async () => {
          setInlineCheckoutCharges(null)
          setSelectedChargeIds([])
          await loadData()
        }}
      />
    )
  }

  return (
    <div className="fines-section">
      {!embedded && (
        <div style={{ marginBottom: '16px' }}>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: '#241e19' }}>Fines &amp; Fees</h2>
          <p style={{ margin: '4px 0 0', fontSize: '13.5px', color: '#6e665e' }}>
            Manage overdue, damage, and other library charges.
          </p>
        </div>
      )}

      {/* Unified Debt Hold / Pending Restoration Banner */}
      {totalUnpaid > 0 ? (
        <section className="sh-debt-alert" role="alert">
          <span className="sh-debt-alert-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v6l4 2" />
            </svg>
          </span>
          <div className="sh-debt-alert-copy">
            <strong>{profile?.status === 'restricted' ? 'Account Restricted' : 'Account under Debt Hold'}</strong>
            <p>
              {profile?.status === 'restricted'
                ? 'Settle your unpaid charges and lost-book cases to become eligible for account restoration.'
                : 'Pay fines to remove debt hold and restore access to services.'}
            </p>
          </div>
          <div className="sh-debt-alert-aside">
            <span>Total due</span>
            <strong>{formatVnd(totalUnpaid)}</strong>
          </div>
        </section>
      ) : profile?.status === 'restricted' && !loading ? (
        <section
          className={`sh-debt-alert ${unresolvedLostCount === 0 ? 'is-info' : ''}`}
          role="status"
        >
          <span className="sh-debt-alert-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v6l4 2" />
            </svg>
          </span>
          <div className="sh-debt-alert-copy">
            <strong>
              {unresolvedLostCount === 0
                ? 'All Charges Settled · Pending Librarian Review'
                : 'Account Restricted'}
            </strong>
            <p>
              {unresolvedLostCount === 0
                ? 'Your balance is 0₫ and all lost-book cases are resolved. Library staff have been notified to verify and restore your account.'
                : 'You still have an unresolved lost-book case. Return the book or settle its replacement fee at the desk.'}
            </p>
          </div>
        </section>
      ) : null}

      <div className="reader-tabs has-ink" role="tablist" ref={finesTabsSlider.containerRef}>
        <span className="reader-tab-ink" ref={finesTabsSlider.indicatorRef} aria-hidden="true" />
        <button
          type="button"
          className={`reader-tab-btn ${activeTab === 'unpaid' ? 'active' : ''}`}
          onClick={() => {
            selectTab('unpaid')
            setSelectedReceipt(null)
          }}
        >
          Unpaid ({unpaidCharges.length})
        </button>
        <button
          type="button"
          className={`reader-tab-btn ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => selectTab('history')}
        >
          Paid ({receipts.length})
        </button>
      </div>

      {loading ? (
        activeTab === 'history' ? <ReceiptListSkeleton count={3} /> : <FinesSkeleton count={3} />
      ) : activeTab === 'history' ? (
        selectedReceipt ? (
          <div className="receipt-inline-view">
            <button
              type="button"
              className="receipt-return-button"
              onClick={() => setSelectedReceipt(null)}
              aria-label="Back to paid fines"
            >
              <BackArrowIcon size={22} />
            </button>
            <ReceiptDetailView
              receipt={selectedReceipt}
              patronName={profile?.full_name || user?.email || 'Library Patron'}
            />
          </div>
        ) : receipts.length === 0 ? (
          <div className="reader-card">
            <p className="receipt-history-empty">No receipts have been recorded yet.</p>
          </div>
        ) : (
          <div className="receipt-history-list sh-stagger">
            {receipts.map((receipt) => (
              <button
                type="button"
                key={receipt.id}
                className="receipt-history-card"
                onClick={() => setSelectedReceipt(receipt)}
              >
                <strong>{receiptLabel(receipt).toUpperCase()}</strong>
                <span className="receipt-history-meta">
                  <time>{formatDate(receipt.created_at)}</time>
                  <span className="receipt-number-badge">{receipt.number}</span>
                </span>
              </button>
            ))}
          </div>
        )
      ) : unpaidCharges.length === 0 ? (
        <div className="reader-card">
          <p className="receipt-history-empty">You have no unpaid library charges.</p>
        </div>
      ) : (
        <>
          <div className="fine-select-bar">
            <label className="fine-select-all">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={handleSelectAll}
              />
              <span>Select all ({unpaidCharges.length})</span>
            </label>
            <span className="fine-select-summary">
              {selectedChargesToPay.length > 0
                ? `${selectedChargesToPay.length} selected · ${formatVnd(selectedTotal)}`
                : ``}
            </span>
          </div>

          <div className="fine-charge-list sh-stagger">
            {unpaidCharges.map((c) => {
              const isSelected = selectedChargeIds.includes(c.id)
              const book = c.loan_items?.copies?.books
              const barcode = c.loan_items?.copies?.barcode
              const title = book?.title || chargeTypeText(c.type)
              const authors = book?.authors?.join(', ') || `Issued ${formatDate(c.created_at)}`
              const meta = getChargeMeta(c)
              const replacementCap = Number(book?.replacement_price || 0)
              const loanDue = c.loan_items?.due_at || c.loan_items?.due_date
              const lostConversionDate =
                c.type === 'overdue_fine' && c.loan_items?.status === 'overdue' && loanDue
                  ? new Date(new Date(loanDue).getTime() + 60 * 86400000)
                  : null
              const priorPaidForLoan =
                c.type === 'overdue_fine' && c.loan_item_id
                  ? charges
                      .filter(
                        (other) =>
                          other.loan_item_id === c.loan_item_id &&
                          other.type === 'overdue_fine' &&
                          other.status === 'paid',
                      )
                      .reduce((sum, other) => sum + (Number(other.amount) || 0), 0)
                  : 0

              return (
                <article
                  key={c.id}
                  className={`fine-charge-card ${isSelected ? 'selected' : ''}`}
                  onClick={() => handleToggleSelect(c.id)}
                >
                  <div className="fine-charge-main">
                    <label
                      className="fine-charge-check"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => handleToggleSelect(c.id)}
                        aria-label={`Select fine for ${title}`}
                      />
                    </label>

                    <div className="fine-charge-cover">
                      <BookCoverImage
                        coverPath={(book || c.loan_items?.books)?.cover_path}
                        alt={title}
                        fallback={<span aria-hidden="true">{title.slice(0, 1).toUpperCase()}</span>}
                      />
                    </div>

                    <div className="fine-charge-body">
                      <h3>{title}</h3>
                      <p className="fine-charge-author">{authors}</p>
                      {barcode && <div className="fine-charge-barcode">{barcode}</div>}

                      <div className="fine-charge-price-row">
                        <strong className="fine-charge-amount">{formatVnd(c.amount)}</strong>
                        <span className="fine-breakdown-tag">{meta}</span>
                      </div>

                      {c.type === 'overdue_fine' && (replacementCap > 0 || lostConversionDate || priorPaidForLoan > 0) && (
                        <div style={{ marginTop: '6px', fontSize: '11.5px', color: '#6e665e', display: 'flex', flexWrap: 'wrap', gap: '6px 12px' }}>
                          {replacementCap > 0 && (
                            <span>Cap: <strong>{formatVnd(replacementCap)}</strong></span>
                          )}
                          {lostConversionDate && !Number.isNaN(lostConversionDate.getTime()) && (
                            <span>Auto-lost: <strong>{formatDate(lostConversionDate)}</strong></span>
                          )}
                          {priorPaidForLoan > 0 && (
                            <span>
                              Paid earlier: <strong>{formatVnd(priorPaidForLoan)}</strong> + Top-up: <strong>{formatVnd(c.amount)}</strong> = <strong>{formatVnd(priorPaidForLoan + Number(c.amount || 0))}</strong>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>

          <div className="fine-settle-bar">
            <button
              type="button"
              className="sh-btn-primary fine-settle-btn"
              onClick={handleSettleClick}
            >
              {hasPartialSelection
                ? `Settle Chosen Fines (${selectedChargesToPay.length}) · ${formatVnd(selectedTotal)}`
                : `Settle All Fines (${formatVnd(totalUnpaid)})`}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
