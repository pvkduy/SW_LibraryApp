import React, { useEffect, useState, useCallback } from 'react'
import { supabase } from '../../../lib/supabase'
import { api } from '../../../lib/api'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate, formatDateTime } from '../../../lib/dateFormat'
import { formatVndInput, handleVndInputChange } from '../../../lib/currencyFormat'
import { useSlidingIndicator } from '../../../lib/useSlidingIndicator'
import { EvidenceThumb } from '../books/EvidenceThumb'
import { AdminBookCover } from '../components/AdminBookCover'
import { DeskScannerModal } from './DeskScannerModal'
import { AdminSearchBar, AdminTablePagination, AdminTableToolbar, formatTableCount } from '../components/AdminTableControls'
import { AdminTableRowSkeleton } from '../components/AdminSkeletons'
import {
  IconBarcode,
  IconCheck,
  IconReturn,
  IconAlertTriangle,
  IconMoney,
} from '../components/AdminIcons'

const CONDITION_OPTIONS = [
  ['good', 'No flaws'],
  ['fair', 'Light scuff'],
  ['poor', 'Heavy wear'],
  ['damaged', 'Requires repair'],
]

const CONDITION_RANK = { good: 0, fair: 1, poor: 2, damaged: 3 }
const DAILY_FINE_RATE = 5000

function getConditionRank(value) {
  return CONDITION_RANK[value] ?? 0
}

function getLocalCalendarDayDiff(fromDate, toDate) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const start = new Date(`${fmt.format(fromDate)}T00:00:00Z`)
  const end = new Date(`${fmt.format(toDate)}T00:00:00Z`)
  return Math.round((end.getTime() - start.getTime()) / 86400000)
}

function playErrorChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(340, ctx.currentTime)
    osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.16)
    gain.gain.setValueAtTime(0.08, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.19)
    osc.onended = () => ctx.close().catch(() => {})
  } catch {
    // Non-blocking in headless or autoplay-restricted browsers
  }
}

function renderStatusBadge(status) {
  const map = {
    awaiting_payment: { cls: 'admin-badge-ready', label: 'Awaiting Payment' },
    payment_failed: { cls: 'admin-badge-overdue', label: 'Payment Failed' },
    ready_for_pickup: { cls: 'admin-badge-ready', label: 'Ready for Pickup' },
    borrowed: { cls: 'admin-badge-borrowed', label: 'On Loan' },
    overdue: { cls: 'admin-badge-overdue', label: 'Overdue' },
    lost: { cls: 'admin-badge-overdue', label: 'Lost' },
    returned: { cls: 'admin-badge-gray', label: 'Returned' },
    cancelled: { cls: 'admin-badge-gray', label: 'Cancelled' },
    expired: { cls: 'admin-badge-gray', label: 'Expired' },
  }
  const entry = map[status] || { cls: 'admin-badge-gray', label: status || 'Unknown' }
  return <span className={`admin-badge ${entry.cls}`}>{entry.label}</span>
}

export function CirculationPage({ profile, onOpenBooksHistory, onOpenBooksCopies, onOpenMoney }) {
  const [mainTab, setMainTab] = useState('handover-return') // 'handover-return' | 'counter-payments'
  const [drawerMode, setDrawerMode] = useState('handover') // 'handover' | 'return'
  const [returnWorkstationOpen, setReturnWorkstationOpen] = useState(false)
  const [returnErrorBarcode, setReturnErrorBarcode] = useState('')
  const [filterPill, setFilterPill] = useState('all')
  const [paymentFilter, setPaymentFilter] = useState('all')
  const [sortAscending, setSortAscending] = useState(true)
  const [paymentSortDesc, setPaymentSortDesc] = useState(true)
  const [handoverPage, setHandoverPage] = useState(1)
  const [paymentPage, setPaymentPage] = useState(1)
  const [today] = useState(() => new Date())
  const pageSize = 6

  // Search input (shared context-aware bar)
  const [barcodeSearch, setBarcodeSearch] = useState('')
  const [drawerScannerTarget, setDrawerScannerTarget] = useState(null) // null | 'handover' | 'return'

  // Data states
  const cachedCirc = getCachedView('admin:circulation')
  const [loading, setLoading] = useState(() => cachedCirc === undefined)
  const [loanItems, setLoanItems] = useState(() => cachedCirc?.loanItems || [])
  const [charges, setCharges] = useState(() => cachedCirc?.charges || [])
  const [selectedItem, setSelectedItem] = useState(null)
  const [selectedCharge, setSelectedCharge] = useState(null)
  const [checkedHandoverIds, setCheckedHandoverIds] = useState(() => new Set())
  const [loadError, setLoadError] = useState(null)
  const canUseHandoverTab = Boolean(
    selectedItem && ['ready_for_pickup', 'awaiting_payment'].includes(selectedItem.status),
  )
  const canUseReturnTab = !selectedItem || ['borrowed', 'overdue', 'lost', 'returned'].includes(selectedItem.status)
  const effectiveDrawerMode =
    drawerMode === 'handover' && selectedItem && !canUseHandoverTab && canUseReturnTab
      ? 'return'
      : drawerMode
  const mainTabsSlider = useSlidingIndicator(mainTab, String(charges.length))
  const drawerTabsSlider = useSlidingIndicator(
    effectiveDrawerMode,
    `${mainTab}:${Boolean(selectedItem || returnWorkstationOpen)}`,
  )

  // Inspection states (Handover — UC-20)
  const [handoverCondition, setHandoverCondition] = useState('good')
  const [handoverNotes, setHandoverNotes] = useState('')
  const [handoverScanBarcode, setHandoverScanBarcode] = useState('')
  const [handoverFeeCollected, setHandoverFeeCollected] = useState('')
  const [handoverMedia, setHandoverMedia] = useState([])
  const [handoverMediaError, setHandoverMediaError] = useState('')
  const [actionLoading, setActionLoading] = useState(false)
  const [actionFeedback, setActionFeedback] = useState(null)

  // Inspection states (Return — UC-21)
  const [returnBarcode, setReturnBarcode] = useState('')
  const [returnCondition, setReturnCondition] = useState('good')
  const [returnDamageMode, setReturnDamageMode] = useState('tier') // 'tier' | 'custom'
  const [returnDamageTier, setReturnDamageTier] = useState(0) // 0, 10, 30, 100 (%)
  const [returnCustomDamage, setReturnCustomDamage] = useState('')
  const [returnNextStatus, setReturnNextStatus] = useState('available') // 'available' | 'damaged' | 'under_repair'
  const [returnConditionNotes, setReturnConditionNotes] = useState('')
  const [returnMedia, setReturnMedia] = useState([])
  const [returnMediaError, setReturnMediaError] = useState('')
  const [returnSettleNow, setReturnSettleNow] = useState(true)
  const [returnPaymentMethod, setReturnPaymentMethod] = useState('cash') // 'cash' | 'transfer'
  const [returnAmountCollected, setReturnAmountCollected] = useState('')

  // Audited Condition Correction modal state (UC-21 §3.1 / FR-COND-01)
  const [showCorrectCondition, setShowCorrectCondition] = useState(false)
  const [correctConditionValue, setCorrectConditionValue] = useState('good')
  const [correctConditionReason, setCorrectConditionReason] = useState('')
  const [correctConditionAttested, setCorrectConditionAttested] = useState(false)
  const [correctConditionError, setCorrectConditionError] = useState('')

  // Mark as Lost modal (FR-CIRC-05)
  const [showLostModal, setShowLostModal] = useState(false)
  const [lostReason, setLostReason] = useState('')
  const [lostError, setLostError] = useState(null)

  // Counter Payment state (FR-CIRC-07)
  const [paymentAmountCollected, setPaymentAmountCollected] = useState('')
  const [paymentNotes, setPaymentNotes] = useState('')

  // Fetch loans and charges
  const loadData = useCallback(async (opts) => {
    if (opts && opts.showSkeleton) setLoading(true)
    setLoadError(null)
    try {
      const [
        { data: items, error: itemsErr },
        { data: readyResRows, error: resErr },
        { data: chgData, error: chgErr },
      ] = await Promise.all([
        supabase
          .from('loan_items')
          .select(`
            id, request_id, source, status, is_premium, fee, duration_days, pickup_deadline, handover_at, due_at, due_date, returned_at, lost_at,
            condition_out, condition_out_media, condition_in, condition_in_notes, condition_in_media, notes, created_at,
            loan_requests ( id, pickup_code, status ),
            books ( id, title, authors, replacement_price, shelf_location, isbn13, cover_path ),
            copies ( id, barcode, status, shelf_location, condition ),
            profiles:uid ( id, full_name, student_id, email, debt_outstanding, active_items, status )
          `)
          .order('created_at', { ascending: false }),
        supabase
          .from('reservations')
          .select(`
            id, uid, book_id, copy_id, status, pickup_code, hold_until, created_at, updated_at,
            books ( id, title, authors, collection, replacement_price, shelf_location, isbn13, cover_path ),
            copies ( id, barcode, status, shelf_location, condition ),
            profiles:uid ( id, full_name, student_id, email, debt_outstanding, active_items, status )
          `)
          .eq('status', 'ready_for_pickup')
          .order('hold_until', { ascending: true }),
        supabase
          .from('charges')
          .select(`
            id, type, amount, status, rate, frozen, paid_at, notes, created_at,
            profiles:uid ( id, full_name, student_id, email, debt_outstanding ),
            loan_items ( id, due_at, books ( id, title, cover_path ) )
          `)
          .order('created_at', { ascending: false }),
      ])

      if (itemsErr) throw itemsErr
      if (resErr) throw resErr
      if (chgErr) throw chgErr

      const loanItemRows = items || []
      const readyLoanCopyIds = new Set(
        loanItemRows
          .filter((li) => ['ready_for_pickup', 'awaiting_payment'].includes(li.status) && li.copies?.id)
          .map((li) => li.copies.id),
      )

      // Include promoted reservations (status = 'ready_for_pickup') in the Circulation handover queue
      const reservationReadyItems = (readyResRows || [])
        .filter((res) => !res.copy_id || !readyLoanCopyIds.has(res.copy_id))
        .map((res) => ({
          id: res.id,
          reservation_id: res.id,
          _recordType: 'reservation',
          source: 'reservation',
          request_id: null,
          status: 'ready_for_pickup',
          is_premium: res.books?.collection === 'premium',
          fee: 0,
          duration_days: 14,
          pickup_deadline: res.hold_until,
          handover_at: null,
          due_at: null,
          due_date: null,
          returned_at: null,
          lost_at: null,
          condition_out: null,
          condition_out_media: [],
          condition_in: null,
          condition_in_notes: null,
          condition_in_media: [],
          notes: null,
          created_at: res.updated_at || res.created_at,
          loan_requests: res.pickup_code
            ? { id: null, pickup_code: res.pickup_code, status: 'pending' }
            : null,
          books: res.books || null,
          copies: res.copies || null,
          profiles: res.profiles || null,
        }))

      const safeItems = [...reservationReadyItems, ...loanItemRows]
      const safeCharges = chgData || []
      setCachedView('admin:circulation', { loanItems: safeItems, charges: safeCharges })
      setLoanItems(safeItems)
      setSelectedItem((prev) => safeItems.find((item) => item.id === prev?.id) || null)
      setCheckedHandoverIds((prev) => {
        const readyIds = new Set(safeItems.filter((item) => item.status === 'ready_for_pickup').map((item) => item.id))
        return new Set([...prev].filter((id) => readyIds.has(id)))
      })

      setCharges(safeCharges)
      setSelectedCharge((prev) => safeCharges.find((charge) => charge.id === prev?.id) || null)
      return safeItems
    } catch (err) {
      setLoadError(err?.message || 'Failed to load circulation records.')
      return []
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    ;(async () => {
      if (active) await loadData()
    })()
    const channel = supabase
      .channel('admin-circulation-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'loan_items' },
        () => {
          if (active) loadData()
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservations' },
        () => {
          if (active) loadData()
        },
      )
      .subscribe()
    return () => {
      active = false
      supabase.removeChannel(channel)
    }
  }, [loadData])

  // KPI Calculations
  const readyCount = loanItems.filter((i) => i.status === 'ready_for_pickup').length
  const awaitingPaymentCount = loanItems.filter((i) => i.status === 'awaiting_payment').length
  const onLoanCount = loanItems.filter((i) => i.status === 'borrowed').length
  const overdueCount = loanItems.filter((i) => i.status === 'overdue').length
  const lostCount = loanItems.filter((i) => i.status === 'lost').length
  const historyCount = loanItems.filter((i) => ['returned', 'cancelled', 'expired'].includes(i.status)).length
  const dueTodayCount = loanItems.filter((i) => {
    const due = i.due_at || i.due_date
    if (i.status !== 'borrowed' || !due) return false
    return getLocalCalendarDayDiff(today, new Date(due)) === 0
  }).length
  const unpaidChargesCount = charges.filter((c) => c.status === 'unpaid').length

  // Filtered loan list (FR-CIRC-01: searchable by student ID, name, book title, copy barcode, OR pickup code)
  const filteredItems = loanItems.filter((item) => {
    const matchesStatus = {
      all: () => true,
      ready: () => item.status === 'ready_for_pickup',
      awaiting_payment: () => item.status === 'awaiting_payment',
      on_loan: () => item.status === 'borrowed',
      overdue: () => item.status === 'overdue',
      lost: () => item.status === 'lost',
      history: () => ['returned', 'cancelled', 'expired'].includes(item.status),
    }[filterPill]?.() ?? true
    if (!matchesStatus) return false

    const query = barcodeSearch.trim().toLowerCase()
    if (!query) return true
    const searchableFields = [
      item.copies?.barcode,
      item.books?.title,
      item.profiles?.student_id,
      item.profiles?.full_name,
      item.loan_requests?.pickup_code,
      item.loan_requests?.pickup_code ? `RSH-${item.loan_requests.pickup_code}` : null,
    ]
    return searchableFields.some((value) => value?.toLowerCase().includes(query))
  }).sort((a, b) => {
    const deadlineA = new Date(a.due_at || a.due_date || a.pickup_deadline || a.created_at).getTime()
    const deadlineB = new Date(b.due_at || b.due_date || b.pickup_deadline || b.created_at).getTime()
    return sortAscending ? deadlineA - deadlineB : deadlineB - deadlineA
  })

  // Filtered counter charges (matching real DB charge types)
  const filteredCharges = charges.filter((charge) => {
    if (charge.status !== 'unpaid') return false
    if (paymentFilter === 'all') return true
    if (paymentFilter === 'overdue') return charge.type === 'overdue_fine'
    if (paymentFilter === 'damage') return ['damage_fee', 'loss_fee'].includes(charge.type)
    if (paymentFilter === 'checkout') return charge.type === 'borrow_fee'
    return !['overdue_fine', 'damage_fee', 'loss_fee', 'borrow_fee'].includes(charge.type)
  })

  const visibleCharges = filteredCharges
    .filter((charge) => {
      const query = barcodeSearch.trim().toLowerCase()
      if (!query) return true
      return [
        charge.profiles?.full_name,
        charge.profiles?.student_id,
        charge.type,
        charge.notes,
        charge.loan_items?.books?.title,
      ].some((value) => value?.toLowerCase().includes(query))
    })
    .sort((a, b) => {
      const aTime = new Date(a.created_at || 0).getTime()
      const bTime = new Date(b.created_at || 0).getTime()
      return paymentSortDesc ? bTime - aTime : aTime - bTime
    })

  const handoverPageCount = Math.max(1, Math.ceil(filteredItems.length / pageSize))
  const activeHandoverPage = Math.min(handoverPage, handoverPageCount)
  const handoverPageItems = filteredItems.slice((activeHandoverPage - 1) * pageSize, activeHandoverPage * pageSize)

  const paymentPageCount = Math.max(1, Math.ceil(visibleCharges.length / pageSize))
  const activePaymentPage = Math.min(paymentPage, paymentPageCount)
  const paymentPageItems = visibleCharges.slice((activePaymentPage - 1) * pageSize, activePaymentPage * pageSize)

  const getItemOutstanding = (item) => {
    const chargeTotal = charges
      .filter((charge) => charge.status === 'unpaid' && charge.loan_items?.id === item.id)
      .reduce((sum, charge) => sum + (Number(charge.amount) || 0), 0)
    const pendingCheckoutFee = item.status === 'awaiting_payment' ? (Number(item.fee) || 0) : 0
    return pendingCheckoutFee + chargeTotal
  }

  // Handover gating checks (UC-20 §2.2.1, §2.2.2, §2.2.3, §2.2.4)
  const nowMs = today.getTime()
  const isPickupExpired = Boolean(
    selectedItem?.pickup_deadline &&
    ['ready_for_pickup', 'awaiting_payment'].includes(selectedItem?.status) &&
    new Date(selectedItem.pickup_deadline).getTime() < nowMs,
  )
  const handoverPatronBlockedDebt = Number(selectedItem?.profiles?.debt_outstanding || 0) > 0
  const handoverPatronInactive = Boolean(selectedItem?.profiles && selectedItem.profiles.status !== 'active')
  const handoverNeedsBarcodeVerify = Boolean(selectedItem?.copies?.barcode)
  const handoverBarcodeMismatch = Boolean(
    handoverScanBarcode.trim() &&
    selectedItem?.copies?.barcode &&
    handoverScanBarcode.trim().toLowerCase() !== selectedItem.copies.barcode.toLowerCase(),
  )
  const handoverBarcodeVerified = Boolean(
    handoverScanBarcode.trim() &&
    selectedItem?.copies?.barcode &&
    handoverScanBarcode.trim().toLowerCase() === selectedItem.copies.barcode.toLowerCase(),
  )
  const isAwaitingCounterFee = selectedItem?.status === 'awaiting_payment'
  const handoverFeeRequired = isAwaitingCounterFee ? Number(selectedItem?.fee || 0) : 0
  const handoverFeeValid = !isAwaitingCounterFee || Number(handoverFeeCollected || 0) >= handoverFeeRequired
  const handoverCanSubmit = Boolean(
    selectedItem &&
    ['ready_for_pickup', 'awaiting_payment'].includes(selectedItem.status) &&
    !handoverPatronBlockedDebt &&
    !handoverPatronInactive &&
    !isPickupExpired &&
    (!handoverNeedsBarcodeVerify || handoverBarcodeVerified) &&
    handoverFeeValid,
  )

  // Return fine & damage calculations (UC-21 §2.2.1, §2.2.2, §3.2)
  const selectedItemCharges = charges.filter((charge) => charge.loan_items?.id === selectedItem?.id)
  const existingPaidFine = selectedItemCharges
    .filter((charge) => charge.type === 'overdue_fine' && charge.status === 'paid')
    .reduce((sum, charge) => sum + (Number(charge.amount) || 0), 0)
  const existingUnpaidFine = selectedItemCharges
    .filter((charge) => charge.type === 'overdue_fine' && charge.status === 'unpaid')
    .reduce((sum, charge) => sum + (Number(charge.amount) || 0), 0)
  const existingUnpaidLossFee = selectedItemCharges
    .filter((charge) => charge.type === 'loss_fee' && charge.status === 'unpaid')
    .reduce((sum, charge) => sum + (Number(charge.amount) || 0), 0)

  const effectiveDue = selectedItem?.due_at || selectedItem?.due_date
  const isLostRecoveryItem = selectedItem?.status === 'lost'
  const returnOverdueDays = (() => {
    if (!selectedItem || !effectiveDue) return 0
    const due = new Date(effectiveDue)
    const referenceDate = isLostRecoveryItem && selectedItem.lost_at ? new Date(selectedItem.lost_at) : today
    if (referenceDate.getTime() <= due.getTime()) return 0
    const dayDiff = getLocalCalendarDayDiff(due, referenceDate)
    return isLostRecoveryItem ? Math.max(0, dayDiff) : Math.max(1, dayDiff)
  })()

  const replacementPrice = Number(selectedItem?.books?.replacement_price || 0)
  const rawFine = returnOverdueDays * DAILY_FINE_RATE
  const fineCapped = replacementPrice > 0 && rawFine > replacementPrice
  const cappedFine = replacementPrice > 0 ? Math.min(rawFine, replacementPrice) : rawFine
  const incrementalFine = Math.max(0, cappedFine - existingPaidFine - existingUnpaidFine)
  const returnFineSubtotal = existingUnpaidFine + incrementalFine
  const isCompletedReturnItem = selectedItem?.status === 'returned'

  const conditionDegraded = Boolean(
    selectedItem?.condition_out &&
    getConditionRank(returnCondition) > getConditionRank(selectedItem.condition_out),
  )
  const requiresDamageDecision = conditionDegraded || ['poor', 'damaged'].includes(returnCondition)

  const projectedDamageAmount = (() => {
    if (!requiresDamageDecision) return 0
    if (returnDamageMode === 'custom') {
      const custom = Math.max(0, Number(returnCustomDamage) || 0)
      return replacementPrice > 0 ? Math.min(custom, replacementPrice) : custom
    }
    if (returnDamageTier === null || returnDamageTier === undefined) return 0
    return Math.round((replacementPrice * Number(returnDamageTier)) / 100)
  })()

  const totalReturnDueNow = returnFineSubtotal + projectedDamageAmount
  const selectedItemBarcode = ['borrowed', 'overdue', 'lost'].includes(selectedItem?.status)
    ? selectedItem?.copies?.barcode || ''
    : ''

  const clearHandoverMedia = () => {
    handoverMedia.forEach((media) => URL.revokeObjectURL(media.preview))
    setHandoverMedia([])
    setHandoverMediaError('')
  }

  const clearReturnMedia = () => {
    returnMedia.forEach((media) => URL.revokeObjectURL(media.preview))
    setReturnMedia([])
    setReturnMediaError('')
  }

  const resetHandoverForm = (item, prefillVerifiedBarcode = '') => {
    setHandoverCondition(item?.copies?.condition || 'good')
    setHandoverNotes('')
    setHandoverScanBarcode(prefillVerifiedBarcode)
    setHandoverFeeCollected(item?.status === 'awaiting_payment' ? String(item.fee || 0) : '')
  }

  const resetReturnForm = (item) => {
    const baseline = item?.condition_out || 'good'
    setReturnCondition(baseline === 'damaged' ? 'damaged' : 'good')
    setReturnDamageMode('tier')
    setReturnDamageTier(baseline === 'damaged' ? null : 0)
    setReturnCustomDamage('')
    setReturnNextStatus(baseline === 'damaged' ? 'damaged' : 'available')
    setReturnConditionNotes('')
    setReturnSettleNow(true)
    setReturnPaymentMethod('cash')
    setReturnAmountCollected('')
    setShowCorrectCondition(false)
    setCorrectConditionReason('')
    setCorrectConditionAttested(false)
    setCorrectConditionError('')
  }

  const switchDrawerToReturnIfBorrowed = (refreshedItems, targetId) => {
    if (!targetId) return
    const updatedItem = refreshedItems.find((item) => item.id === targetId)
    if (updatedItem && ['borrowed', 'overdue', 'lost', 'returned'].includes(updatedItem.status)) {
      setSelectedItem(updatedItem)
      resetReturnForm(updatedItem)
      setDrawerMode('return')
      setReturnWorkstationOpen(true)
      setReturnBarcode(updatedItem.status === 'returned' ? '' : (updatedItem.copies?.barcode || ''))
    }
  }

  const openQuickReturnWorkstation = () => {
    setMainTab('handover-return')
    setSelectedItem(null)
    clearHandoverMedia()
    clearReturnMedia()
    resetReturnForm(null)
    setReturnBarcode('')
    setReturnErrorBarcode('')
    setActionFeedback(null)
    setDrawerMode('return')
    setReturnWorkstationOpen(true)
  }

  const selectLoanItem = (item, verifiedBarcodeOverride = null) => {
    const queryMatchesCopy = Boolean(
      item?.copies?.barcode &&
      barcodeSearch.trim() &&
      barcodeSearch.trim().toLowerCase() === item.copies.barcode.toLowerCase(),
    )
    const prefillBarcode = verifiedBarcodeOverride ?? (queryMatchesCopy ? item.copies.barcode : '')
    if (selectedItem?.id !== item.id) {
      clearHandoverMedia()
      clearReturnMedia()
      resetHandoverForm(item, prefillBarcode)
      resetReturnForm(item)
    } else if (prefillBarcode) {
      setHandoverScanBarcode(prefillBarcode)
    }
    setSelectedItem(item)
    setReturnErrorBarcode('')
    if (['borrowed', 'overdue', 'lost', 'returned'].includes(item.status)) {
      setDrawerMode('return')
      setReturnWorkstationOpen(true)
      setReturnBarcode(item.status === 'returned' ? '' : (item.copies?.barcode || ''))
    } else {
      setDrawerMode('handover')
      setReturnWorkstationOpen(false)
      setReturnBarcode('')
    }
  }

  const handleReturnBarcodeInput = (value) => {
    setReturnBarcode(value)
    setReturnErrorBarcode('')
    const needle = value.trim().toLowerCase()
    if (!needle) {
      setSelectedItem(null)
      resetReturnForm(null)
      return
    }
    const matchedActive = loanItems.find(
      (item) =>
        ['borrowed', 'overdue', 'lost'].includes(item.status) &&
        item.copies?.barcode?.toLowerCase() === needle,
    )
    if (matchedActive) {
      selectLoanItem(matchedActive)
    } else if (selectedItem && selectedItem.copies?.barcode?.toLowerCase() !== needle) {
      clearReturnMedia()
      setSelectedItem(null)
      resetReturnForm(null)
    }
  }

  const handleTopBarScan = (code) => {
    updateBarcodeSearch(code)
    const needle = String(code || '').trim().toLowerCase()
    if (!needle || mainTab !== 'handover-return') return
    const matchedHandover = loanItems.find(
      (item) =>
        ['ready_for_pickup', 'awaiting_payment'].includes(item.status) &&
        (
          item.copies?.barcode?.toLowerCase() === needle ||
          item.loan_requests?.pickup_code?.toLowerCase() === needle
        ),
    )
    if (matchedHandover) {
      const matchedByBarcode = matchedHandover.copies?.barcode?.toLowerCase() === needle
      selectLoanItem(matchedHandover, matchedByBarcode ? matchedHandover.copies.barcode : '')
      return
    }
    const matchedReturn = loanItems.find(
      (item) =>
        ['borrowed', 'overdue', 'lost'].includes(item.status) &&
        item.copies?.barcode?.toLowerCase() === needle,
    )
    if (matchedReturn) {
      selectLoanItem(matchedReturn)
    }
  }

  const updateBarcodeSearch = (value) => {
    setBarcodeSearch(value)
    setHandoverPage(1)
    setPaymentPage(1)
  }

  const toggleHandoverCheckbox = (itemId) => {
    setCheckedHandoverIds((prev) => {
      const next = new Set(prev)
      if (next.has(itemId)) next.delete(itemId)
      else next.add(itemId)
      return next
    })
  }

  const isEligibleForBatchHandover = (item) => (
    item.status === 'ready_for_pickup' &&
    item.profiles?.status === 'active' &&
    Number(item.profiles?.debt_outstanding || 0) === 0 &&
    (!item.pickup_deadline || new Date(item.pickup_deadline).getTime() >= nowMs)
  )

  const addHandoverMedia = (event) => {
    const files = Array.from(event.currentTarget.files || [])
    event.currentTarget.value = ''
    const validFiles = files.filter((file) => (
      ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) &&
      file.size <= 10 * 1024 * 1024
    ))
    const remainingSlots = Math.max(0, 3 - handoverMedia.length)
    const acceptedFiles = validFiles.slice(0, remainingSlots)
    const rejectedCount = files.length - acceptedFiles.length

    setHandoverMediaError(
      rejectedCount > 0
        ? 'Select up to 3 JPG, PNG, or WebP images; each image must be 10 MB or smaller.'
        : ''
    )

    const newMedia = acceptedFiles.map((file) => ({
      id: window.crypto.randomUUID(),
      file,
      preview: URL.createObjectURL(file),
    }))
    setHandoverMedia((current) => [...current, ...newMedia].slice(0, 3))
  }

  const removeHandoverMedia = (mediaId) => {
    const removedMedia = handoverMedia.find((media) => media.id === mediaId)
    if (removedMedia) URL.revokeObjectURL(removedMedia.preview)
    setHandoverMedia((current) => current.filter((media) => media.id !== mediaId))
    setHandoverMediaError('')
  }

  const addReturnMedia = (event) => {
    const files = Array.from(event.currentTarget.files || [])
    event.currentTarget.value = ''
    const validFiles = files.filter((file) => (
      ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) &&
      file.size <= 10 * 1024 * 1024
    ))
    const remainingSlots = Math.max(0, 3 - returnMedia.length)
    const acceptedFiles = validFiles.slice(0, remainingSlots)
    const rejectedCount = files.length - acceptedFiles.length

    setReturnMediaError(
      rejectedCount > 0
        ? 'Select up to 3 JPG, PNG, or WebP images; each image must be 10 MB or smaller.'
        : ''
    )
    const newMedia = acceptedFiles.map((file) => ({
      id: window.crypto.randomUUID(),
      file,
      preview: URL.createObjectURL(file),
    }))
    setReturnMedia((current) => [...current, ...newMedia].slice(0, 3))
  }

  const removeReturnMedia = (mediaId) => {
    const removedMedia = returnMedia.find((media) => media.id === mediaId)
    if (removedMedia) URL.revokeObjectURL(removedMedia.preview)
    setReturnMedia((current) => current.filter((media) => media.id !== mediaId))
    setReturnMediaError('')
  }

  const exportCurrentTab = () => {
    const csvCell = (value) => {
      const text = String(value ?? '')
      const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
      return `"${safe.replace(/"/g, '""')}"`
    }

    if (mainTab === 'counter-payments') {
      const columns = ['Student', 'Student ID', 'Charge Type', 'Book', 'Notes', 'Amount (VND)', 'Created']
      const csv = [
        columns,
        ...visibleCharges.map((chg) => [
          chg.profiles?.full_name,
          chg.profiles?.student_id,
          chg.type,
          chg.loan_items?.books?.title || '—',
          chg.notes || '',
          chg.amount,
          chg.created_at,
        ]),
      ].map((row) => row.map(csvCell).join(',')).join('\r\n')
      const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'counter-charges.csv'
      link.click()
      URL.revokeObjectURL(url)
      return
    }

    const columns = ['Borrower', 'Student ID', 'Pickup Code', 'Book', 'Barcode', 'Status', 'Amount', 'Due']
    const csv = [
      columns,
      ...filteredItems.map((item) => [
        item.profiles?.full_name,
        item.profiles?.student_id,
        item.loan_requests?.pickup_code || '',
        item.books?.title,
        item.copies?.barcode,
        item.status,
        getItemOutstanding(item),
        item.due_at || item.due_date || item.pickup_deadline,
      ]),
    ].map((row) => row.map(csvCell).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'circulation-records.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  // Handle Single Handover Confirmation (UC-20)
  const handleConfirmHandover = async () => {
    if (!selectedItem || !handoverCanSubmit) return
    setActionLoading(true)
    setActionFeedback(null)
    const uploadedPaths = []

    try {
      for (const media of handoverMedia) {
        const extension = {
          'image/jpeg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp',
        }[media.file.type]
        const path = `handover/${selectedItem.id}/${window.crypto.randomUUID()}.${extension}`
        const { error: uploadError } = await supabase.storage
          .from('evidence')
          .upload(path, media.file, { contentType: media.file.type, upsert: false })

        if (uploadError) throw new Error(`Unable to upload image ${media.file.name}: ${uploadError.message}`)
        uploadedPaths.push(path)
      }

      const isReservationPickup = selectedItem._recordType === 'reservation'
      const res = await api.invoke('handover-items', {
        ...(isReservationPickup
          ? { reservation_id: selectedItem.reservation_id || selectedItem.id }
          : { loan_item_id: selectedItem.id }),
        condition_out: handoverCondition,
        notes: handoverNotes.trim() || null,
        condition_out_media: uploadedPaths,
        expected_barcode: handoverScanBarcode.trim() || null,
        collect_counter_fee: !isReservationPickup && isAwaitingCounterFee,
        amount_collected: !isReservationPickup && isAwaitingCounterFee ? Number(handoverFeeCollected || 0) : 0,
      })

      const dueText = res.data?.due_at
        ? ` Loan due on ${formatDate(res.data.due_at)}.`
        : ''
      const receiptText = res.data?.receipt_number
        ? ` Receipt: ${res.data.receipt_number}${res.data.change > 0 ? ` (Change: ${Number(res.data.change).toLocaleString('vi-VN')}đ)` : ''}.`
        : ''
      setActionFeedback({
        type: 'success',
        message: `${res.message || 'Handover confirmed successfully.'}${dueText}${receiptText}`,
      })
      clearHandoverMedia()
      setHandoverScanBarcode('')
      setHandoverNotes('')
      const refreshedItems = await loadData()
      switchDrawerToReturnIfBorrowed(refreshedItems, res.data?.loan_item_id || selectedItem.id)
    } catch (err) {
      // Always clean up uploaded evidence files if handover did not commit
      if (uploadedPaths.length) {
        await supabase.storage.from('evidence').remove(uploadedPaths)
      }
      setActionFeedback({ type: 'error', message: err.message })
    } finally {
      setActionLoading(false)
    }
  }

  // Handle Partial / Batch Handover of Selected Items (UC-20 §2.2.5)
  const handleBatchHandover = async () => {
    const ids = [...checkedHandoverIds]
    if (ids.length === 0) return
    setActionLoading(true)
    setActionFeedback(null)

    let succeeded = 0
    const errors = []
    let nextSelectedTargetId = selectedItem?.id || null

    try {
      for (const id of ids) {
        const target = loanItems.find((item) => item.id === id)
        const isReservationPickup = target?._recordType === 'reservation'
        try {
          const res = await api.invoke('handover-items', {
            ...(isReservationPickup
              ? { reservation_id: target.reservation_id || id }
              : { loan_item_id: id }),
            condition_out: 'good',
            notes: 'Batch handover confirmed at circulation desk.',
            condition_out_media: [],
          })
          succeeded += 1
          if (id === selectedItem?.id && res.data?.loan_item_id) {
            nextSelectedTargetId = res.data.loan_item_id
          }
        } catch (err) {
          errors.push(err.message)
        }
      }

      setCheckedHandoverIds(new Set())
      if (errors.length === 0) {
        setActionFeedback({
          type: 'success',
          message: `Handover confirmed for ${succeeded} selected item(s). Remaining items stay ready for pickup.`,
        })
      } else {
        setActionFeedback({
          type: 'error',
          message: `Completed ${succeeded}/${ids.length} item(s). Errors: ${errors.join(' · ')}`,
        })
      }
      const refreshedItems = await loadData()
      switchDrawerToReturnIfBorrowed(refreshedItems, nextSelectedTargetId)
    } finally {
      setActionLoading(false)
    }
  }

  // Handle Return Confirmation (UC-21)
  const handleConfirmReturn = async () => {
    const targetBarcode = returnBarcode.trim() || selectedItemBarcode
    if (!targetBarcode) {
      setActionFeedback({ type: 'error', message: 'Enter or scan the copy barcode for the book being returned.' })
      return
    }
    if (returnCondition === 'damaged' && returnMedia.length === 0) {
      setActionFeedback({ type: 'error', message: 'Upload at least one evidence image for a damaged book.' })
      return
    }
    if (requiresDamageDecision && returnDamageMode === 'tier' && returnDamageTier === null) {
      setActionFeedback({ type: 'error', message: 'Select a damage fee tier (or enter a custom amount) before confirming the return.' })
      return
    }
    if (requiresDamageDecision && returnDamageMode === 'custom' && (!returnConditionNotes.trim() || returnCustomDamage === '')) {
      setActionFeedback({ type: 'error', message: 'Custom damage fee requires both an amount and an explanatory condition note.' })
      return
    }
    if (returnMedia.length && selectedItem?.copies?.barcode !== targetBarcode) {
      setActionFeedback({ type: 'error', message: 'Select the matching loan record before uploading evidence.' })
      return
    }
    if (returnSettleNow && returnPaymentMethod === 'cash' && totalReturnDueNow > 0 && Number(returnAmountCollected || 0) < totalReturnDueNow) {
      setActionFeedback({
        type: 'error',
        message: `Collected amount (${Number(returnAmountCollected || 0).toLocaleString('vi-VN')}đ) cannot be less than total charges due (${totalReturnDueNow.toLocaleString('vi-VN')}đ).`,
      })
      return
    }

    setActionLoading(true)
    setActionFeedback(null)
    setReturnErrorBarcode('')
    const uploadedPaths = []

    try {
      for (const media of returnMedia) {
        const extension = {
          'image/jpeg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp',
        }[media.file.type]
        const path = `return/${selectedItem.id}/${window.crypto.randomUUID()}.${extension}`
        const { error: uploadError } = await supabase.storage
          .from('evidence')
          .upload(path, media.file, { contentType: media.file.type, upsert: false })

        if (uploadError) throw new Error(`Unable to upload image ${media.file.name}: ${uploadError.message}`)
        uploadedPaths.push(path)
      }

      const res = await api.invoke('return-loan', {
        copy_barcode: targetBarcode,
        condition_in: returnCondition,
        damage_tier: returnDamageMode === 'tier' ? Number(returnDamageTier || 0) : 0,
        custom_damage_amount: returnDamageMode === 'custom' && requiresDamageDecision ? Number(returnCustomDamage || 0) : null,
        next_copy_status: returnNextStatus,
        condition_in_notes: returnConditionNotes.trim() || null,
        condition_in_media: uploadedPaths,
        settle_now: returnSettleNow && totalReturnDueNow > 0,
        payment_method: returnSettleNow && totalReturnDueNow > 0 ? returnPaymentMethod : 'cash',
        amount_collected: returnSettleNow && totalReturnDueNow > 0
          ? (returnPaymentMethod === 'transfer' ? totalReturnDueNow : Number(returnAmountCollected || 0))
          : 0,
        allow_lost_recovery: isLostRecoveryItem,
      })

      const data = res.data
      let msg = res.message || `Return completed successfully. Copy ${targetBarcode} status: ${data?.copy_status || 'available'}.`
      if (data?.lost_recovery && data?.waived_loss_fee > 0) {
        msg += ` Waived loss fee: ${Number(data.waived_loss_fee).toLocaleString('vi-VN')}đ.`
      }
      if (data?.reversal_receipt) {
        msg += ` Reversal receipt issued: ${data.reversal_receipt}.`
      }
      if (data && data.total_fee > 0) {
        const receipts = Array.isArray(data.receipt_numbers) && data.receipt_numbers.length
          ? data.receipt_numbers.join(', ')
          : data.receipt_number
        const methodLabel = data.payment_method === 'transfer' ? 'QR / Transfer' : 'Cash'
        msg += ` Total charge: ${Number(data.total_fee).toLocaleString('vi-VN')}đ (${data.settled ? `Collected via ${methodLabel} · Receipt: ${receipts}${data.change > 0 ? ` · Change: ${Number(data.change).toLocaleString('vi-VN')}đ` : ''}` : 'Deferred to student account (debt hold applied)'}).`
      }
      setActionFeedback({ type: 'success', message: msg })
      setReturnBarcode('')
      clearReturnMedia()
      resetReturnForm(null)
      await loadData()
    } catch (err) {
      if (uploadedPaths.length) {
        await supabase.storage.from('evidence').remove(uploadedPaths)
      }
      playErrorChime()
      const isBarcodeFailure =
        err?.reason === 'NOT_FOUND' ||
        err?.reason === 'NOT_AVAILABLE' ||
        (!err?.reason && /no active borrowed loan found|was not found in the library catalog/i.test(String(err?.message || '')))
      if (isBarcodeFailure) {
        setReturnErrorBarcode(targetBarcode)
      }
      setActionFeedback({ type: 'error', message: err.message })
    } finally {
      setActionLoading(false)
    }
  }

  // Handle Audited Condition Correction (UC-21 §3.1 / FR-COND-01)
  const handleCorrectReturnCondition = async () => {
    if (!selectedItem || selectedItem.status !== 'returned') return
    if (!correctConditionAttested) {
      setCorrectConditionError('Confirm that this is a clerical audit correction before saving.')
      return
    }
    if (!correctConditionReason.trim()) {
      setCorrectConditionError('Enter a mandatory reason for this audited condition correction.')
      return
    }
    if (correctConditionValue === (selectedItem.condition_in || 'good')) {
      setCorrectConditionError('Select a different condition from the currently recorded value.')
      return
    }

    setActionLoading(true)
    setCorrectConditionError('')
    setActionFeedback(null)

    try {
      const res = await api.invoke('correct-return-condition', {
        loan_item_id: selectedItem.id,
        condition_in: correctConditionValue,
        reason: correctConditionReason.trim(),
      })
      setActionFeedback({
        type: 'success',
        message: res.message || `Return condition updated to ${correctConditionValue} (audit logged).`,
      })
      setShowCorrectCondition(false)
      setCorrectConditionReason('')
      setCorrectConditionAttested(false)
      await loadData()
    } catch (err) {
      setCorrectConditionError(err.message)
    } finally {
      setActionLoading(false)
    }
  }

  // Handle Mark as Lost (FR-CIRC-05)
  const handleConfirmMarkLost = async () => {
    if (!selectedItem) return
    if (!lostReason.trim()) {
      setLostError('Please enter a mandatory reason explaining the loss declaration.')
      return
    }
    setActionLoading(true)
    setLostError(null)
    setActionFeedback(null)

    try {
      const res = await api.invoke('mark-loan-lost', {
        loan_item_id: selectedItem.id,
        reason: lostReason.trim(),
      })
      const feeText = res.data?.loss_fee > 0
        ? ` Replacement charge: ${Number(res.data.loss_fee).toLocaleString('vi-VN')}đ.`
        : ''
      setActionFeedback({
        type: 'success',
        message: `${res.message || 'Loan marked as lost.'}${feeText}`,
      })
      setShowLostModal(false)
      setLostReason('')
      window.dispatchEvent(new CustomEvent('shelfhelp:restore-queue-updated'))
      await loadData()
    } catch (err) {
      setLostError(err.message)
    } finally {
      setActionLoading(false)
    }
  }

  // Handle Settle Counter Payment (FR-CIRC-07)
  const handleSettlePayment = async () => {
    if (!selectedCharge) return
    const collected = Number(paymentAmountCollected)
    if (!collected || collected < selectedCharge.amount) {
      setActionFeedback({
        type: 'error',
        message: `Collected amount (${collected.toLocaleString('vi-VN')}đ) cannot be less than the amount due (${selectedCharge.amount.toLocaleString('vi-VN')}đ).`,
      })
      return
    }

    setActionLoading(true)
    setActionFeedback(null)

    try {
      const res = await api.invoke('record-counter-payment', {
        charge_id: selectedCharge.id,
        amount_collected: collected,
        notes: paymentNotes.trim() || 'Counter payment',
      })

      const data = res.data
      setActionFeedback({
        type: 'success',
        message: `${res.message || `Payment recorded. Receipt: ${data?.receipt_number}.`} Change: ${Number(data?.change || 0).toLocaleString('vi-VN')}đ.`,
      })
      setPaymentAmountCollected('')
      setPaymentNotes('')
      window.dispatchEvent(new CustomEvent('shelfhelp:restore-queue-updated'))
      await loadData()
    } catch (err) {
      setActionFeedback({ type: 'error', message: err.message })
    } finally {
      setActionLoading(false)
    }
  }

  const returnSubmitDisabled = (
    actionLoading ||
    (!returnBarcode.trim() && !selectedItemBarcode) ||
    (returnCondition === 'damaged' && returnMedia.length === 0) ||
    (requiresDamageDecision && returnDamageMode === 'tier' && returnDamageTier === null) ||
    (requiresDamageDecision && returnDamageMode === 'custom' && (!returnConditionNotes.trim() || returnCustomDamage === '')) ||
    (returnSettleNow && returnPaymentMethod === 'cash' && totalReturnDueNow > 0 && Number(returnAmountCollected || 0) < totalReturnDueNow)
  )

  return (
    <div className="admin-circulation-page">
      {/* Top Header & Navigation Tabs */}
      <div className="admin-page-title-row">
        <div>
          <h1 className="admin-page-title">Circulation Desk</h1>
          <div className="admin-page-desc">
            Real-time loan checkout, pickup handovers, returns &amp; loss handling, and counter settlements
          </div>
        </div>

        <div className="admin-drawer-tabs has-ink" style={{ width: '340px' }} ref={mainTabsSlider.containerRef}>
          <span className="admin-tab-ink" ref={mainTabsSlider.indicatorRef} aria-hidden="true" />
          <button
            type="button"
            className={`admin-drawer-tab-btn ${mainTab === 'handover-return' ? 'active' : ''}`}
            onClick={() => {
              setMainTab('handover-return')
              setActionFeedback(null)
            }}
          >
            <IconReturn size={15} /> Handover &amp; Return
          </button>
          <button
            type="button"
            className={`admin-drawer-tab-btn ${mainTab === 'counter-payments' ? 'active' : ''}`}
            onClick={() => {
              setMainTab('counter-payments')
              setActionFeedback(null)
            }}
          >
            <IconMoney size={15} /> Counter Payments ({unpaidChargesCount})
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="admin-kpi-grid">
        <div className="admin-kpi-card">
          <div className="admin-kpi-top">
            <div className="admin-kpi-label">Ready for Pickup</div>
          </div>
          <div className="admin-kpi-bottom">
            <div className="admin-kpi-value">{readyCount}</div>
            <span className="admin-kpi-sub">
              {awaitingPaymentCount > 0 ? `+${awaitingPaymentCount} unpaid` : 'handover queue'}
            </span>
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-top">
            <div className="admin-kpi-label">Due Today</div>
          </div>
          <div className="admin-kpi-bottom">
            <div className="admin-kpi-value">{dueTodayCount}</div>
            <span className="admin-kpi-sub">
              {onLoanCount > 0 ? `${Math.round((dueTodayCount / onLoanCount) * 100)}% of active` : '0% of active'}
            </span>
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-top">
            <div className="admin-kpi-label">Overdue Alerts</div>
          </div>
          <div className="admin-kpi-bottom">
            <div className="admin-kpi-value" style={{ color: overdueCount > 0 ? 'var(--error-red)' : '#241e19' }}>
              {overdueCount}
            </div>
            <span className="admin-kpi-sub">
              {(onLoanCount + overdueCount) > 0
                ? `${Math.round((overdueCount / (onLoanCount + overdueCount)) * 100)}% of out`
                : 'all on time'}
            </span>
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-top">
            <div className="admin-kpi-label">Active Loans</div>
          </div>
          <div className="admin-kpi-bottom">
            <div className="admin-kpi-value">{onLoanCount}</div>
            <span className="admin-kpi-sub">
              {lostCount > 0 ? `${lostCount} lost` : `${historyCount} closed`}
            </span>
          </div>
        </div>
      </div>

      {/* Context-Aware Search Bar (Single bar for active tab) */}
      <AdminSearchBar
        value={barcodeSearch}
        onChange={updateBarcodeSearch}
        onLookup={loadData}
        onClear={() => updateBarcodeSearch('')}
        onScan={handleTopBarScan}
        onExport={exportCurrentTab}
        scanTitle="Scan barcode or pickup QR"
        placeholder={
          mainTab === 'counter-payments'
            ? 'Search student name, student ID, charge type, or book title...'
            : 'Scan or enter copy barcode, student ID, name, or pickup code...'
        }
      />

      {/* Load error or Action feedback banner */}
      {(loadError || actionFeedback) && (
        <div
          role={loadError || actionFeedback?.type === 'error' ? 'alert' : 'status'}
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            backgroundColor: (loadError || actionFeedback?.type === 'error') ? 'var(--error-red-bg-strong)' : '#dcfce7',
            color: (loadError || actionFeedback?.type === 'error') ? 'var(--error-red-hover)' : '#166534',
            fontWeight: 600,
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
            <span>{loadError || actionFeedback?.message}</span>
            {actionFeedback?.type === 'error' && returnErrorBarcode && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {typeof onOpenBooksHistory === 'function' && (
                  <button
                    type="button"
                    className="admin-btn-outline"
                    style={{ fontSize: '12px', padding: '4px 10px', background: '#ffffff' }}
                    onClick={() => onOpenBooksHistory()}
                  >
                    View Copy Inventory History
                  </button>
                )}
                <button
                  type="button"
                  className="admin-btn-outline"
                  style={{ fontSize: '12px', padding: '4px 10px', background: '#ffffff' }}
                  onClick={() => {
                    setMainTab('handover-return')
                    setFilterPill('all')
                    updateBarcodeSearch(returnErrorBarcode)
                  }}
                >
                  Check Circulation Log for {returnErrorBarcode}
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => { setLoadError(null); setActionFeedback(null); setReturnErrorBarcode('') }}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: 700, color: 'inherit' }}
          >
            ✕
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 1: HANDOVER & RETURN                                             */}
      {/* ===================================================================== */}
      {mainTab === 'handover-return' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div className="admin-filter-tabs">
              {[
                ['all', 'All', loanItems.length],
                ['awaiting_payment', 'Awaiting payment', awaitingPaymentCount],
                ['ready', 'Ready for pickup', readyCount],
                ['on_loan', 'On loan', onLoanCount],
                ['overdue', 'Overdue', overdueCount],
                ['lost', 'Lost', lostCount],
                ['history', 'History', historyCount],
              ].map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  className={`admin-pill-btn ${filterPill === key ? 'active' : ''}`}
                  onClick={() => { setFilterPill(key); setHandoverPage(1) }}
                >
                  {label} <span className="admin-pill-count">{count}</span>
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="admin-btn-primary"
                onClick={openQuickReturnWorkstation}
              >
                <IconReturn size={14} />
                Walk-up Return
              </button>

              {checkedHandoverIds.size > 0 && (
                <div className="admin-bulk-actions">
                  <span>{checkedHandoverIds.size} selected</span>
                  <button
                    type="button"
                    className="admin-btn-outline"
                    disabled={actionLoading}
                    onClick={handleBatchHandover}
                  >
                    {actionLoading ? 'Processing…' : 'Hand Over'}
                  </button>
                  <button
                    type="button"
                    className="admin-btn-outline"
                    disabled={actionLoading}
                    onClick={() => setCheckedHandoverIds(new Set())}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className={`admin-work-layout ${(selectedItem || returnWorkstationOpen) ? '' : 'admin-work-layout-single'}`}>
            {/* Left: Table */}
            <div className="admin-table-container">
              <AdminTableToolbar
                meta={formatTableCount(filteredItems.length, 'record', 'records')}
                sort={{
                  type: 'toggle',
                  label: `Sort: Deadline (${sortAscending ? 'Asc' : 'Desc'})`,
                  onClick: () => setSortAscending((current) => !current),
                }}
                onRefresh={() => loadData({ showSkeleton: true })}
                refreshDisabled={loading}
              />

              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th style={{ width: '32px' }} aria-label="Select for partial handover" />
                    <th>Student &amp; ID</th>
                    <th>Book &amp; Shelf</th>
                    <th>Barcode / Code</th>
                    <th>Deadline / Due</th>
                    <th>Fee / Fine</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <AdminTableRowSkeleton colSpan={7} rows={5} label="Loading circulation records" />
                  )}
                  {!loading && handoverPageItems.map((item) => {
                    const isSelected = selectedItem?.id === item.id
                    const canBatch = isEligibleForBatchHandover(item)
                    const itemDue = item.due_at || item.due_date
                    return (
                      <tr
                        key={item.id}
                        className={isSelected ? 'selected' : ''}
                        onClick={() => selectLoanItem(item)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td onClick={(e) => e.stopPropagation()}>
                          {item.status === 'ready_for_pickup' && (
                            <input
                              type="checkbox"
                              disabled={!canBatch}
                              checked={checkedHandoverIds.has(item.id)}
                              onChange={() => toggleHandoverCheckbox(item.id)}
                              title={canBatch ? 'Select for partial handover' : 'Blocked by debt, status, or expiry'}
                              aria-label={`Select ${item.books?.title} for handover`}
                            />
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, color: '#241e19' }}>
                            {item.profiles?.full_name || 'Student'}
                          </div>
                          <div style={{ fontSize: '12px', color: '#72685e' }}>
                            {item.profiles?.student_id || 'Not available'}
                          </div>
                        </td>

                        <td>
                          <div className="admin-book-cell">
                            <AdminBookCover book={item.books} size="sm" />
                            <div className="admin-book-cell-text">
                              <div style={{ fontWeight: 600 }}>{item.books?.title}</div>
                              <div style={{ fontSize: '12px', color: '#9d9388', whiteSpace: 'nowrap' }}>
                                {item.copies?.shelf_location || item.books?.shelf_location || 'Main shelf'}
                              </div>
                              {(item.is_premium || item.source === 'reservation') && (
                                <div style={{ marginTop: '4px', display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                  {item.is_premium && (
                                    <span className="admin-badge-premium">Premium</span>
                                  )}
                                  {item.source === 'reservation' && (
                                    <span
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        padding: '1px 6px',
                                        borderRadius: '999px',
                                        fontSize: '10.5px',
                                        fontWeight: 700,
                                        background: '#ede9fe',
                                        color: '#5b21b6',
                                      }}
                                    >
                                      From Queue
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        <td>
                          {item.copies?.barcode ? (
                            <span className="admin-table-barcode">
                              {item.copies.barcode}
                            </span>
                          ) : (
                            <span style={{ fontSize: '12px', color: '#9d9388' }}>N/A</span>
                          )}
                          {item.loan_requests?.pickup_code && (
                            <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.02em', color: '#6e472a', marginTop: '4px', whiteSpace: 'nowrap' }}>
                              {item.loan_requests.pickup_code}
                            </div>
                          )}
                        </td>

                        <td>
                          {['ready_for_pickup', 'awaiting_payment'].includes(item.status) && (
                            <span style={{ color: '#92400e', fontSize: '12px' }}>
                              Pickup: {item.pickup_deadline ? formatDate(item.pickup_deadline) : '48h'}
                            </span>
                          )}
                          {item.status === 'borrowed' && (
                            <span style={{ color: '#166534', fontSize: '12px' }}>
                              Due: {itemDue ? formatDate(itemDue) : '14 days'}
                            </span>
                          )}
                          {item.status === 'overdue' && (
                            <span style={{ color: 'var(--error-red)', fontSize: '12px', fontWeight: 600 }}>
                              Late: {itemDue ? formatDate(itemDue) : 'Overdue'}
                            </span>
                          )}
                          {item.status === 'lost' && (
                            <span style={{ color: 'var(--error-red)', fontSize: '12px', fontWeight: 600 }}>
                              Lost: {item.lost_at ? formatDate(item.lost_at) : 'Declared'}
                            </span>
                          )}
                          {item.status === 'returned' && (
                            <span style={{ color: '#72685e', fontSize: '12px' }}>
                              Returned: {item.returned_at ? formatDate(item.returned_at) : 'Completed'}
                            </span>
                          )}
                          {['cancelled', 'expired', 'payment_failed'].includes(item.status) && (
                            <span style={{ color: '#72685e', fontSize: '12px' }}>
                              {formatDate(item.created_at)}
                            </span>
                          )}
                        </td>

                        <td>
                          <span style={{ color: getItemOutstanding(item) > 0 ? 'var(--error-red)' : '#72685e', fontWeight: 600 }}>
                            {getItemOutstanding(item).toLocaleString('vi-VN')}đ
                          </span>
                        </td>

                        <td>{renderStatusBadge(item.status)}</td>
                      </tr>
                    )
                  })}

                  {!loading && filteredItems.length === 0 && (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '32px', color: '#72685e' }}>
                        {loadError
                          ? 'Unable to load circulation records. Please retry.'
                          : 'No requests match the selected filters.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>
              <AdminTablePagination
                page={activeHandoverPage}
                total={filteredItems.length}
                pageSize={pageSize}
                noun="record"
                pluralNoun="records"
                onPageChange={setHandoverPage}
              />
            </div>

            {/* Right: Inspection Side Drawer */}
            {(selectedItem || returnWorkstationOpen) && (
              <div className="admin-drawer">
                <div className="admin-drawer-topbar">
                  <div className="admin-drawer-tabs has-slider" ref={drawerTabsSlider.containerRef}>
                    <span className="admin-drawer-tab-thumb" ref={drawerTabsSlider.indicatorRef} aria-hidden="true" />
                    <button
                      type="button"
                      className={`admin-drawer-tab-btn ${effectiveDrawerMode === 'handover' ? 'active' : ''}`}
                      disabled={!canUseHandoverTab}
                      title={!canUseHandoverTab ? 'Select a Ready for Pickup or Awaiting Payment request to hand over' : undefined}
                      onClick={() => setDrawerMode('handover')}
                    >
                      <IconCheck size={13} /> Handover
                    </button>
                    <button
                      type="button"
                      className={`admin-drawer-tab-btn ${effectiveDrawerMode === 'return' ? 'active' : ''}`}
                      disabled={!canUseReturnTab}
                      title={!canUseReturnTab ? 'Return applies to borrowed, overdue, lost, or returned loans' : undefined}
                      onClick={() => {
                        setDrawerMode('return')
                        setReturnWorkstationOpen(true)
                        setReturnBarcode(
                          ['borrowed', 'overdue', 'lost'].includes(selectedItem?.status)
                            ? selectedItem.copies?.barcode || ''
                            : returnBarcode
                        )
                      }}
                    >
                      <IconReturn size={13} /> Return
                    </button>
                  </div>
                  <button
                    type="button"
                    className="admin-drawer-close"
                    title="Close panel"
                    aria-label="Close detail panel"
                    onClick={() => {
                      clearHandoverMedia()
                      clearReturnMedia()
                      setSelectedItem(null)
                      setReturnWorkstationOpen(false)
                      setReturnBarcode('')
                      setHandoverScanBarcode('')
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>

                {/* ----------------------------------------------------------- */}
                {/* DRAWER VIEW A: HANDOVER (UC-20)                             */}
                {/* ----------------------------------------------------------- */}
                {effectiveDrawerMode === 'handover' && selectedItem && (
                  <>
                    <div className="admin-patron-heading">
                      <div className="admin-patron-heading-top">
                        <div style={{ fontSize: '18px', fontWeight: 700, color: '#241e19' }}>
                          {selectedItem.profiles?.full_name || 'Student'}
                        </div>
                        {renderStatusBadge(selectedItem.status)}
                      </div>
                      <div style={{ fontSize: '12px', color: '#72685e', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span>{selectedItem.profiles?.student_id || 'No student ID'}</span>
                        <span>·</span>
                        <span style={{ fontWeight: 600, color: selectedItem.profiles?.status === 'active' ? '#166534' : 'var(--error-red)', textTransform: 'capitalize' }}>
                          {selectedItem.profiles?.status || 'Unknown'}
                        </span>
                        {selectedItem.loan_requests?.pickup_code && (
                          <>
                            <span>·</span>
                            <span>Code: <strong>{selectedItem.loan_requests.pickup_code}</strong></span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* UC-20 §2.2.1 & §2.2.2 Blocking Warnings */}
                    {handoverPatronBlockedDebt && (
                      <div style={{ padding: '10px', borderRadius: '6px', background: 'var(--error-red-bg-strong)', color: 'var(--error-red-hover)', fontSize: '12px', fontWeight: 600 }}>
                        <div>
                          Outstanding debt: {Number(selectedItem.profiles.debt_outstanding).toLocaleString('vi-VN')}đ. Settle outstanding charges first.
                        </div>
                        <button
                          type="button"
                          className="admin-btn-outline"
                          style={{ marginTop: '6px', fontSize: '12px', padding: '4px 8px' }}
                          onClick={() => {
                            setMainTab('counter-payments')
                            updateBarcodeSearch(selectedItem.profiles?.student_id || selectedItem.profiles?.full_name || '')
                          }}
                        >
                          Open Counter Payments for Student →
                        </button>
                      </div>
                    )}
                    {handoverPatronInactive && (
                      <div style={{ padding: '10px', borderRadius: '6px', background: 'var(--error-red-bg-strong)', color: 'var(--error-red-hover)', fontSize: '12px', fontWeight: 600 }}>
                        Account status is {selectedItem.profiles.status}. Handover is blocked until account is restored to active.
                      </div>
                    )}
                    {isPickupExpired && (
                      <div style={{ padding: '10px', borderRadius: '6px', background: 'var(--error-red-bg-strong)', color: 'var(--error-red-hover)', fontSize: '12px', fontWeight: 600 }}>
                        Pickup deadline passed ({formatDateTime(selectedItem.pickup_deadline)}). Request has expired.
                      </div>
                    )}

                    {/* Patron Standing */}
                    <div className="admin-drawer-box">
                      <div className="admin-drawer-box-title">Patron Standing</div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '6px' }}>
                        <span style={{ color: '#72685e' }}>Outstanding Debt:</span>
                        <span
                          style={{
                            fontWeight: 700,
                            color: handoverPatronBlockedDebt ? 'var(--error-red)' : '#166534',
                          }}
                        >
                          {handoverPatronBlockedDebt
                            ? `${selectedItem.profiles.debt_outstanding.toLocaleString('vi-VN')}đ (Blocked)`
                            : '0đ (Clean)'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                        <span style={{ color: '#72685e' }}>Active Items on Loan:</span>
                        <span style={{ fontWeight: 600 }}>
                          {selectedItem.profiles?.active_items || 0} book(s)
                        </span>
                      </div>
                      <div className="admin-loan-quota-track">
                        <span style={{ width: `${Math.min(100, ((selectedItem.profiles?.active_items || 0) / 5) * 100)}%` }} />
                      </div>
                    </div>

                    {/* Physical Copy Verification (UC-20 §2.2.3) */}
                    <div className="admin-drawer-box">
                      <div className="admin-drawer-box-title">Physical Copy Verification</div>
                      <div className="admin-copy-summary">
                        <AdminBookCover book={selectedItem.books} className="admin-copy-thumbnail" fallback="icon" iconSize={22} />
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '14px', color: '#241e19' }}>{selectedItem.books?.title}</div>
                          <div style={{ fontSize: '12px', color: '#72685e' }}>
                            {selectedItem.books?.authors?.join(', ') || 'Unknown author'}
                          </div>
                          <div style={{ marginTop: '4px' }}>
                            {selectedItem.copies?.barcode ? (
                              <span className="admin-table-barcode">{selectedItem.copies.barcode}</span>
                            ) : (
                              <span style={{ fontSize: '12px', color: '#9d9388' }}>No copy barcode</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {['ready_for_pickup', 'awaiting_payment'].includes(selectedItem.status) && selectedItem.copies?.barcode && (
                        <div style={{ marginTop: '10px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                            <label className="admin-condition-label" htmlFor="handover-verify-barcode" style={{ margin: 0 }}>
                              Scan or Enter Copy Barcode to Verify
                            </label>
                            <span className="admin-required-mark">Required</span>
                          </div>
                          <div
                            className={`admin-inline-barcode-field ${
                              handoverBarcodeMismatch ? 'is-mismatch' : handoverBarcodeVerified ? 'is-verified' : ''
                            }`}
                          >
                            <button
                              type="button"
                              className="admin-barcode-icon"
                              onClick={() => setDrawerScannerTarget('handover')}
                              title="Scan physical copy barcode"
                              aria-label="Scan physical copy barcode"
                            >
                              <IconBarcode size={15} color="#6e472a" />
                            </button>
                            <input
                              id="handover-verify-barcode"
                              type="text"
                              value={handoverScanBarcode}
                              onChange={(e) => setHandoverScanBarcode(e.target.value)}
                              placeholder={`Scan or type ${selectedItem.copies.barcode}`}
                            />
                          </div>
                          {handoverBarcodeMismatch && (
                            <div style={{ marginTop: '5px', color: 'var(--error-red)', fontSize: '12px', fontWeight: 600 }}>
                              Scanned copy {handoverScanBarcode.trim()} does not match staged copy {selectedItem.copies.barcode} for this title.
                            </div>
                          )}
                          {handoverBarcodeVerified && (
                            <div style={{ marginTop: '5px', color: '#166534', fontSize: '12px', fontWeight: 600 }}>
                              ✓ Physical copy barcode verified.
                            </div>
                          )}
                          {!handoverScanBarcode.trim() && (
                            <div className="admin-inline-hint">
                              Scan the book label (or type it manually) to verify it matches the staged copy before handover.
                            </div>
                          )}
                        </div>
                      )}

                      <div className="admin-loan-period">
                        <span>Loan period ({selectedItem.duration_days || 14} days · due 23:59:59 VN time)</span>
                        <strong>
                          {effectiveDue
                            ? `Return due ${formatDate(effectiveDue)}`
                            : 'Due date set at handover'}
                        </strong>
                      </div>
                    </div>

                    {/* UC-20 §2.2.4 Counter Fee Settlement for awaiting_payment */}
                    {isAwaitingCounterFee && (
                      <div className="admin-drawer-box" style={{ borderColor: '#f59e0b', background: '#fffbeb' }}>
                        <div className="admin-drawer-box-title" style={{ color: '#92400e' }}>
                          Counter Fee Settlement Required
                        </div>
                        <div style={{ fontSize: '12px', color: '#78350f', marginBottom: '6px' }}>
                          Required Premium checkout fee: <strong>{handoverFeeRequired.toLocaleString('vi-VN')}đ</strong>
                        </div>
                        <label className="admin-condition-label" htmlFor="handover-fee-collected">
                          Amount Collected (VND)
                        </label>
                        <input
                          id="handover-fee-collected"
                          type="text"
                          inputMode="numeric"
                          placeholder="e.g. 15.000"
                          value={formatVndInput(handoverFeeCollected)}
                          onChange={(e) => handleVndInputChange(e, setHandoverFeeCollected)}
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            border: '1px solid #dcd3c5',
                            fontWeight: 600,
                            boxSizing: 'border-box',
                          }}
                        />
                        {Number(handoverFeeCollected || 0) >= handoverFeeRequired ? (
                          <div style={{ marginTop: '4px', fontSize: '12px', color: '#166534', fontWeight: 600 }}>
                            Change: {(Number(handoverFeeCollected || 0) - handoverFeeRequired).toLocaleString('vi-VN')}đ
                          </div>
                        ) : (
                          <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--error-red)', fontWeight: 600 }}>
                            Collected amount must be at least {handoverFeeRequired.toLocaleString('vi-VN')}đ.
                          </div>
                        )}
                      </div>
                    )}

                    {/* Condition Assessment (Out) */}
                    <div className="admin-drawer-box">
                      <div className="admin-condition-heading">
                        <div className="admin-drawer-box-title">Condition Assessment (Out)</div>
                        <span className="admin-inspector-chip">Inspector: {profile?.full_name || 'Staff'}</span>
                      </div>
                      <div className="admin-condition-label">Select verified out-condition</div>
                      <div className="admin-return-condition-grid">
                        {CONDITION_OPTIONS.map(([cond, description]) => (
                          <button
                            key={cond}
                            type="button"
                            className={`admin-return-condition-option ${cond === 'damaged' ? 'danger' : ''} ${handoverCondition === cond ? 'active' : ''}`}
                            onClick={() => setHandoverCondition(cond)}
                          >
                            <strong>{cond[0].toUpperCase() + cond.slice(1)}</strong>
                            <span>{description}</span>
                          </button>
                        ))}
                      </div>
                      <label className="admin-condition-label" htmlFor="handover-condition-notes" style={{ marginTop: '8px', display: 'block' }}>
                        Condition Annotation
                      </label>
                      <textarea
                        id="handover-condition-notes"
                        rows="2"
                        className="admin-return-condition-notes"
                        placeholder="Optional notes about the book's outgoing condition..."
                        value={handoverNotes}
                        onChange={(e) => setHandoverNotes(e.target.value)}
                      />
                      {['ready_for_pickup', 'awaiting_payment'].includes(selectedItem.status) && (
                        <div className="admin-condition-media">
                          <div className="admin-condition-media-heading">
                            <span>Handover Condition Media</span>
                            <span>({handoverMedia.length} of 3 uploaded)</span>
                          </div>
                          <div className="admin-condition-media-slots">
                            {[0, 1, 2].map((slot) => {
                              const media = handoverMedia[slot]
                              return media ? (
                                <div className="admin-condition-media-preview" key={media.id}>
                                  <img src={media.preview} alt={`Handover evidence ${slot + 1}`} />
                                  <button
                                    type="button"
                                    aria-label={`Remove image ${slot + 1}`}
                                    onClick={() => removeHandoverMedia(media.id)}
                                  >
                                    ×
                                  </button>
                                </div>
                              ) : (
                                <label
                                  className="admin-condition-media-upload"
                                  key={`empty-${slot}`}
                                  aria-label={`Upload handover image ${slot + 1}`}
                                >
                                  <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M4 7h3l1.5-2h7L17 7h3v12H4z" />
                                    <circle cx="12" cy="13" r="3.5" />
                                    <path d="M12 11.5v3M10.5 13h3" />
                                  </svg>
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    multiple
                                    onChange={addHandoverMedia}
                                  />
                                </label>
                              )
                            })}
                          </div>
                          {handoverMediaError && (
                            <div className="admin-condition-media-error">{handoverMediaError}</div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Submit Handover */}
                    <div className="admin-drawer-submit">
                      <div className="admin-collection-fee">
                        <span>Collection Fee</span>
                        <strong>{(Number(selectedItem.fee) || 0).toLocaleString('vi-VN')}đ</strong>
                      </div>
                      {!['ready_for_pickup', 'awaiting_payment'].includes(selectedItem.status) && (
                        <div style={{ fontSize: '12px', color: '#92400e', marginBottom: '8px', fontWeight: 600 }}>
                          Status mismatch: {selectedItem.status}. Handover requires Ready for Pickup (or Awaiting Payment).
                        </div>
                      )}
                      <button
                        type="button"
                        className="admin-btn-primary"
                        style={{ width: '100%', justifyContent: 'center', height: '40px' }}
                        disabled={actionLoading || !handoverCanSubmit}
                        onClick={handleConfirmHandover}
                      >
                        <IconCheck size={16} />
                        {actionLoading
                          ? 'Processing...'
                          : isAwaitingCounterFee
                            ? 'Record Counter Payment & Handover'
                            : 'Confirm Handover & Issue Loan'}
                      </button>
                    </div>
                  </>
                )}

                {/* ----------------------------------------------------------- */}
                {/* DRAWER VIEW B: RETURN & LOST FLOW (UC-21 / FR-CIRC-05)      */}
                {/* ----------------------------------------------------------- */}
                {effectiveDrawerMode === 'return' && isCompletedReturnItem && (
                  <>
                    <div className="admin-patron-heading">
                      <div className="admin-patron-heading-top">
                        <div style={{ fontSize: '18px', fontWeight: 700, color: '#241e19' }}>
                          {selectedItem.profiles?.full_name || 'Student'}
                        </div>
                        <span className="admin-badge admin-badge-gray">Returned</span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#72685e' }}>
                        {selectedItem.profiles?.student_id || 'No student ID'} · Returned {formatDateTime(selectedItem.returned_at)}
                      </div>
                    </div>

                    <div className="admin-drawer-box">
                      <div className="admin-drawer-box-title">Returned Copy Summary</div>
                      <div className="admin-copy-summary">
                        <AdminBookCover book={selectedItem.books} className="admin-copy-thumbnail" fallback="icon" iconSize={22} />
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '14px', color: '#241e19' }}>{selectedItem.books?.title || 'Book title'}</div>
                          <div style={{ fontSize: '12px', color: '#72685e' }}>
                            {selectedItem.books?.authors?.join(', ') || 'Unknown author'}
                          </div>
                          <div style={{ marginTop: '4px' }}>
                            {selectedItem.copies?.barcode ? (
                              <span className="admin-table-barcode">{selectedItem.copies.barcode}</span>
                            ) : (
                              <span style={{ fontSize: '12px', color: '#9d9388' }}>No copy barcode</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="admin-context-dates" style={{ marginTop: '8px' }}>
                        <span>Copy Status Now: <strong style={{ textTransform: 'capitalize' }}>{selectedItem.copies?.status || '—'}</strong></span>
                        <span>Value: <strong>{replacementPrice.toLocaleString('vi-VN')}đ</strong></span>
                      </div>
                    </div>

                    <div className="admin-drawer-box">
                      <div className="admin-drawer-box-title">Recorded Condition &amp; Evidence</div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '6px' }}>
                        <span style={{ color: '#72685e' }}>Condition Out → In:</span>
                        <strong>
                          {(selectedItem.condition_out || 'good').toUpperCase()} → {(selectedItem.condition_in || 'good').toUpperCase()}
                        </strong>
                      </div>
                      <div style={{ fontSize: '12px', color: '#52473f', marginBottom: '8px', whiteSpace: 'pre-line' }}>
                        <span style={{ color: '#72685e' }}>Condition In Notes: </span>
                        <strong>{selectedItem.condition_in_notes || 'No notes recorded'}</strong>
                      </div>
                      {Array.isArray(selectedItem.condition_in_media) && selectedItem.condition_in_media.length > 0 ? (
                        <div>
                          <div style={{ fontSize: '12px', color: '#72685e', marginBottom: '4px' }}>
                            Return Evidence Photos ({selectedItem.condition_in_media.length})
                          </div>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            {selectedItem.condition_in_media.map((path) => (
                              <EvidenceThumb key={path} path={path} size={56} alt="Recorded return condition evidence" />
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div style={{ fontSize: '12px', color: '#9d9388' }}>No return evidence photos attached.</div>
                      )}
                    </div>

                    <div className="admin-drawer-box">
                      <div className="admin-drawer-box-title">Associated Charges ({selectedItemCharges.length})</div>
                      {selectedItemCharges.length === 0 ? (
                        <div style={{ fontSize: '12px', color: '#166534', fontWeight: 600 }}>
                          0đ — Returned cleanly with no charges.
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {selectedItemCharges.map((chg) => (
                            <div key={chg.id} className="admin-fee-summary-row">
                              <span style={{ textTransform: 'capitalize' }}>
                                {chg.type.replaceAll('_', ' ')} ({chg.status})
                              </span>
                              <strong>{Number(chg.amount).toLocaleString('vi-VN')}đ</strong>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      className="admin-btn-outline"
                      style={{ width: '100%', justifyContent: 'center' }}
                      onClick={openQuickReturnWorkstation}
                    >
                      <IconReturn size={14} /> Process Another Return
                    </button>

                    {/* UC-21 §3.1 / FR-COND-01 Secondary Clerical Audit Correction Trigger */}
                    <div className="admin-audit-footer-link-wrap">
                      <button
                        type="button"
                        className="admin-audit-footer-link"
                        onClick={() => {
                          setCorrectConditionValue(selectedItem.condition_in || 'good')
                          setCorrectConditionReason('')
                          setCorrectConditionAttested(false)
                          setCorrectConditionError('')
                          setShowCorrectCondition(true)
                        }}
                      >
                        Record clerical condition correction…
                      </button>
                    </div>
                  </>
                )}

                {effectiveDrawerMode === 'return' && !isCompletedReturnItem && (
                  <>
                    <div className="admin-patron-heading">
                      <div className="admin-patron-heading-top">
                        <div style={{ fontSize: '18px', fontWeight: 700, color: '#241e19' }}>
                          {selectedItem?.profiles?.full_name || 'Walk-up Book Return'}
                        </div>
                        {selectedItem?.status === 'overdue' && (
                          <span className="admin-badge admin-badge-danger">Overdue · {returnOverdueDays}d</span>
                        )}
                        {isLostRecoveryItem && (
                          <span className="admin-badge admin-badge-danger">Lost Recovery</span>
                        )}
                        {selectedItem?.status === 'borrowed' && (
                          <span className="admin-badge admin-badge-borrowed">On Loan</span>
                        )}
                      </div>
                      <div style={{ fontSize: '12px', color: '#72685e' }}>
                        {selectedItem ? (
                          <>
                            {selectedItem.profiles?.student_id || 'No student ID'} · Borrowed {formatDate(selectedItem.handover_at)} · Due {formatDate(effectiveDue)}
                          </>
                        ) : (
                          'Scan or enter a copy barcode below to locate the active loan'
                        )}
                      </div>
                    </div>

                    {isLostRecoveryItem && (
                      <div style={{ padding: '9px 10px', borderRadius: '6px', background: '#fef3c7', color: '#92400e', fontSize: '12px' }}>
                        <strong>Lost Book Recovery:</strong> Returning this lost copy automatically waives any unpaid replacement charge
                        {existingUnpaidLossFee > 0 ? ` (${existingUnpaidLossFee.toLocaleString('vi-VN')}đ)` : ''} or issues a reversal receipt if paid within 90 days.
                      </div>
                    )}

                    <div className="admin-drawer-box">
                      <div className="admin-drawer-box-title">Physical Copy Verification</div>
                      {selectedItem && (
                        <>
                          <div className="admin-copy-summary">
                            <AdminBookCover book={selectedItem.books} className="admin-copy-thumbnail" fallback="icon" iconSize={22} />
                            <div>
                              <div style={{ fontWeight: 700, fontSize: '14px', color: '#241e19' }}>{selectedItem.books?.title || 'Book title'}</div>
                              <div style={{ fontSize: '12px', color: '#72685e' }}>
                                {selectedItem.books?.authors?.join(', ') || 'Unknown author'}
                              </div>
                              <div style={{ marginTop: '4px' }}>
                                {selectedItem.copies?.barcode ? (
                                  <span className="admin-table-barcode">{selectedItem.copies.barcode}</span>
                                ) : (
                                  <span style={{ fontSize: '12px', color: '#9d9388' }}>No copy barcode</span>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="admin-context-dates" style={{ marginTop: '8px' }}>
                            <span>Replacement Value: <strong>{replacementPrice.toLocaleString('vi-VN')}đ</strong></span>
                            <span style={{ color: returnOverdueDays > 0 ? 'var(--error-red)' : '#166534', fontWeight: 600 }}>
                              {returnOverdueDays > 0 ? `${returnOverdueDays} ${returnOverdueDays === 1 ? 'day' : 'days'} overdue` : '0 days — On time'}
                            </span>
                          </div>
                        </>
                      )}

                      <div style={{ marginTop: selectedItem ? '10px' : 0 }}>
                        <label className="admin-condition-label" htmlFor="return-copy-barcode">
                          Scan or Enter Copy Barcode
                        </label>
                        <div className="admin-inline-barcode-field">
                          <button
                            type="button"
                            className="admin-barcode-icon"
                            onClick={() => setDrawerScannerTarget('return')}
                            title="Scan returned copy barcode"
                            aria-label="Scan returned copy barcode"
                          >
                            <IconBarcode size={15} color="#6e472a" />
                          </button>
                          <input
                            id="return-copy-barcode"
                            type="text"
                            placeholder="Scan or type barcode (e.g. 9786040000002-01)"
                            value={returnBarcode}
                            onChange={(e) => handleReturnBarcodeInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !returnSubmitDisabled) {
                                e.preventDefault()
                                handleConfirmReturn()
                              }
                            }}
                          />
                        </div>
                        {!selectedItem && returnBarcode.trim() && (
                          <div className="admin-inline-hint">
                            No active loan matched locally for <code>{returnBarcode.trim()}</code>. Click Confirm to verify against the server.
                          </div>
                        )}
                        {!selectedItem && !returnBarcode.trim() && (
                          <div className="admin-inline-hint">
                            Select an on-loan, overdue, or lost record, or scan/type a copy barcode.
                          </div>
                        )}
                      </div>
                    </div>

                    {returnOverdueDays > 0 && (
                      <div className="admin-drawer-box">
                        <div className="admin-drawer-box-title">Overdue Fine Computation</div>
                        <div className="admin-overdue-computation">
                          <div>
                            <strong>{returnOverdueDays} {returnOverdueDays === 1 ? 'Day' : 'Days'} Past Due</strong>
                            <span>
                              {DAILY_FINE_RATE.toLocaleString('vi-VN')}đ/day
                              {replacementPrice > 0 ? ` · Cap ${replacementPrice.toLocaleString('vi-VN')}đ` : ''}
                              {existingPaidFine > 0 ? ` · Already paid ${existingPaidFine.toLocaleString('vi-VN')}đ` : ''}
                            </span>
                            {fineCapped && (
                              <span style={{ display: 'block', color: '#92400e', fontWeight: 600, marginTop: '2px' }}>
                                Fine capped at replacement price: {rawFine.toLocaleString('vi-VN')}đ → {cappedFine.toLocaleString('vi-VN')}đ
                              </span>
                            )}
                          </div>
                          <strong>{returnFineSubtotal.toLocaleString('vi-VN')}đ</strong>
                        </div>
                      </div>
                    )}

                    {/* Condition Verification (In) */}
                    <div className="admin-drawer-box">
                      <div className="admin-condition-heading">
                        <div className="admin-drawer-box-title">Condition Assessment (In)</div>
                        <span className="admin-inspector-chip">Inspector: {profile?.full_name || 'Staff'}</span>
                      </div>
                      <div className="admin-return-condition-out">
                        <span>Condition Out (Baseline)</span>
                        <strong>{selectedItem?.condition_out?.replace(/^\w/, (letter) => letter.toUpperCase()) || 'Not recorded'}</strong>
                        <small>
                          {selectedItem?.handover_at
                            ? `Checked out ${formatDate(selectedItem.handover_at)}`
                            : 'Checkout date unavailable'}
                          {selectedItem?.notes ? ` · ${selectedItem.notes}` : ''}
                        </small>
                        {Array.isArray(selectedItem?.condition_out_media) && selectedItem.condition_out_media.length > 0 && (
                          <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                            {selectedItem.condition_out_media.map((path) => (
                              <EvidenceThumb key={path} path={path} size={40} alt="Handover condition baseline" />
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="admin-condition-label">Select verified in-condition</div>
                      <div className="admin-return-condition-grid">
                        {CONDITION_OPTIONS.map(([cond, description]) => (
                          <button
                            key={cond}
                            type="button"
                            className={`admin-return-condition-option ${cond === 'damaged' ? 'danger' : ''} ${returnCondition === cond ? 'active' : ''}`}
                            onClick={() => {
                              setReturnCondition(cond)
                              const worsened = selectedItem?.condition_out
                                ? getConditionRank(cond) > getConditionRank(selectedItem.condition_out)
                                : false
                              const needsDecision = worsened || ['poor', 'damaged'].includes(cond)
                              setReturnDamageTier(needsDecision ? null : 0)
                              if (cond === 'damaged') setReturnNextStatus('damaged')
                              else if (returnNextStatus === 'damaged') setReturnNextStatus('available')
                            }}
                          >
                            <strong>{cond[0].toUpperCase() + cond.slice(1)}</strong>
                            <span>{description}</span>
                          </button>
                        ))}
                      </div>

                      {requiresDamageDecision && (
                        <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <div className="admin-drawer-toggle-row">
                            <button
                              type="button"
                              className={`admin-pill-btn ${returnDamageMode === 'tier' ? 'active' : ''}`}
                              onClick={() => setReturnDamageMode('tier')}
                            >
                              Standard Tier
                            </button>
                            <button
                              type="button"
                              className={`admin-pill-btn ${returnDamageMode === 'custom' ? 'active' : ''}`}
                              onClick={() => setReturnDamageMode('custom')}
                            >
                              Custom Amount
                            </button>
                          </div>

                          {returnDamageMode === 'tier' ? (
                            <label className="admin-damage-tier-control">
                              <span>Damage fee tier (required)</span>
                              <select
                                value={returnDamageTier ?? ''}
                                onChange={(e) => {
                                  const nextTier = e.target.value === '' ? null : Number(e.target.value)
                                  setReturnDamageTier(nextTier)
                                  if (nextTier !== null && nextTier >= 30 && returnNextStatus === 'available') {
                                    setReturnNextStatus('damaged')
                                  }
                                }}
                              >
                                <option value="">Select damage tier</option>
                                {!['damaged'].includes(returnCondition) && <option value="0">No fee (0%)</option>}
                                <option value="10">Minor (10% · {Math.round(replacementPrice * 0.1).toLocaleString('vi-VN')}đ)</option>
                                <option value="30">Major (30% · {Math.round(replacementPrice * 0.3).toLocaleString('vi-VN')}đ)</option>
                                <option value="100">Unusable (100% · {replacementPrice.toLocaleString('vi-VN')}đ)</option>
                              </select>
                            </label>
                          ) : (
                            <label className="admin-damage-tier-control">
                              <span>Custom damage fee (VND{replacementPrice > 0 ? `, max ${replacementPrice.toLocaleString('vi-VN')}đ` : ''})</span>
                              <input
                                type="text"
                                inputMode="numeric"
                                placeholder="e.g. 30.000"
                                value={formatVndInput(returnCustomDamage)}
                                onChange={(e) => handleVndInputChange(e, setReturnCustomDamage)}
                                style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #dcd3c5' }}
                              />
                              {replacementPrice > 0 && Number(returnCustomDamage || 0) > replacementPrice && (
                                <span style={{ fontSize: '12px', color: '#92400e', fontWeight: 600 }}>
                                  Will be capped at replacement price ({replacementPrice.toLocaleString('vi-VN')}đ).
                                </span>
                              )}
                            </label>
                          )}
                        </div>
                      )}

                      {/* Destination Copy Status (UC-21 §2.1 & §2.2.2) */}
                      <label className="admin-damage-tier-control" style={{ marginTop: '8px' }}>
                        <span>Post-return copy routing</span>
                        <select
                          value={returnNextStatus}
                          onChange={(e) => setReturnNextStatus(e.target.value)}
                        >
                          <option value="available" disabled={returnCondition === 'damaged'}>
                            Available (return to shelf / promote waitlist)
                          </option>
                          <option value="damaged">Damaged (quarantine for archival review)</option>
                          <option value="under_repair">Under Repair (send to bindery)</option>
                        </select>
                      </label>

                      <label className="admin-condition-label" htmlFor="return-condition-notes">
                        Condition In Notes {returnDamageMode === 'custom' && requiresDamageDecision ? '(Required for custom fee)' : ''}
                      </label>
                      <textarea
                        id="return-condition-notes"
                        rows="2"
                        className="admin-return-condition-notes"
                        placeholder="Describe the book's condition at return..."
                        value={returnConditionNotes}
                        onChange={(e) => setReturnConditionNotes(e.target.value)}
                      />

                      <div className="admin-return-evidence">
                        <div className="admin-return-evidence-heading">
                          <span>Upload photo evidence</span>
                          <span>
                            {returnCondition === 'damaged' ? 'Required for Damaged' : 'Optional (up to 3)'}
                          </span>
                        </div>
                        <div className="admin-condition-media-slots">
                          {[0, 1, 2].map((slot) => {
                            const media = returnMedia[slot]
                            return media ? (
                              <div className="admin-condition-media-preview" key={media.id}>
                                <img src={media.preview} alt={`Return evidence ${slot + 1}`} />
                                <button
                                  type="button"
                                  aria-label={`Remove return image ${slot + 1}`}
                                  onClick={() => removeReturnMedia(media.id)}
                                >
                                  ×
                                </button>
                              </div>
                            ) : (
                              <label
                                className="admin-condition-media-upload"
                                key={`return-empty-${slot}`}
                                aria-label={`Upload return image ${slot + 1}`}
                              >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                  <path d="M4 7h3l1.5-2h7L17 7h3v12H4z" />
                                  <circle cx="12" cy="13" r="3.5" />
                                  <path d="M12 11.5v3M10.5 13h3" />
                                </svg>
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  multiple
                                  onChange={addReturnMedia}
                                />
                              </label>
                            )
                          })}
                        </div>
                        {returnCondition === 'damaged' && returnMedia.length === 0 && (
                          <div className="admin-return-evidence-hint">At least one photo is required for damaged items.</div>
                        )}
                        {returnMediaError && <div className="admin-condition-media-error">{returnMediaError}</div>}
                      </div>
                    </div>

                    {/* Settlement Option (UC-21 §2.2.5) */}
                    <div className="admin-drawer-box">
                      <div className="admin-drawer-box-title">Charges &amp; Settlement Decision</div>
                      <div className="admin-fee-summary-row">
                        <span>Overdue Fine Balance{returnOverdueDays ? ` (${returnOverdueDays}d)` : ''}</span>
                        <strong>{returnFineSubtotal.toLocaleString('vi-VN')}đ</strong>
                      </div>
                      <div className="admin-fee-summary-row">
                        <span>Damage Fee ({returnCondition[0].toUpperCase() + returnCondition.slice(1)})</span>
                        <strong>{projectedDamageAmount.toLocaleString('vi-VN')}đ</strong>
                      </div>
                      <div className="admin-fee-summary-row admin-fee-total">
                        <span>Total Due Now</span>
                        <strong>{totalReturnDueNow.toLocaleString('vi-VN')}đ</strong>
                      </div>

                      {totalReturnDueNow > 0 && (
                        <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #ede6db', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <div className="admin-drawer-toggle-row">
                            <button
                              type="button"
                              className={`admin-pill-btn ${returnSettleNow ? 'active' : ''}`}
                              onClick={() => {
                                setReturnSettleNow(true)
                                if (Number(returnAmountCollected || 0) < totalReturnDueNow) {
                                  setReturnAmountCollected(String(totalReturnDueNow))
                                }
                              }}
                            >
                              Pay Now at Counter
                            </button>
                            <button
                              type="button"
                              className={`admin-pill-btn ${!returnSettleNow ? 'active' : ''}`}
                              onClick={() => setReturnSettleNow(false)}
                            >
                              Defer Payment (Debt Hold)
                            </button>
                          </div>

                          {!returnSettleNow ? (
                            <div style={{ padding: '7px 9px', borderRadius: '6px', background: '#fff7ed', color: '#9a3412', fontSize: '12px' }}>
                              Deferring closes the loan as <strong>Returned</strong> and applies a <strong>Debt Hold</strong> until the student settles {totalReturnDueNow.toLocaleString('vi-VN')}đ.
                            </div>
                          ) : (
                            <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              <div>
                                <div className="admin-condition-label" style={{ marginBottom: '4px' }}>
                                  Counter Payment Method
                                </div>
                                <div className="admin-drawer-toggle-row">
                                  <button
                                    type="button"
                                    className={`admin-pill-btn ${returnPaymentMethod === 'cash' ? 'active' : ''}`}
                                    onClick={() => setReturnPaymentMethod('cash')}
                                  >
                                    Cash
                                  </button>
                                  <button
                                    type="button"
                                    className={`admin-pill-btn ${returnPaymentMethod === 'transfer' ? 'active' : ''}`}
                                    onClick={() => {
                                      setReturnPaymentMethod('transfer')
                                      setReturnAmountCollected(String(totalReturnDueNow))
                                    }}
                                  >
                                    QR / Bank Transfer
                                  </button>
                                </div>
                              </div>

                              {returnPaymentMethod === 'transfer' ? (
                                <div style={{ padding: '7px 9px', borderRadius: '6px', background: '#ecfdf5', color: '#166534', fontSize: '12px', fontWeight: 600 }}>
                                  QR / Bank Transfer exact settlement: {totalReturnDueNow.toLocaleString('vi-VN')}đ (confirm after verifying student transfer).
                                </div>
                              ) : (
                                <>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <label className="admin-condition-label" htmlFor="return-amount-collected">
                                      Cash Tendered at Counter (VND)
                                    </label>
                                    <button
                                      type="button"
                                      style={{ border: 'none', background: 'transparent', color: '#6e472a', fontSize: '12px', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                                      onClick={() => setReturnAmountCollected(String(totalReturnDueNow))}
                                    >
                                      Use exact ({totalReturnDueNow.toLocaleString('vi-VN')}đ)
                                    </button>
                                  </div>
                                  <input
                                    id="return-amount-collected"
                                    type="text"
                                    inputMode="numeric"
                                    value={formatVndInput(returnAmountCollected)}
                                    onChange={(e) => handleVndInputChange(e, setReturnAmountCollected)}
                                    placeholder={totalReturnDueNow.toLocaleString('vi-VN')}
                                    style={{
                                      width: '100%',
                                      padding: '6px 8px',
                                      borderRadius: '6px',
                                      border: '1px solid #dcd3c5',
                                      fontWeight: 600,
                                      boxSizing: 'border-box',
                                    }}
                                  />
                                  {Number(returnAmountCollected || 0) >= totalReturnDueNow ? (
                                    <div style={{ fontSize: '12px', color: '#166534', fontWeight: 600 }}>
                                      Change: {(Number(returnAmountCollected || 0) - totalReturnDueNow).toLocaleString('vi-VN')}đ
                                    </div>
                                  ) : (
                                    <div style={{ fontSize: '12px', color: 'var(--error-red)', fontWeight: 600 }}>
                                      Enter at least {totalReturnDueNow.toLocaleString('vi-VN')}đ to settle now.
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Submit Return & Mark as Lost (FR-CIRC-05) */}
                    <div style={{ borderTop: '1px solid #ede6db', paddingTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <button
                        type="button"
                        className="admin-btn-primary"
                        style={{ width: '100%', justifyContent: 'center', height: '40px' }}
                        disabled={returnSubmitDisabled}
                        onClick={handleConfirmReturn}
                      >
                        <IconCheck size={16} />
                        {actionLoading
                          ? 'Processing...'
                          : isLostRecoveryItem
                            ? 'Confirm Lost Book Recovery'
                            : returnSettleNow && totalReturnDueNow > 0
                              ? 'Confirm Settlement & Return'
                              : 'Confirm Return & Check-In'}
                      </button>

                      {['borrowed', 'overdue'].includes(selectedItem?.status) && (
                        <button
                          type="button"
                          className="admin-btn-outline"
                          disabled={actionLoading}
                          style={{
                            width: '100%',
                            justifyContent: 'center',
                            borderColor: 'var(--error-red-soft-border)',
                            color: 'var(--error-red)',
                            background: 'var(--error-red-bg)',
                          }}
                          onClick={() => {
                            setLostReason('')
                            setLostError(null)
                            setShowLostModal(true)
                          }}
                        >
                          <IconAlertTriangle size={14} /> Mark Loan as Lost
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* VIEW 2: COUNTER PAYMENTS (FR-CIRC-07)                                 */}
      {/* ===================================================================== */}
      {mainTab === 'counter-payments' && (
        <>
          <div className="admin-filter-tabs admin-payment-filters">
            {[
              ['all', 'All', unpaidChargesCount],
              ['overdue', 'Overdue Fines', charges.filter((c) => c.status === 'unpaid' && c.type === 'overdue_fine').length],
              ['damage', 'Damage & Loss Fees', charges.filter((c) => c.status === 'unpaid' && ['damage_fee', 'loss_fee'].includes(c.type)).length],
              ['checkout', 'Loan Checkout', charges.filter((c) => c.status === 'unpaid' && c.type === 'borrow_fee').length],
              ['others', 'Others', charges.filter((c) => c.status === 'unpaid' && !['overdue_fine', 'damage_fee', 'loss_fee', 'borrow_fee'].includes(c.type)).length],
            ].map(([filter, label, count]) => (
              <button
                key={filter}
                type="button"
                className={`admin-pill-btn ${paymentFilter === filter ? 'active' : ''}`}
                onClick={() => { setPaymentFilter(filter); setPaymentPage(1) }}
              >
                {label}<span className="admin-pill-count">{count}</span>
              </button>
            ))}
          </div>

          <div className={`admin-work-layout ${selectedCharge ? '' : 'admin-work-layout-single'}`}>
            <div className="admin-table-container">
              <AdminTableToolbar
                meta={formatTableCount(visibleCharges.length, 'outstanding charge', 'outstanding charges')}
                sort={{
                  type: 'toggle',
                  label: `Sort: Created (${paymentSortDesc ? 'Newest' : 'Oldest'})`,
                  onClick: () => setPaymentSortDesc((current) => !current),
                }}
                onRefresh={() => loadData({ showSkeleton: true })}
                refreshDisabled={loading}
              />

              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Student &amp; ID</th>
                      <th>Charge &amp; Reason</th>
                    <th>Book &amp; Reference</th>
                    <th>Amount</th>
                    <th>Created &amp; Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <AdminTableRowSkeleton colSpan={5} rows={5} label="Loading outstanding charges" />
                  )}
                  {!loading && paymentPageItems.map((chg) => {
                    const isSelected = selectedCharge?.id === chg.id
                    return (
                      <tr
                        key={chg.id}
                        className={isSelected ? 'selected' : ''}
                        onClick={() => {
                          if (selectedCharge?.id !== chg.id) {
                            setPaymentAmountCollected('')
                            setPaymentNotes('')
                          }
                          setSelectedCharge(chg)
                        }}
                        style={{ cursor: 'pointer' }}
                      >
                        <td>
                          <div style={{ fontWeight: 600, color: '#241e19' }}>{chg.profiles?.full_name || 'Student'}</div>
                          <div style={{ fontSize: '12px', color: '#72685e' }}>
                            {chg.profiles?.student_id || 'Not available'}
                          </div>
                        </td>

                        <td>
                          <div style={{ fontWeight: 600, color: chg.type === 'overdue_fine' ? 'var(--error-red)' : '#241e19', textTransform: 'capitalize' }}>
                            {chg.type.replaceAll('_', ' ')}
                          </div>
                          <div style={{ fontSize: '12px', color: '#72685e' }}>{chg.notes || 'Counter charge'}</div>
                        </td>

                        <td>
                          {chg.loan_items?.books ? (
                            <div className="admin-book-cell">
                              <AdminBookCover book={chg.loan_items.books} size="sm" />
                              <div className="admin-book-cell-text">
                                <div style={{ fontWeight: 600 }}>{chg.loan_items.books.title}</div>
                                <div style={{ fontSize: '12px', color: '#72685e', fontFamily: 'monospace' }}>{chg.loan_items?.id?.slice(0, 8) || 'Counter charge'}</div>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div style={{ fontWeight: 600 }}>—</div>
                              <div style={{ fontSize: '12px', color: '#72685e', fontFamily: 'monospace' }}>{chg.loan_items?.id?.slice(0, 8) || 'Counter charge'}</div>
                            </>
                          )}
                        </td>

                        <td>
                          <span style={{ fontWeight: 700, color: chg.type === 'overdue_fine' ? 'var(--error-red)' : '#241e19' }}>
                            {Number(chg.amount).toLocaleString('vi-VN')}đ
                          </span>
                        </td>

                        <td>
                          <div>{formatDate(chg.created_at)}</div>
                          <div style={{ marginTop: '4px' }}>
                            <span className={`admin-badge ${chg.status === 'unpaid' ? 'admin-badge-danger' : 'admin-badge-success'}`}>
                              {chg.status === 'unpaid' ? 'Outstanding' : 'Paid'}
                            </span>
                          </div>
                        </td>
                      </tr>
                    )
                  })}

                  {!loading && visibleCharges.length === 0 && (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', padding: '32px', color: '#72685e' }}>
                        {loadError
                          ? 'Unable to load unpaid charges. Please retry.'
                          : 'No unpaid charges match these filters.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>
              <AdminTablePagination
                page={activePaymentPage}
                total={visibleCharges.length}
                pageSize={pageSize}
                noun="outstanding charge"
                pluralNoun="outstanding charges"
                onPageChange={setPaymentPage}
              />
            </div>

            {selectedCharge && (
              <div className="admin-drawer admin-counter-inspector">
                <div className="admin-counter-inspector-title">
                  <span>Desk Settlement Inspector</span>
                  <button
                    type="button"
                    className="admin-drawer-close"
                    title="Close panel"
                    aria-label="Close settlement panel"
                    onClick={() => setSelectedCharge(null)}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>

                <div className="admin-payment-patron">
                  <div className="admin-payment-avatar">
                    {selectedCharge.profiles?.full_name?.slice(0, 2).toUpperCase() || 'ST'}
                  </div>
                  <div>
                    <strong>{selectedCharge.profiles?.full_name || 'Student'}</strong>
                    <span>ID: {selectedCharge.profiles?.student_id || 'N/A'}</span>
                  </div>
                </div>

                <div className="admin-drawer-box admin-counter-section">
                  <div className="admin-counter-section-title">Transaction Summary</div>
                  <div className="admin-transaction-summary admin-counter-transaction">
                    <div>
                      <strong style={{ textTransform: 'capitalize' }}>
                        {selectedCharge.type.replaceAll('_', ' ')}
                      </strong>
                      <span>{selectedCharge.notes || selectedCharge.loan_items?.books?.title || 'Counter charge'}</span>
                    </div>
                    <strong>{Number(selectedCharge.amount).toLocaleString('vi-VN')}đ</strong>
                  </div>
                </div>

                {selectedCharge.status === 'paid' ? (
                  <div
                    style={{
                      padding: '16px',
                      background: '#dcfce7',
                      color: '#166534',
                      borderRadius: '8px',
                      fontWeight: 600,
                      textAlign: 'center',
                    }}
                  >
                    ✓ This charge has been paid in full.
                  </div>
                ) : (
                  <>
                    <div className="admin-drawer-box admin-counter-section">
                      <div className="admin-counter-section-title">Payment Amount</div>
                      <label className="admin-counter-label" htmlFor="counter-payment-amount">Amount Collected (VND)</label>
                      <div className="admin-counter-amount-field">
                        <input
                          id="counter-payment-amount"
                          type="text"
                          inputMode="numeric"
                          placeholder="Enter amount collected"
                          value={formatVndInput(paymentAmountCollected)}
                          onChange={(e) => handleVndInputChange(e, setPaymentAmountCollected)}
                        />
                        <span>đ</span>
                      </div>
                    </div>

                    {Number(paymentAmountCollected) >= selectedCharge.amount && (
                      <div className="admin-change-box admin-counter-change">
                        <div className="admin-counter-label">Change (VND)</div>
                        <div className="admin-counter-change-value">
                          <span>{(Number(paymentAmountCollected) - selectedCharge.amount).toLocaleString('vi-VN')}</span>
                          <span>đ</span>
                        </div>
                      </div>
                    )}

                    <div className="admin-counter-note">
                      <label className="admin-counter-label" htmlFor="counter-payment-note">Optional Note</label>
                      <textarea
                        id="counter-payment-note"
                        rows="2"
                        placeholder="Add a note for this settlement..."
                        value={paymentNotes}
                        onChange={(e) => setPaymentNotes(e.target.value)}
                      />
                    </div>

                    <button
                      type="button"
                      className="admin-btn-primary admin-counter-confirm"
                      disabled={actionLoading}
                      onClick={handleSettlePayment}
                    >
                      {actionLoading ? 'Processing...' : 'Confirm Settlement'}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* Clerical Audit Condition Correction Modal (UC-21 §3.1 / FR-COND-01) */}
      {showCorrectCondition && selectedItem && selectedItem.status === 'returned' && (
        <div
          className="people-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Clerical Condition Audit Correction"
          onClick={() => !actionLoading && setShowCorrectCondition(false)}
        >
          <div className="people-modal" onClick={(e) => e.stopPropagation()}>
            <div className="people-modal-header">
              <div>
                <h2 className="people-modal-title">Clerical Condition Audit Correction</h2>
                <p className="people-modal-sub">
                  {selectedItem.books?.title || 'Book'} {selectedItem.copies?.barcode ? `(${selectedItem.copies.barcode})` : ''}
                </p>
              </div>
              <button
                type="button"
                className="admin-drawer-close"
                aria-label="Close"
                onClick={() => !actionLoading && setShowCorrectCondition(false)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="people-modal-body">
              <div className="people-safeguard-box">
                <strong>Clerical log correction only:</strong> Updates the recorded return condition and writes an entry to{' '}
                <code>audit_logs</code>. It does <strong>not</strong> alter copy shelf status, create damage fees, or penalize the student.
                {(onOpenBooksCopies || onOpenMoney) && (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
                    {onOpenBooksCopies && (
                      <button
                        type="button"
                        className="admin-btn-outline"
                        style={{ fontSize: '12px', padding: '4px 10px' }}
                        onClick={() => {
                          setShowCorrectCondition(false)
                          onOpenBooksCopies()
                        }}
                      >
                        Update Copy Status in Books →
                      </button>
                    )}
                    {onOpenMoney && (
                      <button
                        type="button"
                        className="admin-btn-outline"
                        style={{ fontSize: '12px', padding: '4px 10px' }}
                        onClick={() => {
                          setShowCorrectCondition(false)
                          onOpenMoney()
                        }}
                      >
                        Adjust Charges in Money →
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="people-modal-panel-white">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', color: '#52473f', marginBottom: '4px' }}>
                  <span>Recorded condition at return:</span>
                  <strong style={{ textTransform: 'capitalize' }}>{selectedItem.condition_in || 'good'}</strong>
                </div>

                <div className="people-modal-field">
                  <label htmlFor="modal-correct-condition">Corrected condition*</label>
                  <select
                    id="modal-correct-condition"
                    className={correctConditionError && correctConditionValue === (selectedItem.condition_in || 'good') ? 'is-invalid' : undefined}
                    value={correctConditionValue}
                    onChange={(e) => {
                      setCorrectConditionValue(e.target.value)
                      if (correctConditionError) setCorrectConditionError('')
                    }}
                  >
                    <option value="good">Good</option>
                    <option value="fair">Fair</option>
                    <option value="poor">Poor</option>
                    <option value="damaged">Damaged</option>
                  </select>
                </div>

                <div className="people-modal-field">
                  <label htmlFor="correct-condition-reason">Mandatory audit reason*</label>
                  <textarea
                    id="correct-condition-reason"
                    rows="3"
                    maxLength={280}
                    className={correctConditionError && !correctConditionReason.trim() ? 'is-invalid' : undefined}
                    placeholder="Explain the clerical entry mistake being corrected..."
                    value={correctConditionReason}
                    onChange={(e) => {
                      setCorrectConditionReason(e.target.value)
                      if (correctConditionError) setCorrectConditionError('')
                    }}
                  />
                </div>

                <label className={`people-attest-box${correctConditionError && !correctConditionAttested ? ' is-invalid' : ''}`}>
                  <input
                    type="checkbox"
                    checked={correctConditionAttested}
                    onChange={(e) => {
                      setCorrectConditionAttested(e.target.checked)
                      if (correctConditionError) setCorrectConditionError('')
                    }}
                  />
                  <span>
                    <strong>Audit Attestation*</strong> — I confirm this is a clerical log correction only and does not replace copy-status or billing workflows.
                  </span>
                </label>

                {correctConditionError && (
                  <div className="admin-modal-error" role="alert">
                    {correctConditionError}
                  </div>
                )}
              </div>
            </div>

            <div className="people-modal-footer">
              <button
                type="button"
                className="admin-btn-outline"
                disabled={actionLoading}
                onClick={() => setShowCorrectCondition(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-btn-primary"
                disabled={actionLoading}
                onClick={handleCorrectReturnCondition}
              >
                {actionLoading ? 'Saving…' : 'Save Audit Correction'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mark as Lost Confirmation Modal (FR-CIRC-05) */}
      {showLostModal && selectedItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Mark Loan as Lost"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
          onClick={() => !actionLoading && setShowLostModal(false)}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              padding: '22px',
              width: '460px',
              maxWidth: '92vw',
              boxShadow: '0 20px 25px -5px rgba(0,0,0,0.15)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: '18px', color: 'var(--error-red-hover)' }}>
              Mark Loan &amp; Copy as Lost
            </h3>
            <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#52473f' }}>
              Declaring <strong>{selectedItem.books?.title}</strong> ({selectedItem.copies?.barcode}) as lost for{' '}
              <strong>{selectedItem.profiles?.full_name}</strong> will apply these consequences:
            </p>
            <ul style={{ margin: '0 0 14px', paddingLeft: '18px', fontSize: '13px', color: 'var(--error-red-hover)', lineHeight: 1.5 }}>
              <li>Loan item &amp; physical copy status will transition to <strong>Lost</strong>.</li>
              <li>Student account will be set to <strong>Restricted</strong>.</li>
              <li>
                An unpaid <code>loss_fee</code> charge of{' '}
                <strong>{replacementPrice.toLocaleString('vi-VN')}đ</strong> will be added to the student&apos;s balance.
              </li>
            </ul>

            {lostError && (
              <div className="admin-modal-error" role="alert" style={{ marginBottom: '10px' }}>
                {lostError}
              </div>
            )}

            <label htmlFor="mark-lost-reason" style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>
              Mandatory reason*
            </label>
            <textarea
              id="mark-lost-reason"
              rows="3"
              placeholder="e.g. Patron reported book lost during transit..."
              value={lostReason}
              onChange={(e) => {
                setLostReason(e.target.value)
                if (lostError) setLostError('')
              }}
              style={{
                width: '100%',
                maxWidth: '100%',
                maxHeight: '240px',
                padding: '8px',
                borderRadius: '6px',
                border: lostError && !lostReason.trim() ? '1px solid var(--error-red-border)' : '1px solid #dcd3c5',
                backgroundColor: lostError && !lostReason.trim() ? 'var(--error-red-bg)' : undefined,
                fontSize: '13px',
                boxSizing: 'border-box',
                fontFamily: 'inherit',
                resize: 'vertical',
                marginBottom: '14px',
              }}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="admin-btn-outline"
                disabled={actionLoading}
                onClick={() => setShowLostModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={handleConfirmMarkLost}
                style={{
                  background: 'var(--error-red)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '8px 14px',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                {actionLoading ? 'Recording...' : 'Confirm Mark as Lost'}
              </button>
            </div>
          </div>
        </div>
      )}

      {drawerScannerTarget && (
        <DeskScannerModal
          onClose={() => setDrawerScannerTarget(null)}
          onDetected={(code) => {
            const target = drawerScannerTarget
            setDrawerScannerTarget(null)
            if (target === 'handover') {
              setHandoverScanBarcode(code)
            } else if (target === 'return') {
              handleReturnBarcodeInput(code)
            }
          }}
        />
      )}
    </div>
  )
}
