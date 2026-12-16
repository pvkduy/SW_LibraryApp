import { useState } from 'react'
import { api } from '../../../lib/api'
import { formatDate, formatDateTime } from '../../../lib/dateFormat'
import { formatVnd } from '../catalog/cartHelpers'
import { BackArrowIcon, CheckCircleIcon, ReceiptIcon } from '../catalog/CatalogIcons'
import { BookCoverImage } from '../components/BookCoverImage'
import '../catalog/catalog.css'

function paymentMethodLabel(method) {
  return method === 'card' ? 'Credit / Debit Card' : 'Mobile Banking'
}

function getProjectedDueDate(currentDue, durationDays) {
  if (!currentDue) return null
  const base = new Date(currentDue)
  if (Number.isNaN(base.getTime())) return null
  return new Date(base.getTime() + Number(durationDays || 7) * 86400000)
}

export function RenewalCheckoutPage({
  renewal,
  profile,
  user,
  onBack,
  onViewPaymentHistory,
  onBackToLoans,
  onProfileRefresh,
}) {
  const [step, setStep] = useState('confirm') // 'confirm' | 'success'
  const [paymentMethod, setPaymentMethod] = useState('mobile_banking')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState(null)
  const [resultData, setResultData] = useState(null)
  const [idempotencyKey] = useState(() => renewal?.idempotencyKey || crypto.randomUUID())

  const loan = renewal?.loan || null
  const book = loan?.copies?.books || loan?.books || null
  const barcode = loan?.copies?.barcode || null
  const title = book?.title || 'Premium Book'
  const authors = book?.authors?.join(', ') || 'Unknown Author'
  const renewalFee = Number(renewal?.renewalFee || 5000)
  const durationDays = Number(renewal?.durationDays || 7)
  const currentDue = loan?.due_at || loan?.due_date || null
  const projectedDue = getProjectedDueDate(currentDue, durationDays)

  const handleConfirm = async () => {
    if (!renewal?.loanItemId) return
    setSubmitting(true)
    setErrorMsg(null)
    try {
      const data = await api.invoke('renew-loan', {
        loan_item_id: renewal.loanItemId,
        pay_renewal_fee: true,
        method: paymentMethod,
        idempotency_key: idempotencyKey,
      })

      if (!data?.success) {
        throw new Error(data?.message || 'Renewal payment could not be completed. Please try again.')
      }

      setResultData({
        receipt_number: data.receipt_number || 'Issued',
        renewal_fee: data.renewal_fee ?? renewalFee,
        new_due_date: data.new_due_date || projectedDue?.toISOString() || null,
        method: paymentMethod,
        timestamp: new Date().toISOString(),
      })

      if (onProfileRefresh) await onProfileRefresh()
      setStep('success')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      setErrorMsg(err.message || 'Renewal payment failed. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (step === 'success' && resultData) {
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
            Your Premium loan renewal is confirmed. You can keep reading &ldquo;{title}&rdquo; for {durationDays} more days.
          </p>

          <div className="sh-receipt-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '14px', fontWeight: 700, marginBottom: '10px', color: '#241e19' }}>
              <ReceiptIcon size={16} color="#6e472a" />
              Receipt
            </div>
            <div className="sh-receipt-row">
              <span>Reference ID</span>
              <strong>{resultData.receipt_number}</strong>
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
              <span>Book</span>
              <strong>{title}</strong>
            </div>
            <div className="sh-receipt-row">
              <span>Extension</span>
              <strong>+{durationDays} days</strong>
            </div>
            {resultData.new_due_date && (
              <div className="sh-receipt-row">
                <span>New Due Date</span>
                <strong style={{ color: '#2e6930' }}>{formatDate(resultData.new_due_date)}</strong>
              </div>
            )}
            <div className="sh-receipt-row">
              <span>Payment Method</span>
              <strong>{paymentMethodLabel(resultData.method)}</strong>
            </div>
            <div className="sh-receipt-row">
              <span>Amount Paid</span>
              <strong>{formatVnd(resultData.renewal_fee)}</strong>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button
              type="button"
              className="sh-btn-primary"
              style={{ width: '100%' }}
              onClick={onBackToLoans}
            >
              Back to My Loans
            </button>
            <button
              type="button"
              className="sh-btn-outline"
              style={{ width: '100%' }}
              onClick={onViewPaymentHistory}
            >
              View Payment History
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
              aria-label="Back to my loans"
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

        {/* Premium Renewal Item Card */}
        <section className="fine-checkout-items">
          <article className="fine-checkout-item-card">
            <div className="fine-charge-cover">
              <BookCoverImage
                coverPath={book?.cover_path}
                alt={title}
                fallback={<span aria-hidden="true">{title.slice(0, 1).toUpperCase()}</span>}
              />
            </div>
            <div className="fine-charge-body">
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <span className="sh-badge-premium">Premium</span>
                <span className="fine-breakdown-tag">Loan Renewal (+{durationDays} days)</span>
              </div>
              <h3 style={{ marginTop: '6px' }}>{title}</h3>
              <p className="fine-charge-author">{authors}</p>
              {barcode && <div className="fine-charge-barcode">{barcode}</div>}
              {currentDue && projectedDue && (
                <div style={{ fontSize: '12px', color: '#6e665e', marginTop: '6px' }}>
                  Due date: <strong>{formatDate(currentDue)}</strong> →{' '}
                  <strong style={{ color: '#2e6930' }}>{formatDate(projectedDue)}</strong>
                </div>
              )}
              <div className="fine-charge-price-row">
                <strong className="fine-charge-amount" style={{ color: '#6e472a' }}>
                  {formatVnd(renewalFee)}
                </strong>
                <span className="fine-breakdown-tag">Non-member Premium renewal fee</span>
              </div>
            </div>
          </article>
        </section>

        {/* Payment Method */}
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

        {/* Patron Details Card */}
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

      {/* Sticky Bottom Subtotal + Confirm Bar */}
      <div className="sh-sticky-bar">
        <div className="sh-sticky-bar-inner">
          <div>
            <div style={{ fontSize: '12px', color: '#7c736a' }}>Subtotal (1 renewal)</div>
            <div style={{ fontSize: '28px', fontWeight: 700, lineHeight: 1.1, color: '#6e472a' }}>
              {formatVnd(renewalFee)}
            </div>
          </div>

          <button
            type="button"
            className="sh-btn-primary"
            style={{ minWidth: '148px' }}
            disabled={submitting || !renewal?.loanItemId}
            onClick={handleConfirm}
          >
            {submitting ? 'Confirming…' : 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  )
}
