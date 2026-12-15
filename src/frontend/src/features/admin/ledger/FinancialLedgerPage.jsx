import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate, formatDateTime } from '../../../lib/dateFormat'
import { formatVndInput, handleVndInputChange } from '../../../lib/currencyFormat'
import { useSlidingIndicator } from '../../../lib/useSlidingIndicator'
import { IconCalendar } from '../components/AdminIcons'
import {
  AdminExportModal,
  AdminFilterSelect,
  AdminSearchBar,
  AdminTablePagination,
  AdminTableToolbar,
  formatTableCount,
} from '../components/AdminTableControls'
import { AdminTableRowSkeleton, AdminTableSkeleton } from '../components/AdminSkeletons'

const PAGE_SIZE = 15

const REVERSAL_REASONS = [
  { value: 'entry_error', label: 'Entry Error (Mistyped amount / wrong record)' },
  { value: 'refund_exception', label: 'Refund Exception (Approved staff refund)' },
  { value: 'lost_returned', label: 'Lost Book Returned (Refund replacement fee)' },
  { value: 'cancellation', label: 'Cancellation (Membership / cancelled order)' },
]

const MANUAL_CATEGORIES = [
  { value: 'fine', label: 'Overdue Fine', hint: 'Late return fee settlement' },
  { value: 'damage', label: 'Damage Fee', hint: 'Repair or binding compensation' },
  { value: 'loss', label: 'Loss Replacement', hint: 'Lost copy replacement charge' },
  { value: 'membership', label: 'Membership', hint: 'Annual membership settlement' },
  { value: 'borrow_fee', label: 'Premium Loan Fee', hint: 'Premium collection borrow fee' },
  { value: 'manual', label: 'Manual Adjustment', hint: 'Direct desk reconciliation entry' },
]

const MANUAL_METHODS = [
  { value: 'cash', label: 'Counter Cash', hint: 'Physical cash collected at desk' },
  { value: 'transfer', label: 'Bank Transfer / QR', hint: 'Institutional bank transfer' },
  { value: 'card', label: 'Card Terminal', hint: 'POS debit or credit card' },
  { value: 'counter', label: 'Counter Settlement', hint: 'General counter reconciliation' },
]

const REF_TYPES = [
  { value: '', label: 'No linked reference' },
  { value: 'loan_item', label: 'Loan Item' },
  { value: 'writeoff_slip', label: 'Write-off Slip' },
  { value: 'charge', label: 'Charge Record' },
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
    borrow_fee: 'Premium Fee',
    premium_fee: 'Premium Fee',
    membership: 'Membership',
    reversal: 'Reversal / Refund',
    manual: 'Manual Receipt',
  }
  return labels[type] || String(type || '').replaceAll('_', ' ')
}

function typeBadgeClass(type) {
  if (type === 'membership') return 'admin-badge-premium'
  if (['borrow_fee', 'premium_fee'].includes(type)) return 'admin-badge admin-badge-accent'
  if (['fine', 'overdue_fine'].includes(type)) return 'admin-badge admin-badge-warn'
  if (['damage', 'damage_fee', 'loss', 'loss_fee', 'reversal'].includes(type)) return 'admin-badge admin-badge-danger'
  return 'admin-badge admin-badge-neutral'
}

function formatMethodLabel(method) {
  const map = {
    cash: 'Counter Cash',
    transfer: 'Bank Transfer / QR',
    card: 'Card Terminal',
    mobile_banking: 'Mobile Banking',
    online: 'Online Portal',
    counter: 'Counter',
  }
  return map[method] || String(method || '—')
}

function initialsOf(name) {
  const parts = String(name || 'ST').trim().split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function formatSignedVnd(amount) {
  const num = Number(amount) || 0
  if (num < 0) return `-${Math.abs(num).toLocaleString('vi-VN')} đ`
  return `+${num.toLocaleString('vi-VN')} đ`
}

function formatAbsVnd(amount) {
  return `${Math.abs(Number(amount) || 0).toLocaleString('vi-VN')} đ`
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

function renderStatusBadge(status) {
  if (status === 'Reversal') return <span className="admin-badge admin-badge-danger">Reversal</span>
  if (status === 'Voided') return <span className="admin-badge admin-badge-warn">Voided</span>
  if (status === 'Reversed') return <span className="admin-badge admin-badge-muted">Reversed</span>
  return <span className="admin-badge admin-badge-success">Valid</span>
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
    .amount { font-size: 22px; font-weight: 700; color: ${amount < 0 ? '#b91c1c' : '#2e7d32'}; }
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
    <tr><td class="label">Status</td><td class="val">${escapeHtml(derived)}</td></tr>
    <tr><td class="label">Payer</td><td class="val">${escapeHtml(rc.profiles?.full_name || 'N/A')} (${escapeHtml(rc.profiles?.student_id || rc.profiles?.email || '—')})</td></tr>
    <tr><td class="label">Category / Type</td><td class="val">${escapeHtml(formatChargeType(rc.type))}${rc.manual ? ' (Manual)' : ''}</td></tr>
    <tr><td class="label">Payment Method</td><td class="val">${escapeHtml(formatMethodLabel(rc.method))}</td></tr>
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

export function FinancialLedgerPage({ profile }) {
  const cachedLedger = getCachedView('admin:ledger')
  const [receipts, setReceipts] = useState(() => cachedLedger?.receipts || [])
  const [students, setStudents] = useState(() => cachedLedger?.students || [])
  const [staffNames, setStaffNames] = useState(() => cachedLedger?.staffNames || {})
  const [loading, setLoading] = useState(() => cachedLedger === undefined)
  const [errorMessage, setErrorMessage] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const [todayIso] = useState(() => new Date().toISOString())

  // Tabs: receipts | manual | reversals
  const [activeTab, setActiveTab] = useState('receipts')
  const ledgerTabsSlider = useSlidingIndicator(activeTab)

  // Ledger filters & sorting
  const [filterType, setFilterType] = useState('all')
  const [filterMethod, setFilterMethod] = useState('all')
  const [filterStatus, setFilterStatus] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [receiptSort, setReceiptSort] = useState('date_desc')
  const [receiptPage, setReceiptPage] = useState(1)

  // Detail drawer & modals
  const [selectedReceiptId, setSelectedReceiptId] = useState(null)
  const [showExportModal, setShowExportModal] = useState(false)
  const [showReverseModal, setShowReverseModal] = useState(false)
  const [reverseForm, setReverseForm] = useState({
    reason_code: 'entry_error',
    notes: '',
    waive_charge: false,
  })
  const [reverseError, setReverseError] = useState(null)
  const [reverseAttempted, setReverseAttempted] = useState(false)

  // Issue Manual Receipt workspace state
  const [patronLookup, setPatronLookup] = useState('')
  const [manualForm, setManualForm] = useState({
    uid: '',
    amount: '',
    method: 'cash',
    type: 'fine',
    ref_type: '',
    ref_id: '',
    reason: '',
    attested: false,
  })
  const [manualError, setManualError] = useState(null)
  const [manualAttempted, setManualAttempted] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!feedback) return undefined
    const timer = window.setTimeout(() => setFeedback(null), 4500)
    return () => window.clearTimeout(timer)
  }, [feedback])

  const loadFinancialData = useCallback(async ({ showSkeleton = false } = {}) => {
    if (showSkeleton || getCachedView('admin:ledger') === undefined) setLoading(true)
    setErrorMessage(null)
    try {
      const [{ data: rcData, error: rcErr }, { data: profData, error: profErr }] = await Promise.all([
        supabase
          .from('receipts')
          .select(`
            id, number, uid, amount, method, type, ref_type, ref_id, charge_id,
            reverses_receipt_id, reason_code, manual, notes, created_by_type, created_by_id, created_at,
            profiles:uid ( full_name, email, student_id )
          `)
          .order('created_at', { ascending: false }),
        supabase
          .from('profiles')
          .select('id, role, full_name, email, student_id, status')
          .order('full_name', { ascending: true }),
      ])

      if (rcErr) throw rcErr
      if (profErr) throw profErr

      const allProfiles = profData || []
      const staffMap = {}
      const studentList = []
      for (const p of allProfiles) {
        staffMap[p.id] = p.full_name || p.email
        if (p.role === 'student') studentList.push(p)
      }

      const nextReceipts = rcData || []
      setCachedView('admin:ledger', { receipts: nextReceipts, students: studentList, staffNames: staffMap })
      setReceipts(nextReceipts)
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

  // KPI calculations (live derived)
  const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(todayIso))
  const todayReceipts = useMemo(
    () =>
      receipts.filter(
        (r) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(r.created_at)) === todayKey,
      ),
    [receipts, todayKey],
  )
  const todayCashflow = todayReceipts.reduce((sum, r) => sum + (Number(r.amount) || 0), 0)
  const totalRevenue = receipts.reduce((sum, r) => sum + (Number(r.amount) || 0), 0)
  const validReceiptsCount = receipts.filter((r) => getDerivedReceiptStatus(r, reversalByOriginalId) === 'Valid').length
  const reversalEntries = useMemo(
    () =>
      receipts.filter((r) => {
        const st = getDerivedReceiptStatus(r, reversalByOriginalId)
        return st === 'Reversal' || st === 'Reversed' || st === 'Voided'
      }),
    [receipts, reversalByOriginalId],
  )
  const reversedPairCount = Object.keys(reversalByOriginalId).length
  const totalReversedAmount = receipts
    .filter((r) => Number(r.amount) < 0)
    .reduce((sum, r) => sum + Number(r.amount), 0)

  const activeDataset = activeTab === 'reversals' ? reversalEntries : receipts

  const filteredReceipts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null

    const list = activeDataset.filter((r) => {
      if (!matchesReceiptType(r.type, filterType)) return false
      if (filterMethod !== 'all' && r.method !== filterMethod) return false

      if (activeTab === 'receipts') {
        const derivedStatus = getDerivedReceiptStatus(r, reversalByOriginalId)
        if (filterStatus === 'valid' && derivedStatus !== 'Valid') return false
        if (filterStatus === 'voided' && derivedStatus !== 'Voided') return false
        if (filterStatus === 'reversed' && derivedStatus !== 'Reversed' && derivedStatus !== 'Reversal') return false
        if (filterStatus === 'manual' && !r.manual) return false
      }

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
      if (receiptSort === 'amount_asc') return Math.abs(Number(a.amount) || 0) - Math.abs(Number(b.amount) || 0)
      if (receiptSort === 'number_asc') return String(a.number || '').localeCompare(String(b.number || ''))
      if (receiptSort === 'patron_asc') return String(a.profiles?.full_name || '').localeCompare(String(b.profiles?.full_name || ''))
      if (receiptSort === 'type_asc') return String(a.type || '').localeCompare(String(b.type || ''))
      return new Date(b.created_at) - new Date(a.created_at)
    })
  }, [activeDataset, activeTab, reversalByOriginalId, filterType, filterMethod, filterStatus, dateFrom, dateTo, searchQuery, receiptSort])

  const receiptTotalPages = Math.max(1, Math.ceil(filteredReceipts.length / PAGE_SIZE))
  const safeReceiptPage = Math.min(receiptPage, receiptTotalPages)
  const visibleReceipts = filteredReceipts.slice((safeReceiptPage - 1) * PAGE_SIZE, safeReceiptPage * PAGE_SIZE)

  // Manual receipt patron lookup
  const matchingStudents = useMemo(() => {
    const q = patronLookup.trim().toLowerCase()
    if (!q) return students
    return students.filter(
      (s) =>
        s.full_name?.toLowerCase().includes(q) ||
        s.student_id?.toLowerCase().includes(q) ||
        s.email?.toLowerCase().includes(q),
    )
  }, [students, patronLookup])

  const selectedManualPatron = useMemo(
    () => students.find((s) => s.id === manualForm.uid) || null,
    [students, manualForm.uid],
  )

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
        formatMethodLabel(r.method),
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
    setFeedback({ type: 'success', message: `Exported ${rows.length} receipts as CSV.` })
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
    setFeedback({ type: 'success', message: `Exported ${rows.length} receipts as Excel.` })
  }

  const handleExportPdf = () => {
    const { gross, reversals, net, headers, rows } = buildReceiptExportData()
    const win = window.open('', '_blank', 'width=1024,height=780')
    if (!win) return
    win.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8" /><title>Financial Receipt Log — ShelfHelp</title><style>body{font-family:"Plus Jakarta Sans",system-ui,sans-serif;padding:24px;color:#241e19}h1{margin:0 0 8px;color:#6e472a}.meta{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;margin-bottom:14px;padding-bottom:8px;border-bottom:2px solid #6e472a}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #e5ddd3;padding:5px 7px;text-align:left}th{background:#faf6f0}@media print{.no-print{display:none}}</style></head><body><div style="display:flex;justify-content:space-between;align-items:center"><h1>ShelfHelp — Financial Receipt Log</h1><button class="no-print" onclick="window.print()" style="padding:7px 14px;background:#6e472a;color:#fff;border:none;border-radius:6px;cursor:pointer">Print / Save PDF</button></div><div class="meta"><span><strong>Gross:</strong> ${gross.toLocaleString('vi-VN')} đ</span><span><strong>Reversals:</strong> ${reversals.toLocaleString('vi-VN')} đ</span><span><strong>Net Revenue:</strong> ${net.toLocaleString('vi-VN')} đ</span><span><strong>Rows:</strong> ${rows.length}</span></div><table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`)
    win.document.close()
  }

  const resetManualDraft = () => {
    setPatronLookup('')
    setManualError(null)
    setManualAttempted(false)
    setManualForm({
      uid: '',
      amount: '',
      method: 'cash',
      type: 'fine',
      ref_type: '',
      ref_id: '',
      reason: '',
      attested: false,
    })
  }

  const handleCreateManualReceipt = async (e) => {
    e.preventDefault()
    if (submitting) return
    const missing = []
    if (!manualForm.uid) missing.push('a registered student')
    if (!(Number(manualForm.amount) > 0)) missing.push('an amount collected greater than 0')
    if (manualForm.reason.trim().length < 10) missing.push('a detailed justification (at least 10 characters)')
    if (!manualForm.attested) missing.push('officer attestation confirmation')
    if (missing.length > 0) {
      setManualAttempted(true)
      setManualError(`Please provide ${missing.join(', ')} before issuing this receipt.`)
      return
    }
    setSubmitting(true)
    setManualError(null)
    setFeedback(null)
    try {
      const res = await api.invoke('create-manual-receipt', {
        uid: manualForm.uid,
        amount: Number(manualForm.amount),
        method: manualForm.method,
        type: manualForm.type,
        reason: manualForm.reason.trim(),
        ref_type: manualForm.ref_type || null,
        ref_id: manualForm.ref_id.trim() || null,
      })
      resetManualDraft()
      setActiveTab('receipts')
      setFeedback({ type: 'success', message: res.message || 'Manual receipt issued and logged.' })
      await loadFinancialData()
      if (res.data?.receipt_id) setSelectedReceiptId(res.data.receipt_id)
    } catch (err) {
      const message = err.message || 'Failed to create manual receipt.'
      setManualError(message)
      setFeedback({ type: 'error', message })
    } finally {
      setSubmitting(false)
    }
  }

  const handleReverseReceipt = async (e) => {
    e.preventDefault()
    if (!selectedReceipt || submitting) return
    if (!reverseForm.notes.trim()) {
      setReverseAttempted(true)
      setReverseError('Please enter mandatory audit notes before reversing this receipt.')
      return
    }
    setSubmitting(true)
    setReverseError(null)
    setFeedback(null)
    try {
      const res = await api.invoke('reverse-receipt', {
        receipt_id: selectedReceipt.id,
        reason_code: reverseForm.reason_code,
        notes: reverseForm.notes.trim(),
        waive_charge: reverseForm.waive_charge,
      })
      setShowReverseModal(false)
      setReverseError(null)
      setReverseAttempted(false)
      setReverseForm({ reason_code: 'entry_error', notes: '', waive_charge: false })
      setFeedback({ type: 'success', message: res.message || 'Reversal receipt issued.' })
      await loadFinancialData()
    } catch (err) {
      const message = err.message || 'Failed to reverse receipt.'
      setReverseError(message)
      setFeedback({ type: 'error', message })
    } finally {
      setSubmitting(false)
    }
  }

  const canReverseSelected = Boolean(
    selectedReceipt &&
      selectedReceipt.type !== 'reversal' &&
      Number(selectedReceipt.amount) > 0 &&
      !selectedReceipt.reverses_receipt_id &&
      !reversalByOriginalId[selectedReceipt.id],
  )

  const issuingOfficerName = profile?.full_name || profile?.email || 'Library Staff'

  return (
    <div className="admin-ledger-page">
      <div className="admin-page-title-row">
        <div>
          <h1 className="admin-page-title">Financial Ledger</h1>
          <div className="admin-page-desc">
            Official record of circulation fees, memberships, manual receipts, and immutable reversals.
          </div>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            backgroundColor: 'var(--error-red-bg-strong)',
            color: 'var(--error-red-hover)',
            fontWeight: 600,
            fontSize: '13.5px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            className="admin-drawer-close"
            aria-label="Dismiss error"
            onClick={() => setErrorMessage(null)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}

      {/* 3 Synced Iconless KPI Cards */}
      <div className="admin-kpi-grid admin-kpi-grid-3">
        <div className="admin-kpi-card">
          <div className="admin-kpi-top">
            <div className="admin-kpi-label">Today&apos;s Cashflow</div>
          </div>
          <div className="admin-kpi-bottom">
            <div className="admin-kpi-value" style={{ color: todayCashflow < 0 ? 'var(--error-red)' : '#241e19' }}>
              {todayCashflow < 0 ? `-${formatAbsVnd(todayCashflow)}` : formatAbsVnd(todayCashflow)}
            </div>
            <span className="admin-kpi-sub">
              {todayReceipts.length} {todayReceipts.length === 1 ? 'receipt' : 'receipts'}
            </span>
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-top">
            <div className="admin-kpi-label">Net Revenue Collected</div>
          </div>
          <div className="admin-kpi-bottom">
            <div className="admin-kpi-value" style={{ color: totalRevenue < 0 ? 'var(--error-red)' : '#2e6930' }}>
              {totalRevenue < 0 ? `-${formatAbsVnd(totalRevenue)}` : formatAbsVnd(totalRevenue)}
            </div>
            <span className="admin-kpi-sub">{validReceiptsCount} valid</span>
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-top">
            <div className="admin-kpi-label">Reversals &amp; Refunds</div>
          </div>
          <div className="admin-kpi-bottom">
            <div className="admin-kpi-value" style={{ color: '#6e472a' }}>
              {reversedPairCount.toLocaleString('vi-VN')}
            </div>
            <span className="admin-kpi-sub">
              {totalReversedAmount < 0 ? `-${formatAbsVnd(totalReversedAmount)}` : '0 đ'}
            </span>
          </div>
        </div>
      </div>

      {/* 3-Tab Switcher (Receipts Ledger · Issue Manual Receipt · Reversals Log) */}
      <div className="admin-ledger-tabs has-ink" role="tablist" ref={ledgerTabsSlider.containerRef}>
        <span className="admin-tab-ink" ref={ledgerTabsSlider.indicatorRef} aria-hidden="true" />
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'receipts'}
          className={`admin-ledger-tab ${activeTab === 'receipts' ? 'active' : ''}`}
          onClick={() => { setActiveTab('receipts'); setReceiptPage(1) }}
        >
          Receipts Ledger ({receipts.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'manual'}
          className={`admin-ledger-tab ${activeTab === 'manual' ? 'active' : ''}`}
          onClick={() => setActiveTab('manual')}
        >
          Issue Manual Receipt
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'reversals'}
          className={`admin-ledger-tab ${activeTab === 'reversals' ? 'active' : ''}`}
          onClick={() => { setActiveTab('reversals'); setReceiptPage(1) }}
        >
          Reversals Log ({reversalEntries.length})
        </button>
      </div>

      {loading && activeTab === 'manual' ? (
        <AdminTableSkeleton rows={5} withToolbar card label="Loading financial ledger" />
      ) : activeTab === 'manual' ? (
        /* ===================================================================== */
        /* TAB 2: ISSUE MANUAL RECEIPT WORKSPACE                                 */
        /* ===================================================================== */
        <form className="ledger-manual-layout" noValidate onSubmit={handleCreateManualReceipt}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* Step 1: Patron / Payer Identification */}
            <section className="ledger-manual-card">
              <div className="people-modal-step-head">
                <span className="people-modal-step-label">
                  <span className="people-step-num">1</span>
                  Patron / Payer Identification
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div className="people-modal-field">
                  <label htmlFor="manual-patron-filter">Filter Student Directory</label>
                  <input
                    id="manual-patron-filter"
                    type="text"
                    placeholder="Search name, Student ID, or email…"
                    value={patronLookup}
                    onChange={(e) => setPatronLookup(e.target.value)}
                  />
                </div>
                <div className="people-modal-field">
                  <label htmlFor="manual-patron-select">Select Registered Student*</label>
                  <select
                    id="manual-patron-select"
                    required
                    className={manualAttempted && !manualForm.uid ? 'is-invalid' : undefined}
                    value={manualForm.uid}
                    onChange={(e) => {
                      setManualForm((f) => ({ ...f, uid: e.target.value }))
                      if (manualError) setManualError(null)
                    }}
                  >
                    <option value="">Choose student</option>
                    {matchingStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.student_id || s.email})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedManualPatron && (
                <div className="ledger-slip-box" style={{ flexDirection: 'row', alignItems: 'center', gap: '10px' }}>
                  <span className="people-avatar" aria-hidden="true">{initialsOf(selectedManualPatron.full_name)}</span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#241e19' }}>
                      {selectedManualPatron.full_name}
                    </div>
                    <div style={{ fontSize: '12px', color: '#72685e' }}>
                      {selectedManualPatron.student_id || 'No ID'} · {selectedManualPatron.email}
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Step 2: Receipt Classification & Amount */}
            <section className="ledger-manual-card">
              <div className="people-modal-step-head">
                <span className="people-modal-step-label">
                  <span className="people-step-num">2</span>
                  Receipt Classification &amp; Amount
                </span>
              </div>

              <div className="ledger-choice-grid-3">
                {MANUAL_CATEGORIES.map((cat) => (
                  <button
                    key={cat.value}
                    type="button"
                    className={`ledger-choice-card ${manualForm.type === cat.value ? 'active' : ''}`}
                    onClick={() => setManualForm((f) => ({ ...f, type: cat.value }))}
                  >
                    <strong>{cat.label}</strong>
                    <span>{cat.hint}</span>
                  </button>
                ))}
              </div>

              <div className="people-modal-field">
                <label htmlFor="manual-amount">Amount Collected (VND)*</label>
                <input
                  id="manual-amount"
                  type="text"
                  inputMode="numeric"
                  required
                  className={manualAttempted && !(Number(manualForm.amount) > 0) ? 'is-invalid' : undefined}
                  placeholder="e.g. 50.000"
                  value={formatVndInput(manualForm.amount)}
                  onChange={(e) => {
                    handleVndInputChange(e, (digits) => setManualForm((f) => ({ ...f, amount: digits })))
                    if (manualError) setManualError(null)
                  }}
                  style={{ fontSize: '15px', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                />
              </div>
            </section>

            {/* Step 3: Payment Method */}
            <section className="ledger-manual-card">
              <div className="people-modal-step-head">
                <span className="people-modal-step-label">
                  <span className="people-step-num">3</span>
                  Payment Method
                </span>
              </div>

              <div className="ledger-choice-grid-2">
                {MANUAL_METHODS.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    className={`ledger-choice-card ${manualForm.method === m.value ? 'active' : ''}`}
                    onClick={() => setManualForm((f) => ({ ...f, method: m.value }))}
                  >
                    <strong>{m.label}</strong>
                    <span>{m.hint}</span>
                  </button>
                ))}
              </div>
            </section>

            {/* Step 4: Optional Reference Linking */}
            <section className="ledger-manual-card">
              <div className="people-modal-step-head">
                <span className="people-modal-step-label">
                  <span className="people-step-num">4</span>
                  Reference Linking (optional)
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div className="people-modal-field">
                  <label htmlFor="manual-ref-type">Originating Record Type</label>
                  <select
                    id="manual-ref-type"
                    value={manualForm.ref_type}
                    onChange={(e) => setManualForm((f) => ({ ...f, ref_type: e.target.value, ref_id: e.target.value ? f.ref_id : '' }))}
                  >
                    {REF_TYPES.map((rt) => (
                      <option key={rt.value || 'none'} value={rt.value}>{rt.label}</option>
                    ))}
                  </select>
                </div>
                <div className="people-modal-field">
                  <label htmlFor="manual-ref-id">Reference ID / Slip Number</label>
                  <input
                    id="manual-ref-id"
                    type="text"
                    disabled={!manualForm.ref_type}
                    placeholder={manualForm.ref_type ? 'Paste UUID or slip ref…' : 'Select record type first'}
                    value={manualForm.ref_id}
                    onChange={(e) => setManualForm((f) => ({ ...f, ref_id: e.target.value }))}
                    style={!manualForm.ref_type ? { background: '#f5f1ea' } : undefined}
                  />
                </div>
              </div>
            </section>

            {/* Step 5: Mandatory Reason & Attestation */}
            <section className="ledger-manual-card">
              <div className="people-modal-step-head">
                <span className="people-modal-step-label">
                  <span className="people-step-num">5</span>
                  Mandatory Reason &amp; Audit Justification
                </span>
              </div>

              <div className="people-modal-field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label htmlFor="manual-reason">Detailed Justification* (minimum 10 characters)</label>
                  <span style={{ fontSize: '12px', color: '#8c827a' }}>{manualForm.reason.length} / 300</span>
                </div>
                <textarea
                  id="manual-reason"
                  required
                  minLength={10}
                  maxLength={300}
                  rows={3}
                  className={manualAttempted && manualForm.reason.trim().length < 10 ? 'is-invalid' : undefined}
                  placeholder="Explain why this manual receipt is being recorded (e.g. replacement binding charge settled at counter)…"
                  value={manualForm.reason}
                  onChange={(e) => {
                    setManualForm((f) => ({ ...f, reason: e.target.value }))
                    if (manualError) setManualError(null)
                  }}
                />
              </div>

              <label className={`people-attest-box${manualAttempted && !manualForm.attested ? ' is-invalid' : ''}`}>
                <input
                  type="checkbox"
                  checked={manualForm.attested}
                  onChange={(e) => {
                    setManualForm((f) => ({ ...f, attested: e.target.checked }))
                    if (manualError) setManualError(null)
                  }}
                />
                <span>
                  I, <strong>{issuingOfficerName}</strong>, confirm that this payment of{' '}
                  <strong>{formatAbsVnd(manualForm.amount)}</strong> was collected and recorded accurately for the immutable ledger.
                </span>
              </label>
            </section>
          </div>

          {/* Right Sticky Column: Live Draft Receipt Preview */}
          <div style={{ position: 'sticky', top: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div className="ledger-slip-card">
              <div style={{ textAlign: 'center', paddingBottom: '10px', borderBottom: '1px solid #ede6db' }}>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#6e472a', letterSpacing: '0.03em' }}>
                  SHELFHELP LIBRARY
                </div>
                <div style={{ fontSize: '12px', color: '#72685e', marginTop: '2px' }}>
                  Manual Receipt Preview · Draft
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px' }}>
                <div>
                  <div className="ledger-slip-kicker">Receipt Number</div>
                  <div style={{ fontWeight: 700, color: '#241e19', marginTop: '2px' }}>DRAFT-MANUAL</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="ledger-slip-kicker">Date</div>
                  <div style={{ fontWeight: 600, color: '#241e19', marginTop: '2px' }}>{formatDate(todayIso)}</div>
                </div>
                <div>
                  <div className="ledger-slip-kicker">Payer / Patron</div>
                  <div style={{ fontWeight: 600, color: '#241e19', marginTop: '2px' }}>
                    {selectedManualPatron ? selectedManualPatron.full_name : 'Not selected'}
                  </div>
                  {selectedManualPatron?.student_id && (
                    <div style={{ color: '#72685e' }}>{selectedManualPatron.student_id}</div>
                  )}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="ledger-slip-kicker">Issuing Officer</div>
                  <div style={{ fontWeight: 600, color: '#241e19', marginTop: '2px' }}>{issuingOfficerName}</div>
                </div>
              </div>

              <div className="ledger-slip-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <strong style={{ fontSize: '13px', color: '#241e19' }}>{formatChargeType(manualForm.type)}</strong>
                  <strong style={{ fontSize: '13px', fontVariantNumeric: 'tabular-nums', color: '#241e19' }}>
                    {formatAbsVnd(manualForm.amount)}
                  </strong>
                </div>
                <div style={{ fontSize: '12px', color: '#72685e' }}>
                  Method: {formatMethodLabel(manualForm.method)}
                </div>
                {manualForm.ref_type && manualForm.ref_id.trim() && (
                  <div style={{ fontSize: '12px', color: '#72685e' }}>
                    Ref: {manualForm.ref_type} · {manualForm.ref_id.trim()}
                  </div>
                )}
                {manualForm.reason.trim() && (
                  <div style={{ fontSize: '12px', color: '#52473f', marginTop: '4px', fontStyle: 'italic' }}>
                    &ldquo;{manualForm.reason.trim()}&rdquo;
                  </div>
                )}
              </div>

              <div className="ledger-slip-total">
                <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#241e19' }}>Total Committed</span>
                <span className="people-modal-amount">{formatAbsVnd(manualForm.amount)}</span>
              </div>
            </div>

            {manualError && (
              <div className="admin-modal-error" role="alert">
                {manualError}
              </div>
            )}
            <button
              type="button"
              className="admin-btn-outline"
              style={{ width: '100%', justifyContent: 'center' }}
              disabled={submitting}
              onClick={resetManualDraft}
            >
              Discard Draft
            </button>
            <button
              type="submit"
              className="admin-btn-primary"
              style={{ width: '100%', justifyContent: 'center', minHeight: '40px' }}
              disabled={submitting}
            >
              {submitting ? 'Issuing Receipt…' : 'Issue & Commit Receipt'}
            </button>
          </div>
        </form>
      ) : (
        /* ===================================================================== */
        /* TAB 1 & TAB 3: RECEIPTS LEDGER & REVERSALS LOG                        */
        /* ===================================================================== */
        <div className="admin-ledger-receipts">
          <AdminSearchBar
            value={searchQuery}
            onChange={(val) => { setSearchQuery(val); setReceiptPage(1) }}
            onLookup={loadFinancialData}
            onClear={() => { setSearchQuery(''); setReceiptPage(1) }}
            onScan={(code) => { setSearchQuery(code); setReceiptPage(1) }}
            onExport={() => setShowExportModal(true)}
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
                <option value="all">Type: All</option>
                <option value="fine">Overdue Fine</option>
                <option value="damage">Damage Fee</option>
                <option value="loss">Loss Replacement</option>
                <option value="borrow_fee">Premium Fee</option>
                <option value="membership">Membership</option>
                <option value="reversal">Reversal / Refund</option>
                <option value="manual">Manual</option>
              </AdminFilterSelect>
              <AdminFilterSelect
                value={filterMethod}
                onChange={(e) => { setFilterMethod(e.target.value); setReceiptPage(1) }}
                ariaLabel="Filter payment method"
              >
                <option value="all">Method: All</option>
                <option value="cash">Counter Cash</option>
                <option value="transfer">Bank Transfer / QR</option>
                <option value="card">Card</option>
                <option value="mobile_banking">Mobile Banking</option>
                <option value="online">Online</option>
                <option value="counter">Counter</option>
              </AdminFilterSelect>
              {activeTab === 'receipts' && (
                <AdminFilterSelect
                  value={filterStatus}
                  onChange={(e) => { setFilterStatus(e.target.value); setReceiptPage(1) }}
                  ariaLabel="Filter receipt status"
                >
                  <option value="all">Status: All</option>
                  <option value="valid">Valid only</option>
                  <option value="voided">Voided (Entry Error)</option>
                  <option value="reversed">Reversed / Reversals</option>
                  <option value="manual">Manual entries</option>
                </AdminFilterSelect>
              )}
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

          <div className={`admin-work-layout ${selectedReceipt ? '' : 'admin-work-layout-single'}`}>
            <div className="admin-table-container">
              <AdminTableToolbar
                meta={formatTableCount(filteredReceipts.length, 'receipt', 'receipts', activeDataset.length)}
                sort={{
                  type: 'select',
                  value: receiptSort,
                  onChange: (e) => { setReceiptSort(e.target.value); setReceiptPage(1) },
                  ariaLabel: 'Sort receipts',
                  options: [
                    { value: 'date_desc', label: 'Sort: Newest' },
                    { value: 'date_asc', label: 'Sort: Oldest' },
                    { value: 'amount_desc', label: 'Sort: Highest Amount' },
                    { value: 'amount_asc', label: 'Sort: Lowest Amount' },
                    { value: 'number_asc', label: 'Sort: Receipt # A→Z' },
                    { value: 'patron_asc', label: 'Sort: Patron A→Z' },
                    { value: 'type_asc', label: 'Sort: Type A→Z' },
                  ],
                }}
                onRefresh={() => loadFinancialData({ showSkeleton: true })}
                refreshDisabled={loading}
              />

              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Receipt #</th>
                    <th>Date &amp; Time</th>
                    <th>Student &amp; ID</th>
                    <th>Type</th>
                    <th>Method</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Created By</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <AdminTableRowSkeleton colSpan={8} rows={6} label="Loading financial ledger" />
                  ) : visibleReceipts.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ padding: '28px', textAlign: 'center', color: '#6e665e' }}>
                        No receipts match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    visibleReceipts.map((rc) => {
                      const amount = Number(rc.amount) || 0
                      const isNegative = amount < 0
                      const isSelected = selectedReceiptId === rc.id
                      const derivedStatus = getDerivedReceiptStatus(rc, reversalByOriginalId)
                      const linkedReversal = reversalByOriginalId[rc.id]
                      const linkedOriginal = rc.reverses_receipt_id ? receiptById[rc.reverses_receipt_id] : null
                      const creator = rc.created_by_id
                        ? (staffNames[rc.created_by_id] || 'Staff')
                        : rc.created_by_type === 'system'
                          ? 'System'
                          : rc.created_by_type === 'student'
                            ? 'Student Portal'
                            : 'Staff'
                      return (
                        <tr
                          key={rc.id}
                          className={isSelected ? 'selected' : ''}
                          onClick={() => setSelectedReceiptId(rc.id)}
                          style={{ cursor: 'pointer' }}
                        >
                          <td>
                            <div style={{ fontWeight: 700, color: '#241e19', whiteSpace: 'nowrap' }}>{rc.number}</div>
                            {rc.manual && (
                              <span className="admin-badge admin-badge-warn" style={{ marginTop: '4px' }}>
                                Manual
                              </span>
                            )}
                            {linkedReversal && (
                              <div style={{ fontSize: '12px', color: 'var(--error-red)', marginTop: '2px' }}>
                                Linked {linkedReversal.number}
                              </div>
                            )}
                            {linkedOriginal && (
                              <div style={{ fontSize: '12px', color: '#72685e', marginTop: '2px' }}>
                                Reverses {linkedOriginal.number}
                              </div>
                            )}
                          </td>
                          <td style={{ fontSize: '12.5px', color: '#52473f', whiteSpace: 'nowrap' }}>
                            {formatDateTime(rc.created_at)}
                          </td>
                          <td>
                            <div style={{ fontWeight: 600, color: '#241e19' }}>{rc.profiles?.full_name || 'N/A'}</div>
                            <div style={{ fontSize: '12px', color: '#72685e' }}>
                              {rc.profiles?.student_id || rc.profiles?.email || '—'}
                            </div>
                          </td>
                          <td>
                            <span className={typeBadgeClass(rc.type)}>{formatChargeType(rc.type)}</span>
                          </td>
                          <td style={{ fontSize: '12.5px', color: '#52473f', whiteSpace: 'nowrap' }}>
                            {formatMethodLabel(rc.method)}
                          </td>
                          <td style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: isNegative ? 'var(--error-red)' : '#166534', whiteSpace: 'nowrap' }}>
                            {formatSignedVnd(amount)}
                          </td>
                          <td>{renderStatusBadge(derivedStatus)}</td>
                          <td style={{ fontSize: '12.5px', color: '#52473f' }}>{creator}</td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
              </div>

              <AdminTablePagination
                page={safeReceiptPage}
                total={filteredReceipts.length}
                pageSize={PAGE_SIZE}
                noun="receipt"
                pluralNoun="receipts"
                onPageChange={setReceiptPage}
              />
            </div>

            {/* Unified Receipt Detail Drawer */}
            {selectedReceipt && (
              <aside className="admin-drawer" aria-label="Receipt detail">
                <div className="admin-queue-header">
                  <div className="admin-queue-header-top">
                    <div style={{ minWidth: 0 }}>
                      <div className="admin-queue-badges">
                        {renderStatusBadge(getDerivedReceiptStatus(selectedReceipt, reversalByOriginalId))}
                        {selectedReceipt.manual && (
                          <span className="admin-badge admin-badge-warn">Manual</span>
                        )}
                      </div>
                      <h2 className="admin-queue-title">{selectedReceipt.number}</h2>
                    </div>
                    <button
                      type="button"
                      className="admin-drawer-close"
                      title="Close panel"
                      aria-label="Close detail panel"
                      onClick={() => setSelectedReceiptId(null)}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </div>
                  <div className="admin-queue-sub">
                    <span>Issued {formatDateTime(selectedReceipt.created_at)}</span>
                  </div>
                </div>

                {/* Archival Receipt Slip Card */}
                <div className="ledger-slip-card">
                  <div className="ledger-slip-box">
                    <span className="ledger-slip-kicker">Patron Information</span>
                    <strong style={{ fontSize: '14px', color: '#241e19' }}>
                      {selectedReceipt.profiles?.full_name || 'N/A'}
                    </strong>
                    <span style={{ fontSize: '12px', color: '#72685e' }}>
                      {selectedReceipt.profiles?.student_id || selectedReceipt.profiles?.email || '—'}
                    </span>
                  </div>

                  <div className="ledger-slip-box">
                    <span className="ledger-slip-kicker">Transaction Breakdown</span>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
                      <strong style={{ fontSize: '13.5px', color: '#241e19' }}>
                        {formatChargeType(selectedReceipt.type)}
                      </strong>
                      <strong style={{ fontSize: '13.5px', fontVariantNumeric: 'tabular-nums', color: Number(selectedReceipt.amount) < 0 ? 'var(--error-red)' : '#241e19' }}>
                        {formatSignedVnd(selectedReceipt.amount)}
                      </strong>
                    </div>
                    {selectedReceipt.notes && (
                      <div style={{ fontSize: '12px', color: '#52473f', marginTop: '3px', lineHeight: 1.45 }}>
                        {selectedReceipt.notes}
                      </div>
                    )}
                    {selectedReceipt.reason_code && (
                      <div style={{ fontSize: '12px', color: '#72685e', marginTop: '2px' }}>
                        Reason code: <strong>{selectedReceipt.reason_code}</strong>
                      </div>
                    )}
                    {selectedReceipt.ref_type && (
                      <div style={{ fontSize: '12px', color: '#72685e', marginTop: '2px' }}>
                        Reference: <span className="admin-table-barcode">{selectedReceipt.ref_type} · {String(selectedReceipt.ref_id || '').slice(0, 8)}</span>
                      </div>
                    )}
                  </div>

                  <div className="ledger-slip-total">
                    <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#241e19' }}>
                      {Number(selectedReceipt.amount) < 0 ? 'Total Reversed' : 'Total Paid'}
                    </span>
                    <span
                      className="people-modal-amount"
                      style={{ color: Number(selectedReceipt.amount) < 0 ? 'var(--error-red)' : '#166534' }}
                    >
                      {formatSignedVnd(selectedReceipt.amount)}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', paddingTop: '8px', borderTop: '1px solid #ede6db', fontSize: '12px' }}>
                    <div>
                      <div style={{ color: '#8c827a' }}>Payment Method</div>
                      <div style={{ fontWeight: 600, color: '#241e19', marginTop: '2px' }}>
                        {formatMethodLabel(selectedReceipt.method)}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ color: '#8c827a' }}>Issued By</div>
                      <div style={{ fontWeight: 600, color: '#241e19', marginTop: '2px' }}>
                        {selectedReceipt.created_by_id
                          ? (staffNames[selectedReceipt.created_by_id] || 'Staff')
                          : selectedReceipt.created_by_type === 'system'
                            ? 'System'
                            : 'Staff'}
                      </div>
                    </div>
                  </div>
                </div>

                {reversalByOriginalId[selectedReceipt.id] && (
                  <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--error-red-bg)', border: '1px solid var(--error-red-soft-border)', fontSize: '12px' }}>
                    <div style={{ fontWeight: 700, color: 'var(--error-red-hover)', marginBottom: '4px' }}>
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
                    {reversalByOriginalId[selectedReceipt.id].notes && (
                      <div style={{ color: 'var(--error-red-hover)', marginTop: '3px' }}>
                        {reversalByOriginalId[selectedReceipt.id].notes}
                      </div>
                    )}
                  </div>
                )}

                {selectedReceipt.reverses_receipt_id && receiptById[selectedReceipt.reverses_receipt_id] && (
                  <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#faf6f0', border: '1px solid #ede6db', fontSize: '12px' }}>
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

                <div className="people-drawer-actions">
                  <button
                    type="button"
                    className="admin-btn-outline"
                    onClick={() =>
                      printReceiptWindow(
                        selectedReceipt,
                        Boolean(reversalByOriginalId[selectedReceipt.id]),
                        reversalByOriginalId[selectedReceipt.id],
                        selectedReceipt.created_by_id ? staffNames[selectedReceipt.created_by_id] : null,
                      )
                    }
                  >
                    Print / Save Receipt PDF
                  </button>
                  {canReverseSelected && (
                    <button
                      type="button"
                      className="admin-btn-primary"
                      style={{ backgroundColor: 'var(--error-red)' }}
                      onClick={() => {
                        setReverseForm({ reason_code: 'entry_error', notes: '', waive_charge: false })
                        setReverseError(null)
                        setReverseAttempted(false)
                        setShowReverseModal(true)
                      }}
                    >
                      Execute Reversal / Refund
                    </button>
                  )}
                </div>
              </aside>
            )}
          </div>
        </div>
      )}

      {/* Multi-format Batch Export Modal */}
      {showExportModal && (
        <AdminExportModal
          title="Batch Export — Financial Ledger"
          subtitle={`${filteredReceipts.length.toLocaleString('vi-VN')} matching ${filteredReceipts.length === 1 ? 'receipt' : 'receipts'} ready to export.`}
          onClose={() => setShowExportModal(false)}
          onExportCsv={handleExportCsv}
          onExportExcel={handleExportExcel}
          onExportPdf={handleExportPdf}
        />
      )}

      {/* Structured Reverse / Refund Receipt Modal */}
      {showReverseModal && selectedReceipt && (
        <div
          className="people-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Reverse Receipt"
          onClick={() => !submitting && setShowReverseModal(false)}
        >
          <form className="people-modal" style={{ maxWidth: '500px' }} noValidate onSubmit={handleReverseReceipt} onClick={(e) => e.stopPropagation()}>
            <div className="people-modal-header">
              <div>
                <h2 className="people-modal-title" style={{ color: 'var(--error-red-hover)' }}>
                  Reverse / Refund {selectedReceipt.number}
                </h2>
                <p className="people-modal-sub">
                  Appends an immutable negative reversal entry of <strong>-{formatAbsVnd(selectedReceipt.amount)}</strong>.
                </p>
              </div>
              <button type="button" className="admin-drawer-close" aria-label="Close" onClick={() => setShowReverseModal(false)}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="people-modal-body">
              {selectedReceipt.type === 'membership' && (
                <div className="people-safeguard-box">
                  <strong>Membership Termination Warning:</strong> Reversing this receipt will immediately terminate the student&apos;s active membership and revert them to Standard entitlements. Existing loans keep their current due dates.
                </div>
              )}

              <div className="people-modal-field">
                <label htmlFor="reverse-reason-code">Reversal Reason Code*</label>
                <select
                  id="reverse-reason-code"
                  value={reverseForm.reason_code}
                  onChange={(e) => setReverseForm((f) => ({ ...f, reason_code: e.target.value }))}
                >
                  {REVERSAL_REASONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              <div className="people-modal-field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label htmlFor="reverse-notes">Mandatory Audit Notes*</label>
                  <span style={{ fontSize: '12px', color: '#8c827a' }}>{reverseForm.notes.length} / 280</span>
                </div>
                <textarea
                  id="reverse-notes"
                  required
                  maxLength={280}
                  rows={3}
                  className={reverseAttempted && !reverseForm.notes.trim() ? 'is-invalid' : undefined}
                  placeholder="Provide clear justification for reversing this receipt…"
                  value={reverseForm.notes}
                  onChange={(e) => {
                    setReverseForm((f) => ({ ...f, notes: e.target.value }))
                    if (reverseError) setReverseError(null)
                  }}
                />
              </div>

              {reverseError && (
                <div className="admin-modal-error" role="alert">
                  {reverseError}
                </div>
              )}

              {(selectedReceipt.charge_id || selectedReceipt.ref_type === 'charge') && (
                <label className="people-attest-box">
                  <input
                    type="checkbox"
                    checked={reverseForm.waive_charge}
                    onChange={(e) => setReverseForm((f) => ({ ...f, waive_charge: e.target.checked }))}
                  />
                  <span>Waive linked charge permanently (instead of restoring it to unpaid student debt).</span>
                </label>
              )}
            </div>

            <div className="people-modal-footer">
              <button type="button" className="admin-btn-outline" onClick={() => setShowReverseModal(false)} disabled={submitting}>
                Cancel
              </button>
              <button
                type="submit"
                className="admin-btn-primary"
                style={{ backgroundColor: 'var(--error-red)' }}
                disabled={submitting}
              >
                {submitting ? 'Reversing…' : 'Confirm Reversal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Ephemeral Floating Toast */}
      {feedback && (
        <div className="admin-floating-toast-wrap" role="status" aria-live="polite">
          <div className={`admin-floating-toast ${feedback.type === 'error' ? 'is-error' : 'is-success'}`}>
            <span className="admin-floating-toast-copy">
              {feedback.type === 'error' ? (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              ) : (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
              )}
              <span>{feedback.message}</span>
            </span>
            <button
              type="button"
              className="admin-floating-toast-close"
              aria-label="Dismiss notification"
              onClick={() => setFeedback(null)}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
