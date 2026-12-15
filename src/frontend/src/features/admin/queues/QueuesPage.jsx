import React, { useEffect, useState, useCallback, useMemo } from 'react'
import { supabase } from '../../../lib/supabase'
import { api } from '../../../lib/api'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate, formatDateTime, formatDayMonth } from '../../../lib/dateFormat'
import { useSlidingIndicator } from '../../../lib/useSlidingIndicator'
import { IconBell, IconCalendar, IconAlertTriangle } from '../components/AdminIcons'
import { AdminSearchBar, AdminTablePagination, AdminTableToolbar, formatTableCount } from '../components/AdminTableControls'
import { AdminBookCover } from '../components/AdminBookCover'
import { AdminTableRowSkeleton, AdminTableSkeleton } from '../components/AdminSkeletons'

const QUEUE_PAGE_SIZE = 15
// Max waiting readers per title (settings: reservation.queue_limit, enforced in rpc_reserve_book)
const QUEUE_CAPACITY = 5

const HOURS_MS = 3600 * 1000
const DAY_MS = 24 * HOURS_MS
const DAILY_FINE_RATE = 5000

function formatCountdown(iso, nowMs) {
  if (!iso) return { text: 'No deadline', urgent: false, expired: false }
  const diffMs = new Date(iso).getTime() - nowMs
  if (diffMs <= 0) return { text: 'Expired', urgent: true, expired: true }
  const totalHours = Math.floor(diffMs / HOURS_MS)
  const mins = Math.floor((diffMs % HOURS_MS) / 60000)
  return {
    text: `${totalHours}h ${mins}m left`,
    urgent: diffMs <= 12 * HOURS_MS,
    expired: false,
  }
}

function getIsoWeekKey(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil((((d - yearStart) / DAY_MS) + 1) / 7)
  const monday = new Date(date)
  const offset = (monday.getDay() + 6) % 7
  monday.setDate(monday.getDate() - offset)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  const fmt = (dt) => formatDayMonth(dt)
  return {
    key: `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`,
    label: `Week ${weekNo} (${fmt(monday)} – ${fmt(sunday)})`,
    sortTime: monday.getTime(),
  }
}

function getDayGroupMeta(dueIso, nowDate) {
  const due = new Date(dueIso)
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate())
  const startOfDue = new Date(due.getFullYear(), due.getMonth(), due.getDate())
  const diffDays = Math.round((startOfDue.getTime() - startOfToday.getTime()) / DAY_MS)
  const dateLabel = formatDayMonth(due)

  if (diffDays < 0) {
    const past = Math.abs(diffDays)
    return {
      key: `overdue-${past}-${startOfDue.toISOString().slice(0, 10)}`,
      label: `Overdue: ${past} day${past === 1 ? '' : 's'} past due (${dateLabel})`,
      sortTime: startOfDue.getTime(),
      tone: 'danger',
    }
  }
  if (diffDays === 0) {
    return { key: `day-today`, label: `Due Today (${dateLabel})`, sortTime: startOfDue.getTime(), tone: 'warn' }
  }
  if (diffDays === 1) {
    return { key: `day-tomorrow`, label: `Due Tomorrow (${dateLabel})`, sortTime: startOfDue.getTime(), tone: 'warn' }
  }
  return {
    key: `day-${startOfDue.toISOString().slice(0, 10)}`,
    label: `Due ${dateLabel} (in ${diffDays} days)`,
    sortTime: startOfDue.getTime(),
    tone: 'neutral',
  }
}

function renderReservationBadge(status) {
  const map = {
    ready_for_pickup: { cls: 'admin-badge-ready', label: 'Ready for Pickup' },
    waiting: { cls: 'admin-badge-info', label: 'Waiting' },
    fulfilled: { cls: 'admin-badge-success', label: 'Fulfilled' },
    cancelled: { cls: 'admin-badge-muted', label: 'Cancelled' },
    expired: { cls: 'admin-badge-danger', label: 'Expired' },
  }
  const entry = map[status] || { cls: 'admin-badge-muted', label: status }
  return <span className={`admin-badge ${entry.cls}`}>{entry.label}</span>
}

export function QueuesPage({ onOpenStudent }) {
  const [sectionTab, setSectionTab] = useState('queues') // 'queues' (UC-29) | 'reminders' (UC-30)
  const sectionTabsSlider = useSlidingIndicator(sectionTab)
  const [nowMs, setNowMs] = useState(() => Date.now())

  // ---------------- UC-29 Queues state ----------------
  const cachedQueues = getCachedView('admin:queues')
  const [reservations, setReservations] = useState(() => cachedQueues?.reservations || [])
  const [selectedBookId, setSelectedBookId] = useState(null)
  const [selectedResId, setSelectedResId] = useState(null)
  const [queueFilter, setQueueFilter] = useState('active') // 'active' | 'ready_for_pickup' | 'waiting' | 'closed' | 'all'
  const [queueSort, setQueueSort] = useState('queue_desc') // 'queue_desc' | 'expiring_asc' | 'title_asc'
  const [queuePage, setQueuePage] = useState(1)
  const [searchQuery, setSearchQuery] = useState('')
  const [cancelReason, setCancelReason] = useState('')
  const [cancelError, setCancelError] = useState(null)
  const [strikeModalStudent, setStrikeModalStudent] = useState(null)
  const [strikeEvents, setStrikeEvents] = useState([])
  const [strikeLoading, setStrikeLoading] = useState(false)

  // ---------------- UC-30 Reminders state ----------------
  const [reminderLoans, setReminderLoans] = useState(() => cachedQueues?.reminderLoans || [])
  const [reminderGroupBy, setReminderGroupBy] = useState('day') // 'day' | 'week'
  const [reminderFilter, setReminderFilter] = useState('all') // 'all' | 'due_soon' | 'overdue_lt7' | 'overdue_7_14' | 'overdue_gt14'
  const [reminderSearch, setReminderSearch] = useState('')
  const [collapsedReminderGroups, setCollapsedReminderGroups] = useState(() => new Set())
  const [bulkRemindModal, setBulkRemindModal] = useState(null) // { label, loanIds, totalStudents, eligible, skipped }
  const [singleOverrideModal, setSingleOverrideModal] = useState(null) // { loan, lastRemindedAt }

  // Shared feedback & loading
  const [loading, setLoading] = useState(() => cachedQueues === undefined)
  const [actionLoading, setActionLoading] = useState(false)
  const [actionFeedback, setActionFeedback] = useState(null)
  const [loadError, setLoadError] = useState(null)

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const loadAll = useCallback(async (opts) => {
    if (opts && opts.showSkeleton) setLoading(true)
    setLoadError(null)
    try {
      const [{ data: resData, error: resErr }, { data: loanData, error: loanErr }] = await Promise.all([
        supabase
          .from('reservations')
          .select(`
            id, status, queue_position, hold_until, pickup_code, cancellation_reason, cancelled_at, created_at,
            books ( id, title, authors, replacement_price, shelf_location, isbn13, cover_path, total_copies, available_copies ),
            copies ( id, barcode, status, shelf_location ),
            profiles:uid ( id, full_name, student_id, email, debt_outstanding, status, reservation_ban_until, reservation_strikes )
          `)
          .order('created_at', { ascending: true }),
        supabase
          .from('loan_items')
          .select(`
            id, uid, status, due_at, due_date, handover_at, last_reminded_at,
            books ( id, title, cover_path, replacement_price ),
            copies ( id, barcode ),
            profiles:uid ( id, full_name, student_id, email, status, debt_outstanding )
          `)
          .in('status', ['borrowed', 'overdue'])
          .order('due_at', { ascending: true }),
      ])

      if (resErr) throw resErr
      if (loanErr) throw loanErr

      const safeRes = resData || []
      const safeLoans = loanData || []
      setCachedView('admin:queues', { reservations: safeRes, reminderLoans: safeLoans })
      setReservations(safeRes)
      setReminderLoans(safeLoans)
    } catch (err) {
      setLoadError(err?.message || 'Unable to load queues and reminders data.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!actionFeedback) return undefined
    const timer = window.setTimeout(() => setActionFeedback(null), 4500)
    return () => window.clearTimeout(timer)
  }, [actionFeedback])

  useEffect(() => {
    let active = true
    ;(async () => {
      if (active) await loadAll()
    })()
    return () => { active = false }
  }, [loadAll])

  // ---------------- UC-29 Derived State ----------------
  const readyHoldsCount = reservations.filter((r) => r.status === 'ready_for_pickup').length
  const waitingBacklogCount = reservations.filter((r) => r.status === 'waiting').length
  const waitingTitlesCount = new Set(
    reservations.filter((r) => r.status === 'waiting').map((r) => r.books?.id).filter(Boolean),
  ).size
  const expiringSoonCount = reservations.filter(
    (r) => r.status === 'ready_for_pickup' && r.hold_until && (new Date(r.hold_until).getTime() - nowMs) <= 12 * HOURS_MS,
  ).length

  const filteredReservations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return reservations.filter((r) => {
      if (queueFilter === 'active' && !['waiting', 'ready_for_pickup'].includes(r.status)) return false
      if (queueFilter === 'ready_for_pickup' && r.status !== 'ready_for_pickup') return false
      if (queueFilter === 'waiting' && r.status !== 'waiting') return false
      if (queueFilter === 'closed' && !['cancelled', 'fulfilled', 'expired'].includes(r.status)) return false
      if (!q) return true
      return [
        r.books?.title,
        r.books?.isbn13,
        r.profiles?.full_name,
        r.profiles?.student_id,
        r.pickup_code,
      ].some((val) => val?.toLowerCase().includes(q))
    })
  }, [reservations, queueFilter, searchQuery])

  const groupedByBook = useMemo(() => {
    const map = new Map()
    for (const res of filteredReservations) {
      const bookId = res.books?.id || 'unknown'
      if (!map.has(bookId)) {
        map.set(bookId, {
          bookId,
          book: res.books,
          entries: [],
        })
      }
      map.get(bookId).entries.push(res)
    }

    const groups = [...map.values()].map((group) => {
      const sortedEntries = [...group.entries].sort((a, b) => {
        const rank = (s) => (s === 'ready_for_pickup' ? 0 : s === 'waiting' ? 1 : 2)
        if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status)
        if (a.status === 'waiting' && b.status === 'waiting') {
          const posA = Number(a.queue_position) || 9999
          const posB = Number(b.queue_position) || 9999
          if (posA !== posB) return posA - posB
        }
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      })
      const waitingCount = sortedEntries.filter((e) => e.status === 'waiting').length
      const readyCount = sortedEntries.filter((e) => e.status === 'ready_for_pickup').length
      const activeCount = waitingCount + readyCount
      const expiringCount = sortedEntries.filter(
        (e) => e.status === 'ready_for_pickup' && e.hold_until && (new Date(e.hold_until).getTime() - nowMs) <= 12 * HOURS_MS,
      ).length
      const earliestHoldMs = sortedEntries
        .filter((e) => e.status === 'ready_for_pickup' && e.hold_until)
        .reduce((min, e) => Math.min(min, new Date(e.hold_until).getTime()), Infinity)

      return {
        ...group,
        entries: sortedEntries,
        waitingCount,
        readyCount,
        activeCount,
        expiringCount,
        earliestHoldMs,
      }
    })

    groups.sort((a, b) => {
      if (queueSort === 'title_asc') {
        return String(a.book?.title || '').localeCompare(String(b.book?.title || ''))
      }
      if (queueSort === 'title_desc') {
        return String(b.book?.title || '').localeCompare(String(a.book?.title || ''))
      }
      if (queueSort === 'queue_asc') {
        if (a.activeCount !== b.activeCount) return a.activeCount - b.activeCount
        return String(a.book?.title || '').localeCompare(String(b.book?.title || ''))
      }
      if (queueSort === 'ready_desc') {
        if (b.readyCount !== a.readyCount) return b.readyCount - a.readyCount
        return b.activeCount - a.activeCount
      }
      if (queueSort === 'expiring_asc') {
        if (a.earliestHoldMs !== b.earliestHoldMs) return a.earliestHoldMs - b.earliestHoldMs
        return b.activeCount - a.activeCount
      }
      if (b.activeCount !== a.activeCount) return b.activeCount - a.activeCount
      if (b.expiringCount !== a.expiringCount) return b.expiringCount - a.expiringCount
      return String(a.book?.title || '').localeCompare(String(b.book?.title || ''))
    })

    return groups
  }, [filteredReservations, nowMs, queueSort])

  const selectedBookGroup = useMemo(
    () => groupedByBook.find((g) => g.bookId === selectedBookId) || null,
    [groupedByBook, selectedBookId],
  )

  const selectedRes = useMemo(() => {
    if (!selectedBookGroup) return null
    return (
      selectedBookGroup.entries.find((e) => e.id === selectedResId) ||
      selectedBookGroup.entries.find((e) => ['ready_for_pickup', 'waiting'].includes(e.status)) ||
      selectedBookGroup.entries[0] ||
      null
    )
  }, [selectedBookGroup, selectedResId])

  const queueTotalPages = Math.max(1, Math.ceil(groupedByBook.length / QUEUE_PAGE_SIZE))
  const safeQueuePage = Math.min(queuePage, queueTotalPages)
  const visibleBookGroups = groupedByBook.slice(
    (safeQueuePage - 1) * QUEUE_PAGE_SIZE,
    safeQueuePage * QUEUE_PAGE_SIZE,
  )

  const renderGroupStateBadge = (group) => {
    if (group.expiringCount > 0) {
      return <span className="admin-badge admin-badge-danger">Expiring Soon</span>
    }
    if (group.readyCount > 0) {
      return <span className="admin-badge admin-badge-ready">Ready for Pickup</span>
    }
    if (group.waitingCount > 0) {
      return <span className="admin-badge admin-badge-info">Waiting</span>
    }
    return <span className="admin-badge admin-badge-muted">Closed</span>
  }

  const openStrikeInspector = async (studentProfile) => {
    if (!studentProfile?.id) return
    setStrikeModalStudent(studentProfile)
    setStrikeLoading(true)
    setStrikeEvents([])
    try {
      const cutoff = new Date(nowMs - 180 * DAY_MS).toISOString()
      const { data } = await supabase
        .from('reservation_strike_events')
        .select('id, reason, occurred_at')
        .eq('uid', studentProfile.id)
        .gte('occurred_at', cutoff)
        .order('occurred_at', { ascending: false })
      setStrikeEvents(data || [])
    } finally {
      setStrikeLoading(false)
    }
  }

  // Handle Staff Cancel Reservation (UC-29 §2.2.2 & §2.2.3)
  const handleCancelStaff = async () => {
    if (!selectedRes) return
    const trimmed = cancelReason.trim()
    if (trimmed.length < 10 || trimmed.length > 500) {
      setCancelError('Cancellation reason must be between 10 and 500 characters.')
      return
    }
    setActionLoading(true)
    setCancelError(null)
    setActionFeedback(null)

    try {
      const res = await api.invoke('cancel-reservation', {
        reservation_id: selectedRes.id,
        reason: trimmed,
      })

      setActionFeedback({
        type: 'success',
        message: res.data?.promoted_reservation_id
          ? 'Reservation cancelled without strike. Next waiting member was automatically promoted to Ready for Pickup.'
          : (res.message || 'Reservation cancelled successfully without adding a strike.'),
      })
      setCancelReason('')
      setSelectedResId(null)
      await loadAll()
    } catch (err) {
      setCancelError(err.message)
    } finally {
      setActionLoading(false)
    }
  }

  // ---------------- UC-30 Derived State ----------------
  const nowDate = useMemo(() => new Date(nowMs), [nowMs])

  const enrichedReminders = useMemo(() => {
    const q = reminderSearch.trim().toLowerCase()
    return reminderLoans
      .map((loan) => {
        const dueIso = loan.due_at || loan.due_date
        const dueDate = dueIso ? new Date(dueIso) : null
        const overdueDays = dueDate && nowMs > dueDate.getTime()
          ? Math.max(1, Math.ceil((nowMs - dueDate.getTime()) / DAY_MS))
          : 0
        const daysUntilDue = dueDate && nowMs <= dueDate.getTime()
          ? Math.ceil((dueDate.getTime() - nowMs) / DAY_MS)
          : -overdueDays
        const replacementPrice = Number(loan.books?.replacement_price || 0)
        const accruedFine = overdueDays > 0
          ? (replacementPrice > 0 ? Math.min(overdueDays * DAILY_FINE_RATE, replacementPrice) : overdueDays * DAILY_FINE_RATE)
          : 0
        const remindedRecently = Boolean(
          loan.last_reminded_at && (nowMs - new Date(loan.last_reminded_at).getTime()) < DAY_MS,
        )
        return {
          ...loan,
          dueIso,
          overdueDays,
          daysUntilDue,
          accruedFine,
          remindedRecently,
          approachingLost: overdueDays >= 45,
        }
      })
      .filter((loan) => {
        if (reminderFilter === 'due_soon' && !(loan.overdueDays === 0 && loan.daysUntilDue <= 2)) return false
        if (reminderFilter === 'overdue_lt7' && !(loan.overdueDays > 0 && loan.overdueDays < 7)) return false
        if (reminderFilter === 'overdue_7_14' && !(loan.overdueDays >= 7 && loan.overdueDays <= 14)) return false
        if (reminderFilter === 'overdue_gt14' && !(loan.overdueDays > 14)) return false
        if (!q) return true
        return [
          loan.profiles?.full_name,
          loan.profiles?.student_id,
          loan.books?.title,
          loan.copies?.barcode,
        ].some((val) => val?.toLowerCase().includes(q))
      })
  }, [reminderLoans, reminderFilter, reminderSearch, nowMs])

  const reminderGroups = useMemo(() => {
    const buckets = new Map()
    for (const loan of enrichedReminders) {
      if (!loan.dueIso) continue
      const meta = reminderGroupBy === 'week'
        ? { ...getIsoWeekKey(new Date(loan.dueIso)), tone: loan.overdueDays > 0 ? 'danger' : 'neutral' }
        : getDayGroupMeta(loan.dueIso, nowDate)
      if (!buckets.has(meta.key)) {
        buckets.set(meta.key, { ...meta, items: [] })
      }
      buckets.get(meta.key).items.push(loan)
    }
    return [...buckets.values()].sort((a, b) => a.sortTime - b.sortTime)
  }, [enrichedReminders, reminderGroupBy, nowDate])

  const openBulkRemindPreview = (items, label) => {
    if (!items.length) return
    const byStudent = new Map()
    for (const item of items) {
      const prev = byStudent.get(item.uid)
      const recent = item.remindedRecently
      byStudent.set(item.uid, Boolean(prev || recent))
    }
    const totalStudents = byStudent.size
    const skipped = [...byStudent.values()].filter(Boolean).length
    const eligible = totalStudents - skipped
    setBulkRemindModal({
      label,
      loanIds: items.map((item) => item.id),
      totalStudents,
      eligible,
      skipped,
    })
  }

  const handleConfirmBulkRemind = async () => {
    if (!bulkRemindModal) return
    setActionLoading(true)
    setActionFeedback(null)
    try {
      const res = await api.invoke('send-reminders', {
        loan_item_ids: bulkRemindModal.loanIds,
        mode: 'bulk',
      })
      setActionFeedback({ type: 'success', message: res.message })
      setBulkRemindModal(null)
      await loadAll()
    } catch (err) {
      setActionFeedback({ type: 'error', message: err.message })
      setBulkRemindModal(null)
    } finally {
      setActionLoading(false)
    }
  }

  const handleSingleRemind = async (loan, force = false) => {
    if (!force && loan.remindedRecently) {
      setSingleOverrideModal({ loan, lastRemindedAt: loan.last_reminded_at })
      return
    }
    setActionLoading(true)
    setActionFeedback(null)
    try {
      const res = await api.invoke('send-reminders', {
        loan_item_ids: [loan.id],
        mode: 'single',
        force,
      })
      setActionFeedback({ type: 'success', message: res.message })
      setSingleOverrideModal(null)
      await loadAll()
    } catch (err) {
      if (err.reason === 'PRECONDITION_FAILED' && err.details?.already_reminded_at) {
        setSingleOverrideModal({ loan, lastRemindedAt: err.details.already_reminded_at })
      } else {
        setActionFeedback({ type: 'error', message: err.message })
      }
    } finally {
      setActionLoading(false)
    }
  }

  return (
    <div className="admin-queues-page" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Page Title & Mode Switcher (UC-29 Queues vs UC-30 Reminders) */}
      <div className="admin-page-title-row">
        <div>
          <h1 className="admin-page-title">Queues &amp; Reminders</h1>
          <div className="admin-page-desc">
            Reservation queue oversight and due / overdue borrower reminder dispatch
          </div>
        </div>

        <div className="admin-drawer-tabs has-ink" ref={sectionTabsSlider.containerRef}>
          <span className="admin-tab-ink" ref={sectionTabsSlider.indicatorRef} aria-hidden="true" />
          <button
            type="button"
            className={`admin-drawer-tab-btn ${sectionTab === 'queues' ? 'active' : ''}`}
            onClick={() => { setSectionTab('queues'); setActionFeedback(null) }}
          >
            Reservation Queues ({readyHoldsCount + waitingBacklogCount})
          </button>
          <button
            type="button"
            className={`admin-drawer-tab-btn ${sectionTab === 'reminders' ? 'active' : ''}`}
            onClick={() => { setSectionTab('reminders'); setActionFeedback(null) }}
          >
            <IconBell size={15} /> Due &amp; Overdue ({reminderLoans.length})
          </button>
        </div>
      </div>

      {/* Load Error banner (persistent if data fetch failed) */}
      {loadError && (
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
          <span>{loadError}</span>
          <button
            type="button"
            className="admin-drawer-close"
            aria-label="Dismiss error"
            onClick={() => setLoadError(null)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: RESERVATION QUEUES (UC-29 / FR-RES-05)                         */}
      {/* ===================================================================== */}
      {sectionTab === 'queues' && (
        <>
          <div className="admin-kpi-grid admin-kpi-grid-3">
            <div className="admin-kpi-card">
              <div className="admin-kpi-top">
                <div className="admin-kpi-label">Active Backlog</div>
              </div>
              <div className="admin-kpi-bottom">
                <div className="admin-kpi-value">{waitingBacklogCount}</div>
                <span className="admin-kpi-sub">
                  {waitingTitlesCount} {waitingTitlesCount === 1 ? 'title' : 'titles'}
                </span>
              </div>
            </div>

            <div className="admin-kpi-card">
              <div className="admin-kpi-top">
                <div className="admin-kpi-label">Ready for Pickup</div>
              </div>
              <div className="admin-kpi-bottom">
                <div className="admin-kpi-value" style={{ color: readyHoldsCount > 0 ? '#d97706' : '#241e19' }}>
                  {readyHoldsCount}
                </div>
                <span className="admin-kpi-sub">
                  {(readyHoldsCount + waitingBacklogCount) > 0
                    ? `${Math.round((readyHoldsCount / (readyHoldsCount + waitingBacklogCount)) * 100)}% of queue`
                    : '0% of queue'}
                </span>
              </div>
            </div>

            <div className="admin-kpi-card">
              <div className="admin-kpi-top">
                <div className="admin-kpi-label">Expiring &lt; 12h</div>
              </div>
              <div className="admin-kpi-bottom">
                <div className="admin-kpi-value" style={{ color: expiringSoonCount > 0 ? 'var(--error-red)' : '#241e19' }}>
                  {expiringSoonCount}
                </div>
                <span className="admin-kpi-sub">
                  {readyHoldsCount > 0
                    ? `${Math.round((expiringSoonCount / readyHoldsCount) * 100)}% of holds`
                    : 'no holds'}
                </span>
              </div>
            </div>
          </div>

          <AdminSearchBar
            value={searchQuery}
            onChange={(val) => { setSearchQuery(val); setQueuePage(1) }}
            onLookup={loadAll}
            onClear={() => { setSearchQuery(''); setQueuePage(1) }}
            onScan={(code) => { setSearchQuery(code); setQueuePage(1) }}
            placeholder="Search by book title, ISBN, student name, student ID, or pickup code..."
            scanTitle="Scan copy barcode, ISBN, or pickup QR"
          />

          <div className="admin-filter-row">
            <div className="admin-filter-tabs">
              {[
                ['active', 'Active Queues', waitingBacklogCount + readyHoldsCount],
                ['ready_for_pickup', 'Ready for Pickup', readyHoldsCount],
                ['waiting', 'Waiting in Queue', waitingBacklogCount],
                ['closed', 'Cancelled / Closed', reservations.filter((r) => ['cancelled', 'fulfilled', 'expired'].includes(r.status)).length],
                ['all', 'All', reservations.length],
              ].map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  className={`admin-pill-btn ${queueFilter === key ? 'active' : ''}`}
                  onClick={() => { setQueueFilter(key); setQueuePage(1) }}
                >
                  {label} <span className="admin-pill-count">{count}</span>
                </button>
              ))}
            </div>
          </div>

          <div className={`admin-work-layout ${selectedBookGroup ? '' : 'admin-work-layout-single'}`}>
            {/* Left Panel: Queued Titles Table */}
            <div className="admin-table-container">
              <AdminTableToolbar
                meta={(
                  <>
                    {formatTableCount(groupedByBook.length, 'queued title', 'queued titles')} · {filteredReservations.length} {filteredReservations.length === 1 ? 'reservation' : 'reservations'}
                  </>
                )}
                sort={{
                  type: 'select',
                  value: queueSort,
                  onChange: (e) => { setQueueSort(e.target.value); setQueuePage(1) },
                  ariaLabel: 'Sort queued titles',
                  options: [
                    { value: 'queue_desc', label: 'Sort: Longest Queue' },
                    { value: 'queue_asc', label: 'Sort: Shortest Queue' },
                    { value: 'ready_desc', label: 'Sort: Most Ready Holds' },
                    { value: 'expiring_asc', label: 'Sort: Expiring Soonest' },
                    { value: 'title_asc', label: 'Sort: Title A→Z' },
                    { value: 'title_desc', label: 'Sort: Title Z→A' },
                  ],
                }}
                onRefresh={() => loadAll({ showSkeleton: true })}
                refreshDisabled={loading}
              />

              <div className="admin-table-scroll">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Title &amp; Author</th>
                      <th>ISBN</th>
                    <th>In Queue</th>
                    <th>Stock</th>
                    <th>State</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <AdminTableRowSkeleton colSpan={5} rows={5} label="Loading reservation queues" />
                  )}
                  {!loading && visibleBookGroups.map((group) => {
                    const isSelected = selectedBookGroup?.bookId === group.bookId
                    const avail = Number(group.book?.available_copies ?? 0)
                    const total = Number(group.book?.total_copies ?? 0)
                    return (
                      <tr
                        key={group.bookId}
                        className={isSelected ? 'selected' : ''}
                        onClick={() => {
                          setSelectedBookId(group.bookId)
                          const firstActive = group.entries.find((e) => ['ready_for_pickup', 'waiting'].includes(e.status))
                          setSelectedResId(firstActive?.id || group.entries[0]?.id || null)
                          setCancelReason('')
                          setCancelError(null)
                        }}
                        style={{ cursor: 'pointer' }}
                      >
                        <td>
                          <div className="admin-book-cell">
                            <AdminBookCover book={group.book} size="sm" />
                            <div className="admin-book-cell-text">
                              <div style={{ fontWeight: 700, color: '#241e19' }}>
                                {group.book?.title || 'Unknown title'}
                              </div>
                              <div style={{ fontSize: '12px', color: '#72685e' }}>
                                {group.book?.authors?.join(', ') || 'Unknown author'}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          {group.book?.isbn13 ? (
                            <span className="admin-table-barcode">{group.book.isbn13}</span>
                          ) : (
                            <span style={{ fontSize: '12px', color: '#9d9388' }}>—</span>
                          )}
                        </td>
                        <td>
                          <div
                            style={{
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              color: group.waitingCount >= QUEUE_CAPACITY ? 'var(--error-red)' : '#241e19',
                            }}
                          >
                            {group.waitingCount} / {QUEUE_CAPACITY}
                          </div>
                          {group.waitingCount >= QUEUE_CAPACITY && (
                            <div style={{ fontSize: '12px', color: 'var(--error-red)' }}>Full</div>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 700, color: avail > 0 ? '#166534' : '#241e19', fontVariantNumeric: 'tabular-nums' }}>
                            {avail} / {total}
                          </div>
                          <div style={{ fontSize: '12px', color: '#72685e' }}>available</div>
                        </td>
                        <td>
                          {renderGroupStateBadge(group)}
                        </td>
                      </tr>
                    )
                  })}

                  {!loading && groupedByBook.length === 0 && (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', padding: '32px', color: '#72685e' }}>
                        {loadError
                          ? 'Unable to load reservation queues. Please retry.'
                          : 'No reservation queues match your filters.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>

              <AdminTablePagination
                page={safeQueuePage}
                total={groupedByBook.length}
                pageSize={QUEUE_PAGE_SIZE}
                noun="title"
                pluralNoun="titles"
                onPageChange={setQueuePage}
              />
            </div>

            {/* Right Drawer: Detailed Queue for Selected Title */}
            {selectedBookGroup && (
              <aside className="admin-drawer">
                <div className="admin-queue-header">
                  <div className="admin-queue-header-top">
                    <div className="admin-book-cell" style={{ alignItems: 'flex-start', flex: 1 }}>
                      <AdminBookCover book={selectedBookGroup.book} size="md" />
                      <div style={{ minWidth: 0 }}>
                        <div className="admin-queue-badges">
                          {renderGroupStateBadge(selectedBookGroup)}
                          {selectedBookGroup.book?.isbn13 && (
                            <span className="admin-table-barcode">{selectedBookGroup.book.isbn13}</span>
                          )}
                        </div>
                        <h2 className="admin-queue-title">{selectedBookGroup.book?.title || 'Unknown title'}</h2>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="admin-drawer-close"
                      title="Close panel"
                      aria-label="Close detail panel"
                      onClick={() => {
                        setSelectedBookId(null)
                        setSelectedResId(null)
                        setCancelReason('')
                        setCancelError(null)
                      }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </div>
                  <div className="admin-queue-sub">
                    <span>{selectedBookGroup.book?.authors?.join(', ') || 'Unknown author'}</span>
                    <span>·</span>
                    <span>Stock: {selectedBookGroup.book?.available_copies ?? 0} / {selectedBookGroup.book?.total_copies ?? 0} avail</span>
                  </div>
                </div>

                {/* Queue Order List */}
                <div className="admin-drawer-box">
                  <div className="admin-drawer-box-title">
                    Queue order ({selectedBookGroup.entries.length})
                  </div>

                  <div className="admin-queue-list">
                    {selectedBookGroup.entries.map((res, idx) => {
                      const isRowSelected = selectedRes?.id === res.id
                      const countdown = res.status === 'ready_for_pickup' ? formatCountdown(res.hold_until, nowMs) : null
                      const strikes = Number(res.profiles?.reservation_strikes || 0)
                      const banned = Boolean(res.profiles?.reservation_ban_until && new Date(res.profiles.reservation_ban_until).getTime() > nowMs)
                      const waitingRank = res.status === 'waiting'
                        ? (res.queue_position || selectedBookGroup.entries.slice(0, idx + 1).filter((e) => e.status === 'waiting').length)
                        : null
                      return (
                        <div
                          key={res.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isRowSelected}
                          className={`admin-queue-item ${isRowSelected ? 'selected' : ''}`}
                          onClick={() => {
                            setSelectedResId(res.id)
                            setCancelReason('')
                            setCancelError(null)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              setSelectedResId(res.id)
                              setCancelReason('')
                              setCancelError(null)
                            }
                          }}
                        >
                          <div className="admin-queue-item-top">
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', minWidth: 0 }}>
                              <span
                                className={`admin-queue-rank ${
                                  res.status === 'ready_for_pickup'
                                    ? 'is-hold'
                                    : res.status === 'waiting'
                                      ? ''
                                      : 'is-closed'
                                }`}
                              >
                                {res.status === 'ready_for_pickup'
                                  ? 'READY'
                                  : res.status === 'waiting'
                                    ? `#${waitingRank}`
                                    : '—'}
                              </span>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#241e19' }}>
                                  {res.profiles?.full_name || 'Student'}
                                </div>
                                <div style={{ fontSize: '12px', color: '#72685e' }}>
                                  {res.profiles?.student_id || 'N/A'} · Joined {formatDate(res.created_at)}
                                </div>
                              </div>
                            </div>
                            {renderReservationBadge(res.status)}
                          </div>

                          <div className="admin-queue-item-meta">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              {res.copies?.barcode && (
                                <span className="admin-table-barcode">{res.copies.barcode}</span>
                              )}
                              {res.pickup_code && (
                                <span style={{ fontWeight: 700, color: '#6e472a' }}>Code: {res.pickup_code}</span>
                              )}
                              {countdown && (
                                <span style={{ fontWeight: 700, color: countdown.urgent ? 'var(--error-red)' : '#92400e' }}>
                                  {countdown.text}
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              className={`admin-badge ${banned || strikes > 0 ? 'admin-badge-danger' : 'admin-badge-muted'}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                openStrikeInspector(res.profiles)
                              }}
                              title="View student strike history"
                            >
                              {banned
                                ? `Banned until ${formatDate(res.profiles.reservation_ban_until)}`
                                : `${strikes} strike${strikes === 1 ? '' : 's'}`}
                            </button>
                          </div>

                          {res.status === 'cancelled' && (
                            <div style={{ padding: '6px 8px', borderRadius: '6px', background: 'var(--error-red-bg-strong)', color: 'var(--error-red-hover)', fontSize: '12px' }}>
                              <strong>Cancelled:</strong> {res.cancellation_reason || 'No reason recorded'}
                              {res.cancelled_at ? ` (${formatDateTime(res.cancelled_at)})` : ''}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Inline Staff Cancellation for Selected Student */}
                {selectedRes && ['waiting', 'ready_for_pickup'].includes(selectedRes.status) && (
                  <div className="admin-drawer-box">
                    <div className="admin-drawer-box-title">Cancel reservation</div>
                    <div style={{ fontSize: '12.5px', color: '#52473f', marginBottom: '8px' }}>
                      Selected student: <strong>{selectedRes.profiles?.full_name || 'Student'}</strong>
                      {selectedRes.profiles?.student_id ? ` (${selectedRes.profiles.student_id})` : ''}
                    </div>

                    {cancelError && (
                      <div style={{ marginBottom: '8px', padding: '8px 10px', borderRadius: '6px', background: 'var(--error-red-bg-strong)', color: 'var(--error-red-hover)', fontSize: '12px', fontWeight: 600 }}>
                        {cancelError}
                      </div>
                    )}

                    <label htmlFor="cancel-res-reason" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--admin-text-muted)', display: 'block', marginBottom: '5px' }}>
                      Cancellation reason*
                    </label>
                    <textarea
                      id="cancel-res-reason"
                      rows={3}
                      placeholder="e.g. Patron called to withdraw or held copy moved to repair..."
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #dcd3c5',
                        background: '#ffffff',
                        fontSize: '13px',
                        color: '#241e19',
                        boxSizing: 'border-box',
                        fontFamily: 'inherit',
                        resize: 'vertical',
                      }}
                      value={cancelReason}
                      onChange={(e) => {
                        setCancelReason(e.target.value)
                        setCancelError(null)
                      }}
                    />
                    <div style={{ fontSize: '12px', color: '#72685e', margin: '4px 0 10px' }}>
                      {cancelReason.trim().length} / 500 characters
                    </div>

                    <button
                      type="button"
                      className="admin-queue-cancel-btn"
                      disabled={actionLoading || cancelReason.trim().length < 10}
                      onClick={handleCancelStaff}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="9" />
                        <line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />
                      </svg>
                      <span>{actionLoading ? 'Cancelling…' : 'Cancel Reservation'}</span>
                    </button>
                    <div style={{ fontSize: '12px', color: '#72685e', marginTop: '6px' }}>
                      Staff cancellation never assigns a penalty strike and auto-promotes the next waiting student.
                    </div>
                  </div>
                )}
              </aside>
            )}
          </div>
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: DUE & OVERDUE REMINDERS (UC-30 / FR-NOTIF-04)                  */}
      {/* ===================================================================== */}
      {sectionTab === 'reminders' && (
        <>
          <AdminSearchBar
            value={reminderSearch}
            onChange={setReminderSearch}
            onLookup={loadAll}
            onClear={() => setReminderSearch('')}
            onScan={(code) => setReminderSearch(code)}
            placeholder="Search borrower name, Student ID, book title, or barcode..."
            scanTitle="Scan copy barcode or student ID"
            actions={(
              <button
                type="button"
                className="admin-btn-outline"
                disabled={actionLoading || enrichedReminders.length === 0}
                onClick={() => openBulkRemindPreview(enrichedReminders, 'All filtered loans')}
              >
                <IconBell size={14} /> Remind All ({enrichedReminders.length})
              </button>
            )}
          />

          <div className="admin-filter-row">
            <div className="admin-filter-tabs">
              {[
                ['all', 'All Active / Overdue'],
                ['due_soon', 'Due Soon (≤ 2d)'],
                ['overdue_lt7', 'Overdue (< 7d)'],
                ['overdue_7_14', 'Overdue (7–14d)'],
                ['overdue_gt14', 'Severe Overdue (> 14d)'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`admin-pill-btn ${reminderFilter === key ? 'active' : ''}`}
                  onClick={() => setReminderFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="admin-filter-tabs">
              <button
                type="button"
                className={`admin-pill-btn ${reminderGroupBy === 'day' ? 'active' : ''}`}
                onClick={() => setReminderGroupBy('day')}
              >
                <IconCalendar size={12} /> Group by Day
              </button>
              <button
                type="button"
                className={`admin-pill-btn ${reminderGroupBy === 'week' ? 'active' : ''}`}
                onClick={() => setReminderGroupBy('week')}
              >
                <IconCalendar size={12} /> Group by Week
              </button>
            </div>
          </div>

          <div className="admin-table-container">
            <AdminTableToolbar
              meta={(
                <>
                  {formatTableCount(enrichedReminders.length, 'loan', 'loans')} across <strong>{reminderGroups.length}</strong> group{reminderGroups.length === 1 ? '' : 's'}
                </>
              )}
              onRefresh={() => loadAll({ showSkeleton: true })}
              refreshDisabled={loading}
            />
          </div>

          {loading ? (
            <AdminTableSkeleton rows={4} card label="Loading overdue reminders" />
          ) : reminderGroups.length === 0 ? (
            loadError ? null : (
              <div
                className="admin-table-container"
                style={{ padding: '42px 24px', textAlign: 'center', color: '#467357' }}
              >
                <div style={{ fontSize: '17px', fontWeight: 700, marginBottom: '6px' }}>
                  No books are currently due or overdue for this selection.
                </div>
                <div style={{ fontSize: '13px', color: '#72685e' }}>
                  All loans in this filter scope are in good standing!
                </div>
              </div>
            )
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {reminderGroups.map((group) => {
                const collapsed = collapsedReminderGroups.has(group.key)
                return (
                  <div key={group.key} className="admin-table-container">
                    <div
                      style={{
                        padding: '10px 14px',
                        background: group.tone === 'danger' ? 'var(--error-red-bg)' : '#faf7f2',
                        borderBottom: collapsed ? 'none' : '1px solid #ede6db',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setCollapsedReminderGroups((prev) => {
                          const next = new Set(prev)
                          if (next.has(group.key)) next.delete(group.key)
                          else next.add(group.key)
                          return next
                        })}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          cursor: 'pointer',
                          fontWeight: 700,
                          fontSize: '14px',
                          color: group.tone === 'danger' ? 'var(--error-red-hover)' : '#241e19',
                          padding: 0,
                        }}
                      >
                        {collapsed ? '▸' : '▾'} {group.label} — {group.items.length} item{group.items.length === 1 ? '' : 's'}
                      </button>

                      <button
                        type="button"
                        className="admin-btn-outline"
                        style={{ padding: '4px 10px', fontSize: '12px' }}
                        disabled={actionLoading}
                        onClick={() => openBulkRemindPreview(group.items, group.label)}
                      >
                        <IconBell size={12} /> Remind Group
                      </button>
                    </div>

                    {!collapsed && (
                      <div className="admin-table-scroll">
                        <table className="admin-table">
                          <thead>
                            <tr>
                              <th>Student &amp; ID</th>
                              <th>Book &amp; Barcode</th>
                            <th>Due Date</th>
                            <th>Accrued Fine</th>
                            <th>Last Reminded</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.items.map((loan) => (
                            <tr key={loan.id}>
                              <td>
                                <div style={{ fontWeight: 600 }}>{loan.profiles?.full_name || 'Student'}</div>
                                <div style={{ fontSize: '12px', color: '#72685e' }}>
                                  {loan.profiles?.student_id || 'N/A'} · {loan.profiles?.email}
                                </div>
                              </td>
                              <td>
                                <div className="admin-book-cell">
                                  <AdminBookCover book={loan.books} size="sm" />
                                  <div className="admin-book-cell-text">
                                    <div style={{ fontWeight: 600 }}>{loan.books?.title}</div>
                                    <div style={{ marginTop: '4px' }}>
                                      {loan.copies?.barcode ? (
                                        <span className="admin-table-barcode">{loan.copies.barcode}</span>
                                      ) : (
                                        <span style={{ fontSize: '12px', color: '#9d9388' }}>N/A</span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: loan.overdueDays > 0 ? 'var(--error-red)' : '#241e19' }}>
                                  {loan.dueIso ? formatDate(loan.dueIso) : '—'}
                                </div>
                                {loan.overdueDays > 0 && (
                                  <div style={{ fontSize: '12px', color: 'var(--error-red)', fontWeight: 600 }}>
                                    {loan.overdueDays} day(s) overdue
                                    {loan.approachingLost && (
                                      <span className="admin-badge admin-badge-danger" style={{ marginLeft: '6px' }}>
                                        <IconAlertTriangle size={11} /> Near 60d lost limit
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td>
                                <strong style={{ color: loan.accruedFine > 0 ? 'var(--error-red)' : '#72685e' }}>
                                  {loan.accruedFine.toLocaleString('vi-VN')}đ
                                </strong>
                              </td>
                              <td>
                                {loan.last_reminded_at ? (
                                  <div style={{ fontSize: '12px', color: loan.remindedRecently ? '#92400e' : '#72685e' }}>
                                    {formatDateTime(loan.last_reminded_at)}
                                    {loan.remindedRecently && <div style={{ fontSize: '12px', fontWeight: 600 }}>Within 24h cooldown</div>}
                                  </div>
                                ) : (
                                  <span style={{ fontSize: '12px', color: '#9d9388' }}>Never</span>
                                )}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="admin-btn-outline"
                                  style={{ padding: '4px 10px', fontSize: '12px' }}
                                  disabled={actionLoading}
                                  onClick={() => handleSingleRemind(loan, false)}
                                >
                                  <IconBell size={12} /> Remind
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* Modal 2: Strike History Inspector (UC-29 §2.2.4) */}
      {strikeModalStudent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Student Reservation Strike History"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
          onClick={() => setStrikeModalStudent(null)}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              padding: '20px',
              width: '420px',
              maxWidth: '92vw',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 4px', fontSize: '17px', color: '#241e19' }}>
              Strike History — {strikeModalStudent.full_name}
            </h3>
            <div style={{ fontSize: '12px', color: '#72685e', marginBottom: '12px' }}>
              MSSV: {strikeModalStudent.student_id || 'N/A'} · Rolling 180-day window
            </div>

            <div className="admin-drawer-box" style={{ marginBottom: '12px', fontSize: '13px' }}>
              <div>Active strikes: <strong>{Number(strikeModalStudent.reservation_strikes || 0)}</strong></div>
              <div style={{ marginTop: '4px' }}>
                Ban status:{' '}
                {strikeModalStudent.reservation_ban_until && new Date(strikeModalStudent.reservation_ban_until).getTime() > nowMs ? (
                  <strong style={{ color: 'var(--error-red)' }}>
                    Banned until {formatDate(strikeModalStudent.reservation_ban_until)}
                  </strong>
                ) : (
                  <strong style={{ color: '#166534' }}>Eligible (No active ban)</strong>
                )}
              </div>
            </div>

            {strikeLoading ? (
              <AdminTableSkeleton rows={3} padding="8px 0" label="Loading strike events" />
            ) : strikeEvents.length === 0 ? (
              <div style={{ fontSize: '13px', color: '#72685e', padding: '12px 0' }}>
                No expired-hold strike events recorded in the past 180 days.
              </div>
            ) : (
              <ul style={{ margin: '0 0 12px', paddingLeft: '18px', fontSize: '12px', color: '#52473f' }}>
                {strikeEvents.map((ev) => (
                  <li key={ev.id} style={{ marginBottom: '4px' }}>
                    <strong>{formatDate(ev.occurred_at)}</strong> — {ev.reason}
                  </li>
                ))}
              </ul>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              {onOpenStudent && strikeModalStudent?.id ? (
                <button
                  type="button"
                  className="admin-btn-primary"
                  onClick={() => {
                    const sid = strikeModalStudent.id
                    setStrikeModalStudent(null)
                    onOpenStudent(sid)
                  }}
                >
                  View Student Detail →
                </button>
              ) : <span />}
              <button type="button" className="admin-btn-outline" onClick={() => setStrikeModalStudent(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: Bulk "Remind All" Preview & Confirmation (UC-30 §2.2.3) */}
      {bulkRemindModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Bulk Reminders"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <div style={{ background: '#fff', borderRadius: '12px', padding: '22px', width: '440px', maxWidth: '92vw' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '18px', color: '#241e19' }}>Send Bulk Return Reminders?</h3>
            <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#72685e' }}>
              Scope: <strong>{bulkRemindModal.label}</strong>
            </p>
            <div className="admin-drawer-box" style={{ marginBottom: '16px', fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div>Total distinct borrowers: <strong>{bulkRemindModal.totalStudents}</strong></div>
              <div style={{ color: '#166534' }}>Eligible to send: <strong>{bulkRemindModal.eligible}</strong></div>
              <div style={{ color: '#92400e' }}>Skipped (reminded within 24 hours): <strong>{bulkRemindModal.skipped}</strong></div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="admin-btn-outline"
                disabled={actionLoading}
                onClick={() => setBulkRemindModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-btn-primary"
                disabled={actionLoading || bulkRemindModal.eligible === 0}
                onClick={handleConfirmBulkRemind}
              >
                {actionLoading ? 'Sending...' : `Confirm Send (${bulkRemindModal.eligible})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: Individual Reminder 24h Override Confirmation (UC-30 §2.2.2) */}
      {singleOverrideModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Duplicate Reminder"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <div style={{ background: '#fff', borderRadius: '12px', padding: '22px', width: '420px', maxWidth: '92vw' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '17px', color: '#92400e' }}>Already Reminded Within 24 Hours</h3>
            <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#52473f' }}>
              <strong>{singleOverrideModal.loan.profiles?.full_name}</strong> was already reminded at{' '}
              <strong>{formatDateTime(singleOverrideModal.lastRemindedAt)}</strong>. Send another reminder anyway?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="admin-btn-outline"
                disabled={actionLoading}
                onClick={() => setSingleOverrideModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-btn-primary"
                disabled={actionLoading}
                onClick={() => handleSingleRemind(singleOverrideModal.loan, true)}
              >
                {actionLoading ? 'Sending...' : 'Send Anyway'}
              </button>
            </div>
          </div>
        </div>
      )}

      {actionFeedback && (
        <div className="admin-floating-toast-wrap" role="status" aria-live="polite">
          <div className={`admin-floating-toast ${actionFeedback.type === 'error' ? 'is-error' : 'is-success'}`}>
            <span className="admin-floating-toast-copy">
              {actionFeedback.type === 'error' ? (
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
              <span>{actionFeedback.message}</span>
            </span>
            <button
              type="button"
              className="admin-floating-toast-close"
              aria-label="Dismiss notification"
              onClick={() => setActionFeedback(null)}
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
