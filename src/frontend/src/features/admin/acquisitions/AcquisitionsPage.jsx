import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { formatDate, formatDateTime } from '../../../lib/dateFormat'

const GROUP_BADGE = {
  pending: { bg: '#fef3c7', color: '#92400e', label: 'Pending' },
  in_batch: { bg: '#dbeafe', color: '#1e40af', label: 'In Batch' },
  received: { bg: '#dcfce7', color: '#166534', label: 'Received' },
  rejected: { bg: '#fee2e2', color: '#991b1b', label: 'Rejected' },
}

const BATCH_BADGE = {
  draft: { bg: '#fef3c7', color: '#92400e', label: 'Draft' },
  ordered: { bg: '#dbeafe', color: '#1e40af', label: 'Ordered' },
  closed: { bg: '#dcfce7', color: '#166534', label: 'Closed' },
  cancelled: { bg: '#fee2e2', color: '#991b1b', label: 'Cancelled' },
}

function csvCell(value) {
  let str = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`
  return `"${str.replaceAll('"', '""')}"`
}

function Pill({ map, value }) {
  const s = map[value] || { bg: '#f3f4f6', color: '#374151', label: value }
  return (
    <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: s.bg, color: s.color }}>
      {s.label}
    </span>
  )
}

export function AcquisitionsPage({ initialBatchId = null }) {
  const [activeTab, setActiveTab] = useState(initialBatchId ? 'batches' : 'suggestions') // suggestions | batches
  const [groups, setGroups] = useState([])
  const [suggestions, setSuggestions] = useState([])
  const [batches, setBatches] = useState([])
  const [batchLines, setBatchLines] = useState([])
  const [batchActivity, setBatchActivity] = useState([])
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState(null)

  // Suggestions filters & selection
  const [groupFilter, setGroupFilter] = useState('all')
  const [groupSearch, setGroupSearch] = useState('')
  const [selectedGroupId, setSelectedGroupId] = useState(null)
  const [targetBatchId, setTargetBatchId] = useState('')
  const [addQty, setAddQty] = useState(2)

  // Batches filters & selection
  const [batchFilter, setBatchFilter] = useState('all')
  const [selectedBatchId, setSelectedBatchId] = useState(initialBatchId)
  const [editBatchName, setEditBatchName] = useState('')
  const [editBatchDate, setEditBatchDate] = useState('')

  // Modals
  const [rejectModalGroup, setRejectModalGroup] = useState(null)
  const [rejectReason, setRejectReason] = useState('')
  const [showNewBatchModal, setShowNewBatchModal] = useState(false)
  const [newBatchForm, setNewBatchForm] = useState({ name: '', expected_fulfillment_at: '' })
  const [cancelBatchModal, setCancelBatchModal] = useState(false)
  const [cancelBatchReason, setCancelBatchReason] = useState('')
  const [receiveLine, setReceiveLine] = useState(null)
  const [receiveForm, setReceiveForm] = useState({ staging_location: '', discrepancy_note: '' })
  const [submitting, setSubmitting] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [
        { data: grpData, error: grpErr },
        { data: sugData, error: sugErr },
        { data: batData, error: batErr },
        { data: lineData, error: lineErr },
        { data: actData, error: actErr },
      ] = await Promise.all([
        supabase
          .from('suggestion_groups')
          .select('*')
          .order('demand', { ascending: false })
          .order('created_at', { ascending: false }),
        supabase
          .from('suggestions')
          .select('id, uid, group_id, title, author, isbn_norm, link, reason, status, created_at, profiles:uid ( full_name, student_id )')
          .order('created_at', { ascending: false }),
        supabase
          .from('batches')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('batch_lines')
          .select('*')
          .order('created_at', { ascending: true }),
        supabase
          .from('batch_activity')
          .select('*')
          .order('at', { ascending: false })
          .limit(100),
      ])

      if (grpErr) throw grpErr
      if (sugErr) throw sugErr
      if (batErr) throw batErr
      if (lineErr) throw lineErr
      if (actErr) throw actErr

      setGroups(grpData || [])
      setSuggestions(sugData || [])
      setBatches(batData || [])
      setBatchLines(lineData || [])
      setBatchActivity(actData || [])

      const draftBatches = (batData || []).filter((b) => b.status === 'draft')
      setTargetBatchId((prev) => (prev && draftBatches.some((b) => b.id === prev) ? prev : (draftBatches[0]?.id || '')))
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Unable to load acquisitions data.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const draftBatches = useMemo(() => batches.filter((b) => b.status === 'draft'), [batches])

  const filteredGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase()
    return groups.filter((g) => {
      if (groupFilter !== 'all' && g.status !== groupFilter) return false
      if (!q) return true
      return (
        g.canonical_title?.toLowerCase().includes(q) ||
        g.canonical_author?.toLowerCase().includes(q) ||
        g.isbn_norm?.toLowerCase().includes(q)
      )
    })
  }, [groups, groupFilter, groupSearch])

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) || null,
    [groups, selectedGroupId],
  )

  const selectedGroupRequests = useMemo(
    () => suggestions.filter((s) => s.group_id === selectedGroupId),
    [suggestions, selectedGroupId],
  )

  const filteredBatches = useMemo(
    () => batches.filter((b) => batchFilter === 'all' || b.status === batchFilter),
    [batches, batchFilter],
  )

  const selectedBatch = useMemo(
    () => batches.find((b) => b.id === selectedBatchId) || null,
    [batches, selectedBatchId],
  )

  const selectedBatchLines = useMemo(
    () => batchLines.filter((l) => l.batch_id === selectedBatchId),
    [batchLines, selectedBatchId],
  )

  const selectedBatchActivity = useMemo(
    () => batchActivity.filter((a) => a.batch_id === selectedBatchId),
    [batchActivity, selectedBatchId],
  )

  const handleSelectBatch = (batch) => {
    setSelectedBatchId(batch.id)
    setEditBatchName(batch.name || '')
    setEditBatchDate(batch.expected_fulfillment_at ? batch.expected_fulfillment_at.slice(0, 10) : '')
  }

  const handleAddToBatch = async () => {
    if (!selectedGroup || !targetBatchId) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('add-suggestion-to-batch', {
        group_id: selectedGroup.id,
        batch_id: targetBatchId,
        qty: Number(addQty) || 1,
      })
      setFeedback({ type: 'success', message: res.message || 'Title added to draft batch.' })
      await loadData()
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to add title to batch.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleRejectGroup = async (e) => {
    e.preventDefault()
    if (!rejectModalGroup) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('reject-suggestion-group', {
        group_id: rejectModalGroup.id,
        reason: rejectReason.trim(),
      })
      setRejectModalGroup(null)
      setRejectReason('')
      setFeedback({ type: 'success', message: res.message || 'Suggestion group rejected.' })
      await loadData()
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to reject suggestion group.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleCreateBatch = async (e) => {
    e.preventDefault()
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('save-batch', {
        name: newBatchForm.name.trim(),
        expected_fulfillment_at: newBatchForm.expected_fulfillment_at
          ? new Date(`${newBatchForm.expected_fulfillment_at}T17:00:00`).toISOString()
          : null,
      })
      setShowNewBatchModal(false)
      setNewBatchForm({ name: '', expected_fulfillment_at: '' })
      setFeedback({ type: 'success', message: res.message || 'Draft batch created.' })
      await loadData()
      if (res.data?.batch_id) {
        setActiveTab('batches')
        setSelectedBatchId(res.data.batch_id)
        setEditBatchName(res.data.name || '')
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to create batch.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleUpdateDraftBatch = async (e) => {
    e.preventDefault()
    if (!selectedBatch || selectedBatch.status !== 'draft') return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('save-batch', {
        batch_id: selectedBatch.id,
        name: editBatchName.trim(),
        expected_fulfillment_at: editBatchDate ? new Date(`${editBatchDate}T17:00:00`).toISOString() : null,
      })
      setFeedback({ type: 'success', message: res.message || 'Draft batch updated.' })
      await loadData()
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to update batch.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleUpdateLineQty = async (lineId, nextQty) => {
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('update-batch-line-qty', { line_id: lineId, qty: nextQty })
      setFeedback({ type: 'success', message: res.message || 'Batch line updated.' })
      await loadData()
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to update batch line.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleMarkOrdered = async () => {
    if (!selectedBatch) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('mark-batch-ordered', { batch_id: selectedBatch.id })
      setFeedback({ type: 'success', message: res.message || 'Batch marked as Ordered.' })
      await loadData()
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to mark batch ordered.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleCancelBatch = async (e) => {
    e.preventDefault()
    if (!selectedBatch) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('cancel-batch', {
        batch_id: selectedBatch.id,
        reason: cancelBatchReason.trim(),
      })
      setCancelBatchModal(false)
      setCancelBatchReason('')
      setFeedback({ type: 'success', message: res.message || 'Batch cancelled.' })
      await loadData()
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to cancel batch.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleExportBatchCsv = () => {
    if (!selectedBatch) return
    const headers = ['Title', 'Author', 'ISBN-13', 'Expected Qty', 'Status', 'Staging Location', 'Received At', 'Discrepancy Note']
    const rows = selectedBatchLines.map((l) => [
      l.title,
      l.author || '',
      l.isbn13 || '',
      l.qty_expected,
      l.status,
      l.staging_location || '',
      l.received_at ? formatDateTime(l.received_at) : '',
      l.discrepancy_note || '',
    ].map(csvCell).join(','))
    const meta = [
      ['Batch Name', selectedBatch.name],
      ['Status', selectedBatch.status],
      ['Expected Fulfillment', selectedBatch.expected_fulfillment_at ? formatDate(selectedBatch.expected_fulfillment_at) : '—'],
      [],
    ].map((p) => p.map(csvCell).join(','))
    const content = `\uFEFF${[...meta, headers.map(csvCell).join(','), ...rows].join('\n')}`
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `batch-${selectedBatch.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const handleReceiveLine = async (e) => {
    e.preventDefault()
    if (!receiveLine) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('receive-batch-line', {
        line_id: receiveLine.id,
        staging_location: receiveForm.staging_location.trim() || null,
        discrepancy_note: receiveForm.discrepancy_note.trim() || null,
      })
      setReceiveLine(null)
      setReceiveForm({ staging_location: '', discrepancy_note: '' })
      setFeedback({ type: 'success', message: res.message || 'Shipment line received into catalog.' })
      await loadData()
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to receive shipment line.' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="admin-ledger-page">
      <div className="admin-page-title-row">
        <div>
          <h1 className="admin-page-title">Acquisitions & Suggestions</h1>
          <div className="admin-page-desc">
            Review student book requests (UC-24), organize procurement batches, and receive shipments directly into catalog inventory (UC-25).
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" className="admin-btn-primary" onClick={() => setShowNewBatchModal(true)}>
            + New Draft Batch
          </button>
          <button type="button" className="admin-btn-outline" onClick={loadData}>
            ↻ Refresh
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            background: feedback.type === 'error' ? '#fee2e2' : '#dcfce7',
            color: feedback.type === 'error' ? '#991b1b' : '#166534',
            fontWeight: 600,
            fontSize: '14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: 700, color: 'inherit' }}
          >
            ✕
          </button>
        </div>
      )}

      <div className="admin-ledger-tabs">
        <button
          type="button"
          className={`admin-ledger-tab ${activeTab === 'suggestions' ? 'active' : ''}`}
          onClick={() => setActiveTab('suggestions')}
        >
          Student Suggestions ({groups.length})
        </button>
        <button
          type="button"
          className={`admin-ledger-tab ${activeTab === 'batches' ? 'active' : ''}`}
          onClick={() => setActiveTab('batches')}
        >
          Acquisition Batches ({batches.length})
        </button>
      </div>

      {loading ? (
        <p style={{ color: '#6e665e' }}>Loading acquisitions workspace...</p>
      ) : activeTab === 'suggestions' ? (
        <div style={{ display: 'grid', gridTemplateColumns: selectedGroup ? 'minmax(320px, 1.15fr) minmax(340px, 1fr)' : '1fr', gap: '16px', alignItems: 'start' }}>
          <div className="admin-ledger-receipts">
            <div className="admin-ledger-filters">
              <input
                type="text"
                placeholder="Search title, author, or ISBN..."
                value={groupSearch}
                onChange={(e) => setGroupSearch(e.target.value)}
                style={{ flex: 1 }}
              />
              <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} aria-label="Filter suggestion status">
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="in_batch">In Batch</option>
                <option value="received">Received</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>

            <div className="admin-ledger-table-wrap">
              <table className="admin-ledger-table">
                <thead>
                  <tr style={{ background: '#faf6f0', borderBottom: '1px solid #ede6db', color: '#52473f', fontSize: '13px' }}>
                    <th style={{ padding: '11px 14px' }}>Suggested Title</th>
                    <th style={{ padding: '11px 14px' }}>Demand</th>
                    <th style={{ padding: '11px 14px' }}>Status</th>
                    <th style={{ padding: '11px 14px' }}>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredGroups.length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ padding: '24px', textAlign: 'center', color: '#6e665e' }}>
                        No book suggestions match your filter.
                      </td>
                    </tr>
                  ) : (
                    filteredGroups.map((g) => (
                      <tr
                        key={g.id}
                        onClick={() => { setSelectedGroupId(g.id); setAddQty(Math.max(1, g.demand || 1)) }}
                        style={{
                          borderBottom: '1px solid #f3eee6',
                          cursor: 'pointer',
                          background: selectedGroupId === g.id ? '#faf3eb' : 'transparent',
                        }}
                      >
                        <td style={{ padding: '11px 14px' }}>
                          <div style={{ fontWeight: 600, color: '#241e19' }}>{g.canonical_title}</div>
                          <div style={{ fontSize: '12px', color: '#8c827a' }}>
                            {g.canonical_author || 'Unknown author'} {g.isbn_norm ? `· ISBN ${g.isbn_norm}` : ''}
                          </div>
                        </td>
                        <td style={{ padding: '11px 14px' }}>
                          <span style={{ fontWeight: 700, color: '#6e472a', background: '#faf6f0', padding: '2px 8px', borderRadius: '999px', fontSize: '12px' }}>
                            {g.demand} student{g.demand === 1 ? '' : 's'}
                          </span>
                        </td>
                        <td style={{ padding: '11px 14px' }}>
                          <Pill map={GROUP_BADGE} value={g.status} />
                        </td>
                        <td style={{ padding: '11px 14px', fontSize: '12px', color: '#6e665e' }}>
                          {formatDate(g.created_at)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {selectedGroup && (
            <aside style={{ background: '#fff', border: '1px solid #ede6db', borderRadius: '12px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                <div>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <h2 style={{ margin: 0, fontSize: '17px', color: '#241e19' }}>{selectedGroup.canonical_title}</h2>
                    <Pill map={GROUP_BADGE} value={selectedGroup.status} />
                  </div>
                  <div style={{ fontSize: '13px', color: '#6e665e', marginTop: '4px' }}>
                    {selectedGroup.canonical_author || 'Unknown author'} · Category: {selectedGroup.category || 'General'}
                    {selectedGroup.isbn_norm ? ` · ISBN: ${selectedGroup.isbn_norm}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGroupId(null)}
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#6e665e', fontSize: '16px' }}
                >
                  ✕
                </button>
              </div>

              {selectedGroup.rejection_reason && (
                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#fef2f2', color: '#991b1b', fontSize: '13px' }}>
                  <strong>Rejection reason:</strong> {selectedGroup.rejection_reason}
                </div>
              )}

              {/* Add to Draft Batch / Reject Controls */}
              {['pending', 'in_batch'].includes(selectedGroup.status) && (
                <div style={{ padding: '12px', borderRadius: '10px', background: '#faf6f0', border: '1px solid #ede6db', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#6e472a', textTransform: 'uppercase' }}>
                    Procurement Decision
                  </div>
                  {draftBatches.length === 0 ? (
                    <div style={{ fontSize: '13px', color: '#6e665e' }}>
                      No draft batch available.{' '}
                      <button
                        type="button"
                        onClick={() => setShowNewBatchModal(true)}
                        style={{ border: 'none', background: 'transparent', color: '#6e472a', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                      >
                        Create a draft batch first
                      </button>.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <select
                        value={targetBatchId}
                        onChange={(e) => setTargetBatchId(e.target.value)}
                        style={{ flex: 1, minWidth: '160px', padding: '7px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                      >
                        {draftBatches.map((b) => (
                          <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={addQty}
                        onChange={(e) => setAddQty(Math.max(1, Number(e.target.value) || 1))}
                        aria-label="Quantity to order"
                        style={{ width: '74px', padding: '7px 8px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                      />
                      <button type="button" className="admin-btn-primary" disabled={submitting} onClick={handleAddToBatch}>
                        Add to Batch
                      </button>
                    </div>
                  )}

                  {selectedGroup.status === 'pending' && (
                    <div>
                      <button
                        type="button"
                        className="admin-btn-outline"
                        style={{ borderColor: '#dc2626', color: '#b91c1c' }}
                        onClick={() => { setRejectReason(''); setRejectModalGroup(selectedGroup) }}
                      >
                        Reject Suggestion Group
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#241e19', marginBottom: '8px' }}>
                  Student Justifications ({selectedGroupRequests.length})
                </div>
                {selectedGroupRequests.length === 0 ? (
                  <p style={{ fontSize: '13px', color: '#8c827a', margin: 0 }}>No individual student notes attached.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {selectedGroupRequests.map((req) => (
                      <div key={req.id} style={{ padding: '10px 12px', borderRadius: '8px', border: '1px solid #ede6db', fontSize: '13px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                          <strong>{req.profiles?.full_name || 'Student'} ({req.profiles?.student_id || '—'})</strong>
                          <span style={{ fontSize: '11px', color: '#8c827a' }}>{formatDate(req.created_at)}</span>
                        </div>
                        <div style={{ color: '#52473f' }}>{req.reason}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      ) : (
        /* Acquisition Batches Tab (UC-24, UC-25) */
        <div style={{ display: 'grid', gridTemplateColumns: selectedBatch ? 'minmax(300px, 0.95fr) minmax(420px, 1.45fr)' : '1fr', gap: '16px', alignItems: 'start' }}>
          <div className="admin-ledger-receipts">
            <div className="admin-ledger-filters">
              <select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)} aria-label="Filter batch status">
                <option value="all">All batch statuses</option>
                <option value="draft">Draft</option>
                <option value="ordered">Ordered (Awaiting Receipt)</option>
                <option value="closed">Closed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>

            <div className="admin-ledger-table-wrap">
              <table className="admin-ledger-table">
                <thead>
                  <tr style={{ background: '#faf6f0', borderBottom: '1px solid #ede6db', color: '#52473f', fontSize: '13px' }}>
                    <th style={{ padding: '11px 14px' }}>Batch Name</th>
                    <th style={{ padding: '11px 14px' }}>Status</th>
                    <th style={{ padding: '11px 14px' }}>Titles</th>
                    <th style={{ padding: '11px 14px' }}>Expected</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBatches.length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ padding: '24px', textAlign: 'center', color: '#6e665e' }}>
                        No acquisition batches found.
                      </td>
                    </tr>
                  ) : (
                    filteredBatches.map((b) => {
                      const linesForBatch = batchLines.filter((l) => l.batch_id === b.id)
                      const receivedCount = linesForBatch.filter((l) => l.status === 'received').length
                      return (
                        <tr
                          key={b.id}
                          onClick={() => handleSelectBatch(b)}
                          style={{
                            borderBottom: '1px solid #f3eee6',
                            cursor: 'pointer',
                            background: selectedBatchId === b.id ? '#faf3eb' : 'transparent',
                          }}
                        >
                          <td style={{ padding: '11px 14px', fontWeight: 600, color: '#241e19' }}>{b.name}</td>
                          <td style={{ padding: '11px 14px' }}><Pill map={BATCH_BADGE} value={b.status} /></td>
                          <td style={{ padding: '11px 14px', fontSize: '13px', color: '#52473f' }}>
                            {receivedCount}/{linesForBatch.length} received
                          </td>
                          <td style={{ padding: '11px 14px', fontSize: '12px', color: '#6e665e' }}>
                            {b.expected_fulfillment_at ? formatDate(b.expected_fulfillment_at) : '—'}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {selectedBatch && (
            <aside style={{ background: '#fff', border: '1px solid #ede6db', borderRadius: '12px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h2 style={{ margin: 0, fontSize: '18px', color: '#241e19' }}>{selectedBatch.name}</h2>
                    <Pill map={BATCH_BADGE} value={selectedBatch.status} />
                  </div>
                  <div style={{ fontSize: '12px', color: '#8c827a', marginTop: '4px' }}>
                    Created: {formatDateTime(selectedBatch.created_at)}
                    {selectedBatch.ordered_at ? ` · Ordered: ${formatDateTime(selectedBatch.ordered_at)}` : ''}
                    {selectedBatch.closed_at ? ` · Closed: ${formatDateTime(selectedBatch.closed_at)}` : ''}
                    {selectedBatch.cancelled_at ? ` · Cancelled: ${formatDateTime(selectedBatch.cancelled_at)}` : ''}
                  </div>
                  {selectedBatch.cancellation_reason && (
                    <div style={{ fontSize: '12px', color: '#991b1b', marginTop: '4px' }}>
                      Cancellation reason: {selectedBatch.cancellation_reason}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <button type="button" className="admin-btn-outline" style={{ fontSize: '12px', padding: '5px 10px' }} onClick={handleExportBatchCsv}>
                    Export CSV
                  </button>
                  {['draft', 'ordered'].includes(selectedBatch.status) &&
                    !selectedBatchLines.some((l) => l.status === 'received') && (
                      <button
                        type="button"
                        className="admin-btn-outline"
                        style={{ fontSize: '12px', padding: '5px 10px', borderColor: '#dc2626', color: '#b91c1c' }}
                        onClick={() => { setCancelBatchReason(''); setCancelBatchModal(true) }}
                      >
                        Cancel Batch
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => setSelectedBatchId(null)}
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#6e665e', fontSize: '16px' }}
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Draft Batch Metadata Editor + Mark Ordered */}
              {selectedBatch.status === 'draft' && (
                <form onSubmit={handleUpdateDraftBatch} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end', padding: '12px', background: '#faf6f0', borderRadius: '10px', border: '1px solid #ede6db' }}>
                  <label style={{ flex: 1, minWidth: '170px', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', fontWeight: 600 }}>
                    Batch Name
                    <input
                      type="text"
                      required
                      value={editBatchName}
                      onChange={(e) => setEditBatchName(e.target.value)}
                      style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', fontWeight: 600 }}>
                    Expected Fulfillment
                    <input
                      type="date"
                      value={editBatchDate}
                      onChange={(e) => setEditBatchDate(e.target.value)}
                      style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
                    />
                  </label>
                  <button type="submit" className="admin-btn-outline" disabled={submitting}>Save Draft</button>
                  <button
                    type="button"
                    className="admin-btn-primary"
                    disabled={submitting || selectedBatchLines.length === 0}
                    onClick={handleMarkOrdered}
                  >
                    Mark as Ordered
                  </button>
                </form>
              )}

              {/* Batch Lines */}
              <div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#241e19', marginBottom: '8px' }}>
                  Order Lines ({selectedBatchLines.length})
                </div>
                {selectedBatchLines.length === 0 ? (
                  <div style={{ padding: '16px', borderRadius: '8px', background: '#faf6f0', color: '#6e665e', fontSize: '13px' }}>
                    No titles in this batch yet. Switch to the Student Suggestions tab to add titles.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {selectedBatchLines.map((line) => (
                      <div
                        key={line.id}
                        style={{
                          padding: '12px',
                          borderRadius: '8px',
                          border: '1px solid #ede6db',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '12px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, color: '#241e19', fontSize: '14px' }}>{line.title}</div>
                          <div style={{ fontSize: '12px', color: '#6e665e' }}>
                            {line.author || 'Unknown'} {line.isbn13 ? `· ISBN ${line.isbn13}` : ''} · Qty: <strong>{line.qty_expected}</strong>
                          </div>
                          {line.status === 'received' && (
                            <div style={{ fontSize: '12px', color: '#166534', marginTop: '3px' }}>
                              ✓ Received at shelf <strong>{line.staging_location}</strong> on {formatDateTime(line.received_at)}
                              {line.discrepancy_note ? ` · Note: ${line.discrepancy_note}` : ''}
                            </div>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                          {selectedBatch.status === 'draft' && (
                            <>
                              <button
                                type="button"
                                className="admin-btn-outline"
                                style={{ padding: '4px 10px' }}
                                disabled={submitting}
                                onClick={() => handleUpdateLineQty(line.id, line.qty_expected - 1)}
                                title={line.qty_expected <= 1 ? 'Remove line' : 'Decrease quantity'}
                              >
                                {line.qty_expected <= 1 ? 'Remove' : '−'}
                              </button>
                              <button
                                type="button"
                                className="admin-btn-outline"
                                style={{ padding: '4px 10px' }}
                                disabled={submitting}
                                onClick={() => handleUpdateLineQty(line.id, line.qty_expected + 1)}
                              >
                                +
                              </button>
                            </>
                          )}

                          {selectedBatch.status === 'ordered' && line.status === 'pending' && (
                            <button
                              type="button"
                              className="admin-btn-primary"
                              onClick={() => {
                                setReceiveForm({ staging_location: '', discrepancy_note: '' })
                                setReceiveLine(line)
                              }}
                            >
                              Receive Shipment ({line.qty_expected})
                            </button>
                          )}

                          {line.status === 'received' && (
                            <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: '#dcfce7', color: '#166534' }}>
                              Received
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Immutable Batch Activity Log */}
              <div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: '#241e19', marginBottom: '8px' }}>
                  Activity History (Immutable)
                </div>
                {selectedBatchActivity.length === 0 ? (
                  <p style={{ fontSize: '12px', color: '#8c827a', margin: 0 }}>No activity entries yet.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '200px', overflowY: 'auto' }}>
                    {selectedBatchActivity.map((act) => (
                      <div key={act.id} style={{ fontSize: '12px', padding: '8px 10px', borderRadius: '6px', background: '#faf6f0', border: '1px solid #ede6db' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#8c827a', marginBottom: '2px' }}>
                          <strong style={{ color: '#241e19' }}>{act.actor_label} · {act.action}</strong>
                          <span>{formatDateTime(act.at)}</span>
                        </div>
                        <div style={{ color: '#52473f' }}>{act.details}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      )}

      {/* Reject Suggestion Modal */}
      {rejectModalGroup && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(36,30,25,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400, padding: '16px' }}>
          <form onSubmit={handleRejectGroup} style={{ background: '#fff', borderRadius: '12px', padding: '22px', width: '100%', maxWidth: '440px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <h2 style={{ margin: 0, fontSize: '18px', color: '#991b1b' }}>Reject Suggestion</h2>
            <p style={{ margin: 0, fontSize: '13px', color: '#52473f' }}>
              Declining <strong>{rejectModalGroup.canonical_title}</strong> will notify all requesting students with your justification.
            </p>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
              Mandatory Justification *
              <textarea
                required
                rows={3}
                placeholder="e.g., Out of print / already covered by equivalent title in catalog..."
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="admin-btn-outline" onClick={() => setRejectModalGroup(null)} disabled={submitting}>Cancel</button>
              <button type="submit" className="admin-btn-primary" style={{ backgroundColor: '#b91c1c' }} disabled={submitting}>
                {submitting ? 'Rejecting...' : 'Confirm Reject'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create New Draft Batch Modal */}
      {showNewBatchModal && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(36,30,25,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400, padding: '16px' }}>
          <form onSubmit={handleCreateBatch} style={{ background: '#fff', borderRadius: '12px', padding: '22px', width: '100%', maxWidth: '440px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <h2 style={{ margin: 0, fontSize: '18px', color: '#241e19' }}>New Acquisition Batch</h2>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
              Batch Name *
              <input
                type="text"
                required
                placeholder="e.g., Q1 2027 Engineering Textbooks"
                value={newBatchForm.name}
                onChange={(e) => setNewBatchForm((f) => ({ ...f, name: e.target.value }))}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
              Expected Fulfillment Date (optional)
              <input
                type="date"
                value={newBatchForm.expected_fulfillment_at}
                onChange={(e) => setNewBatchForm((f) => ({ ...f, expected_fulfillment_at: e.target.value }))}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="admin-btn-outline" onClick={() => setShowNewBatchModal(false)} disabled={submitting}>Cancel</button>
              <button type="submit" className="admin-btn-primary" disabled={submitting}>
                {submitting ? 'Creating...' : 'Create Draft Batch'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancel Batch Modal (UC-24 §2.2.4) */}
      {cancelBatchModal && selectedBatch && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(36,30,25,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400, padding: '16px' }}>
          <form onSubmit={handleCancelBatch} style={{ background: '#fff', borderRadius: '12px', padding: '22px', width: '100%', maxWidth: '440px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <h2 style={{ margin: 0, fontSize: '18px', color: '#991b1b' }}>Cancel Acquisition Batch</h2>
            <p style={{ margin: 0, fontSize: '13px', color: '#52473f' }}>
              Cancelling <strong>{selectedBatch.name}</strong> will return all linked suggestions back to the Pending queue.
            </p>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
              Mandatory Cancellation Reason *
              <textarea
                required
                rows={3}
                placeholder="Explain why this acquisition batch is being cancelled..."
                value={cancelBatchReason}
                onChange={(e) => setCancelBatchReason(e.target.value)}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="admin-btn-outline" onClick={() => setCancelBatchModal(false)} disabled={submitting}>Keep Batch</button>
              <button type="submit" className="admin-btn-primary" style={{ backgroundColor: '#b91c1c' }} disabled={submitting}>
                {submitting ? 'Cancelling...' : 'Confirm Cancel Batch'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Receive Shipment Line Modal (UC-25 / FR-SUGG-07) */}
      {receiveLine && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(36,30,25,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400, padding: '16px' }}>
          <form onSubmit={handleReceiveLine} style={{ background: '#fff', borderRadius: '12px', padding: '22px', width: '100%', maxWidth: '460px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <h2 style={{ margin: 0, fontSize: '18px', color: '#241e19' }}>Receive Shipment Line</h2>
            <p style={{ margin: 0, fontSize: '13px', color: '#52473f' }}>
              Receiving <strong>{receiveLine.title}</strong> ({receiveLine.qty_expected} copy/copies). Copies will be generated with barcodes, logged as <code>batch_receipt</code>, promote any waiting reservations, and notify requesting students.
            </p>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
              Target Shelf Staging Location (optional)
              <input
                type="text"
                placeholder="e.g., CS-NEW-A1 (defaults to book shelf or STAGING)"
                value={receiveForm.staging_location}
                onChange={(e) => setReceiveForm((f) => ({ ...f, staging_location: e.target.value }))}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 600 }}>
              Discrepancy / Inspection Note (optional)
              <textarea
                rows={2}
                placeholder="Note any packaging issues or quantity discrepancies..."
                value={receiveForm.discrepancy_note}
                onChange={(e) => setReceiveForm((f) => ({ ...f, discrepancy_note: e.target.value }))}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #d6cec3' }}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="admin-btn-outline" onClick={() => setReceiveLine(null)} disabled={submitting}>Cancel</button>
              <button type="submit" className="admin-btn-primary" disabled={submitting}>
                {submitting ? 'Receiving...' : `Receive & Create ${receiveLine.qty_expected} Copies`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
