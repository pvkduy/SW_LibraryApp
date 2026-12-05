import { useState } from 'react'
import { formatVnd } from '../catalog/cartHelpers'
import { CheckCircleIcon, PickupQrSvg, ReceiptIcon } from '../catalog/CatalogIcons.jsx'
import { buildReceiptRows, downloadReceiptPng, receiptHasQr, receiptQrValue } from './receiptExport'

/**
 * Replicates the end-of-checkout receipt screen (CheckoutFlowPage / FineCheckoutPage).
 * Shows the pickup QR box only for receipts that involve a QR (borrow / pickup loans),
 * and provides a "Save Receipt" action that exports the receipt screen as a PNG image.
 */
export function ReceiptDetailView({ receipt, patronName }) {
  const [copiedCode, setCopiedCode] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedNotice, setSavedNotice] = useState(false)

  if (!receipt) return null

  const hasQr = receiptHasQr(receipt)
  const qrValue = receiptQrValue(receipt)
  const displayCode = receipt.pickup_code || qrValue
  const isCounterPending = receipt.is_counter_pending === true
  const rows = buildReceiptRows(receipt, patronName)

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(displayCode)
      setCopiedCode(true)
      window.setTimeout(() => setCopiedCode(false), 2000)
    } catch {
      // clipboard unavailable
    }
  }

  const handleSaveReceipt = async () => {
    if (saving) return
    setSaving(true)
    try {
      await downloadReceiptPng({ receipt, patronName })
      setSavedNotice(true)
      window.setTimeout(() => setSavedNotice(false), 2400)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="sh-success-page sh-reveal">
      <div className="sh-success-badge">
        <CheckCircleIcon size={34} />
      </div>
      <h1 style={{ margin: '0 0 8px', fontSize: '22px', fontWeight: 700, color: '#241e19' }}>
        {isCounterPending ? 'Request Confirmed' : 'Transaction Completed'}
      </h1>
      <p style={{ margin: hasQr ? '0' : '0 0 22px', fontSize: '13.5px', color: '#6e665e', lineHeight: 1.5 }}>
        {isCounterPending
          ? `Awaiting counter payment of ${formatVnd(receipt.amount || 0)} at the circulation desk.`
          : hasQr
            ? 'Show this pickup QR at the circulation desk.'
            : 'Keep this receipt for your records.'}
      </p>

      {hasQr && (
        <div className="sh-qr-box">
          <PickupQrSvg value={qrValue} size={168} />
          <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
            <span style={{ fontSize: '15px', fontWeight: 700, letterSpacing: '1.8px', color: '#6e472a' }}>
              {displayCode}
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              style={{
                background: '#f3ede5',
                border: '1px solid #d9cbbd',
                color: '#6e472a',
                borderRadius: '8px',
                padding: '3px 9px',
                fontSize: '11.5px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {copiedCode ? 'Copied!' : 'Copy'}
            </button>
          </div>
        </div>
      )}

      <div className="sh-receipt-card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '14px',
            fontWeight: 700,
            marginBottom: '10px',
            color: '#241e19',
          }}
        >
          <ReceiptIcon size={16} color="#6e472a" />
          Receipt
        </div>
        {rows.map((row) => (
          <div key={row.label} className="sh-receipt-row">
            <span>{row.label}</span>
            <strong>{row.value}</strong>
          </div>
        ))}
      </div>

      <button
        type="button"
        className="sh-btn-primary"
        style={{ width: '100%' }}
        disabled={saving}
        onClick={handleSaveReceipt}
      >
        {saving ? 'Saving Receipt…' : savedNotice ? 'Receipt Saved' : 'Save Receipt'}
      </button>
    </div>
  )
}
