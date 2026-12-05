import { useState, useEffect } from 'react'
import { supabase } from '../../../lib/supabase'
import { formatDate, formatDateTime } from '../../../lib/dateFormat'
import { formatVnd } from '../catalog/cartHelpers'
import { BackArrowIcon, PickupQrSvg, ReceiptIcon } from '../catalog/CatalogIcons.jsx'
import { FineCheckoutPage } from './FineCheckoutPage.jsx'

const RECEIPT_LABELS = {
  fine: 'Fine payment',
  overdue_fine: 'Overdue fine payment',
  damage: 'Damage fee payment',
  damage_fee: 'Damage fee payment',
  loss: 'Lost item payment',
  loss_fee: 'Lost item payment',
}
const FINE_RECEIPT_TYPES = new Set(['fine', 'overdue_fine', 'damage', 'damage_fee', 'loss', 'loss_fee'])

function formatReceiptDate(value, includeTime = false) {
  return includeTime ? formatDateTime(value) : formatDate(value)
}

function receiptLabel(receipt) {
  return RECEIPT_LABELS[receipt.type] || 'Library transaction'
}

function receiptMethod(method) {
  const methods = {
    cash: 'Cash',
    card: 'Card',
    transfer: 'Bank transfer',
    counter: 'At the circulation desk',
    mobile_banking: 'Mobile banking',
    online: 'Online payment',
    ewallet: 'E-wallet',
  }
  return methods[method] || method || '—'
}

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
  const [charges, setCharges] = useState([])
  const [receipts, setReceipts] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedChargeIds, setSelectedChargeIds] = useState([])
  const [selectedReceipt, setSelectedReceipt] = useState(null)
  const [inlineCheckoutCharges, setInlineCheckoutCharges] = useState(null)
  const [activeTab, setActiveTab] = useState(initialTab) // unpaid | history

  const loadData = async () => {
    setLoading(true)
    try {
      const { data: { user: authUser } } = await supabase.auth.getUser()
      if (!authUser) return

      const [{ data: chData }, { data: rcData }] = await Promise.all([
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
              copies (
                barcode,
                books (
                  id,
                  title,
                  authors,
                  cover_path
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
      ])

      setCharges(chData || [])
      setReceipts((rcData || []).filter((receipt) => FINE_RECEIPT_TYPES.has(receipt.type)))
    } catch (err) {
      console.error('Error loading fines:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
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

      {/* Unified Debt Hold Banner (matches Profile, no Pay button) */}
      {totalUnpaid > 0 && (
        <section className="sh-debt-alert" role="alert">
          <span className="sh-debt-alert-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v6l4 2" />
            </svg>
          </span>
          <div className="sh-debt-alert-copy">
            <strong>Account under Debt Hold</strong>
            <p>Pay fines to remove debt hold and restore access to services.</p>
          </div>
          <div className="sh-debt-alert-aside">
            <span>Total due</span>
            <strong>{formatVnd(totalUnpaid)}</strong>
          </div>
        </section>
      )}

      <div className="reader-tabs">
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
        <p className="my-loans-empty">Loading charges…</p>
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
            <div className="receipt-details">
              <p className="receipt-eyebrow">RECEIPT DETAILS</p>
              <div className="receipt-complete-icon" aria-hidden="true">
                <span>✓</span>
              </div>
              <h2>Transaction Completed</h2>
              <p className="receipt-complete-copy">
                {selectedReceipt.type === 'borrow_fee'
                  ? 'Show your pickup QR at the circulation desk. You can find this receipt anytime in My Loans > Fines > Paid.'
                  : 'Keep this payment receipt for your records. You can find it anytime in My Loans > Fines > Paid.'}
              </p>

              <div className="receipt-qr-wrap">
                <PickupQrSvg value={selectedReceipt.number || selectedReceipt.id} size={152} />
                <span>{selectedReceipt.number || 'RECEIPT'}</span>
              </div>

              <section className="receipt-detail-card" aria-label="Receipt information">
                <h3><ReceiptIcon size={17} color="#6e472a" /> Receipt</h3>
                <div className="receipt-detail-row">
                  <span>Reference ID</span>
                  <strong>#{selectedReceipt.number || selectedReceipt.id?.slice(0, 8).toUpperCase()}</strong>
                </div>
                <div className="receipt-detail-row">
                  <span>Timestamp</span>
                  <strong>{formatReceiptDate(selectedReceipt.created_at, true)}</strong>
                </div>
                <div className="receipt-detail-row">
                  <span>Patron</span>
                  <strong>{profile?.full_name || 'Library patron'}</strong>
                </div>
                {selectedReceipt.type === 'borrow_fee' && (
                  <div className="receipt-detail-row">
                    <span>Pickup Location</span>
                    <strong>Main Library Circulation Desk</strong>
                  </div>
                )}
                <div className="receipt-detail-row">
                  <span>Transaction</span>
                  <strong>{receiptLabel(selectedReceipt)}</strong>
                </div>
                <div className="receipt-detail-row">
                  <span>Payment Method</span>
                  <strong>{receiptMethod(selectedReceipt.method)}</strong>
                </div>
                <div className="receipt-detail-row">
                  <span>Amount Paid</span>
                  <strong>{formatVnd(selectedReceipt.amount || 0)}</strong>
                </div>
              </section>

              <button type="button" className="receipt-print-button" onClick={() => window.print()}>
                Print Receipt
              </button>
            </div>
          </div>
        ) : receipts.length === 0 ? (
          <div className="reader-card">
            <p className="receipt-history-empty">No receipts have been recorded yet.</p>
          </div>
        ) : (
          <div className="receipt-history-list">
            {receipts.map((receipt) => (
              <button
                type="button"
                key={receipt.id}
                className="receipt-history-card"
                onClick={() => setSelectedReceipt(receipt)}
              >
                <strong>{receiptLabel(receipt).toUpperCase()}</strong>
                <span className="receipt-history-meta">
                  <time>{formatReceiptDate(receipt.created_at)}</time>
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

          <div className="fine-charge-list">
            {unpaidCharges.map((c) => {
              const isSelected = selectedChargeIds.includes(c.id)
              const book = c.loan_items?.copies?.books
              const barcode = c.loan_items?.copies?.barcode
              const title = book?.title || chargeTypeText(c.type)
              const authors = book?.authors?.join(', ') || `Issued ${formatDate(c.created_at)}`
              const meta = getChargeMeta(c)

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
                      {book?.cover_path ? (
                        <img src={book.cover_path} alt="" />
                      ) : (
                        <span aria-hidden="true">{title.slice(0, 1).toUpperCase()}</span>
                      )}
                    </div>

                    <div className="fine-charge-body">
                      <h3>{title}</h3>
                      <p className="fine-charge-author">{authors}</p>
                      {barcode && <div className="fine-charge-barcode">{barcode}</div>}

                      <div className="fine-charge-price-row">
                        <strong className="fine-charge-amount">{formatVnd(c.amount)}</strong>
                        <span className="fine-breakdown-tag">{meta}</span>
                      </div>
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
