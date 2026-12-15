import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate, formatDateTime } from '../../../lib/dateFormat'
import { useSlidingIndicator } from '../../../lib/useSlidingIndicator'
import {
  AdminFilterSelect,
  AdminSearchBar,
  AdminTablePagination,
  AdminTableToolbar,
  formatTableCount,
} from '../components/AdminTableControls'
import { AdminDrawerSkeleton, AdminTableRowSkeleton } from '../components/AdminSkeletons'

const STUDENT_PAGE_SIZE = 15
const MEMBERSHIP_PRICE_VND = 150000
const MEMBERSHIP_DAYS = 365
const STANDARD_MAX_ITEMS = 3
const PREMIUM_MAX_ITEMS = 7
const DAY_MS = 24 * 3600 * 1000

const STATUS_BADGE = {
  active: { cls: 'admin-badge-success', label: 'Active' },
  restricted: { cls: 'admin-badge-warn', label: 'Restricted' },
  inactive: { cls: 'admin-badge-muted', label: 'Inactive' },
  pending_verification: { cls: 'admin-badge-indigo', label: 'Pending' },
}

const LOAN_STATUS_BADGE = {
  awaiting_payment: { cls: 'admin-badge-ready', label: 'Awaiting Payment' },
  payment_failed: { cls: 'admin-badge-danger', label: 'Payment Failed' },
  ready_for_pickup: { cls: 'admin-badge-ready', label: 'Ready for Pickup' },
  borrowed: { cls: 'admin-badge-success', label: 'On Loan' },
  overdue: { cls: 'admin-badge-danger', label: 'Overdue' },
  lost: { cls: 'admin-badge-danger', label: 'Lost' },
  returned: { cls: 'admin-badge-muted', label: 'Returned' },
  cancelled: { cls: 'admin-badge-muted', label: 'Cancelled' },
  expired: { cls: 'admin-badge-muted', label: 'Expired' },
}

const DEACTIVATION_REASONS = [
  'Student graduated',
  'Withdrew from university',
  'Academic suspension / expulsion',
  'Duplicate account',
  'Other',
]

const OPEN_LOAN_STATUSES = ['awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue', 'lost']

function StatusBadge({ status }) {
  const entry = STATUS_BADGE[status] || { cls: 'admin-badge-muted', label: status }
  return <span className={`admin-badge ${entry.cls}`}>{entry.label}</span>
}

function LoanBadge({ status }) {
  const entry = LOAN_STATUS_BADGE[status] || { cls: 'admin-badge-muted', label: status }
  return <span className={`admin-badge ${entry.cls}`}>{entry.label}</span>
}

function initialsOf(name) {
  const parts = String(name || 'ST').trim().split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function csvCell(value) {
  let str = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`
  return `"${str.replaceAll('"', '""')}"`
}

function formatVnd(amount) {
  return `${(Number(amount) || 0).toLocaleString('vi-VN')} đ`
}

export function PeoplePage({ initialStudentId = null, initialStatusFilter = null }) {
  const cachedPeople = getCachedView('admin:people')
  const [students, setStudents] = useState(() => cachedPeople?.students || [])
  const [activeMembershipByUid, setActiveMembershipByUid] = useState(() => cachedPeople?.activeMembershipByUid || {})
  const [unresolvedLostByUid, setUnresolvedLostByUid] = useState(() => cachedPeople?.unresolvedLostByUid || {})
  const [loading, setLoading] = useState(() => cachedPeople === undefined)
  const [errorMessage, setErrorMessage] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  // Filters & sorting
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter || 'all')
  const [tierFilter, setTierFilter] = useState('all')
  const [debtFilter, setDebtFilter] = useState('all') // all | has_debt | clear
  const [strikesFilter, setStrikesFilter] = useState('all') // all | has_strikes | clear
  const [studentSort, setStudentSort] = useState('name_asc') // name_asc | debt_desc | loans_desc | id_asc
  const [studentPage, setStudentPage] = useState(1)

  // Selected student & detail drawer
  const [selectedId, setSelectedId] = useState(initialStudentId)
  const [detailTab, setDetailTab] = useState('loans') // loans | charges | holds | history
  const [detailLoading, setDetailLoading] = useState(false)
  const detailTabsSlider = useSlidingIndicator(detailTab, `${selectedId || ''}:${detailLoading}`)
  const [detail, setDetail] = useState({
    memberships: [],
    loans: [],
    reservations: [],
    charges: [],
    strikes: [],
    auditHistory: [],
  })

  // Action Modals
  const [modal, setModal] = useState(null) // 'inactive' | 'restore' | 'membership' | 'refund_membership'
  const [inactivePreset, setInactivePreset] = useState(DEACTIVATION_REASONS[0])
  const [reasonText, setReasonText] = useState('')
  const [restoreAttested, setRestoreAttested] = useState(false)
  const [memberMethod, setMemberMethod] = useState('cash')
  const [memberNotes, setMemberNotes] = useState('')
  const [refundReasonCode, setRefundReasonCode] = useState('cancellation')
  const [modalError, setModalError] = useState(null)
  const [modalAttempted, setModalAttempted] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const closeModal = () => {
    setModal(null)
    setModalError(null)
    setModalAttempted(false)
  }

  useEffect(() => {
    if (!feedback) return undefined
    const timer = window.setTimeout(() => setFeedback(null), 4500)
    return () => window.clearTimeout(timer)
  }, [feedback])

  const loadDirectory = useCallback(async ({ showSkeleton = false } = {}) => {
    if (showSkeleton || getCachedView('admin:people') === undefined) setLoading(true)
    setErrorMessage(null)
    try {
      const currentNow = Date.now()
      const nowIso = new Date(currentNow).toISOString()
      const [{ data: profData, error: profErr }, { data: memData, error: memErr }, { data: lostData, error: lostErr }] = await Promise.all([
        supabase
          .from('profiles')
          .select(
            'id, role, status, full_name, email, student_id, faculty, phone, debt_outstanding, active_items, reservation_ban_until, reservation_strikes, created_at',
          )
          .eq('role', 'student')
          .order('full_name', { ascending: true }),
        supabase
          .from('memberships')
          .select('id, uid, plan_name, price_paid, receipt_id, max_items, start_date, end_date, terminated_at')
          .is('terminated_at', null)
          .gt('end_date', nowIso)
          .order('end_date', { ascending: false }),
        supabase
          .from('loan_items')
          .select('uid')
          .eq('status', 'lost')
          .is('lost_resolved_at', null),
      ])

      if (profErr) throw profErr
      if (memErr) throw memErr
      if (lostErr) throw lostErr

      const memMap = {}
      for (const m of memData || []) {
        if (!memMap[m.uid]) memMap[m.uid] = m
      }

      const lostMap = {}
      for (const row of lostData || []) {
        lostMap[row.uid] = (lostMap[row.uid] || 0) + 1
      }

      const nextStudents = profData || []
      setCachedView('admin:people', { students: nextStudents, activeMembershipByUid: memMap, unresolvedLostByUid: lostMap })
      setNowMs(currentNow)
      setStudents(nextStudents)
      setActiveMembershipByUid(memMap)
      setUnresolvedLostByUid(lostMap)
    } catch (err) {
      setErrorMessage(err?.message || 'Unable to load student directory.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadDirectory()
  }, [loadDirectory])

  const loadStudentDetail = useCallback(async (studentId, logView = false) => {
    if (!studentId) return
    setDetailLoading(true)
    try {
      if (logView) {
        api.invoke('log-student-view', { student_id: studentId }).catch(() => {})
      }

      const [
        { data: memberships },
        { data: loans },
        { data: reservations },
        { data: charges },
        { data: strikes },
        { data: auditHistory },
      ] = await Promise.all([
        supabase
          .from('memberships')
          .select('id, plan_name, price_paid, receipt_id, max_items, renewals_per_loan, can_reserve, start_date, end_date, terminated_at, created_at')
          .eq('uid', studentId)
          .order('end_date', { ascending: false }),
        supabase
          .from('loan_items')
          .select('id, status, due_at, handover_at, returned_at, lost_resolved_at, created_at, books ( title ), copies ( barcode )')
          .eq('uid', studentId)
          .order('created_at', { ascending: false })
          .limit(30),
        supabase
          .from('reservations')
          .select('id, status, queue_position, hold_until, created_at, books ( title )')
          .eq('uid', studentId)
          .in('status', ['waiting', 'ready_for_pickup'])
          .order('created_at', { ascending: false }),
        supabase
          .from('charges')
          .select('id, type, amount, status, notes, created_at')
          .eq('uid', studentId)
          .eq('status', 'unpaid')
          .order('created_at', { ascending: false }),
        supabase
          .from('reservation_strike_events')
          .select('id, reason, occurred_at')
          .eq('uid', studentId)
          .order('occurred_at', { ascending: false })
          .limit(10),
        supabase
          .from('audit_logs')
          .select('id, action, after, at')
          .eq('entity_id', studentId)
          .in('action', ['set_student_inactive', 'restore_student', 'counter_membership'])
          .order('at', { ascending: false })
          .limit(15),
      ])

      setNowMs(Date.now())
      setDetail({
        memberships: memberships || [],
        loans: loans || [],
        reservations: reservations || [],
        charges: charges || [],
        strikes: strikes || [],
        auditHistory: auditHistory || [],
      })
    } catch (err) {
      setErrorMessage(err?.message || 'Unable to load student details.')
    } finally {
      setDetailLoading(false)
    }
  }, [])

  const handleSelectStudent = (studentId) => {
    setSelectedId(studentId)
    setDetailTab('loans')
    setFeedback(null)
    loadStudentDetail(studentId, true)
  }

  useEffect(() => {
    if (initialStudentId) {
      setSelectedId(initialStudentId)
      loadStudentDetail(initialStudentId, true)
    }
  }, [initialStudentId, loadStudentDetail])

  useEffect(() => {
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter)
      setStudentPage(1)
    }
  }, [initialStatusFilter])

  // Directory KPI counts
  const isReadyToRestore = useCallback(
    (s) => s.status === 'restricted' && Number(s.debt_outstanding || 0) === 0 && !unresolvedLostByUid[s.id],
    [unresolvedLostByUid],
  )
  const readyToRestoreStudents = useMemo(
    () => students.filter(isReadyToRestore),
    [students, isReadyToRestore],
  )
  const readyToRestoreCount = readyToRestoreStudents.length
  const activeCount = students.filter((s) => s.status === 'active').length
  const restrictedCount = students.filter((s) => s.status === 'restricted').length
  const inactiveCount = students.filter((s) => s.status === 'inactive').length
  const pendingCount = students.filter((s) => s.status === 'pending_verification').length
  const activeMembershipsCount = students.filter((s) => Boolean(activeMembershipByUid[s.id])).length
  const withDebtCount = students.filter((s) => Number(s.debt_outstanding || 0) > 0).length

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = students.filter((s) => {
      if (statusFilter === 'ready_to_restore') {
        if (!isReadyToRestore(s)) return false
      } else if (statusFilter !== 'all' && s.status !== statusFilter) {
        return false
      }
      const isMember = Boolean(activeMembershipByUid[s.id])
      if (tierFilter === 'member' && !isMember) return false
      if (tierFilter === 'standard' && isMember) return false
      const debt = Number(s.debt_outstanding || 0)
      if (debtFilter === 'has_debt' && debt <= 0) return false
      if (debtFilter === 'clear' && debt > 0) return false
      const strikes = Number(s.reservation_strikes || 0)
      if (strikesFilter === 'has_strikes' && strikes <= 0) return false
      if (strikesFilter === 'clear' && strikes > 0) return false
      if (!q) return true
      return (
        s.full_name?.toLowerCase().includes(q) ||
        s.student_id?.toLowerCase().includes(q) ||
        s.email?.toLowerCase().includes(q) ||
        s.faculty?.toLowerCase().includes(q)
      )
    })
    return [...list].sort((a, b) => {
      if (studentSort === 'name_desc') return String(b.full_name || '').localeCompare(String(a.full_name || ''))
      if (studentSort === 'strikes_desc') {
        const diff = Number(b.reservation_strikes || 0) - Number(a.reservation_strikes || 0)
        return diff !== 0 ? diff : String(a.full_name || '').localeCompare(String(b.full_name || ''))
      }
      if (studentSort === 'debt_desc') return Number(b.debt_outstanding || 0) - Number(a.debt_outstanding || 0)
      if (studentSort === 'loans_desc') return Number(b.active_items || 0) - Number(a.active_items || 0)
      if (studentSort === 'status_asc') {
        const order = { restricted: 0, active: 1, pending_verification: 2, inactive: 3 }
        const diff = (order[a.status] ?? 9) - (order[b.status] ?? 9)
        return diff !== 0 ? diff : String(a.full_name || '').localeCompare(String(b.full_name || ''))
      }
      if (studentSort === 'tier_desc') {
        const diff = (activeMembershipByUid[b.id] ? 1 : 0) - (activeMembershipByUid[a.id] ? 1 : 0)
        return diff !== 0 ? diff : String(a.full_name || '').localeCompare(String(b.full_name || ''))
      }
      if (studentSort === 'faculty_asc') {
        const diff = String(a.faculty || '').localeCompare(String(b.faculty || ''))
        return diff !== 0 ? diff : String(a.full_name || '').localeCompare(String(b.full_name || ''))
      }
      if (studentSort === 'id_asc') return String(a.student_id || '').localeCompare(String(b.student_id || ''))
      return String(a.full_name || '').localeCompare(String(b.full_name || ''))
    })
  }, [students, activeMembershipByUid, isReadyToRestore, search, statusFilter, tierFilter, debtFilter, strikesFilter, studentSort])

  const studentTotalPages = Math.max(1, Math.ceil(filteredStudents.length / STUDENT_PAGE_SIZE))
  const safeStudentPage = Math.min(studentPage, studentTotalPages)
  const visibleStudents = filteredStudents.slice(
    (safeStudentPage - 1) * STUDENT_PAGE_SIZE,
    safeStudentPage * STUDENT_PAGE_SIZE,
  )

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedId) || null,
    [students, selectedId],
  )

  const currentMembership = useMemo(
    () => detail.memberships.find((m) => !m.terminated_at && new Date(m.end_date).getTime() > nowMs) || null,
    [detail.memberships, nowMs],
  )

  const activeLoans = useMemo(
    () => detail.loans.filter((l) => OPEN_LOAN_STATUSES.includes(l.status)),
    [detail.loans],
  )

  const openLoansCount = activeLoans.length
  const readyReservationsCount = detail.reservations.filter((r) => r.status === 'ready_for_pickup').length
  const waitingReservationsCount = detail.reservations.filter((r) => r.status === 'waiting').length
  const unpaidDebtTotal = detail.charges.reduce((sum, c) => sum + (Number(c.amount) || 0), 0)
  const unresolvedLostCount = detail.loans.filter((l) => l.status === 'lost' && !l.lost_resolved_at).length

  const maxItems = currentMembership?.max_items || (currentMembership ? PREMIUM_MAX_ITEMS : STANDARD_MAX_ITEMS)
  const quotaUsed = Number(selectedStudent?.active_items ?? openLoansCount)
  const quotaRemaining = Math.max(0, maxItems - quotaUsed)
  const isBanned = Boolean(
    selectedStudent?.reservation_ban_until && new Date(selectedStudent.reservation_ban_until).getTime() > nowMs,
  )
  const membershipDaysLeft = currentMembership
    ? Math.max(0, Math.ceil((new Date(currentMembership.end_date).getTime() - nowMs) / DAY_MS))
    : 0

  // Chronological account history (tier changes, status actions, strikes)
  const timelineEvents = useMemo(() => {
    const items = []
    for (const m of detail.memberships) {
      items.push({
        id: `m-start-${m.id}`,
        at: m.created_at || m.start_date,
        tone: 'info',
        title: `${m.plan_name} activated`,
        detail: `${formatVnd(m.price_paid)} · ${formatDate(m.start_date)} → ${formatDate(m.end_date)}`,
      })
      if (m.terminated_at) {
        items.push({
          id: `m-term-${m.id}`,
          at: m.terminated_at,
          tone: 'danger',
          title: `${m.plan_name} terminated & refunded`,
          detail: `Reverted to Standard tier`,
        })
      }
    }
    for (const ev of detail.auditHistory) {
      const labelMap = {
        set_student_inactive: 'Account set to Inactive',
        restore_student: 'Account restored to Active',
        counter_membership: 'Counter membership recorded',
      }
      items.push({
        id: `a-${ev.id}`,
        at: ev.at,
        tone: ev.action === 'set_student_inactive' ? 'danger' : ev.action === 'restore_student' ? 'success' : 'neutral',
        title: labelMap[ev.action] || ev.action.replaceAll('_', ' '),
        detail: ev.after?.reason || ev.after?.note || '',
      })
    }
    for (const st of detail.strikes) {
      items.push({
        id: `s-${st.id}`,
        at: st.occurred_at,
        tone: 'warn',
        title: 'Reservation no-show strike',
        detail: st.reason,
      })
    }
    return items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
  }, [detail.memberships, detail.auditHistory, detail.strikes])

  const canDeactivate = Boolean(
    selectedStudent &&
      selectedStudent.status !== 'inactive' &&
      openLoansCount === 0 &&
      readyReservationsCount === 0 &&
      unpaidDebtTotal === 0,
  )

  const canRestore = Boolean(
    selectedStudent &&
      (selectedStudent.status === 'inactive' ||
        (selectedStudent.status === 'restricted' && unpaidDebtTotal === 0 && unresolvedLostCount === 0)),
  )

  const canRenewOrPurchaseMembership = Boolean(
    selectedStudent &&
      selectedStudent.status === 'active' &&
      (!currentMembership || membershipDaysLeft <= 30),
  )

  const refreshAll = async (studentId) => {
    await loadDirectory()
    if (studentId) await loadStudentDetail(studentId, false)
  }

  const handleExportCsv = () => {
    const headers = ['Full Name', 'Student ID', 'Email', 'Faculty', 'Phone', 'Tier', 'Active Loans', 'Debt (VND)', 'Strikes', 'Status']
    const rows = filteredStudents.map((s) => {
      const mem = activeMembershipByUid[s.id]
      const limit = mem?.max_items || (mem ? PREMIUM_MAX_ITEMS : STANDARD_MAX_ITEMS)
      return [
        s.full_name || '',
        s.student_id || '',
        s.email || '',
        s.faculty || '',
        s.phone || '',
        mem ? 'Premium' : 'Standard',
        `${Number(s.active_items || 0)}/${limit}`,
        Number(s.debt_outstanding || 0),
        Number(s.reservation_strikes || 0),
        s.status || '',
      ]
        .map(csvCell)
        .join(',')
    })
    const content = `\uFEFF${[headers.map(csvCell).join(','), ...rows].join('\n')}`
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `shelfhelp-students-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    setFeedback({ type: 'success', message: `Exported ${filteredStudents.length} student records to CSV.` })
  }

  const handleSetInactive = async (e) => {
    e.preventDefault()
    if (!selectedStudent || !canDeactivate) return
    const trimmedNotes = reasonText.trim()
    if (inactivePreset === 'Other' && !trimmedNotes) {
      setModalAttempted(true)
      setModalError('Please enter staff notes when "Other" is selected as the deactivation reason.')
      return
    }
    const combinedReason =
      inactivePreset === 'Other'
        ? trimmedNotes
        : trimmedNotes
          ? `${inactivePreset}: ${trimmedNotes}`
          : inactivePreset
    if (!combinedReason) {
      setModalAttempted(true)
      setModalError('Please select a deactivation reason before continuing.')
      return
    }

    setSubmitting(true)
    setModalError(null)
    setFeedback(null)
    try {
      const res = await api.invoke('set-student-inactive', {
        student_id: selectedStudent.id,
        reason: combinedReason,
      })
      closeModal()
      setReasonText('')
      setFeedback({ type: 'success', message: res.message || 'Student account set to Inactive.' })
      await refreshAll(selectedStudent.id)
    } catch (err) {
      const message = err.message || 'Unable to set student inactive.'
      setModalError(message)
      setFeedback({ type: 'error', message })
    } finally {
      setSubmitting(false)
    }
  }

  const handleRestore = async (e) => {
    e.preventDefault()
    if (!selectedStudent || !canRestore) return
    const missingAttestation = !restoreAttested
    const missingNote = !reasonText.trim()
    if (missingAttestation || missingNote) {
      setModalAttempted(true)
      if (missingAttestation && missingNote) {
        setModalError('Please confirm Staff Verification and enter a verification note before restoring this account.')
      } else if (missingAttestation) {
        setModalError('Please check Staff Verification before restoring this account.')
      } else {
        setModalError('Please enter a verification note before restoring this account.')
      }
      return
    }

    setSubmitting(true)
    setModalError(null)
    setFeedback(null)
    try {
      const res = await api.invoke('restore-student', {
        student_id: selectedStudent.id,
        note: reasonText.trim(),
      })
      closeModal()
      setReasonText('')
      setRestoreAttested(false)
      setFeedback({ type: 'success', message: res.message || 'Student account restored to Active.' })
      window.dispatchEvent(new CustomEvent('shelfhelp:restore-queue-updated'))
      await refreshAll(selectedStudent.id)
    } catch (err) {
      const message = err.message || 'Unable to restore student.'
      setModalError(message)
      setFeedback({ type: 'error', message })
    } finally {
      setSubmitting(false)
    }
  }

  const handleCounterMembership = async (e) => {
    e.preventDefault()
    if (!selectedStudent) return
    setSubmitting(true)
    setModalError(null)
    setFeedback(null)
    try {
      const res = await api.invoke('counter-membership', {
        student_id: selectedStudent.id,
        method: memberMethod,
        notes: memberNotes.trim() || null,
      })
      closeModal()
      setMemberNotes('')
      setFeedback({ type: 'success', message: res.message || 'Counter membership activated.' })
      await refreshAll(selectedStudent.id)
    } catch (err) {
      const message = err.message || 'Unable to register counter membership.'
      setModalError(message)
      setFeedback({ type: 'error', message })
    } finally {
      setSubmitting(false)
    }
  }

  const handleRefundMembership = async (e) => {
    e.preventDefault()
    if (!selectedStudent || !currentMembership?.receipt_id) return
    if (!reasonText.trim()) {
      setModalAttempted(true)
      setModalError('Please enter a staff audit justification before terminating this membership.')
      return
    }
    setSubmitting(true)
    setModalError(null)
    setFeedback(null)
    try {
      const res = await api.invoke('reverse-receipt', {
        receipt_id: currentMembership.receipt_id,
        reason_code: refundReasonCode,
        notes: reasonText.trim(),
      })
      closeModal()
      setReasonText('')
      setFeedback({ type: 'success', message: res.message || 'Membership refunded and terminated.' })
      await refreshAll(selectedStudent.id)
    } catch (err) {
      const message = err.message || 'Unable to refund membership.'
      setModalError(message)
      setFeedback({ type: 'error', message })
    } finally {
      setSubmitting(false)
    }
  }

  const inactiveBlockersCount =
    (openLoansCount > 0 ? 1 : 0) + (unpaidDebtTotal > 0 ? 1 : 0) + (readyReservationsCount > 0 ? 1 : 0)
  const restoreBlockersCount =
    (unresolvedLostCount > 0 ? 1 : 0) + (unpaidDebtTotal > 0 ? 1 : 0)

  return (
    <div className="admin-ledger-page">
      <div className="admin-page-title-row">
        <div>
          <h1 className="admin-page-title">Student Accounts</h1>
          <div className="admin-page-desc">
            Patron directory, borrowing quotas, memberships, and account standing.
          </div>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            background: 'var(--error-red-bg-strong)',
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

      {/* 3 Summary KPI Cards (synced with Dashboard / Circulation / Queues) */}
      <div className="admin-kpi-grid admin-kpi-grid-3">
        <div className="admin-kpi-card">
          <div className="admin-kpi-top">
            <div className="admin-kpi-label">Total Patrons</div>
          </div>
          <div className="admin-kpi-bottom">
            <div className="admin-kpi-value">{students.length.toLocaleString('vi-VN')}</div>
            <span className="admin-kpi-sub">{activeCount} active</span>
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-top">
            <div className="admin-kpi-label">Active Memberships</div>
          </div>
          <div className="admin-kpi-bottom">
            <div className="admin-kpi-value">{activeMembershipsCount.toLocaleString('vi-VN')}</div>
            <span className="admin-kpi-sub">
              {students.length > 0 ? `${Math.round((activeMembershipsCount / students.length) * 100)}% of patrons` : '0% of patrons'}
            </span>
          </div>
        </div>

        <div className="admin-kpi-card">
          <div className="admin-kpi-top">
            <div className="admin-kpi-label">Restricted Accounts</div>
          </div>
          <div className="admin-kpi-bottom">
            <div className="admin-kpi-value" style={{ color: restrictedCount > 0 ? 'var(--error-red)' : '#241e19' }}>
              {restrictedCount.toLocaleString('vi-VN')}
            </div>
            {readyToRestoreCount > 0 ? (
              <button
                type="button"
                className="admin-kpi-action-sub"
                onClick={() => { setStatusFilter('ready_to_restore'); setStudentPage(1) }}
              >
                <span className="admin-notification-dot" aria-hidden="true" />
                {readyToRestoreCount} ready to restore
              </button>
            ) : (
              <span className="admin-kpi-sub">
                {withDebtCount > 0 ? `${withDebtCount} with debt` : 'all clear'}
              </span>
            )}
          </div>
        </div>
      </div>

      {readyToRestoreCount > 0 && (
        <div className="admin-restore-queue-banner" role="status">
          <div className="admin-restore-queue-copy">
            <span className="admin-notification-dot" aria-hidden="true" />
            <span>
              <strong>{readyToRestoreCount} {readyToRestoreCount === 1 ? 'restricted account is' : 'restricted accounts are'} ready to restore.</strong>{' '}
              All fines and lost-book cases are settled — verify and restore access.
            </span>
          </div>
          <div className="admin-restore-queue-actions">
            {readyToRestoreStudents.slice(0, 3).map((s) => (
              <button
                key={s.id}
                type="button"
                className="admin-restore-queue-chip"
                onClick={() => handleSelectStudent(s.id)}
              >
                {s.full_name}
              </button>
            ))}
            {statusFilter !== 'ready_to_restore' && (
              <button
                type="button"
                className="admin-restore-queue-view"
                onClick={() => { setStatusFilter('ready_to_restore'); setStudentPage(1) }}
              >
                View queue ({readyToRestoreCount})
              </button>
            )}
          </div>
        </div>
      )}

      <AdminSearchBar
        value={search}
        onChange={(val) => { setSearch(val); setStudentPage(1) }}
        onLookup={loadDirectory}
        onClear={() => { setSearch(''); setStudentPage(1) }}
        onScan={(code) => { setSearch(code); setStudentPage(1) }}
        onExport={handleExportCsv}
        exportLabel="Batch Export"
        placeholder="Search name, student ID, email, faculty..."
        scanTitle="Scan student ID barcode"
      />

      <div className="admin-filter-row">
        <div className="admin-filter-tabs">
          {[
            ['all', 'All', students.length, false],
            ['ready_to_restore', 'Ready to Restore', readyToRestoreCount, readyToRestoreCount > 0],
            ['active', 'Active', activeCount, false],
            ['restricted', 'Restricted', restrictedCount, false],
            ['inactive', 'Inactive', inactiveCount, false],
            ['pending_verification', 'Pending', pendingCount, false],
          ].map(([key, label, count, showDot]) => (
            <button
              key={key}
              type="button"
              className={`admin-pill-btn ${statusFilter === key ? 'active' : ''}`}
              onClick={() => { setStatusFilter(key); setStudentPage(1) }}
            >
              {showDot && <span className="admin-notification-dot" aria-hidden="true" />}
              {label} <span className="admin-pill-count">{count}</span>
            </button>
          ))}
        </div>

        <div className="admin-filter-row-group">
          <AdminFilterSelect value={tierFilter} onChange={(e) => { setTierFilter(e.target.value); setStudentPage(1) }} ariaLabel="Filter tier">
            <option value="all">Tier: All</option>
            <option value="member">Premium</option>
            <option value="standard">Standard</option>
          </AdminFilterSelect>
          <AdminFilterSelect value={debtFilter} onChange={(e) => { setDebtFilter(e.target.value); setStudentPage(1) }} ariaLabel="Filter debt">
            <option value="all">Debt: All</option>
            <option value="has_debt">Has Debt</option>
            <option value="clear">No Debt</option>
          </AdminFilterSelect>
          <AdminFilterSelect value={strikesFilter} onChange={(e) => { setStrikesFilter(e.target.value); setStudentPage(1) }} ariaLabel="Filter strikes">
            <option value="all">Strikes: All</option>
            <option value="has_strikes">Has Strikes</option>
            <option value="clear">0 Strikes</option>
          </AdminFilterSelect>
        </div>
      </div>

      <div className={`admin-work-layout ${selectedStudent ? '' : 'admin-work-layout-single'}`}>
        {/* Left: Student Directory Table */}
        <div className="admin-table-container">
          <AdminTableToolbar
            meta={formatTableCount(filteredStudents.length, 'student', 'students', students.length)}
            sort={{
              type: 'select',
              value: studentSort,
              onChange: (e) => { setStudentSort(e.target.value); setStudentPage(1) },
              ariaLabel: 'Sort students',
              options: [
                { value: 'name_asc', label: 'Sort: Name A→Z' },
                { value: 'name_desc', label: 'Sort: Name Z→A' },
                { value: 'strikes_desc', label: 'Sort: Most Strikes' },
                { value: 'debt_desc', label: 'Sort: Highest Debt' },
                { value: 'loans_desc', label: 'Sort: Active Loans' },
                { value: 'status_asc', label: 'Sort: Status' },
                { value: 'tier_desc', label: 'Sort: Premium First' },
                { value: 'id_asc', label: 'Sort: Student ID' },
                { value: 'faculty_asc', label: 'Sort: Faculty A→Z' },
              ],
            }}
            onRefresh={() => loadDirectory({ showSkeleton: true })}
            refreshDisabled={loading}
          />

          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Student &amp; ID</th>
                  <th>Email &amp; Faculty</th>
                  <th>Tier</th>
                  <th>Active Loans</th>
                  <th>Debt</th>
                  <th>Strikes</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <AdminTableRowSkeleton colSpan={7} rows={6} label="Loading student directory" />
                ) : filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: '28px', textAlign: 'center', color: '#6e665e' }}>
                      {errorMessage
                        ? 'Unable to load student accounts. Please retry.'
                        : 'No student accounts match your filters.'}
                    </td>
                  </tr>
                ) : (
                  visibleStudents.map((s) => {
                    const mem = activeMembershipByUid[s.id]
                    const isSel = selectedId === s.id
                    const limit = mem?.max_items || (mem ? PREMIUM_MAX_ITEMS : STANDARD_MAX_ITEMS)
                    const activeItems = Number(s.active_items || 0)
                    const strikes = Number(s.reservation_strikes || 0)
                    const rowBanned = Boolean(
                      s.reservation_ban_until && new Date(s.reservation_ban_until).getTime() > nowMs,
                    )
                    return (
                      <tr
                        key={s.id}
                        className={isSel ? 'selected' : ''}
                        onClick={() => handleSelectStudent(s.id)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td>
                          <div style={{ fontWeight: 700, color: '#241e19' }}>{s.full_name}</div>
                          <div style={{ fontSize: '12px', color: '#72685e' }}>
                            {s.student_id || 'No ID'}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontSize: '13px', color: '#241e19' }}>{s.email || '—'}</div>
                          {s.faculty && (
                            <div style={{ fontSize: '12px', color: '#72685e' }}>{s.faculty}</div>
                          )}
                        </td>
                        <td>
                          <span className={mem ? 'admin-badge-premium' : 'admin-badge admin-badge-indigo'}>
                            {mem ? 'Premium' : 'Standard'}
                          </span>
                        </td>
                        <td style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: activeItems >= limit ? '#b45309' : '#241e19', whiteSpace: 'nowrap' }}>
                          {activeItems} / {limit}
                        </td>
                        <td style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: Number(s.debt_outstanding) > 0 ? 'var(--error-red)' : '#241e19', whiteSpace: 'nowrap' }}>
                          {formatVnd(s.debt_outstanding)}
                        </td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                          <div style={{ fontWeight: 700, color: rowBanned || strikes >= 3 ? 'var(--error-red)' : strikes > 0 ? '#92400e' : '#72685e' }}>
                            {strikes}
                          </div>
                          {rowBanned && (
                            <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--error-red)' }}>Banned</div>
                          )}
                        </td>
                        <td>
                          <StatusBadge status={s.status} />
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>

          {!loading && (
            <AdminTablePagination
              page={safeStudentPage}
              total={filteredStudents.length}
              pageSize={STUDENT_PAGE_SIZE}
              noun="student"
              pluralNoun="students"
              onPageChange={setStudentPage}
            />
          )}
        </div>

        {/* Right: Student Detail Drawer */}
        {selectedStudent && (
          <aside className="admin-drawer" aria-label="Student detail">
            {/* Unified Header */}
            <div className="people-detail-header">
              <div className="people-detail-top">
                <div className="people-detail-identity">
                  <span className="people-avatar" aria-hidden="true">{initialsOf(selectedStudent.full_name)}</span>
                  <div style={{ minWidth: 0 }}>
                    <h2 className="people-detail-name">{selectedStudent.full_name}</h2>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
                      {selectedStudent.student_id && (
                        <span className="admin-table-barcode">{selectedStudent.student_id}</span>
                      )}
                      <StatusBadge status={selectedStudent.status} />
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="admin-drawer-close"
                  title="Close panel"
                  aria-label="Close detail panel"
                  onClick={() => setSelectedId(null)}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="people-contact-grid">
                <div className="people-contact-item">
                  <span className="people-contact-label">Email</span>
                  <span className="people-contact-val" title={selectedStudent.email || ''}>{selectedStudent.email || '—'}</span>
                </div>
                <div className="people-contact-item">
                  <span className="people-contact-label">Phone</span>
                  <span className="people-contact-val">{selectedStudent.phone || '—'}</span>
                </div>
                <div className="people-contact-item">
                  <span className="people-contact-label">Faculty</span>
                  <span className="people-contact-val" title={selectedStudent.faculty || ''}>{selectedStudent.faculty || '—'}</span>
                </div>
                <div className="people-contact-item">
                  <span className="people-contact-label">Joined</span>
                  <span className="people-contact-val">{selectedStudent.created_at ? formatDate(selectedStudent.created_at) : '—'}</span>
                </div>
              </div>
            </div>

            {detailLoading ? (
              <AdminDrawerSkeleton blocks={3} label="Loading student record" />
            ) : (
              <>
                {/* Borrowing Quota Allocation */}
                <div className="admin-drawer-box">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px' }}>
                    <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#241e19' }}>Borrowing quota</span>
                    <span style={{ fontSize: '12.5px', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: selectedStudent.status === 'restricted' ? 'var(--error-red)' : '#6e472a' }}>
                      {quotaUsed} of {maxItems} on loan
                    </span>
                  </div>
                  <div
                    className="people-quota-segments"
                    style={{ gridTemplateColumns: `repeat(${maxItems}, minmax(0, 1fr))` }}
                  >
                    {Array.from({ length: maxItems }, (_, i) => (
                      <span
                        key={i}
                        className={`people-quota-seg ${
                          selectedStudent.status === 'restricted'
                            ? 'restricted'
                            : i < quotaUsed
                              ? 'filled'
                              : ''
                        }`}
                      />
                    ))}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#72685e' }}>
                    <span>Loan period: {currentMembership ? '7 or 14 days' : '7 days'}</span>
                    <span>
                      {selectedStudent.status === 'restricted'
                        ? 'Borrowing paused'
                        : `${quotaRemaining} ${quotaRemaining === 1 ? 'slot' : 'slots'} remaining`}
                    </span>
                  </div>
                </div>

                {/* Membership Status Card */}
                <div className="admin-drawer-box">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                        <span className={currentMembership ? 'admin-badge-premium' : 'admin-badge admin-badge-indigo'}>
                          {currentMembership ? 'Premium' : 'Standard'}
                        </span>
                        {currentMembership && (
                          <span style={{ fontSize: '12px', fontWeight: 600, color: '#72685e' }}>
                            {membershipDaysLeft}d left
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#241e19' }}>
                        {currentMembership ? currentMembership.plan_name : 'Standard Reader Tier'}
                      </div>
                      <div style={{ fontSize: '12px', color: '#72685e', marginTop: '2px' }}>
                        {currentMembership
                          ? `Valid until ${formatDate(currentMembership.end_date)} · 2 renewals · reservations enabled`
                          : '3 concurrent loans · 7 days · 1 renewal'}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="admin-btn-primary"
                      style={{ flex: 1, justifyContent: 'center' }}
                      disabled={!canRenewOrPurchaseMembership}
                      title={
                        selectedStudent.status !== 'active'
                          ? 'Account must be Active to register membership'
                          : !canRenewOrPurchaseMembership
                            ? 'Renewal opens within 30 days of current expiry'
                            : 'Register or renew Academic Year Premium at counter'
                      }
                      onClick={() => {
                        setMemberMethod('cash')
                        setMemberNotes('')
                        setModalError(null)
                        setModalAttempted(false)
                        setModal('membership')
                      }}
                    >
                      {currentMembership ? 'Renew Membership' : 'Register Premium'}
                    </button>
                    {currentMembership?.receipt_id && (
                      <button
                        type="button"
                        className="admin-btn-outline"
                        style={{ borderColor: 'var(--error-red-soft-border)', color: 'var(--error-red)' }}
                        onClick={() => {
                          setRefundReasonCode('cancellation')
                          setReasonText('')
                          setModalError(null)
                          setModalAttempted(false)
                          setModal('refund_membership')
                        }}
                      >
                        Refund &amp; Terminate
                      </button>
                    )}
                  </div>
                </div>

                {/* Current Debt + Strikes tiles */}
                <div className="people-stat-pair">
                  <div className="people-stat-tile">
                    <span className="people-stat-label">Current Debt</span>
                    <span className="people-stat-val" style={{ color: unpaidDebtTotal > 0 ? 'var(--error-red)' : '#166534' }}>
                      {formatVnd(unpaidDebtTotal)}
                    </span>
                    <span style={{ fontSize: '12px', color: '#72685e' }}>
                      {detail.charges.length === 0 ? 'All settled' : `${detail.charges.length} unpaid ${detail.charges.length === 1 ? 'charge' : 'charges'}`}
                    </span>
                  </div>
                  <div className="people-stat-tile">
                    <span className="people-stat-label">Strikes</span>
                    <span className="people-stat-val" style={{ color: isBanned || Number(selectedStudent.reservation_strikes || 0) >= 3 ? 'var(--error-red)' : '#241e19' }}>
                      {Number(selectedStudent.reservation_strikes || 0)}
                    </span>
                    <span style={{ fontSize: '12px', color: isBanned ? 'var(--error-red)' : '#72685e', fontWeight: isBanned ? 600 : 400 }}>
                      {isBanned ? `Banned until ${formatDate(selectedStudent.reservation_ban_until)}` : 'No active ban'}
                    </span>
                  </div>
                </div>

                {/* 4-Tab Activity Section */}
                <div>
                  <div className="people-detail-tabs has-ink" role="tablist" ref={detailTabsSlider.containerRef}>
                    <span className="admin-tab-ink" ref={detailTabsSlider.indicatorRef} aria-hidden="true" />
                    {[
                      ['loans', `Loans (${activeLoans.length})`],
                      ['charges', `Fines (${detail.charges.length})`],
                      ['holds', `Holds (${detail.reservations.length})`],
                      ['history', `History (${timelineEvents.length})`],
                    ].map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={detailTab === key}
                        className={`people-detail-tab ${detailTab === key ? 'active' : ''}`}
                        onClick={() => setDetailTab(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="people-activity-list">
                    {detailTab === 'loans' && (
                      detail.loans.length === 0 ? (
                        <div style={{ fontSize: '12.5px', color: '#8c827a', padding: '6px 2px' }}>No loans on record.</div>
                      ) : (
                        detail.loans.slice(0, 10).map((l) => (
                          <div key={l.id} className="people-activity-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                              <strong style={{ color: '#241e19', lineHeight: 1.35 }}>{l.books?.title || 'Book'}</strong>
                              <LoanBadge status={l.status} />
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '12px', color: '#72685e' }}>
                              {l.copies?.barcode && <span className="admin-table-barcode">{l.copies.barcode}</span>}
                              {l.due_at && <span>Due {formatDate(l.due_at)}</span>}
                              {l.returned_at && <span>· Returned {formatDate(l.returned_at)}</span>}
                            </div>
                          </div>
                        ))
                      )
                    )}

                    {detailTab === 'charges' && (
                      detail.charges.length === 0 ? (
                        <div style={{ fontSize: '12.5px', color: '#8c827a', padding: '6px 2px' }}>No unpaid charges or fines.</div>
                      ) : (
                        detail.charges.map((c) => (
                          <div key={c.id} className="people-activity-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                              <strong style={{ color: 'var(--error-red)' }}>{formatVnd(c.amount)}</strong>
                              <span className="admin-badge admin-badge-danger">{c.type}</span>
                            </div>
                            <div style={{ fontSize: '12px', color: '#52473f' }}>{c.notes || 'Unpaid balance'}</div>
                            <div style={{ fontSize: '12px', color: '#8c827a' }}>{formatDateTime(c.created_at)}</div>
                          </div>
                        ))
                      )
                    )}

                    {detailTab === 'holds' && (
                      detail.reservations.length === 0 ? (
                        <div style={{ fontSize: '12.5px', color: '#8c827a', padding: '6px 2px' }}>No active queue reservations or pickup holds.</div>
                      ) : (
                        detail.reservations.map((r) => (
                          <div key={r.id} className="people-activity-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                              <strong style={{ color: '#241e19' }}>{r.books?.title || 'Book'}</strong>
                              <span className={`admin-badge ${r.status === 'ready_for_pickup' ? 'admin-badge-ready' : 'admin-badge-info'}`}>
                                {r.status === 'ready_for_pickup' ? 'Ready for Pickup' : `Waiting #${r.queue_position || 1}`}
                              </span>
                            </div>
                            <div style={{ fontSize: '12px', color: '#72685e' }}>
                              {r.hold_until ? `Hold expires ${formatDateTime(r.hold_until)}` : `Joined ${formatDate(r.created_at)}`}
                            </div>
                          </div>
                        ))
                      )
                    )}

                    {detailTab === 'history' && (
                      timelineEvents.length === 0 ? (
                        <div style={{ fontSize: '12.5px', color: '#8c827a', padding: '6px 2px' }}>
                          No tier changes, status updates, or strikes recorded yet.
                        </div>
                      ) : (
                        timelineEvents.map((ev) => (
                          <div key={ev.id} className="people-activity-card">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                              <strong style={{ color: ev.tone === 'danger' ? 'var(--error-red-hover)' : ev.tone === 'warn' ? '#92400e' : '#241e19' }}>
                                {ev.title}
                              </strong>
                              <span style={{ fontSize: '12px', color: '#8c827a', whiteSpace: 'nowrap' }}>
                                {formatDate(ev.at)}
                              </span>
                            </div>
                            {ev.detail && (
                              <div style={{ fontSize: '12px', color: '#52473f' }}>{ev.detail}</div>
                            )}
                          </div>
                        ))
                      )
                    )}
                  </div>
                </div>

                {/* Account Status Lifecycle Actions (open structured checklist modals) */}
                {selectedStudent.status === 'restricted' && canRestore && (
                  <div className="admin-drawer-restore-ready" role="status">
                    <span className="admin-notification-dot" aria-hidden="true" />
                    <span>All restoration criteria are met (0 đ debt, all lost cases resolved) — ready for verification.</span>
                  </div>
                )}
                <div className="people-drawer-actions">
                  {(selectedStudent.status === 'restricted' || selectedStudent.status === 'inactive') && (
                    <button
                      type="button"
                      className="admin-btn-primary"
                      onClick={() => {
                        setReasonText('')
                        setRestoreAttested(false)
                        setModalError(null)
                        setModalAttempted(false)
                        setModal('restore')
                      }}
                    >
                      Restore Account to Active
                    </button>
                  )}
                  {selectedStudent.status !== 'inactive' && (
                    <button
                      type="button"
                      className="admin-btn-outline"
                      style={{ borderColor: 'var(--error-red-soft-border)', color: 'var(--error-red)' }}
                      onClick={() => {
                        setInactivePreset(DEACTIVATION_REASONS[0])
                        setReasonText('')
                        setModalError(null)
                        setModalAttempted(false)
                        setModal('inactive')
                      }}
                    >
                      Set Account Inactive
                    </button>
                  )}
                </div>
              </>
            )}
          </aside>
        )}
      </div>

      {/* ===================================================================== */}
      {/* 4 Structured Action Modals                                            */}
      {/* ===================================================================== */}
      {modal && selectedStudent && (
        <div
          className="people-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => !submitting && closeModal()}
        >
          {/* Modal 1: Set Account Inactive */}
          {modal === 'inactive' && (
            <form className="people-modal" noValidate onSubmit={handleSetInactive} onClick={(e) => e.stopPropagation()}>
              <div className="people-modal-header">
                <div>
                  <h2 className="people-modal-title">Set Account Inactive</h2>
                  <p className="people-modal-sub">
                    Patron: <strong>{selectedStudent.full_name}</strong>{selectedStudent.student_id ? ` (${selectedStudent.student_id})` : ''}
                  </p>
                </div>
                <button type="button" className="admin-drawer-close" aria-label="Close" onClick={closeModal}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="people-modal-body">
                <div className="people-modal-step">
                  <div className="people-modal-step-head">
                    <span className="people-modal-step-label">
                      <span className="people-step-num">1</span>
                      Prerequisite Policy Checklist
                    </span>
                    <span className={`admin-badge ${inactiveBlockersCount === 0 ? 'admin-badge-success' : 'admin-badge-danger'}`}>
                      {inactiveBlockersCount === 0
                        ? '3 / 3 Passed'
                        : `${inactiveBlockersCount} Blocking ${inactiveBlockersCount === 1 ? 'Issue' : 'Issues'}`}
                    </span>
                  </div>

                  <div className="people-check-grid">
                    <div className={`people-check-card ${openLoansCount === 0 ? 'is-pass' : 'is-fail'}`}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="people-check-title">Physical Inventory Clearance</span>
                        <span className={`admin-badge ${openLoansCount === 0 ? 'admin-badge-success' : 'admin-badge-danger'}`}>
                          {openLoansCount === 0 ? 'Passed' : 'Blocked'}
                        </span>
                      </div>
                      <div className="people-check-desc">
                        {openLoansCount === 0
                          ? 'Zero unreturned or pending loan items.'
                          : `${openLoansCount} open ${openLoansCount === 1 ? 'loan' : 'loans'}: ${activeLoans.slice(0, 2).map((l) => l.copies?.barcode || l.books?.title).filter(Boolean).join(', ')}${openLoansCount > 2 ? ` (+${openLoansCount - 2})` : ''}`}
                      </div>
                    </div>

                    <div className={`people-check-card ${unpaidDebtTotal === 0 ? 'is-pass' : 'is-fail'}`}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="people-check-title">Fiscal Liability Zero-Balance</span>
                        <span className={`admin-badge ${unpaidDebtTotal === 0 ? 'admin-badge-success' : 'admin-badge-danger'}`}>
                          {unpaidDebtTotal === 0 ? 'Passed' : 'Blocked'}
                        </span>
                      </div>
                      <div className="people-check-desc">
                        {unpaidDebtTotal === 0
                          ? 'Zero outstanding fines or fees.'
                          : `Outstanding unpaid balance: ${formatVnd(unpaidDebtTotal)}.`}
                      </div>
                    </div>

                    <div className={`people-check-card ${readyReservationsCount === 0 ? 'is-pass' : 'is-fail'}`} style={{ gridColumn: '1 / -1' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="people-check-title">Ready-for-Pickup Holds</span>
                        <span className={`admin-badge ${readyReservationsCount === 0 ? 'admin-badge-success' : 'admin-badge-danger'}`}>
                          {readyReservationsCount === 0 ? 'Passed' : 'Blocked'}
                        </span>
                      </div>
                      <div className="people-check-desc">
                        {readyReservationsCount === 0
                          ? waitingReservationsCount > 0
                            ? `Zero pickup holds. ${waitingReservationsCount} waiting queue ${waitingReservationsCount === 1 ? 'entry' : 'entries'} will be automatically cancelled.`
                            : 'Zero active pickup holds.'
                          : `${readyReservationsCount} held ${readyReservationsCount === 1 ? 'copy is' : 'copies are'} currently waiting on the pickup shelf and must be released first.`}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="people-modal-step">
                  <div className="people-modal-step-head">
                    <span className="people-modal-step-label">
                      <span className="people-step-num">2</span>
                      Deactivation Reason &amp; Audit Justification
                    </span>
                  </div>
                  <div className="people-modal-panel-white">
                    <div className="people-modal-field">
                      <label htmlFor="inactive-reason-select">Deactivation Reason*</label>
                      <select
                        id="inactive-reason-select"
                        value={inactivePreset}
                        onChange={(e) => {
                          setInactivePreset(e.target.value)
                          setModalError(null)
                        }}
                      >
                        {DEACTIVATION_REASONS.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    </div>
                    <div className="people-modal-field">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label htmlFor="inactive-notes">
                          Staff Notes{inactivePreset === 'Other' ? '*' : ' (optional)'}
                        </label>
                        <span style={{ fontSize: '12px', color: '#8c827a' }}>{reasonText.length} / 280</span>
                      </div>
                      <textarea
                        id="inactive-notes"
                        rows={3}
                        maxLength={280}
                        required={inactivePreset === 'Other'}
                        className={modalAttempted && inactivePreset === 'Other' && !reasonText.trim() ? 'is-invalid' : undefined}
                        placeholder="Add registrar notice reference, graduation clearance memo, or deactivation details…"
                        value={reasonText}
                        onChange={(e) => {
                          setReasonText(e.target.value)
                          if (modalError) setModalError(null)
                        }}
                      />
                    </div>
                  </div>
                </div>

                {modalError && (
                  <div className="admin-modal-error" role="alert">
                    {modalError}
                  </div>
                )}

                <div className="people-modal-step">
                  <div className="people-modal-step-head">
                    <span className="people-modal-step-label">
                      <span className="people-step-num">3</span>
                      Policy Safeguard
                    </span>
                  </div>
                  <div className={`people-safeguard-box ${canDeactivate ? 'is-ready' : ''}`}>
                    {canDeactivate ? (
                      <>
                        <strong>Ready to deactivate:</strong> Sign-in access will be revoked immediately, waiting reservations cancelled, wishlists cleared, and any active membership terminated.
                      </>
                    ) : (
                      <>
                        <strong>Account deactivation is locked:</strong> A student account cannot transition to Inactive while open loans, ready-for-pickup holds, or unpaid balances remain.
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="people-modal-footer">
                <button type="button" className="admin-btn-outline" onClick={closeModal} disabled={submitting}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn-primary"
                  style={{ backgroundColor: canDeactivate ? 'var(--error-red)' : undefined }}
                  disabled={submitting || !canDeactivate}
                >
                  {submitting ? 'Deactivating…' : 'Confirm Account Deactivation'}
                </button>
              </div>
            </form>
          )}

          {/* Modal 2: Restore Restricted / Inactive Account */}
          {modal === 'restore' && (
            <form className="people-modal" noValidate onSubmit={handleRestore} onClick={(e) => e.stopPropagation()}>
              <div className="people-modal-header">
                <div>
                  <h2 className="people-modal-title">
                    {selectedStudent.status === 'restricted' ? 'Restore Restricted Account' : 'Reactivate Inactive Account'}
                  </h2>
                  <p className="people-modal-sub">
                    Patron: <strong>{selectedStudent.full_name}</strong>{selectedStudent.student_id ? ` (${selectedStudent.student_id})` : ''}
                  </p>
                </div>
                <button type="button" className="admin-drawer-close" aria-label="Close" onClick={closeModal}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="people-modal-body">
                <div className="people-modal-step">
                  <div className="people-modal-step-head">
                    <span className="people-modal-step-label">
                      <span className="people-step-num">1</span>
                      Restoration Audit Checklist
                    </span>
                    {selectedStudent.status === 'restricted' && (
                      <span className={`admin-badge ${restoreBlockersCount === 0 ? 'admin-badge-success' : 'admin-badge-danger'}`}>
                        {restoreBlockersCount === 0
                          ? '2 / 2 Conditions Verified'
                          : `${restoreBlockersCount} Blocking ${restoreBlockersCount === 1 ? 'Issue' : 'Issues'}`}
                      </span>
                    )}
                  </div>

                  {selectedStudent.status === 'restricted' ? (
                    <div className="people-check-grid">
                      <div className={`people-check-card ${unresolvedLostCount === 0 ? 'is-pass' : 'is-fail'}`}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span className="people-check-title">Lost Book Resolution</span>
                          <span className={`admin-badge ${unresolvedLostCount === 0 ? 'admin-badge-success' : 'admin-badge-danger'}`}>
                            {unresolvedLostCount === 0 ? 'Passed' : 'Blocked'}
                          </span>
                        </div>
                        <div className="people-check-desc">
                          {unresolvedLostCount === 0
                            ? 'All lost book cases are resolved.'
                            : `${unresolvedLostCount} unresolved lost ${unresolvedLostCount === 1 ? 'item' : 'items'} must be recovered or settled first.`}
                        </div>
                      </div>

                      <div className={`people-check-card ${unpaidDebtTotal === 0 ? 'is-pass' : 'is-fail'}`}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span className="people-check-title">Fiscal Liability Zero-Balance</span>
                          <span className={`admin-badge ${unpaidDebtTotal === 0 ? 'admin-badge-success' : 'admin-badge-danger'}`}>
                            {unpaidDebtTotal === 0 ? 'Passed' : 'Blocked'}
                          </span>
                        </div>
                        <div className="people-check-desc">
                          {unpaidDebtTotal === 0
                            ? 'Zero outstanding fines or replacement fees.'
                            : `Unpaid balance of ${formatVnd(unpaidDebtTotal)} must be settled at counter or online.`}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="people-safeguard-box is-ready">
                      Reactivating this Inactive account will clear the sign-in ban and restore the patron to <strong>Active</strong> status.
                    </div>
                  )}
                </div>

                <div className="people-modal-step">
                  <div className="people-modal-step-head">
                    <span className="people-modal-step-label">
                      <span className="people-step-num">2</span>
                      Audit Attestation &amp; Verification Note
                    </span>
                  </div>
                  <div className="people-modal-panel-white">
                    <label className={`people-attest-box${modalAttempted && !restoreAttested ? ' is-invalid' : ''}`}>
                      <input
                        type="checkbox"
                        checked={restoreAttested}
                        onChange={(e) => {
                          setRestoreAttested(e.target.checked)
                          if (modalError) setModalError(null)
                        }}
                      />
                      <span>
                        <strong>Staff Verification*</strong> — I confirm all restoration criteria have been verified and recorded for the audit trail.
                      </span>
                    </label>
                    <div className="people-modal-field">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label htmlFor="restore-note">Verification Note*</label>
                        <span style={{ fontSize: '12px', color: '#8c827a' }}>{reasonText.length} / 280</span>
                      </div>
                      <textarea
                        id="restore-note"
                        required
                        rows={3}
                        maxLength={280}
                        className={modalAttempted && !reasonText.trim() ? 'is-invalid' : undefined}
                        placeholder="Confirm standing verified, receipt reference, or re-enrollment details…"
                        value={reasonText}
                        onChange={(e) => {
                          setReasonText(e.target.value)
                          if (modalError) setModalError(null)
                        }}
                      />
                    </div>
                    {modalError && (
                      <div className="admin-modal-error" role="alert">
                        {modalError}
                      </div>
                    )}
                  </div>
                </div>

                <div className="people-modal-step">
                  <div className="people-modal-step-head">
                    <span className="people-modal-step-label">
                      <span className="people-step-num">3</span>
                      Reinstatement Scope
                    </span>
                  </div>
                  <div className="people-privilege-grid">
                    <div className="people-privilege-card">
                      <span className="people-privilege-kicker">Account Status</span>
                      <span className="people-privilege-val" style={{ color: '#2e6930' }}>Active</span>
                      <span className="people-privilege-sub">Sign-in &amp; checkout restored</span>
                    </div>
                    <div className="people-privilege-card">
                      <span className="people-privilege-kicker">Active Tier</span>
                      <span className="people-privilege-val">{currentMembership ? 'Premium' : 'Standard'}</span>
                      <span className="people-privilege-sub">{currentMembership ? `Until ${formatDate(currentMembership.end_date)}` : 'Default reader plan'}</span>
                    </div>
                    <div className="people-privilege-card">
                      <span className="people-privilege-kicker">Borrowing Quota</span>
                      <span className="people-privilege-val">{maxItems} Books</span>
                      <span className="people-privilege-sub">{currentMembership ? '7 or 14-day loans' : '7-day loans'}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="people-modal-footer">
                <button type="button" className="admin-btn-outline" onClick={closeModal} disabled={submitting}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn-primary"
                  disabled={submitting || !canRestore}
                >
                  {submitting ? 'Restoring…' : 'Restore Account'}
                </button>
              </div>
            </form>
          )}

          {/* Modal 3: Register / Renew Membership */}
          {modal === 'membership' && (() => {
            const effStart = currentMembership ? new Date(currentMembership.end_date) : new Date(nowMs)
            const effEnd = new Date(effStart.getTime() + MEMBERSHIP_DAYS * DAY_MS)
            return (
              <form className="people-modal" onSubmit={handleCounterMembership} onClick={(e) => e.stopPropagation()}>
                <div className="people-modal-header">
                  <div>
                    <h2 className="people-modal-title">
                      {currentMembership ? 'Renew Membership Plan' : 'Register Membership Plan'}
                    </h2>
                    <p className="people-modal-sub">
                      Patron: <strong>{selectedStudent.full_name}</strong>{selectedStudent.student_id ? ` (${selectedStudent.student_id})` : ''}
                    </p>
                  </div>
                  <button type="button" className="admin-drawer-close" aria-label="Close" onClick={() => setModal(null)}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>

                <div className="people-modal-body">
                  <div className="people-modal-step">
                    <div className="people-modal-step-head">
                      <span className="people-modal-step-label">
                        <span className="people-step-num">1</span>
                        Membership Plan &amp; Effective Period
                      </span>
                    </div>
                    <div className="people-modal-panel" style={{ borderColor: '#6e472a' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <div>
                          <span className="admin-badge-premium">Premium</span>
                          <div style={{ fontSize: '15px', fontWeight: 700, color: '#241e19', marginTop: '6px' }}>
                            {formatVnd(MEMBERSHIP_PRICE_VND)} <span style={{ fontSize: '12.5px', fontWeight: 500, color: '#72685e' }}>/ {MEMBERSHIP_DAYS} days</span>
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', fontSize: '12.5px', color: '#52473f' }}>
                          <div style={{ fontWeight: 700, color: '#241e19' }}>
                            {formatDate(effStart.toISOString())} → {formatDate(effEnd.toISOString())}
                          </div>
                          <div style={{ fontSize: '12px', color: '#72685e', marginTop: '2px' }}>
                            {currentMembership ? '+365 days stacked onto current expiry' : '+365 days'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="people-modal-step">
                    <div className="people-modal-step-head">
                      <span className="people-modal-step-label">
                        <span className="people-step-num">2</span>
                        Resulting Privilege Summary
                      </span>
                    </div>
                    <div className="people-privilege-grid">
                      <div className="people-privilege-card">
                        <span className="people-privilege-kicker">Concurrent Quota</span>
                        <span className="people-privilege-val">3 → 7 Books</span>
                        <span className="people-privilege-sub">Maximum items on loan</span>
                      </div>
                      <div className="people-privilege-card">
                        <span className="people-privilege-kicker">Loan Duration</span>
                        <span className="people-privilege-val">7 or 14 Days</span>
                        <span className="people-privilege-sub">Extended borrowing window</span>
                      </div>
                      <div className="people-privilege-card">
                        <span className="people-privilege-kicker">Holds &amp; Renewals</span>
                        <span className="people-privilege-val">3 Holds · 2 Renewals</span>
                        <span className="people-privilege-sub">Queue reservations enabled</span>
                      </div>
                    </div>
                  </div>

                  <div className="people-modal-step">
                    <div className="people-modal-step-head">
                      <span className="people-modal-step-label">
                        <span className="people-step-num">3</span>
                        Counter Payment
                      </span>
                    </div>
                    <div className="people-modal-panel-white">
                      <div>
                        <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#72685e' }}>
                          Fee to Collect
                        </div>
                        <div className="people-modal-amount">{formatVnd(MEMBERSHIP_PRICE_VND)}</div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                        <div className="people-modal-field">
                          <label htmlFor="member-method">Payment Method*</label>
                          <select
                            id="member-method"
                            value={memberMethod}
                            onChange={(e) => setMemberMethod(e.target.value)}
                          >
                            <option value="cash">Cash at Counter</option>
                            <option value="transfer">Bank Transfer / QR</option>
                            <option value="card">Card Terminal</option>
                          </select>
                        </div>
                        <div className="people-modal-field">
                          <label htmlFor="member-notes">Receipt Memo (optional)</label>
                          <input
                            id="member-notes"
                            type="text"
                            placeholder="Counter receipt memo…"
                            value={memberNotes}
                            onChange={(e) => setMemberNotes(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="people-modal-footer">
                  <button type="button" className="admin-btn-outline" onClick={closeModal} disabled={submitting}>
                    Cancel
                  </button>
                  <button type="submit" className="admin-btn-primary" disabled={submitting}>
                    {submitting ? 'Processing…' : 'Confirm & Issue Receipt'}
                  </button>
                </div>
              </form>
            )
          })()}

          {/* Modal 4: Membership Refund & Termination */}
          {modal === 'refund_membership' && currentMembership && (
            <form className="people-modal" noValidate onSubmit={handleRefundMembership} onClick={(e) => e.stopPropagation()}>
              <div className="people-modal-header">
                <div>
                  <h2 className="people-modal-title">Membership Refund &amp; Termination</h2>
                  <p className="people-modal-sub">
                    Patron: <strong>{selectedStudent.full_name}</strong>{selectedStudent.student_id ? ` (${selectedStudent.student_id})` : ''}
                  </p>
                </div>
                <button type="button" className="admin-drawer-close" aria-label="Close" onClick={closeModal}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="people-modal-body">
                <div className="people-modal-step">
                  <div className="people-modal-step-head">
                    <span className="people-modal-step-label">
                      <span className="people-step-num">1</span>
                      Active Membership &amp; Reversal Audit
                    </span>
                  </div>
                  <div className="people-modal-panel" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#72685e' }}>
                        Plan &amp; Paid Amount
                      </div>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#241e19', marginTop: '3px' }}>
                        {currentMembership.plan_name}
                      </div>
                      <div style={{ fontSize: '12.5px', color: '#6e472a', fontWeight: 600 }}>
                        {formatVnd(currentMembership.price_paid)}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#72685e' }}>
                        Remaining Validity
                      </div>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#166534', marginTop: '3px' }}>
                        {membershipDaysLeft} {membershipDaysLeft === 1 ? 'day' : 'days'} left
                      </div>
                      <div style={{ fontSize: '12px', color: '#72685e' }}>
                        Expires {formatDate(currentMembership.end_date)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="people-modal-step">
                  <div className="people-modal-step-head">
                    <span className="people-modal-step-label">
                      <span className="people-step-num">2</span>
                      Reversal Reason &amp; Mandatory Audit Justification
                    </span>
                  </div>
                  <div className="people-modal-panel-white">
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                      <div className="people-modal-field">
                        <label htmlFor="refund-reason-code">Mandatory Reason*</label>
                        <select
                          id="refund-reason-code"
                          value={refundReasonCode}
                          onChange={(e) => setRefundReasonCode(e.target.value)}
                        >
                          <option value="cancellation">Cancellation</option>
                          <option value="refund_exception">Refund Exception</option>
                          <option value="entry_error">Entry Error</option>
                        </select>
                      </div>
                      <div className="people-modal-field">
                        <label>Refund Payout Method</label>
                        <input type="text" disabled value="Counter Refund / Ledger Reversal" style={{ background: '#f5f1ea' }} />
                      </div>
                    </div>
                    <div className="people-modal-field">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label htmlFor="refund-notes">Staff Audit Justification*</label>
                        <span style={{ fontSize: '12px', color: '#8c827a' }}>{reasonText.length} / 280</span>
                      </div>
                      <textarea
                        id="refund-notes"
                        required
                        rows={3}
                        maxLength={280}
                        className={modalAttempted && !reasonText.trim() ? 'is-invalid' : undefined}
                        placeholder="Explain why this membership is being refunded and terminated…"
                        value={reasonText}
                        onChange={(e) => {
                          setReasonText(e.target.value)
                          if (modalError) setModalError(null)
                        }}
                      />
                    </div>
                    {modalError && (
                      <div className="admin-modal-error" role="alert">
                        {modalError}
                      </div>
                    )}
                  </div>
                </div>

                <div className="people-modal-step">
                  <div className="people-modal-step-head">
                    <span className="people-modal-step-label">
                      <span className="people-step-num">3</span>
                      Disbursement Summary &amp; Account Impact
                    </span>
                  </div>
                  <div className="people-modal-panel-white">
                    <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.4px', color: '#72685e' }}>
                      Total Disbursement Due to Patron
                    </div>
                    <div className="people-modal-amount" style={{ color: 'var(--error-red)' }}>
                      {formatVnd(currentMembership.price_paid)}
                    </div>
                    <div style={{ fontSize: '12px', color: '#72685e', lineHeight: 1.45 }}>
                      Issues a negative reversal receipt and reverts patron to Standard tier immediately. Existing loans keep their due dates; memberships cannot be transferred.
                    </div>
                  </div>
                </div>
              </div>

              <div className="people-modal-footer">
                <button type="button" className="admin-btn-outline" onClick={closeModal} disabled={submitting}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn-primary"
                  style={{ backgroundColor: 'var(--error-red)' }}
                  disabled={submitting}
                >
                  {submitting ? 'Refunding…' : 'Confirm Membership Termination'}
                </button>
              </div>
            </form>
          )}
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
