import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { formatDate, formatDateTime } from '../../../lib/dateFormat'
import { AdminFilterSelect, AdminSearchBar, AdminTablePagination, AdminTableToolbar, formatTableCount } from '../components/AdminTableControls'

const STUDENT_PAGE_SIZE = 15

const STATUS_BADGE = {
  active: { cls: 'admin-badge-success', label: 'Active' },
  restricted: { cls: 'admin-badge-warn', label: 'Restricted' },
  inactive: { cls: 'admin-badge-muted', label: 'Inactive' },
  pending_verification: { cls: 'admin-badge-indigo', label: 'Pending' },
}

const OPEN_LOAN_STATUSES = ['awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue', 'lost']

function StatusBadge({ status }) {
  const entry = STATUS_BADGE[status] || { cls: 'admin-badge-muted', label: status }
  return (
    <span className={`admin-badge ${entry.cls}`}>
      {entry.label}
    </span>
  )
}

export function PeoplePage({ initialStudentId = null }) {
  const [students, setStudents] = useState([])
  const [activeMembershipByUid, setActiveMembershipByUid] = useState({})
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState(null)
  const [feedback, setFeedback] = useState(null)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [tierFilter, setTierFilter] = useState('all')
  const [debtFilter, setDebtFilter] = useState('all') // all | has_debt | clear
  const [studentSort, setStudentSort] = useState('name_asc') // name_asc | debt_desc | id_asc
  const [studentPage, setStudentPage] = useState(1)

  const [selectedId, setSelectedId] = useState(initialStudentId)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detail, setDetail] = useState({
    memberships: [],
    loans: [],
    reservations: [],
    charges: [],
    strikes: [],
    auditHistory: [],
  })

  // Modals
  const [modal, setModal] = useState(null) // 'inactive' | 'restore' | 'membership' | 'refund_membership'
  const [reasonText, setReasonText] = useState('')
  const [memberMethod, setMemberMethod] = useState('cash')
  const [memberNotes, setMemberNotes] = useState('')
  const [refundReasonCode, setRefundReasonCode] = useState('cancellation')
  const [submitting, setSubmitting] = useState(false)

  const loadDirectory = useCallback(async () => {
    setLoading(true)
    setErrorMessage(null)
    try {
      const nowIso = new Date().toISOString()
      const [{ data: profData, error: profErr }, { data: memData, error: memErr }] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, role, status, full_name, email, student_id, faculty, phone, debt_outstanding, active_items, reservation_ban_until, created_at')
          .eq('role', 'student')
          .order('full_name', { ascending: true }),
        supabase
          .from('memberships')
          .select('id, uid, plan_name, price_paid, receipt_id, start_date, end_date, terminated_at')
          .is('terminated_at', null)
          .gt('end_date', nowIso)
          .order('end_date', { ascending: false }),
      ])

      if (profErr) throw profErr
      if (memErr) throw memErr

      const memMap = {}
      for (const m of memData || []) {
        if (!memMap[m.uid]) memMap[m.uid] = m
      }

      setStudents(profData || [])
      setActiveMembershipByUid(memMap)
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
        // FR-SET-03: Audit-on-open student detail view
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
          .select('id, status, due_at, handover_at, returned_at, lost_resolved_at, books ( title ), copies ( barcode )')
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
    setFeedback(null)
    loadStudentDetail(studentId, true)
  }

  useEffect(() => {
    if (initialStudentId) {
      setSelectedId(initialStudentId)
      loadStudentDetail(initialStudentId, true)
    }
  }, [initialStudentId, loadStudentDetail])

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = students.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false
      const isMember = Boolean(activeMembershipByUid[s.id])
      if (tierFilter === 'member' && !isMember) return false
      if (tierFilter === 'standard' && isMember) return false
      const debt = Number(s.debt_outstanding || 0)
      if (debtFilter === 'has_debt' && debt <= 0) return false
      if (debtFilter === 'clear' && debt > 0) return false
      if (!q) return true
      return (
        s.full_name?.toLowerCase().includes(q) ||
        s.student_id?.toLowerCase().includes(q) ||
        s.email?.toLowerCase().includes(q) ||
        s.faculty?.toLowerCase().includes(q)
      )
    })
    return [...list].sort((a, b) => {
      if (studentSort === 'debt_desc') return Number(b.debt_outstanding || 0) - Number(a.debt_outstanding || 0)
      if (studentSort === 'id_asc') return String(a.student_id || '').localeCompare(String(b.student_id || ''))
      return String(a.full_name || '').localeCompare(String(b.full_name || ''))
    })
  }, [students, activeMembershipByUid, search, statusFilter, tierFilter, debtFilter, studentSort])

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

  const currentMembership = useMemo(() => {
    const now = Date.now()
    return detail.memberships.find((m) => !m.terminated_at && new Date(m.end_date).getTime() > now) || null
  }, [detail.memberships])

  // Auto-evaluated POL-02 checklists
  const openLoansCount = detail.loans.filter((l) => OPEN_LOAN_STATUSES.includes(l.status)).length
  const readyReservationsCount = detail.reservations.filter((r) => r.status === 'ready_for_pickup').length
  const unpaidDebtTotal = detail.charges.reduce((sum, c) => sum + (Number(c.amount) || 0), 0)
  const unresolvedLostCount = detail.loans.filter((l) => l.status === 'lost' && !l.lost_resolved_at).length

  const canDeactivate = Boolean(
    selectedStudent &&
    selectedStudent.status !== 'inactive' &&
    openLoansCount === 0 &&
    readyReservationsCount === 0 &&
    unpaidDebtTotal === 0
  )

  const canRestore = Boolean(
    selectedStudent &&
    (selectedStudent.status === 'inactive' ||
      (selectedStudent.status === 'restricted' && unpaidDebtTotal === 0 && unresolvedLostCount === 0))
  )

  const canRenewOrPurchaseMembership = useMemo(() => {
    if (!selectedStudent || selectedStudent.status !== 'active') return false
    if (!currentMembership) return true
    const daysLeft = (new Date(currentMembership.end_date).getTime() - Date.now()) / (24 * 3600 * 1000)
    return daysLeft <= 30
  }, [selectedStudent, currentMembership])

  const refreshAll = async (studentId) => {
    await loadDirectory()
    if (studentId) await loadStudentDetail(studentId, false)
  }

  const handleSetInactive = async (e) => {
    e.preventDefault()
    if (!selectedStudent) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('set-student-inactive', {
        student_id: selectedStudent.id,
        reason: reasonText.trim(),
      })
      setModal(null)
      setReasonText('')
      setFeedback({ type: 'success', message: res.message || 'Student account set to Inactive.' })
      await refreshAll(selectedStudent.id)
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to set student inactive.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleRestore = async (e) => {
    e.preventDefault()
    if (!selectedStudent) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('restore-student', {
        student_id: selectedStudent.id,
        note: reasonText.trim(),
      })
      setModal(null)
      setReasonText('')
      setFeedback({ type: 'success', message: res.message || 'Student account restored to Active.' })
      await refreshAll(selectedStudent.id)
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to restore student.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleCounterMembership = async (e) => {
    e.preventDefault()
    if (!selectedStudent) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('counter-membership', {
        student_id: selectedStudent.id,
        method: memberMethod,
        notes: memberNotes.trim() || null,
      })
      setModal(null)
      setMemberNotes('')
      setFeedback({ type: 'success', message: res.message || 'Counter membership activated.' })
      await refreshAll(selectedStudent.id)
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to register counter membership.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleRefundMembership = async (e) => {
    e.preventDefault()
    if (!selectedStudent || !currentMembership?.receipt_id) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('reverse-receipt', {
        receipt_id: currentMembership.receipt_id,
        reason_code: refundReasonCode,
        notes: reasonText.trim(),
      })
      setModal(null)
      setReasonText('')
      setFeedback({ type: 'success', message: res.message || 'Membership refunded and terminated.' })
      await refreshAll(selectedStudent.id)
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to refund membership.' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="admin-ledger-page">
      <div className="admin-page-title-row">
        <div>
          <h1 className="admin-page-title">People & Student Accounts</h1>
          <div className="admin-page-desc">
            Inspect student records (audit-logged), manage account standing (Set Inactive / Restore), and process counter memberships & refunds.
          </div>
        </div>
      </div>

      {(errorMessage || feedback) && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            background: (errorMessage || feedback?.type === 'error') ? '#fee2e2' : '#dcfce7',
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

      <AdminSearchBar
        value={search}
        onChange={(val) => { setSearch(val); setStudentPage(1) }}
        onLookup={loadDirectory}
        onClear={() => { setSearch(''); setStudentPage(1) }}
        onScan={(code) => { setSearch(code); setStudentPage(1) }}
        placeholder="Search name, student ID, email, faculty..."
        scanTitle="Scan student ID barcode"
      />

      <div className="admin-filter-row">
        <div className="admin-filter-row-group">
          <AdminFilterSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setStudentPage(1) }} ariaLabel="Filter status">
            <option value="all">Status: All statuses</option>
            <option value="active">Active</option>
            <option value="restricted">Restricted</option>
            <option value="inactive">Inactive</option>
            <option value="pending_verification">Pending Verification</option>
          </AdminFilterSelect>
          <AdminFilterSelect value={tierFilter} onChange={(e) => { setTierFilter(e.target.value); setStudentPage(1) }} ariaLabel="Filter tier">
            <option value="all">Tier: All tiers</option>
            <option value="member">Yearly Premium</option>
            <option value="standard">Standard</option>
          </AdminFilterSelect>
          <AdminFilterSelect value={debtFilter} onChange={(e) => { setDebtFilter(e.target.value); setStudentPage(1) }} ariaLabel="Filter debt">
            <option value="all">Debt: All states</option>
            <option value="has_debt">Has Debt</option>
            <option value="clear">No Debt</option>
          </AdminFilterSelect>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: selectedStudent ? 'minmax(320px, 1.05fr) minmax(380px, 1.25fr)' : '1fr', gap: '16px', alignItems: 'start' }}>
        {/* Left: Student Directory */}
        <div className="admin-ledger-receipts">
          <div className="admin-ledger-table-wrap">
            <AdminTableToolbar
              meta={formatTableCount(filteredStudents.length, 'student', 'students', students.length)}
              sort={{
                type: 'select',
                value: studentSort,
                onChange: (e) => { setStudentSort(e.target.value); setStudentPage(1) },
                ariaLabel: 'Sort students',
                options: [
                  { value: 'name_asc', label: 'Sort: Name A→Z' },
                  { value: 'debt_desc', label: 'Sort: Highest Debt' },
                  { value: 'id_asc', label: 'Sort: Student ID' },
                ],
              }}
              onRefresh={loadDirectory}
              refreshDisabled={loading}
            />
            {loading ? (
              <p style={{ padding: '20px', color: '#6e665e' }}>Loading students...</p>
            ) : (
              <table className="admin-ledger-table">
                <thead>
                  <tr style={{ background: '#faf6f0', borderBottom: '1px solid #ede6db', color: '#52473f', fontSize: '13px' }}>
                    <th style={{ padding: '11px 14px' }}>Student &amp; ID</th>
                    <th style={{ padding: '11px 14px' }}>Email &amp; Faculty</th>
                    <th style={{ padding: '11px 14px' }}>Status</th>
                    <th style={{ padding: '11px 14px' }}>Tier</th>
                    <th style={{ padding: '11px 14px' }}>Debt</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: '24px', textAlign: 'center', color: '#6e665e' }}>
                        No student accounts match your filters.
                      </td>
                    </tr>
                  ) : (
                    visibleStudents.map((s) => {
                      const mem = activeMembershipByUid[s.id]
                      const isSel = selectedId === s.id
                      return (
                        <tr
                          key={s.id}
                          onClick={() => handleSelectStudent(s.id)}
                          style={{
                            borderBottom: '1px solid #f3eee6',
                            cursor: 'pointer',
                            background: isSel ? '#faf3eb' : 'transparent',
                          }}
                        >
                          <td style={{ padding: '11px 14px' }}>
                            <div style={{ fontWeight: 600, color: '#241e19' }}>{s.full_name}</div>
                            <div style={{ fontSize: '12px', color: '#8c827a' }}>
                              {s.student_id || 'No ID'}
                            </div>
                          </td>
                          <td style={{ padding: '11px 14px' }}>
                            <div style={{ fontSize: '13px', color: '#241e19' }}>{s.email || '—'}</div>
                            {s.faculty && (
                              <div style={{ fontSize: '12px', color: '#8c827a' }}>{s.faculty}</div>
                            )}
                          </td>
                          <td style={{ padding: '11px 14px' }}>
                            <StatusBadge status={s.status} />
                          </td>
                          <td style={{ padding: '11px 14px' }}>
                            <span className={mem ? 'admin-badge-premium' : 'admin-badge admin-badge-indigo'}>
                              {mem ? 'Premium' : 'Standard'}
                            </span>
                          </td>
                          <td style={{ padding: '11px 14px', fontSize: '13px', fontWeight: 700, color: Number(s.debt_outstanding) > 0 ? '#b3261e' : '#2e7d32', whiteSpace: 'nowrap' }}>
                            {Number(s.debt_outstanding || 0).toLocaleString('vi-VN')} đ
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            )}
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
        </div>

        {/* Right: Student Detail Pane */}
        {selectedStudent && (
          <aside
            aria-label="Student detail"
            style={{
              background: '#fff',
              border: '1px solid #ede6db',
              borderRadius: '12px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <h2 style={{ margin: 0, fontSize: '18px', color: '#241e19' }}>{selectedStudent.full_name}</h2>
                  <StatusBadge status={selectedStudent.status} />
                </div>
                <div style={{ fontSize: '13px', color: '#6e665e', marginTop: '4px' }}>
                  ID: <strong>{selectedStudent.student_id || '—'}</strong> · {selectedStudent.email}
                </div>
                <div style={{ fontSize: '12px', color: '#8c827a', marginTop: '2px' }}>
                  Faculty: {selectedStudent.faculty || '—'} · Phone: {selectedStudent.phone || '—'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '16px', color: '#6e665e' }}
                aria-label="Close detail"
              >
                ✕
              </button>
            </div>

            {detailLoading ? (
              <p style={{ color: '#6e665e', margin: 0 }}>Loading student history...</p>
            ) : (
              <>
                {/* Counter Membership Section (FR-MEM-10, FR-MEM-07) */}
                <section style={{ padding: '14px', borderRadius: '10px', background: '#faf6f0', border: '1px solid #ede6db' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div>
                      <div className="admin-drawer-box-title" style={{ borderBottom: 0, paddingBottom: 0, marginBottom: '4px' }}>
                        Membership &amp; Counter Desk
                      </div>
                      {currentMembership ? (
                        <div style={{ fontSize: '14px', fontWeight: 600, color: '#241e19', marginTop: '2px' }}>
                          {currentMembership.plan_name} · Valid until {formatDate(currentMembership.end_date)}
                        </div>
                      ) : (
                        <div style={{ fontSize: '14px', color: '#52473f', marginTop: '2px' }}>
                          Standard Tier (3 items, 7 days, no reservations)
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="admin-btn-primary"
                        disabled={!canRenewOrPurchaseMembership}
                        title={
                          selectedStudent.status !== 'active'
                            ? 'Account must be Active to register membership'
                            : !canRenewOrPurchaseMembership
                              ? 'Renewal opens within 30 days of current expiry'
                              : 'Register or renew Yearly Premium at counter'
                        }
                        onClick={() => {
                          setMemberMethod('cash')
                          setMemberNotes('')
                          setModal('membership')
                        }}
                      >
                        {currentMembership ? 'Renew at Counter (150k)' : 'Register Premium (150k)'}
                      </button>
                      {currentMembership?.receipt_id && (
                        <button
                          type="button"
                          className="admin-btn-outline"
                          style={{ borderColor: '#dc2626', color: '#b91c1c' }}
                          onClick={() => {
                            setRefundReasonCode('cancellation')
                            setReasonText('')
                            setModal('refund_membership')
                          }}
                        >
                          Refund & Terminate
                        </button>
                      )}
                    </div>
                  </div>
                </section>

                {/* Account Lifecycle Checklists (FR-AUTH-07, FR-AUTH-08) */}
                <section style={{ padding: '14px', borderRadius: '10px', border: '1px solid #ede6db' }}>
                  <div className="admin-drawer-box-title">
                    Account Lifecycle Controls (POL-02)
                  </div>

                  {selectedStudent.status !== 'inactive' && (
                    <div style={{ marginBottom: selectedStudent.status === 'restricted' ? '12px' : 0 }}>
                      <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Set Inactive Checklist:</div>
                      <ul style={{ margin: '0 0 10px', paddingLeft: '18px', fontSize: '12px', color: '#52473f', lineHeight: 1.7 }}>
                        <li style={{ color: openLoansCount === 0 ? '#166534' : '#991b1b' }}>
                          {openLoansCount === 0 ? '✓' : '✕'} Open loans/requests: {openLoansCount}
                        </li>
                        <li style={{ color: readyReservationsCount === 0 ? '#166534' : '#991b1b' }}>
                          {readyReservationsCount === 0 ? '✓' : '✕'} Ready-for-pickup reservations: {readyReservationsCount}
                        </li>
                        <li style={{ color: unpaidDebtTotal === 0 ? '#166534' : '#991b1b' }}>
                          {unpaidDebtTotal === 0 ? '✓' : '✕'} Unpaid balance: {unpaidDebtTotal.toLocaleString('vi-VN')} đ
                        </li>
                      </ul>
                      <button
                        type="button"
                        className="admin-btn-outline"
                        style={{ borderColor: canDeactivate ? '#dc2626' : '#d6cec3', color: canDeactivate ? '#b91c1c' : '#9d9388' }}
                        disabled={!canDeactivate}
                        onClick={() => { setReasonText(''); setModal('inactive') }}
                      >
                        Set Account Inactive
                      </button>
                    </div>
                  )}

                  {(selectedStudent.status === 'restricted' || selectedStudent.status === 'inactive') && (
                    <div style={{ paddingTop: selectedStudent.status === 'restricted' ? '10px' : 0, borderTop: selectedStudent.status === 'restricted' ? '1px solid #f3eee6' : 'none' }}>
                      <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Restore Account Checklist:</div>
                      {selectedStudent.status === 'restricted' && (
                        <ul style={{ margin: '0 0 10px', paddingLeft: '18px', fontSize: '12px', color: '#52473f', lineHeight: 1.7 }}>
                          <li style={{ color: unpaidDebtTotal === 0 ? '#166534' : '#991b1b' }}>
                            {unpaidDebtTotal === 0 ? '✓' : '✕'} Unpaid debt settled: {unpaidDebtTotal.toLocaleString('vi-VN')} đ
                          </li>
                          <li style={{ color: unresolvedLostCount === 0 ? '#166534' : '#991b1b' }}>
                            {unresolvedLostCount === 0 ? '✓' : '✕'} Unresolved lost loans: {unresolvedLostCount}
                          </li>
                        </ul>
                      )}
                      <button
                        type="button"
                        className="admin-btn-primary"
                        disabled={!canRestore}
                        onClick={() => { setReasonText(''); setModal('restore') }}
                      >
                        Restore to Active
                      </button>
                    </div>
                  )}
                </section>

                {/* Loans, Reservations, Unpaid Charges & Strikes summary */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div style={{ padding: '12px', borderRadius: '8px', border: '1px solid #ede6db' }}>
                    <div className="admin-drawer-box-title">
                      Loans ({detail.loans.length})
                    </div>
                    {detail.loans.length === 0 ? (
                      <div style={{ fontSize: '12px', color: '#8c827a' }}>No loan history.</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '160px', overflowY: 'auto' }}>
                        {detail.loans.slice(0, 8).map((l) => (
                          <div key={l.id} style={{ fontSize: '12px', borderBottom: '1px solid #f3eee6', paddingBottom: '4px' }}>
                            <div style={{ fontWeight: 600, color: '#241e19' }}>{l.books?.title || 'Book'}</div>
                            <div style={{ color: '#6e665e' }}>
                              {l.copies?.barcode || '—'} · <strong>{l.status}</strong> {l.due_at ? `· Due ${formatDate(l.due_at)}` : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div style={{ padding: '12px', borderRadius: '8px', border: '1px solid #ede6db' }}>
                    <div className="admin-drawer-box-title">
                      Active Holds ({detail.reservations.length}) &amp; Unpaid Debt ({detail.charges.length})
                    </div>
                    {detail.reservations.length === 0 && detail.charges.length === 0 ? (
                      <div style={{ fontSize: '12px', color: '#8c827a' }}>No active holds or unpaid charges.</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '160px', overflowY: 'auto' }}>
                        {detail.reservations.map((r) => (
                          <div key={r.id} style={{ fontSize: '12px', color: '#1d4ed8' }}>
                            Hold: <strong>{r.books?.title || 'Book'}</strong> ({r.status}{r.queue_position ? ` #${r.queue_position}` : ''})
                          </div>
                        ))}
                        {detail.charges.map((c) => (
                          <div key={c.id} style={{ fontSize: '12px', color: '#991b1b' }}>
                            Debt: <strong>{Number(c.amount).toLocaleString('vi-VN')} đ</strong> ({c.type}) — {c.notes || 'Unpaid'}
                          </div>
                        ))}
                      </div>
                    )}
                    {detail.strikes.length > 0 && (
                      <div style={{ marginTop: '8px', paddingTop: '6px', borderTop: '1px solid #f3eee6', fontSize: '12px', color: '#92400e' }}>
                        Recent no-show strikes: {detail.strikes.length} (latest: {formatDateTime(detail.strikes[0].occurred_at)})
                      </div>
                    )}
                  </div>
                </div>

                {/* Simplified Account, Tier & Strike History (UC-31 §2.1 Step 5) */}
                <section style={{ padding: '12px', borderRadius: '8px', border: '1px solid #ede6db' }}>
                  <div className="admin-drawer-box-title">
                    Account, Membership &amp; Strike History
                  </div>
                  {detail.memberships.length === 0 && detail.auditHistory.length === 0 && detail.strikes.length === 0 ? (
                    <div style={{ fontSize: '12px', color: '#8c827a' }}>No tier changes, status updates, or strikes recorded yet.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '165px', overflowY: 'auto', fontSize: '12px' }}>
                      {detail.memberships.map((m) => (
                        <div key={`m-${m.id}`} style={{ padding: '6px 8px', borderRadius: '6px', background: '#faf6f0' }}>
                          <strong>{m.plan_name}</strong> ({Number(m.price_paid || 0).toLocaleString('vi-VN')} đ) · {formatDate(m.start_date)} → {formatDate(m.end_date)}
                          {m.terminated_at && (
                            <span style={{ color: '#991b1b', fontWeight: 600 }}> · Terminated {formatDateTime(m.terminated_at)}</span>
                          )}
                        </div>
                      ))}
                      {detail.auditHistory.map((ev) => (
                        <div key={`a-${ev.id}`} style={{ padding: '6px 8px', borderRadius: '6px', background: '#f8fafc' }}>
                          <strong>{ev.action.replaceAll('_', ' ')}</strong> · {formatDateTime(ev.at)}
                          {ev.after?.reason || ev.after?.note ? ` — ${ev.after.reason || ev.after.note}` : ''}
                        </div>
                      ))}
                      {detail.strikes.map((st) => (
                        <div key={`s-${st.id}`} style={{ padding: '6px 8px', borderRadius: '6px', background: '#fef3c7', color: '#92400e' }}>
                          <strong>Strike:</strong> {st.reason} · {formatDateTime(st.occurred_at)}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </aside>
        )}
      </div>

      {/* Modals */}
      {modal && selectedStudent && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed', inset: 0, background: 'rgba(36,30,25,0.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400, padding: '16px',
          }}
        >
          {modal === 'inactive' && (
            <form
              onSubmit={handleSetInactive}
              style={{ background: '#fff', borderRadius: '12px', padding: '22px', width: '100%', maxWidth: '440px', display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <h2 style={{ margin: 0, fontSize: '18px', color: '#991b1b' }}>Set Inactive: {selectedStudent.full_name}</h2>
              <p style={{ margin: 0, fontSize: '13px', color: '#52473f' }}>
                This revokes sign-in access, cancels waiting reservations, clears wishlists, and ends active membership.
              </p>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Mandatory Reason *
                <textarea
                  required
                  rows={3}
                  placeholder="e.g., Student graduated / withdrew from university..."
                  value={reasonText}
                  onChange={(e) => setReasonText(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                />
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="admin-btn-outline" onClick={() => setModal(null)} disabled={submitting}>Cancel</button>
                <button type="submit" className="admin-btn-primary" style={{ backgroundColor: '#b91c1c' }} disabled={submitting}>
                  {submitting ? 'Deactivating...' : 'Confirm Set Inactive'}
                </button>
              </div>
            </form>
          )}

          {modal === 'restore' && (
            <form
              onSubmit={handleRestore}
              style={{ background: '#fff', borderRadius: '12px', padding: '22px', width: '100%', maxWidth: '440px', display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <h2 style={{ margin: 0, fontSize: '18px', color: '#166534' }}>Restore Account: {selectedStudent.full_name}</h2>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Mandatory Restore Note *
                <textarea
                  required
                  rows={3}
                  placeholder="Confirm standing verified and explain restoration..."
                  value={reasonText}
                  onChange={(e) => setReasonText(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                />
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="admin-btn-outline" onClick={() => setModal(null)} disabled={submitting}>Cancel</button>
                <button type="submit" className="admin-btn-primary" disabled={submitting}>
                  {submitting ? 'Restoring...' : 'Confirm Restore'}
                </button>
              </div>
            </form>
          )}

          {modal === 'membership' && (() => {
            const effStart = currentMembership ? new Date(currentMembership.end_date) : new Date()
            const effEnd = new Date(effStart.getTime() + 365 * 24 * 3600 * 1000)
            return (
            <form
              onSubmit={handleCounterMembership}
              style={{ background: '#fff', borderRadius: '12px', padding: '22px', width: '100%', maxWidth: '440px', display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <h2 style={{ margin: 0, fontSize: '18px', color: '#241e19' }}>Counter Membership Registration</h2>
              <p style={{ margin: 0, fontSize: '13px', color: '#52473f' }}>
                Activating <strong>Academic Year Premium (150,000 đ / 365 days)</strong> for <strong>{selectedStudent.full_name}</strong>.
              </p>
              <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#faf6f0', border: '1px solid #ede6db', fontSize: '12px', color: '#52473f' }}>
                <div><strong>Effective Start:</strong> {formatDate(effStart.toISOString())} {currentMembership ? '(stacked onto current expiry)' : '(immediate)'}</div>
                <div style={{ marginTop: '3px' }}><strong>Effective End:</strong> {formatDate(effEnd.toISOString())}</div>
                <div style={{ marginTop: '3px' }}><strong>Entitlements:</strong> 7 concurrent loans · 7/14-day durations · 2 renewals · reservations enabled</div>
              </div>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Payment Method *
                <select
                  value={memberMethod}
                  onChange={(e) => setMemberMethod(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                >
                  <option value="cash">Cash at Counter</option>
                  <option value="transfer">Bank Transfer / QR</option>
                  <option value="card">Card Terminal</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Notes (optional)
                <input
                  type="text"
                  placeholder="Counter receipt memo..."
                  value={memberNotes}
                  onChange={(e) => setMemberNotes(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                />
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="admin-btn-outline" onClick={() => setModal(null)} disabled={submitting}>Cancel</button>
                <button type="submit" className="admin-btn-primary" disabled={submitting}>
                  {submitting ? 'Processing...' : 'Confirm & Issue Receipt'}
                </button>
              </div>
            </form>
            )
          })()}

          {modal === 'refund_membership' && currentMembership && (
            <form
              onSubmit={handleRefundMembership}
              style={{ background: '#fff', borderRadius: '12px', padding: '22px', width: '100%', maxWidth: '440px', display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <h2 style={{ margin: 0, fontSize: '18px', color: '#991b1b' }}>Refund & Terminate Membership</h2>
              <p style={{ margin: 0, fontSize: '13px', color: '#52473f' }}>
                Issues a negative reversal receipt for <strong>-{Number(currentMembership.price_paid).toLocaleString('vi-VN')} đ</strong> and terminates membership immediately. Existing loans keep their due dates.
              </p>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Reason Code *
                <select
                  value={refundReasonCode}
                  onChange={(e) => setRefundReasonCode(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                >
                  <option value="cancellation">Cancellation</option>
                  <option value="refund_exception">Refund Exception</option>
                  <option value="entry_error">Entry Error</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
                Mandatory Audit Notes *
                <textarea
                  required
                  rows={3}
                  placeholder="Reason for refunding and terminating membership..."
                  value={reasonText}
                  onChange={(e) => setReasonText(e.target.value)}
                  style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                />
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="admin-btn-outline" onClick={() => setModal(null)} disabled={submitting}>Cancel</button>
                <button type="submit" className="admin-btn-primary" style={{ backgroundColor: '#b91c1c' }} disabled={submitting}>
                  {submitting ? 'Refunding...' : 'Confirm Refund & Terminate'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
