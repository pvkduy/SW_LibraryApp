import { useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate } from '../../../lib/dateFormat'
import { BackArrowIcon } from '../catalog/CatalogIcons.jsx'
import { ReceiptDetailView } from './ReceiptDetailView.jsx'
import { receiptLabel } from './receiptExport'
import { ReceiptListSkeleton } from '../components/ReaderSkeletons.jsx'

const PAYMENT_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'loans', label: 'Loans' },
  { id: 'fines', label: 'Fines' },
  { id: 'membership', label: 'Membership' },
]

const FINE_TYPES = new Set(['fine', 'overdue_fine', 'damage', 'damage_fee', 'loss', 'loss_fee'])

function matchesPaymentFilter(entry, filter) {
  if (filter === 'all') return true
  if (filter === 'loans') {
    return (
      entry.type === 'loan_checkout'
      || entry.type === 'borrow_fee'
      || entry.type === 'premium_fee'
      || entry.ref_type === 'loan_item'
      || Boolean(entry.pickup_code)
    )
  }
  if (filter === 'fines') return FINE_TYPES.has(entry.type)
  if (filter === 'membership') return entry.type === 'membership'
  return true
}

/**
 * Payment History screen (matching Payment History.png reference).
 * Combines immutable `receipts` (fines, memberships, paid borrow fees) with
 * `loan_requests` (including free standard loans and counter-pending borrow checkouts)
 * so every completed checkout and payment appears with its real pickup QR / receipt details.
 */
export function PaymentHistoryPage({ profile, user, onBack }) {
  const uid = profile?.id || user?.id || null
  const cacheKey = uid ? `reader:payments:${uid}` : ''
  const cachedEntries = getCachedView(cacheKey)
  const [entries, setEntries] = useState(() => cachedEntries || [])
  const [loading, setLoading] = useState(() => cachedEntries === undefined)
  const [activeFilter, setActiveFilter] = useState('all')
  const [selectedEntry, setSelectedEntry] = useState(null)

  useEffect(() => {
    let cancelled = false

    const loadHistory = async () => {
      if (getCachedView(cacheKey) === undefined) setLoading(true)
      try {
        if (!uid) return

        const [receiptsRes, loanReqRes, paymentsRes] = await Promise.all([
          supabase
            .from('receipts')
            .select('*')
            .eq('uid', uid)
            .order('created_at', { ascending: false }),
          supabase
            .from('loan_requests')
            .select(`
              id,
              pickup_code,
              status,
              created_at,
              loan_items (
                id,
                fee,
                status,
                is_premium,
                books ( title ),
                copies ( barcode )
              )
            `)
            .eq('uid', uid)
            .neq('status', 'cancelled')
            .order('created_at', { ascending: false }),
          supabase
            .from('payments')
            .select('id, request_id, method, status, amount, reference_code, created_at')
            .eq('uid', uid),
        ])

        if (cancelled) return

        const receiptRows = receiptsRes.error ? [] : (receiptsRes.data || [])
        const loanRequests = loanReqRes.error ? [] : (loanReqRes.data || [])
        const payments = paymentsRes.error ? [] : (paymentsRes.data || [])

        const paymentByRequestId = new Map()
        for (const p of payments) {
          if (p.request_id) paymentByRequestId.set(p.request_id, p)
        }

        const receiptByLoanItemId = new Map()
        for (const r of receiptRows) {
          if (r.ref_type === 'loan_item' && r.ref_id) {
            receiptByLoanItemId.set(r.ref_id, r)
          }
        }

        const consumedReceiptIds = new Set()
        const merged = []

        // 1. Add every loan checkout (free standard loans, counter checkouts, paid online checkouts)
        for (const req of loanRequests) {
          const items = req.loan_items || []
          const payment = paymentByRequestId.get(req.id)
          const linkedReceipts = items
            .map((item) => receiptByLoanItemId.get(item.id))
            .filter(Boolean)

          for (const lr of linkedReceipts) consumedReceiptIds.add(lr.id)

          const totalFee = payment
            ? Number(payment.amount || 0)
            : items.reduce((sum, item) => sum + Number(item.fee || 0), 0)

          const isCounterPending =
            payment?.method === 'counter' && payment?.status === 'pending' && totalFee > 0

          const itemSummary = items
            .map((item) => {
              const title = item.books?.title || 'Library book'
              const barcode = item.copies?.barcode
              return barcode ? `${title} (${barcode})` : title
            })
            .join(', ')

          const refId = req.pickup_code ? `RSH-${req.pickup_code}` : req.id.slice(0, 8).toUpperCase()
          const method = totalFee === 0
            ? 'free'
            : (payment?.method || linkedReceipts[0]?.method || 'online')

          merged.push({
            id: `loan-req-${req.id}`,
            type: totalFee > 0 ? 'borrow_fee' : 'loan_checkout',
            title: totalFee > 0 ? 'Book loan payment' : 'Book loan checkout',
            number: refId,
            reference_id: refId,
            pickup_code: req.pickup_code || null,
            receipt_number: linkedReceipts.map((r) => r.number).filter(Boolean).join(', ') || null,
            amount: totalFee,
            method,
            is_counter_pending: isCounterPending,
            notes: itemSummary || null,
            created_at: req.created_at,
          })
        }

        // 2. Add all remaining receipts (fines, memberships, reversals, manual, or standalone borrow fees)
        for (const r of receiptRows) {
          if (consumedReceiptIds.has(r.id)) continue
          merged.push({
            ...r,
            reference_id: r.number || r.id?.slice(0, 8).toUpperCase(),
          })
        }

        merged.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        setCachedView(cacheKey, merged)
        setEntries(merged)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadHistory()
    return () => { cancelled = true }
  }, [uid, cacheKey])

  const patronName = profile?.full_name || user?.email || 'Library Patron'
  const filteredEntries = entries.filter((entry) => matchesPaymentFilter(entry, activeFilter))
  const emptyMessage = activeFilter === 'loans'
    ? 'No loan checkout receipts yet.'
    : activeFilter === 'fines'
      ? 'No fine payment receipts yet.'
      : activeFilter === 'membership'
        ? 'No membership receipts yet.'
        : 'No receipts have been recorded yet.'

  if (selectedEntry) {
    return (
      <div className="sh-app-shell" style={{ background: '#ffffff' }}>
        <header className="sh-topbar">
          <div className="sh-topbar-inner">
            <div className="sh-topbar-left">
              <button
                type="button"
                className="sh-icon-btn sh-icon-btn-ghost"
                onClick={() => setSelectedEntry(null)}
                aria-label="Back to payment history"
              >
                <BackArrowIcon size={22} />
              </button>
            </div>
            <div className="sh-topbar-center">Receipt Details</div>
            <div className="sh-topbar-right" />
          </div>
        </header>

        <ReceiptDetailView receipt={selectedEntry} patronName={patronName} />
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
              aria-label="Back to My Loans"
            >
              <BackArrowIcon size={22} />
            </button>
          </div>
          <div className="sh-topbar-center">Payment History</div>
          <div className="sh-topbar-right" />
        </div>
      </header>

      <main className="sh-container sh-container-narrow">
        <div className="sh-pill-row" role="tablist" aria-label="Filter payment history" style={{ marginBottom: '14px' }}>
          {PAYMENT_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              role="tab"
              aria-selected={activeFilter === filter.id}
              className={`sh-pill ${activeFilter === filter.id ? 'active' : ''}`}
              onClick={() => setActiveFilter(filter.id)}
            >
              {filter.label}
            </button>
          ))}
        </div>

        {loading ? (
          <ReceiptListSkeleton count={4} />
        ) : filteredEntries.length === 0 ? (
          <div className="reader-card sh-reveal">
            <p className="receipt-history-empty">{emptyMessage}</p>
          </div>
        ) : (
          <div className="receipt-history-list sh-stagger" key={activeFilter}>
            {filteredEntries.map((entry) => (
              <button
                type="button"
                key={entry.id}
                className="receipt-history-card"
                onClick={() => setSelectedEntry(entry)}
              >
                <strong>{receiptLabel(entry).toUpperCase()}</strong>
                <span className="receipt-history-meta">
                  <time>{formatDate(entry.created_at)}</time>
                  <span className="receipt-number-badge">
                    {entry.number || entry.reference_id}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
