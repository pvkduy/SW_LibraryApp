import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { formatDate, formatDateTime } from '../../../lib/dateFormat'
import { formatVndInput, handleVndInputChange } from '../../../lib/currencyFormat'
import { IconCalendar } from '../components/AdminIcons'
import { AdminFilterSelect, AdminSearchBar, AdminTablePagination, AdminTableToolbar, formatTableCount } from '../components/AdminTableControls'

const PAGE_SIZE = 15

const REVERSAL_REASONS = [
  { value: 'entry_error', label: 'Entry Error (Mistyped amount / wrong record)' },
  { value: 'refund_exception', label: 'Refund Exception (Approved staff refund)' },
  { value: 'lost_returned', label: 'Lost Book Returned (Refund replacement fee)' },
  { value: 'cancellation', label: 'Cancellation (Membership / cancelled order)' },
]

function matchesReceiptType(receiptType, filterType) {
  if (filterType === 'all') return true
  if (filterType === 'fine') return ['fine', 'overdue_fine'].includes(receiptType)
  if (filterType === 'damage') return ['damage', 'damage_fee'].includes(receiptType)
  if (filterType === 'loss') return ['loss', 'loss_fee'].includes(receiptType)
  if (filterType === 'borrow_fee') return ['borrow_fee', 'premium_fee'].includes(receiptType)
  return receiptType === filterType
}

function formatChargeType(type) {
  const labels = {
    fine: 'Overdue Fine',
    overdue_fine: 'Overdue Fine',
    damage: 'Damage Fee',
    damage_fee: 'Damage Fee',
    loss: 'Loss Replacement',
    loss_fee: 'Loss Replacement',
    borrow_fee: 'Borrow Fee',
    premium_fee: 'Premium Fee',
    membership: 'Membership',
    reversal: 'Reversal / Refund',
    manual: 'Manual Receipt',
  }
  return labels[type] || String(type || '').replaceAll('_', ' ')
}

function csvCell(value) {
  let str = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`
  return `"${str.replaceAll('"', '""')}"`
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function getDerivedReceiptStatus(rc, reversalByOriginalId) {
  if (rc.type === 'reversal') return 'Reversal'
  const rev = reversalByOriginalId[rc.id]
  if (!rev) return 'Valid'
  return rev.reason_code === 'entry_error' ? 'Voided' : 'Reversed'
}

function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function printReceiptWindow(rc, isReversed, reversalRec, creatorName) {
  const win = window.open('', '_blank', 'width=720,height=840')
  if (!win) return
  const amount = Number(rc.amount) || 0
  const derived = rc.type === 'reversal'
    ? 'Reversal Entry'
    : isReversed
      ? `${reversalRec?.reason_code === 'entry_error' ? 'Voided' : 'Reversed'} (by ${reversalRec?.number || 'reversal'})`
      : 'Valid'
  const statusLabel = derived

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>Receipt ${escapeHtml(rc.number)} — ShelfHelp</title>
  <style>
    body { font-family: "Plus Jakarta Sans", system-ui, -apple-system, sans-serif; color: #241e19; padding: 32px; max-width: 620px; margin: 0 auto; }
    .header { border-bottom: 2px solid #6e472a; padding-bottom: 14px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: baseline; }
    .brand { font-size: 20px; font-weight: 700; color: #6e472a; }
    .meta { font-size: 13px; color: #6e665e; }
    h1 { font-size: 18px; margin: 0 0 16px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
    td { padding: 9px 6px; border-bottom: 1px solid #ede6db; font-size: 14px; }
    td.label { color: #6e665e; width: 38%; }
    td.val { font-weight: 600; text-align: right; }
    .amount { font-size: 22px; font-weight: 700; color: ${amount < 0 ? '#b3261e' : '#2e7d32'}; }
    .footer { margin-top: 28px; font-size: 12px; color: #8c827a; border-top: 1px dashed #d6cec3; padding-top: 12px; }
    @media print { button { display: none; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">ShelfHelp Library</div>
      <div class="meta">Official Payment & Adjustment Receipt</div>
    </div>
    <div class="meta">Printed: ${escapeHtml(formatDateTime(new Date().toISOString()))}</div>
  </div>
  <h1>Receipt ${escapeHtml(rc.number)}</h1>
  <table>
    <tr><td class="label">Status</td><td class="val">${escapeHtml(statusLabel)}</td></tr>
    <tr><td class="label">Payer</td><td class="val">${escapeHtml(rc.profiles?.full_name || 'N/A')} (${escapeHtml(rc.profiles?.student_id || rc.profiles?.email || '—')})</td></tr>
    <tr><td class="label">Category / Type</td><td class="val">${escapeHtml(formatChargeType(rc.type))}${rc.manual ? ' (Manual)' : ''}</td></tr>
    <tr><td class="label">Payment Method</td><td class="val" style="text-transform:capitalize">${escapeHtml(rc.method || '—')}</td></tr>
    <tr><td class="label">Amount</td><td class="val amount">${amount < 0 ? '-' : '+'}${Math.abs(amount).toLocaleString('vi-VN')} đ</td></tr>
    <tr><td class="label">Issued At</td><td class="val">${escapeHtml(formatDateTime(rc.created_at))}</td></tr>
    <tr><td class="label">Issued By</td><td class="val">${escapeHtml(creatorName || (rc.created_by_type === 'system' ? 'System' : 'Library Staff'))}</td></tr>
    ${rc.reason_code ? `<tr><td class="label">Reason Code</td><td class="val">${escapeHtml(rc.reason_code)}</td></tr>` : ''}
    <tr><td class="label">Notes / Reason</td><td class="val">${escapeHtml(rc.notes || '—')}</td></tr>
  </table>
  <div class="footer">
    ShelfHelp Smart Library Management System · Append-only ledger record ID: ${escapeHtml(rc.id)}
  </div>
  <div style="margin-top:18px;text-align:right">
    <button onclick="window.print()" style="padding:8px 16px;background:#6e472a;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:600">Print / Save PDF</button>
  </div>
</body>
</html>`
  win.document.write(html)
  win.document.close()
}

export function FinancialLedgerPage() {
  const [receipts, setReceipts] = useState([])
  const [charges, setCharges] = useState([])
  const [students, setStudents] = useState([])
  const [staffNames, setStaffNames] = useState({})
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState(null)
  const [feedback, setFeedback] = useState(null)

  const [activeTab, setActiveTab] = useState('receipts') // receipts | outstanding
  const [filterType, setFilterType] = useState('all')
  const [filterMethod, setFilterMethod] = useState('all')
  const [filterStatus, setFilterStatus] = useState('all') // all | valid | reversed | manual
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [searchQuery, setSearchQuery] = useState('')

  const [chargeFilterType, setChargeFilterType] = useState('all')
  const [chargeSearch, setChargeSearch] = useState('')
  const [receiptSort, setReceiptSort] = useState('date_desc') // date_desc | date_asc | amount_desc
  const [chargeSort, setChargeSort] = useState('date_desc') // date_desc | amount_desc
  const [receiptPage, setReceiptPage] = useState(1)
  const [chargePage, setChargePage] = useState(1)

  // Side drawer & modals
  const [selectedReceiptId, setSelectedReceiptId] = useState(null)
  const [showManualModal, setShowManualModal] = useState(false)
  const [manualForm, setManualForm] = useState({
    uid: '',
    amount: '',
    method: 'cash',
    type: 'manual',
    reason: '',
  })
  const [showReverseModal, setShowReverseModal] = useState(false)
  const [reverseForm, setReverseForm] = useState({
    reason_code: 'entry_error',
    notes: '',
    waive_charge: false,
  })
  const [submitting, setSubmitting] = useState(false)

  const loadFinancialData = useCallback(async () => {
    setLoading(true)
    setErrorMessage(null)
    try {
      const [
        { data: rcData, error: rcErr },
        { data: chData, error: chErr },
        { data: profData, error: profErr },
      ] = await Promise.all([
        supabase
          .from('receipts')
          .select(`
            id, number, uid, amount, method, type, ref_type, ref_id, charge_id,
            reverses_receipt_id, reason_code, manual, notes, created_by_type, created_by_id, created_at,
            profiles:uid ( full_name, email, student_id )
          `)
          .order('created_at', { ascending: false }),
        supabase
          .from('charges')
          .select(`
            id, uid, amount, type, status, notes, created_at,
            profiles:uid ( full_name, email, student_id )
          `)
          .eq('status', 'unpaid')
          .order('created_at', { ascending: false }),
        supabase
          .from('profiles')
          .select('id, role, full_name, email, student_id, status')
          .order('full_name', { ascending: true }),
      ])

      if (rcErr) throw rcErr
      if (chErr) throw chErr
      if (profErr) throw profErr

      const allProfiles = profData || []
      const staffMap = {}
      const studentList = []
      for (const p of allProfiles) {
        staffMap[p.id] = p.full_name || p.email
        if (p.role === 'student') studentList.push(p)
      }

      setReceipts(rcData || [])
      setCharges(chData || [])
      setStudents(studentList)
      setStaffNames(staffMap)
    } catch (err) {
      setErrorMessage(err?.message || 'Unable to load financial ledger data.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    ;(async () => {
      if (active) await loadFinancialData()
    })()
    return () => { active = false }
  }, [loadFinancialData])

  // Map original receipt id -> reversal receipt row (append-only derived status)
  const reversalByOriginalId = useMemo(() => {
    const map = {}
    for (const r of receipts) {
      if (r.reverses_receipt_id) map[r.reverses_receipt_id] = r
    }
    return map
  }, [receipts])

  const receiptById = useMemo(() => {
    const map = {}
    for (const r of receipts) map[r.id] = r
    return map
  }, [receipts])

  const selectedReceipt = selectedReceiptId ? receiptById[selectedReceiptId] || null : null

  const totalRevenue = receipts.reduce((sum, r) => sum + (Number(r.amount) || 0), 0)
  const totalOutstanding = charges.reduce((sum, c) => sum + (Number(c.amount) || 0), 0)
  const reversedCount = Object.keys(reversalByOriginalId).length

  const filteredReceipts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null

    const list = receipts.filter((r) => {
      if (!matchesReceiptType(r.type, filterType)) return false
      if (filterMethod !== 'all' && r.method !== filterMethod) return false

      const derivedStatus = getDerivedReceiptStatus(r, reversalByOriginalId)
      if (filterStatus === 'valid' && derivedStatus !== 'Valid') return false
      if (filterStatus === 'voided' && derivedStatus !== 'Voided') return false
      if (filterStatus === 'reversed' && derivedStatus !== 'Reversed' && derivedStatus !== 'Reversal') return false
      if (filterStatus === 'manual' && !r.manual) return false

      const createdMs = new Date(r.created_at).getTime()
      if (fromMs !== null && createdMs < fromMs) return false
      if (toMs !== null && createdMs > toMs) return false

      if (!q) return true
      return (
        r.number?.toLowerCase().includes(q) ||
        r.profiles?.full_name?.toLowerCase().includes(q) ||
        r.profiles?.student_id?.toLowerCase().includes(q) ||
        r.profiles?.email?.toLowerCase().includes(q) ||
        r.notes?.toLowerCase().includes(q)
      )
    })
    return [...list].sort((a, b) => {
      if (receiptSort === 'date_asc') return new Date(a.created_at) - new Date(b.created_at)
      if (receiptSort === 'amount_desc') return Math.abs(Number(b.amount) || 0) - Math.abs(Number(a.amount) || 0)
      return new Date(b.created_at) - new Date(a.created_at)
    })
  }, [receipts, reversalByOriginalId, filterType, filterMethod, filterStatus, dateFrom, dateTo, searchQuery, receiptSort])

  const filteredCharges = useMemo(() => {
    const q = chargeSearch.trim().toLowerCase()
    const list = charges.filter((ch) => {
      const matchType = chargeFilterType === 'all' || ch.type === chargeFilterType
      const matchSearch =
        !q ||
        ch.profiles?.full_name?.toLowerCase().includes(q) ||
        ch.profiles?.student_id?.toLowerCase().includes(q) ||
        ch.notes?.toLowerCase().includes(q) ||
        ch.type?.toLowerCase().includes(q)
      return matchType && matchSearch
    })
    return [...list].sort((a, b) => {
      if (chargeSort === 'amount_desc') return (Number(b.amount) || 0) - (Number(a.amount) || 0)
      return new Date(b.created_at) - new Date(a.created_at)
    })
  }, [charges, chargeFilterType, chargeSearch, chargeSort])

  const receiptTotalPages = Math.max(1, Math.ceil(filteredReceipts.length / PAGE_SIZE))
  const safeReceiptPage = Math.min(receiptPage, receiptTotalPages)
  const visibleReceipts = filteredReceipts.slice((safeReceiptPage - 1) * PAGE_SIZE, safeReceiptPage * PAGE_SIZE)

  const chargeTotalPages = Math.max(1, Math.ceil(filteredCharges.length / PAGE_SIZE))
  const safeChargePage = Math.min(chargePage, chargeTotalPages)
  const visibleCharges = filteredCharges.slice((safeChargePage - 1) * PAGE_SIZE, safeChargePage * PAGE_SIZE)

  const buildReceiptExportData = () => {
    const gross = filteredReceipts.filter((r) => Number(r.amount) > 0).reduce((s, r) => s + Number(r.amount), 0)
    const reversals = filteredReceipts.filter((r) => Number(r.amount) < 0).reduce((s, r) => s + Number(r.amount), 0)
    const net = gross + reversals
    const headers = [
      'Receipt Number', 'Status', 'Manual', 'Payer Name', 'Student ID',
      'Type', 'Method', 'Amount (VND)', 'Created By', 'Created At', 'Reversal Ref', 'Reason Code', 'Notes',
    ]
    const rows = filteredReceipts.map((r) => {
      const status = getDerivedReceiptStatus(r, reversalByOriginalId)
      const creator = r.created_by_id ? (staffNames[r.created_by_id] || r.created_by_type) : r.created_by_type
      const revRef = reversalByOriginalId[r.id]?.number || (r.reverses_receipt_id ? receiptById[r.reverses_receipt_id]?.number : '') || ''
      return [
        r.number,
        status,
        r.manual ? 'Yes' : 'No',
        r.profiles?.full_name || '',
        r.profiles?.student_id || '',
        formatChargeType(r.type),
        r.method || '',
        Number(r.amount) || 0,
        creator || '',
        formatDateTime(r.created_at),
        revRef,
        r.reason_code || '',
        r.notes || '',
      ]
    })
    return { gross, reversals, net, headers, rows }
  }

  const handleExportCsv = () => {
    const { gross, reversals, net, headers, rows } = buildReceiptExportData()
    const summary = [
      ['Report', 'Financial Receipt Log'],
      ['Gross Collections (VND)', String(gross)],
      ['Total Reversals (VND)', String(reversals)],
      ['Net Revenue (VND)', String(net)],
      ['Row Count', String(rows.length)],
      [],
    ].map((line) => line.map(csvCell).join(','))

    const csvContent = `\uFEFF${[...summary, headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n')}`
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `shelfhelp-receipts-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const handleExportExcel = () => {
    const { gross, reversals, net, headers, rows } = buildReceiptExportData()
    const summaryXml = [
      ['Report', 'Financial Receipt Log'],
      ['Gross Collections (VND)', gross],
      ['Total Reversals (VND)', reversals],
      ['Net Revenue (VND)', net],
      ['Row Count', rows.length],
    ].map(([k, v]) => `<Row><Cell><Data ss:Type="String">${escapeXml(k)}</Data></Cell><Cell><Data ss:Type="${typeof v === 'number' ? 'Number' : 'String'}">${escapeXml(v)}</Data></Cell></Row>`).join('')
    const headerXml = `<Row>${headers.map((h) => `<Cell><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`).join('')}</Row>`
    const dataXml = rows.map((row) => `<Row>${row.map((val) => `<Cell><Data ss:Type="${typeof val === 'number' ? 'Number' : 'String'}">${escapeXml(val)}</Data></Cell>`).join('')}</Row>`).join('')
    const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Summary"><Table>${summaryXml}</Table></Worksheet><Worksheet ss:Name="Receipts"><Table>${headerXml}${dataXml}</Table></Worksheet></Workbook>`
    const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `shelfhelp-receipts-${new Date().toISOString().slice(0, 10)}.xls`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const handleExportPdf = () => {
    const { gross, reversals, net, headers, rows } = buildReceiptExportData()
    const win = window.open('', '_blank', 'width=1024,height=780')
    if (!win) return
    win.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8" /><title>Financial Receipt Log — ShelfHelp</title><style>body{font-family:"Plus Jakarta Sans",system-ui,sans-serif;padding:24px;color:#241e19}h1{margin:0 0 8px;color:#6e472a}.meta{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;margin-bottom:14px;padding-bottom:8px;border-bottom:2px solid #6e472a}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #e5ddd3;padding:5px 7px;text-align:left}th{background:#faf6f0}@media print{.no-print{display:none}}</style></head><body><div style="display:flex;justify-content:space-between;align-items:center"><h1>ShelfHelp — Financial Receipt Log</h1><button class="no-print" onclick="window.print()" style="padding:7px 14px;background:#6e472a;color:#fff;border:none;border-radius:6px;cursor:pointer">Print / Save PDF</button></div><div class="meta"><span><strong>Gross:</strong> ${gross.toLocaleString('vi-VN')} đ</span><span><strong>Reversals:</strong> ${reversals.toLocaleString('vi-VN')} đ</span><span><strong>Net Revenue:</strong> ${net.toLocaleString('vi-VN')} đ</span><span><strong>Rows:</strong> ${rows.length}</span></div><table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`)
    win.document.close()
  }

  const handleCreateManualReceipt = async (e) => {
    e.preventDefault()
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('create-manual-receipt', {
        uid: manualForm.uid,
        amount: Number(manualForm.amount),
        method: manualForm.method,
        type: manualForm.type,
        reason: manualForm.reason.trim(),
      })
      setShowManualModal(false)
      setManualForm({ uid: '', amount: '', method: 'cash', type: 'manual', reason: '' })
      setFeedback({ type: 'success', message: res.message || 'Manual receipt created.' })
      await loadFinancialData()
      if (res.data?.receipt_id) setSelectedReceiptId(res.data.receipt_id)
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to create manual receipt.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleReverseReceipt = async (e) => {
    e.preventDefault()
    if (!selectedReceipt) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('reverse-receipt', {
        receipt_id: selectedReceipt.id,
        reason_code: reverseForm.reason_code,
        notes: reverseForm.notes.trim(),
        waive_charge: reverseForm.waive_charge,
      })
      setShowReverseModal(false)
      setReverseForm({ reason_code: 'entry_error', notes: '', waive_charge: false })
      setFeedback({ type: 'success', message: res.message || 'Reversal receipt issued.' })
      await loadFinancialData()
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to reverse receipt.' })
    } finally {
      setSubmitting(false)
    }
  }

  const canReverseSelected = Boolean(
    selectedReceipt &&
    selectedReceipt.type !== 'reversal' &&
    Number(selectedReceipt.amount) > 0 &&
    !selectedReceipt.reverses_receipt_id &&
    !reversalByOriginalId[selectedReceipt.id]
  )

  return (
    <div className="admin-ledger-page">
      <div className="admin-page-title-row">
        <div>
          <h1 className="admin-page-title">Financial Ledger</h1>
          <div className="admin-page-desc">
            Append-only receipts, manual adjustments, reversals/refunds, CSV export, and outstanding student charges.
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="admin-btn-primary"
            onClick={() => {
              setFeedback(null)
              setShowManualModal(true)
            }}
          >
            + Manual Receipt
          </button>
          <button
            type="button"
            className="admin-btn-outline"
            onClick={handleExportExcel}
            disabled={filteredReceipts.length === 0}
          >
            Excel
          </button>
          <button
            type="button"
            className="admin-btn-outline"
            onClick={handleExportPdf}
            disabled={filteredReceipts.length === 0}
          >
            Print / PDF
          </button>
        </div>
      </div>

      {(errorMessage || feedback) && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            backgroundColor: (errorMessage || feedback?.type === 'error') ? '#fee2e2' : '#dcfce7',
            color: (errorMessage || feedback?.type === 'error') ? '#991b1b' : '#166534',
            fontWeight: 600,
            fontSize: '14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{errorMessage || feedback?.message}</span>
          <button
            type="button"
            onClick={() => { setErrorMessage(null); setFeedback(null) }}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: 700, color: 'inherit' }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="admin-ledger-summary" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div className="admin-ledger-card">
          <div className="admin-ledger-label">Net revenue collected</div>
          <div className="admin-ledger-value" style={{ color: totalRevenue < 0 ? '#b3261e' : '#2e7d32' }}>
            {totalRevenue.toLocaleString('vi-VN')} đ
          </div>
          <div className="admin-ledger-caption">{receipts.length} receipt entries (signed net)</div>
        </div>

        <div className="admin-ledger-card">
          <div className="admin-ledger-label">Outstanding charges</div>
          <div className="admin-ledger-value" style={{ color: '#b3261e' }}>
            {totalOutstanding.toLocaleString('vi-VN')} đ
          </div>
          <div className="admin-ledger-caption">{charges.length} unpaid fines and fees</div>
        </div>

        <div className="admin-ledger-card">
          <div className="admin-ledger-label">Reversals & refunds</div>
          <div className="admin-ledger-value" style={{ color: '#6e472a' }}>
            {reversedCount}
          </div>
          <div className="admin-ledger-caption">Audited reversal entries in ledger</div>
        </div>
      </div>

      {/* Tab Switcher */}
      <div className="admin-ledger-tabs">
        <button
          type="button"
          className={`admin-ledger-tab ${activeTab === 'receipts' ? 'active' : ''}`}
          onClick={() => setActiveTab('receipts')}
        >
          Receipts ({receipts.length})
        </button>
        <button
          type="button"
          className={`admin-ledger-tab ${activeTab === 'outstanding' ? 'active' : ''}`}
          onClick={() => setActiveTab('outstanding')}
        >
          Outstanding ({charges.length})
        </button>
      </div>

      {loading ? (
        <p style={{ color: '#6e665e' }}>Loading ledger...</p>
      ) : activeTab === 'receipts' ? (
        <div className="admin-ledger-receipts">
          <AdminSearchBar
            value={searchQuery}
            onChange={(val) => { setSearchQuery(val); setReceiptPage(1) }}
            onLookup={loadFinancialData}
            onClear={() => { setSearchQuery(''); setReceiptPage(1) }}
            onScan={(code) => { setSearchQuery(code); setReceiptPage(1) }}
            onExport={handleExportCsv}
            exportLabel="Batch Export"
            exportDisabled={filteredReceipts.length === 0}
            placeholder="Search receipt #, student, ID, or notes..."
            scanTitle="Scan receipt code or student ID"
          />

          <div className="admin-filter-row">
            <div className="admin-filter-row-group">
              <AdminFilterSelect
                value={filterType}
                onChange={(e) => { setFilterType(e.target.value); setReceiptPage(1) }}
                ariaLabel="Filter receipt type"
              >
                <option value="all">Type: All types</option>
                <option value="fine">Overdue Fine</option>
                <option value="damage">Damage Fee</option>
                <option value="loss">Loss Replacement</option>
                <option value="borrow_fee">Borrow / Premium Fee</option>
                <option value="membership">Membership</option>
                <option value="reversal">Reversal / Refund</option>
                <option value="manual">Manual</option>
              </AdminFilterSelect>
              <AdminFilterSelect
                value={filterMethod}
                onChange={(e) => { setFilterMethod(e.target.value); setReceiptPage(1) }}
                ariaLabel="Filter payment method"
              >
                <option value="all">Method: All methods</option>
                <option value="cash">Cash</option>
                <option value="transfer">Transfer / QR</option>
                <option value="card">Card</option>
                <option value="mobile_banking">Mobile Banking</option>
                <option value="online">Online</option>
                <option value="counter">Counter</option>
              </AdminFilterSelect>
              <AdminFilterSelect
                value={filterStatus}
                onChange={(e) => { setFilterStatus(e.target.value); setReceiptPage(1) }}
                ariaLabel="Filter receipt status"
              >
                <option value="all">Status: All statuses</option>
                <option value="valid">Valid only</option>
                <option value="voided">Voided (Entry Error)</option>
                <option value="reversed">Reversed / Reversals</option>
                <option value="manual">Manual entries</option>
              </AdminFilterSelect>
              <label className="admin-date-range">
                <IconCalendar size={13} />
                <span>From</span>
                <input
                  type="date"
                  aria-label="From date"
                  value={dateFrom}
                  onChange={(e) => { setDateFrom(e.target.value); setReceiptPage(1) }}
                />
                <span>to</span>
                <input
                  type="date"
                  aria-label="To date"
                  value={dateTo}
                  onChange={(e) => { setDateTo(e.target.value); setReceiptPage(1) }}
                />
              </label>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: selectedReceipt ? 'minmax(0, 1fr) 380px' : '1fr', gap: '16px', alignItems: 'start' }}>
            <div className="admin-ledger-table-wrap">
              <AdminTableToolbar
                meta={formatTableCount(filteredReceipts.length, 'receipt', 'receipts', receipts.length)}
                sort={{
                  type: 'select',
                  value: receiptSort,
                  onChange: (e) => { setReceiptSort(e.target.value); setReceiptPage(1) },
                  ariaLabel: 'Sort receipts',
                  options: [
                    { value: 'date_desc', label: 'Sort: Newest' },
                    { value: 'date_asc', label: 'Sort: Oldest' },
                    { value: 'amount_desc', label: 'Sort: Highest Amount' },
                  ],
                }}
                onRefresh={loadFinancialData}
              />
              <table className="admin-ledger-table">
                <thead>
                  <tr style={{ background: '#faf6f0', borderBottom: '1px solid #ede6db', color: '#52473f', fontSize: '13px' }}>
                    <th style={{ padding: '12px 14px' }}>Receipt #</th>
                    <th style={{ padding: '12px 14px' }}>Student &amp; ID</th>
                    <th style={{ padding: '12px 14px' }}>Type</th>
                    <th style={{ padding: '12px 14px' }}>Method</th>
                    <th style={{ padding: '12px 14px' }}>Status</th>
                    <th style={{ padding: '12px 14px' }}>Amount</th>
                    <th style={{ padding: '12px 14px' }}>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleReceipts.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ padding: '24px', textAlign: 'center', color: '#6e665e' }}>
                        No receipts match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    visibleReceipts.map((rc) => {
                      const amount = Number(rc.amount) || 0
                      const isNegative = amount < 0
                      const isSelected = selectedReceiptId === rc.id
                      return (
                        <tr
                          key={rc.id}
                          onClick={() => setSelectedReceiptId(rc.id)}
                          style={{
                            borderBottom: '1px solid #f3eee6',
                            cursor: 'pointer',
                            background: isSelected ? '#faf3eb' : 'transparent',
                          }}
                        >
                          <td style={{ padding: '12px 14px', fontWeight: 600, color: '#241e19' }}>
                            <div>{rc.number}</div>
                            {rc.manual && (
                              <span className="admin-badge admin-badge-warn" style={{ marginTop: '4px' }}>
                                Manual
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '12px 14px' }}>
                            <div>{rc.profiles?.full_name || 'N/A'}</div>
                            <div style={{ fontSize: '12px', color: '#8c827a' }}>{rc.profiles?.student_id || rc.profiles?.email}</div>
                          </td>
                          <td style={{ padding: '12px 14px', fontSize: '13px' }}>
                            {formatChargeType(rc.type)}
                          </td>
                          <td style={{ padding: '12px 14px', fontSize: '13px', color: '#6e665e', textTransform: 'capitalize' }}>
                            {rc.method}
                          </td>
                          <td style={{ padding: '12px 14px' }}>
                            {(() => {
                              const st = getDerivedReceiptStatus(rc, reversalByOriginalId)
                              if (st === 'Reversal') {
                                return <span className="admin-badge admin-badge-danger">Reversal</span>
                              }
                              if (st === 'Voided') {
                                return <span className="admin-badge admin-badge-warn">Voided</span>
                              }
                              if (st === 'Reversed') {
                                return <span className="admin-badge admin-badge-muted">Reversed</span>
                              }
                              return <span className="admin-badge admin-badge-success">Valid</span>
                            })()}
                          </td>
                          <td style={{ padding: '12px 14px', fontWeight: 700, color: isNegative ? '#b3261e' : '#2e7d32', whiteSpace: 'nowrap' }}>
                            {isNegative
                              ? `-${Math.abs(amount).toLocaleString('vi-VN')} đ`
                              : `+${amount.toLocaleString('vi-VN')} đ`}
                          </td>
                          <td style={{ padding: '12px 14px', fontSize: '13px', color: '#6e665e', whiteSpace: 'nowrap' }}>
                            {formatDateTime(rc.created_at)}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
              <AdminTablePagination
                page={safeReceiptPage}
                total={filteredReceipts.length}
                pageSize={PAGE_SIZE}
                noun="receipt"
                pluralNoun="receipts"
                onPageChange={setReceiptPage}
              />
            </div>

            {/* Receipt Detail Drawer (FR-RCPT-03) */}
          {selectedReceipt && (
            <aside
              aria-label="Receipt detail"
              style={{
                background: '#ffffff',
                border: '1px solid #ede6db',
                borderRadius: '12px',
                padding: '18px',
                position: 'sticky',
                top: '16px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#72685e' }}>Receipt Detail</div>
                  <h2 style={{ margin: '2px 0 0', fontSize: '18px', color: '#241e19' }}>{selectedReceipt.number}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedReceiptId(null)}
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '16px', color: '#6e665e' }}
                  aria-label="Close detail"
                >
                  ✕
                </button>
              </div>

              <div style={{ fontSize: '24px', fontWeight: 700, color: Number(selectedReceipt.amount) < 0 ? '#b3261e' : '#2e7d32', marginBottom: '14px' }}>
                {Number(selectedReceipt.amount) < 0
                  ? `-${Math.abs(Number(selectedReceipt.amount)).toLocaleString('vi-VN')} đ`
                  : `+${Number(selectedReceipt.amount).toLocaleString('vi-VN')} đ`}
              </div>

              <dl style={{ display: 'grid', gridTemplateColumns: '115px 1fr', rowGap: '8px', columnGap: '8px', fontSize: '13px', margin: '0 0 16px' }}>
                <dt style={{ color: '#8c827a' }}>Status</dt>
                <dd style={{ margin: 0, fontWeight: 600 }}>
                  {getDerivedReceiptStatus(selectedReceipt, reversalByOriginalId)}
                  {selectedReceipt.manual ? ' · Manual' : ''}
                </dd>

                <dt style={{ color: '#8c827a' }}>Payer</dt>
                <dd style={{ margin: 0 }}>
                  <strong>{selectedReceipt.profiles?.full_name || 'N/A'}</strong>
                  <div style={{ fontSize: '12px', color: '#8c827a' }}>{selectedReceipt.profiles?.student_id || selectedReceipt.profiles?.email}</div>
                </dd>

                <dt style={{ color: '#8c827a' }}>Type</dt>
                <dd style={{ margin: 0 }}>{formatChargeType(selectedReceipt.type)}</dd>

                <dt style={{ color: '#8c827a' }}>Method</dt>
                <dd style={{ margin: 0, textTransform: 'capitalize' }}>{selectedReceipt.method}</dd>

                <dt style={{ color: '#8c827a' }}>Issued At</dt>
                <dd style={{ margin: 0 }}>{formatDateTime(selectedReceipt.created_at)}</dd>

                <dt style={{ color: '#8c827a' }}>Issued By</dt>
                <dd style={{ margin: 0 }}>
                  {selectedReceipt.created_by_id
                    ? (staffNames[selectedReceipt.created_by_id] || 'Staff')
                    : selectedReceipt.created_by_type === 'system' ? 'System' : 'Staff'}
                </dd>

                {selectedReceipt.ref_type && (
                  <>
                    <dt style={{ color: '#8c827a' }}>Reference</dt>
                    <dd style={{ margin: 0, fontFamily: 'monospace', fontSize: '12px' }}>
                      {selectedReceipt.ref_type} · {String(selectedReceipt.ref_id || '').slice(0, 8)}
                    </dd>
                  </>
                )}

                {selectedReceipt.reason_code && (
                  <>
                    <dt style={{ color: '#8c827a' }}>Reason Code</dt>
                    <dd style={{ margin: 0 }}>{selectedReceipt.reason_code}</dd>
                  </>
                )}

                <dt style={{ color: '#8c827a' }}>Notes</dt>
                <dd style={{ margin: 0 }}>{selectedReceipt.notes || '—'}</dd>
              </dl>

              {reversalByOriginalId[selectedReceipt.id] && (
                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', marginBottom: '12px', fontSize: '12px' }}>
                  <div style={{ fontWeight: 700, color: '#991b1b', marginBottom: '4px' }}>
                    This receipt was already {reversalByOriginalId[selectedReceipt.id].reason_code === 'entry_error' ? 'voided' : 'reversed'} on{' '}
                    {formatDateTime(reversalByOriginalId[selectedReceipt.id].created_at)}:
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedReceiptId(reversalByOriginalId[selectedReceipt.id].id)}
                    style={{ border: 'none', background: 'transparent', padding: 0, color: '#6e472a', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    {reversalByOriginalId[selectedReceipt.id].number}
                  </button>
                  <div style={{ color: '#7f1d1d', marginTop: '3px' }}>
                    {reversalByOriginalId[selectedReceipt.id].notes}
                  </div>
                </div>
              )}

              {selectedReceipt.reverses_receipt_id && receiptById[selectedReceipt.reverses_receipt_id] && (
                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#faf6f0', border: '1px solid #ede6db', marginBottom: '12px', fontSize: '12px' }}>
                  <div style={{ fontWeight: 700, color: '#52473f', marginBottom: '4px' }}>Original receipt:</div>
                  <button
                    type="button"
                    onClick={() => setSelectedReceiptId(selectedReceipt.reverses_receipt_id)}
                    style={{ border: 'none', background: 'transparent', padding: 0, color: '#6e472a', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    {receiptById[selectedReceipt.reverses_receipt_id].number}
                  </button>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <button
                  type="button"
                  className="admin-btn-outline"
                  onClick={() => printReceiptWindow(
                    selectedReceipt,
                    Boolean(reversalByOriginalId[selectedReceipt.id]),
                    reversalByOriginalId[selectedReceipt.id],
                    selectedReceipt.created_by_id ? staffNames[selectedReceipt.created_by_id] : null,
                  )}
                >
                  Print / Save Receipt PDF
                </button>
                {canReverseSelected && (
                  <button
                    type="button"
                    className="admin-btn-outline"
                    style={{ borderColor: '#dc2626', color: '#b91c1c' }}
                    onClick={() => {
                      setReverseForm({ reason_code: 'entry_error', notes: '', waive_charge: false })
                      setShowReverseModal(true)
                    }}
                  >
                    Reverse / Refund Receipt
                  </button>
                )}
              </div>
            </aside>
          )}
          </div>
        </div>
      ) : (
        <div className="admin-ledger-receipts">
          <AdminSearchBar
            value={chargeSearch}
            onChange={(val) => { setChargeSearch(val); setChargePage(1) }}
            onLookup={loadFinancialData}
            onClear={() => { setChargeSearch(''); setChargePage(1) }}
            onScan={(code) => { setChargeSearch(code); setChargePage(1) }}
            placeholder="Search student, ID, charge type, or notes..."
            scanTitle="Scan student ID or reference"
          />

          <div className="admin-filter-row">
            <div className="admin-filter-row-group">
              <AdminFilterSelect
                value={chargeFilterType}
                onChange={(e) => { setChargeFilterType(e.target.value); setChargePage(1) }}
                ariaLabel="Filter outstanding charge type"
              >
                <option value="all">Charge Type: All types</option>
                <option value="overdue_fine">Overdue Fine</option>
                <option value="damage_fee">Damage Fee</option>
                <option value="loss_fee">Loss Replacement</option>
                <option value="borrow_fee">Borrow Fee</option>
              </AdminFilterSelect>
            </div>
          </div>

          <div className="admin-ledger-table-wrap">
            <AdminTableToolbar
              meta={formatTableCount(filteredCharges.length, 'unpaid charge', 'unpaid charges', charges.length)}
              sort={{
                type: 'select',
                value: chargeSort,
                onChange: (e) => { setChargeSort(e.target.value); setChargePage(1) },
                ariaLabel: 'Sort outstanding charges',
                options: [
                  { value: 'date_desc', label: 'Sort: Newest' },
                  { value: 'amount_desc', label: 'Sort: Highest Amount' },
                ],
              }}
              onRefresh={loadFinancialData}
            />
            <table className="admin-ledger-table">
              <thead>
                <tr style={{ background: '#faf6f0', borderBottom: '1px solid #ede6db', color: '#52473f', fontSize: '14px' }}>
                  <th style={{ padding: '12px 16px' }}>Student &amp; ID</th>
                  <th style={{ padding: '12px 16px' }}>Charge Type</th>
                  <th style={{ padding: '12px 16px' }}>Notes</th>
                  <th style={{ padding: '12px 16px' }}>Amount</th>
                  <th style={{ padding: '12px 16px' }}>Created</th>
                </tr>
              </thead>
              <tbody>
                {visibleCharges.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ padding: '24px', textAlign: 'center', color: '#6e665e' }}>
                      No outstanding charges match the selected filters.
                    </td>
                  </tr>
                ) : (
                  visibleCharges.map((ch) => (
                    <tr key={ch.id} style={{ borderBottom: '1px solid #f3eee6' }}>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ fontWeight: 600 }}>{ch.profiles?.full_name || 'N/A'}</div>
                        <div style={{ fontSize: '13px', color: '#8c827a' }}>{ch.profiles?.student_id || ch.profiles?.email}</div>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        {formatChargeType(ch.type)}
                      </td>
                      <td style={{ padding: '12px 16px', fontSize: '14px', color: '#52473f' }}>
                        {ch.notes || '—'}
                      </td>
                      <td style={{ padding: '12px 16px', fontWeight: 700, color: '#b3261e' }}>
                        {Number(ch.amount).toLocaleString('vi-VN')} đ
                      </td>
                      <td style={{ padding: '12px 16px', fontSize: '14px', color: '#6e665e' }}>
                        {formatDate(ch.created_at)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <AdminTablePagination
              page={safeChargePage}
              total={filteredCharges.length}
              pageSize={PAGE_SIZE}
              noun="unpaid charge"
              pluralNoun="unpaid charges"
              onPageChange={setChargePage}
            />
          </div>
        </div>
      )}

      {/* Manual Receipt Modal (FR-RCPT-04) */}
      {showManualModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Manual Receipt"
          style={{
            position: 'fixed', inset: 0, background: 'rgba(36,30,25,0.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400, padding: '16px',
          }}
        >
          <form
            onSubmit={handleCreateManualReceipt}
            style={{
              background: '#fff', borderRadius: '12px', padding: '22px', width: '100%', maxWidth: '460px',
              boxShadow: '0 18px 40px rgba(0,0,0,0.18)', display: 'flex', flexDirection: 'column', gap: '12px',
            }}
          >
            <h2 style={{ margin: 0, fontSize: '18px', color: '#241e19' }}>Create Manual Receipt</h2>
            <p style={{ margin: 0, fontSize: '13px', color: '#6e665e' }}>
              Record an off-system adjustment or cash payment. Flagged as manual and logged in audit history.
            </p>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
              Student *
              <select
                required
                value={manualForm.uid}
                onChange={(e) => setManualForm((f) => ({ ...f, uid: e.target.value }))}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
              >
                <option value="">Select student...</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.student_id || s.email})
                  </option>
                ))}
              </select>
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Amount (VND) *
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  placeholder="e.g. 25.000"
                  value={formatVndInput(manualForm.amount)}
                  onChange={(e) => handleVndInputChange(e, (digits) => setManualForm((f) => ({ ...f, amount: digits })))}
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Payment Method *
                <select
                  value={manualForm.method}
                  onChange={(e) => setManualForm((f) => ({ ...f, method: e.target.value }))}
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                >
                  <option value="cash">Cash</option>
                  <option value="transfer">Transfer / QR</option>
                  <option value="card">Card</option>
                  <option value="counter">Counter</option>
                </select>
              </label>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
              Receipt Category *
              <select
                value={manualForm.type}
                onChange={(e) => setManualForm((f) => ({ ...f, type: e.target.value }))}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
              >
                <option value="manual">Manual Adjustment</option>
                <option value="fine">Overdue Fine</option>
                <option value="damage">Damage Fee</option>
                <option value="loss">Loss Replacement</option>
                <option value="borrow_fee">Borrow / Premium Fee</option>
                <option value="membership">Membership</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
              Mandatory Reason / Explanation (min 10 characters) *
              <textarea
                required
                minLength={10}
                rows={3}
                placeholder="Explain why this manual receipt is being recorded (at least 10 characters)..."
                value={manualForm.reason}
                onChange={(e) => setManualForm((f) => ({ ...f, reason: e.target.value }))}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3', resize: 'vertical' }}
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
              <button type="button" className="admin-btn-outline" onClick={() => setShowManualModal(false)} disabled={submitting}>
                Cancel
              </button>
              <button type="submit" className="admin-btn-primary" disabled={submitting}>
                {submitting ? 'Issuing...' : 'Issue Manual Receipt'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reverse / Refund Receipt Modal (FR-RCPT-05) */}
      {showReverseModal && selectedReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reverse Receipt"
          style={{
            position: 'fixed', inset: 0, background: 'rgba(36,30,25,0.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400, padding: '16px',
          }}
        >
          <form
            onSubmit={handleReverseReceipt}
            style={{
              background: '#fff', borderRadius: '12px', padding: '22px', width: '100%', maxWidth: '460px',
              boxShadow: '0 18px 40px rgba(0,0,0,0.18)', display: 'flex', flexDirection: 'column', gap: '12px',
            }}
          >
            <h2 style={{ margin: 0, fontSize: '18px', color: '#991b1b' }}>Reverse / Refund {selectedReceipt.number}</h2>
            <p style={{ margin: 0, fontSize: '13px', color: '#52473f' }}>
              This appends a negative reversal entry of <strong>-{Math.abs(Number(selectedReceipt.amount)).toLocaleString('vi-VN')} đ</strong>.
              {selectedReceipt.type === 'membership' && (
                <> Linked membership will be <strong>terminated immediately</strong> (existing loans keep their due dates).</>
              )}
            </p>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
              Reason Code *
              <select
                value={reverseForm.reason_code}
                onChange={(e) => setReverseForm((f) => ({ ...f, reason_code: e.target.value }))}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
              >
                {REVERSAL_REASONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
              Mandatory Audit Notes *
              <textarea
                required
                rows={3}
                placeholder="Provide clear justification for reversing this receipt..."
                value={reverseForm.notes}
                onChange={(e) => setReverseForm((f) => ({ ...f, notes: e.target.value }))}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3', resize: 'vertical' }}
              />
            </label>

            {(selectedReceipt.charge_id || selectedReceipt.ref_type === 'charge') && (
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={reverseForm.waive_charge}
                  onChange={(e) => setReverseForm((f) => ({ ...f, waive_charge: e.target.checked }))}
                />
                <span>Waive linked charge (instead of reopening as unpaid student debt)</span>
              </label>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
              <button type="button" className="admin-btn-outline" onClick={() => setShowReverseModal(false)} disabled={submitting}>
                Cancel
              </button>
              <button
                type="submit"
                className="admin-btn-primary"
                style={{ backgroundColor: '#b91c1c' }}
                disabled={submitting}
              >
                {submitting ? 'Reversing...' : 'Confirm Reversal'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
