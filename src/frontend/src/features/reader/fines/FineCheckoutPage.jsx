import { useState } from 'react'
import { api } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { formatDate, formatDateTime } from '../../../lib/dateFormat'
import { formatVnd } from '../catalog/cartHelpers'
import { BackArrowIcon, CheckCircleIcon, ReceiptIcon } from '../catalog/CatalogIcons'
import { BookCoverImage } from '../components/BookCoverImage'
import '../catalog/catalog.css'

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

function paymentMethodLabel(method) {
  return method === 'card' ? 'Credit / Debit Card' : 'Mobile Banking'
}

export function FineCheckoutPage({
  charges = [],
  profile,
  user,
  onBack,
  onViewPaidReceipts,
  onBackToHome,
  onProfileRefresh,
}) {
  const [step, setStep] = useState('confirm') // 'confirm' | 'success'
  const [paymentMethod, setPaymentMethod] = useState('mobile_banking')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState(null)
  const [resultData, setResultData] = useState(null)
  const [idempotencyKey] = useState(() => crypto.randomUUID())

  const totalAmount = charges.reduce((sum, c) => sum + (Number(c.amount) || 0), 0)

  const handleConfirm = async () => {
    if (charges.length === 0) return
    setSubmitting(true)
    setErrorMsg(null)
    try {
      const chargeIds = charges.map((c) => c.id)
      const data = await api.invoke('pay-reader-charges', {
        charge_ids: chargeIds,
        method: paymentMethod,
        idempotency_key: idempotencyKey,
      })

      if (!data?.success) {
        throw new Error(data?.message || 'Payment could not be completed. Please try again.')
      }

      const { data: receiptRows } = await supabase
        .from('receipts')
        .select('number, created_at')
        .in('charge_id', chargeIds)
        .order('created_at', { ascending: false })

      const receiptNumbers = (receiptRows || []).map((r) => r.number).filter(Boolean)

      setResultData({
        total_paid: data.total_paid ?? totalAmount,
        remaining_debt: data.remaining_debt ?? 0,
        account_status: data.account_status || profile?.status || 'active',
        requires_staff_restore: Boolean(data.requires_staff_restore ?? data.account_status === 'restricted'),
        ready_for_restore: Boolean(data.ready_for_restore),
        method: paymentMethod,
        charge_count: charges.length,
        receipt_numbers: receiptNumbers,
        timestamp: receiptRows?.[0]?.created_at || new Date().toISOString(),
      })

      if (onProfileRefresh) await onProfileRefresh()
      setStep('success')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setErrorMsg(err.message || 'Payment failed. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (step === 'success' && resultData) {
    const refLabel =
      resultData.receipt_numbers.length > 0
        ? resultData.receipt_numbers.join(', ')
        : 'Issued'
    const debtCleared = Number(resultData.remaining_debt || 0) === 0
    const pendingStaffRestore = Boolean(resultData.requires_staff_restore)
    const readyForRestore = Boolean(resultData.ready_for_restore) || (pendingStaffRestore && debtCleared)

    return (
      <div className="sh-app-shell" style={{ background: '#ffffff' }}>
        <div className="sh-success-page">
          <div className="sh-success-badge">
            <CheckCircleIcon size={34} />
          </div>
          <h1 style={{ margin: '0 0 8px', fontSize: '22px', fontWeight: 700, color: '#241e19' }}>
            Transaction Completed
          </h1>
          <p style={{ margin: '0 0 22px', fontSize: '13.5px', color: '#6e665e', lineHeight: 1.5 }}>
            {readyForRestore
              ? 'Your payment is complete and all balances are settled. Library staff have been notified to verify and restore your restricted account.'
              : pendingStaffRestore
                ? `Your payment has been recorded. Remaining balance: ${formatVnd(resultData.remaining_debt)}. Resolve all remaining charges and lost-book cases for staff restoration.`
                : debtCleared
                  ? 'Your fine payment is complete. Debt hold has been removed and borrowing access is restored.'
                  : `Your payment has been recorded. Remaining balance: ${formatVnd(resultData.remaining_debt)}.`}
          </p>

          <div className="sh-receipt-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', fontWeight: 700, marginBottom: '10px', color: '#241e19' }}>
              <ReceiptIcon size={16} color="#6e472a" />
              Receipt
            </div>
            <div className="sh-receipt-row">
              <span>Reference ID</span>
              <strong>{refLabel}</strong>
            </div>
            <div className="sh-receipt-row">
              <span>Timestamp</span>
              <strong>{formatDateTime(resultData.timestamp)}</strong>
            </div>
            <div className="sh-receipt-row">
              <span>Patron</span>
              <strong>{profile?.full_name || user?.email || 'Library Patron'}</strong>
            </div>
            <div className="sh-receipt-row">
              <span>Charges Settled</span>
              <strong>
                {resultData.charge_count} {resultData.charge_count === 1 ? 'charge' : 'charges'}
              </strong>
            </div>
            <div className="sh-receipt-row">
              <span>Payment Method</span>
              <strong>{paymentMethodLabel(resultData.method)}</strong>
            </div>
            <div className="sh-receipt-row">
              <span>Amount Paid</span>
              <strong>{formatVnd(resultData.total_paid)}</strong>
            </div>
            <div className="sh-receipt-row">
              <span>Remaining Balance</span>
              <strong style={{ color: readyForRestore ? '#92400e' : debtCleared ? '#2e6930' : 'var(--error-red)' }}>
                {readyForRestore
                  ? '0₫ (Pending Librarian Review)'
                  : debtCleared
                    ? '0₫ (Debt Hold Cleared)'
                    : formatVnd(resultData.remaining_debt)}
              </strong>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button
              type="button"
              className="sh-btn-primary"
              style={{ width: '100%' }}
              onClick={onViewPaidReceipts}
            >
              View Paid Receipts
            </button>
            <button
              type="button"
              className="sh-btn-outline"
              style={{ width: '100%' }}
              onClick={onBackToHome}
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="sh-app-shell">
      <header className="sh-topbar">
        <div className="sh-topbar-inner">
          <div className="sh-topbar-left">
            <button
              type="button"
              className="sh-icon-btn sh-icon-btn-ghost"
              onClick={onBack}
              aria-label="Back to fines"
            >
              <BackArrowIcon size={22} />
            </button>
          </div>
          <div className="sh-topbar-center">Checkout</div>
          <div className="sh-topbar-right" />
        </div>
      </header>

      <main className="sh-container sh-container-narrow">
        {errorMsg && (
          <div
            role="alert"
            style={{
              background: 'var(--error-red-bg-strong)',
              border: '1px solid var(--error-red-soft-border)',
              color: 'var(--error-red-hover)',
              borderRadius: '12px',
              padding: '11px 14px',
              fontSize: '13px',
              fontWeight: 600,
              marginBottom: '14px',
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* Selected Fine Card(s) */}
        <section className="fine-checkout-items">
          {charges.map((c) => {
            const book = c.loan_items?.copies?.books || c.loan_items?.books
            const barcode = c.loan_items?.copies?.barcode
            const title = book?.title || chargeTypeText(c.type)
            const authors = book?.authors?.join(', ') || `Issued ${formatDate(c.created_at)}`
            const meta = getChargeMeta(c)

            return (
              <article key={c.id} className="fine-checkout-item-card">
                <div className="fine-charge-cover">
                  <BookCoverImage
                    coverPath={book?.cover_path}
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
                </div>
              </article>
            )
          })}
        </section>

        {/* Payment Method (reusing Borrowing Checkout styles) */}
        <h3 style={{ margin: '20px 0 12px', fontSize: '16px', fontWeight: 700, color: '#241e19' }}>
          Payment Method
        </h3>
        {[
          {
            id: 'mobile_banking',
            title: 'Mobile Banking',
            sub: 'Instant scan with any Vietnamese banking app',
          },
          {
            id: 'card',
            title: 'Credit / Debit Card',
            sub: 'Card ending with ** 4242',
          },
        ].map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`sh-payment-option ${paymentMethod === opt.id ? 'selected' : ''}`}
            onClick={() => setPaymentMethod(opt.id)}
          >
            <span className="sh-radio-dot" />
            <div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#241e19' }}>{opt.title}</div>
              <div style={{ fontSize: '12.5px', color: '#7c736a', marginTop: '2px' }}>{opt.sub}</div>
            </div>
          </button>
        ))}

        {/* Patron Details Card (reusing Borrowing Checkout styles) */}
        <h3 style={{ margin: '20px 0 12px', fontSize: '16px', fontWeight: 700, color: '#241e19' }}>
          Patron Details
        </h3>
        <div className="sh-card">
          <div className="sh-pub-grid">
            <div>
              <small style={{ display: 'block', fontSize: '11.5px', color: '#8c8277' }}>Patron Name</small>
              <strong style={{ fontSize: '13.5px' }}>{profile?.full_name || 'Student Reader'}</strong>
            </div>
            <div>
              <small style={{ display: 'block', fontSize: '11.5px', color: '#8c8277' }}>Student ID</small>
              <strong style={{ fontSize: '13.5px' }}>{profile?.student_id || '—'}</strong>
            </div>
            <div>
              <small style={{ display: 'block', fontSize: '11.5px', color: '#8c8277' }}>Phone Number</small>
              <strong style={{ fontSize: '13.5px' }}>{profile?.phone || 'Not provided'}</strong>
            </div>
            <div>
              <small style={{ display: 'block', fontSize: '11.5px', color: '#8c8277' }}>Email</small>
              <strong style={{ fontSize: '13px', wordBreak: 'break-all' }}>{profile?.email || user?.email}</strong>
            </div>
          </div>
        </div>
      </main>

      {/* Sticky Bottom Subtotal + Confirm Bar (reusing Borrowing Checkout styles) */}
      <div className="sh-sticky-bar">
        <div className="sh-sticky-bar-inner">
          <div>
            <div style={{ fontSize: '12px', color: '#7c736a' }}>
              Subtotal ({charges.length} {charges.length === 1 ? 'charge' : 'charges'})
            </div>
            <div style={{ fontSize: '28px', fontWeight: 700, lineHeight: 1.1, color: '#6e472a' }}>
              {formatVnd(totalAmount)}
            </div>
          </div>

          <button
            type="button"
            className="sh-btn-primary"
            style={{ minWidth: '148px' }}
            disabled={submitting || charges.length === 0}
            onClick={handleConfirm}
          >
            {submitting ? 'Confirming…' : 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  )
}
