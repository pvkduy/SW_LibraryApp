import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate, formatDateTime } from '../../../lib/dateFormat'
import { formatVndInput, handleVndInputChange } from '../../../lib/currencyFormat'
import { useSlidingIndicator } from '../../../lib/useSlidingIndicator'
import { AdminFilterSelect, AdminSearchBar, AdminTablePagination, AdminTableToolbar, formatTableCount } from '../components/AdminTableControls'
import { AdminBookCover } from '../components/AdminBookCover'
import { AdminTableRowSkeleton } from '../components/AdminSkeletons'
import './acquisitions.css'

const ACQ_PAGE_SIZE = 15

const GROUP_BADGE = {
  pending: { cls: 'admin-badge-warn', label: 'Pending Review' },
  in_batch: { cls: 'admin-badge-info', label: 'In Batch' },
  received: { cls: 'admin-badge-success', label: 'Received' },
  rejected: { cls: 'admin-badge-danger', label: 'Rejected' },
}

const BATCH_BADGE = {
  draft: { cls: 'admin-badge-warn', label: 'Draft' },
  ordered: { cls: 'admin-badge-info', label: 'Ordered' },
  closed: { cls: 'admin-badge-success', label: 'Closed' },
  cancelled: { cls: 'admin-badge-danger', label: 'Cancelled' },
}

function csvCell(value) {
  let str = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`
  return `"${str.replaceAll('"', '""')}"`
}

function toLocalDateInput(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function initialsOf(name) {
  if (!name) return 'ST'
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'ST'
}

function Pill({ map, value }) {
  const s = map[value] || { cls: 'admin-badge-muted', label: value }
  return (
    <span className={`admin-badge ${s.cls}`}>
      {s.label}
    </span>
  )
}

export function AcquisitionsPage({ initialBatchId = null }) {
  const [activeTab, setActiveTab] = useState(initialBatchId ? 'batches' : 'suggestions') // suggestions | batches
  const acqTabsSlider = useSlidingIndicator(activeTab)
  const [batchDetailViewId, setBatchDetailViewId] = useState(null)

  const cachedAcq = getCachedView('admin:acquisitions')
  const [groups, setGroups] = useState(() => cachedAcq?.groups || [])
  const [suggestions, setSuggestions] = useState(() => cachedAcq?.suggestions || [])
  const [batches, setBatches] = useState(() => cachedAcq?.batches || [])
  const [batchLines, setBatchLines] = useState(() => cachedAcq?.batchLines || [])
  const [batchActivity, setBatchActivity] = useState(() => cachedAcq?.batchActivity || [])
  const [loading, setLoading] = useState(() => cachedAcq === undefined)
  const [feedback, setFeedback] = useState(null)

  // Suggestions filters & selection (A-11)
  const [groupFilter, setGroupFilter] = useState('all')
  const [groupSearch, setGroupSearch] = useState('')
  const [groupSort, setGroupSort] = useState('demand') // demand | newest
  const [groupPage, setGroupPage] = useState(1)
  const [selectedGroupId, setSelectedGroupId] = useState(null)
  const [targetBatchId, setTargetBatchId] = useState('')
  const [addQty, setAddQty] = useState(2)
  const [inlineRejectReason, setInlineRejectReason] = useState('')

  // Batches filters & selection (A-12)
  const [batchFilter, setBatchFilter] = useState('all')
  const [batchSearch, setBatchSearch] = useState('')
  const [batchSort, setBatchSort] = useState('newest') // newest | target | name
  const [batchPage, setBatchPage] = useState(1)
  const [selectedBatchId, setSelectedBatchId] = useState(initialBatchId)
  const [editBatchName, setEditBatchName] = useState('')
  const [editBatchDate, setEditBatchDate] = useState('')

  // Batch Detail (UC-25)
  const [detailLineFilter, setDetailLineFilter] = useState('all') // all | pending | received
  const [selectedLineId, setSelectedLineId] = useState(null)
  const [receiveForm, setReceiveForm] = useState({ staging_location: '', discrepancy_note: '' })

  // Uncataloged Book Quick-Create Modal (UC-25 §2.2.1 / POL-12)
  const [catalogLine, setCatalogLine] = useState(null)
  const [catalogBookForm, setCatalogBookForm] = useState({
    title: '',
    authors: '',
    isbn13: '',
    category: 'General',
    collection: 'standard',
    replacement_price: 150000,
    shelf_location: '',
  })

  // Modals
  const [showNewBatchModal, setShowNewBatchModal] = useState(false)
  const [newBatchForm, setNewBatchForm] = useState({ name: '', expected_fulfillment_at: '' })
  const [cancelBatchModal, setCancelBatchModal] = useState(false)
  const [cancelBatchReason, setCancelBatchReason] = useState('')
  const [modalError, setModalError] = useState(null)
  const [modalAttempted, setModalAttempted] = useState(false)
  const [inlineRejectError, setInlineRejectError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const loadData = useCallback(async ({ showSkeleton = false } = {}) => {
    if (showSkeleton || getCachedView('admin:acquisitions') === undefined) setLoading(true)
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
          .select('*, books ( id, cover_path )')
          .order('created_at', { ascending: true }),
        supabase
          .from('batch_activity')
          .select('*')
          .order('at', { ascending: false })
          .limit(120),
      ])

      if (grpErr) throw grpErr
      if (sugErr) throw sugErr
      if (batErr) throw batErr
      if (lineErr) throw lineErr
      if (actErr) throw actErr

      const nextGroups = grpData || []
      const nextSuggestions = sugData || []
      const nextBatches = batData || []
      const nextLines = lineData || []
      const nextActivity = actData || []
      setCachedView('admin:acquisitions', {
        groups: nextGroups,
        suggestions: nextSuggestions,
        batches: nextBatches,
        batchLines: nextLines,
        batchActivity: nextActivity,
      })
      setGroups(nextGroups)
      setSuggestions(nextSuggestions)
      setBatches(nextBatches)
      setBatchLines(nextLines)
      setBatchActivity(nextActivity)

      const drafts = (batData || []).filter((b) => b.status === 'draft')
      setTargetBatchId((prev) => (prev && drafts.some((b) => b.id === prev) ? prev : (drafts[0]?.id || '')))
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Unable to load acquisitions data.' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  useEffect(() => {
    if (!feedback) return undefined
    const timer = window.setTimeout(() => setFeedback(null), 4500)
    return () => window.clearTimeout(timer)
  }, [feedback])

  // Sync draft editor fields if initialBatchId was passed
  useEffect(() => {
    if (!initialBatchId || batches.length === 0) return
    const match = batches.find((b) => b.id === initialBatchId)
    if (match) {
      setSelectedBatchId(match.id)
      setEditBatchName(match.name || '')
      setEditBatchDate(toLocalDateInput(match.expected_fulfillment_at))
      if (match.status !== 'draft') {
        setBatchDetailViewId(match.id)
      }
    }
  }, [initialBatchId, batches])

  const draftBatches = useMemo(() => batches.filter((b) => b.status === 'draft'), [batches])

  const filteredGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase()
    const list = groups.filter((g) => {
      if (groupFilter !== 'all' && g.status !== groupFilter) return false
      if (!q) return true
      return (
        g.canonical_title?.toLowerCase().includes(q) ||
        g.canonical_author?.toLowerCase().includes(q) ||
        g.isbn_norm?.toLowerCase().includes(q)
      )
    })
    if (groupSort === 'demand_asc') {
      return [...list].sort((a, b) => (a.demand || 0) - (b.demand || 0))
    }
    if (groupSort === 'newest') {
      return [...list].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    }
    if (groupSort === 'oldest') {
      return [...list].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
    }
    if (groupSort === 'title_asc') {
      return [...list].sort((a, b) => String(a.canonical_title || '').localeCompare(String(b.canonical_title || '')))
    }
    if (groupSort === 'status_asc') {
      const order = { pending: 0, in_batch: 1, received: 2, rejected: 3 }
      return [...list].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9))
    }
    return [...list].sort((a, b) => (b.demand || 0) - (a.demand || 0))
  }, [groups, groupFilter, groupSearch, groupSort])

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) || null,
    [groups, selectedGroupId],
  )

  const selectedGroupRequests = useMemo(
    () => suggestions.filter((s) => s.group_id === selectedGroupId && s.status !== 'withdrawn'),
    [suggestions, selectedGroupId],
  )

  const filteredBatches = useMemo(() => {
    const q = batchSearch.trim().toLowerCase()
    const list = batches.filter((b) => {
      if (batchFilter !== 'all' && b.status !== batchFilter) return false
      if (!q) return true
      return b.name?.toLowerCase().includes(q) || b.id?.toLowerCase().includes(q)
    })
    if (batchSort === 'name') {
      return [...list].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
    }
    if (batchSort === 'oldest') {
      return [...list].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
    }
    if (batchSort === 'status_asc') {
      const order = { draft: 0, ordered: 1, closed: 2, cancelled: 3 }
      return [...list].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9))
    }
    if (batchSort === 'copies_desc') {
      const countCopies = (batch) => (batch.batch_lines || []).reduce((sum, l) => sum + (Number(l.qty_expected) || 0), 0)
      return [...list].sort((a, b) => countCopies(b) - countCopies(a))
    }
    if (batchSort === 'target') {
      return [...list].sort((a, b) => {
        const aTime = a.expected_fulfillment_at ? new Date(a.expected_fulfillment_at).getTime() : Number.MAX_SAFE_INTEGER
        const bTime = b.expected_fulfillment_at ? new Date(b.expected_fulfillment_at).getTime() : Number.MAX_SAFE_INTEGER
        return aTime - bTime
      })
    }
    return [...list].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  }, [batches, batchFilter, batchSearch, batchSort])

  const groupTotalPages = Math.max(1, Math.ceil(filteredGroups.length / ACQ_PAGE_SIZE))
  const safeGroupPage = Math.min(groupPage, groupTotalPages)
  const visibleGroups = filteredGroups.slice(
    (safeGroupPage - 1) * ACQ_PAGE_SIZE,
    safeGroupPage * ACQ_PAGE_SIZE,
  )

  const batchTotalPages = Math.max(1, Math.ceil(filteredBatches.length / ACQ_PAGE_SIZE))
  const safeBatchPage = Math.min(batchPage, batchTotalPages)
  const visibleBatches = filteredBatches.slice(
    (safeBatchPage - 1) * ACQ_PAGE_SIZE,
    safeBatchPage * ACQ_PAGE_SIZE,
  )

  const batchStats = useMemo(() => {
    const drafts = batches.filter((b) => b.status === 'draft')
    const ordered = batches.filter((b) => b.status === 'ordered')
    const closed = batches.filter((b) => b.status === 'closed')
    const sumQty = (list) =>
      batchLines
        .filter((l) => list.some((b) => b.id === l.batch_id))
        .reduce((acc, l) => acc + (Number(l.qty_expected) || 0), 0)
    const countLines = (list) =>
      batchLines.filter((l) => list.some((b) => b.id === l.batch_id)).length
    return {
      draftCount: drafts.length,
      draftTitles: countLines(drafts),
      draftCopies: sumQty(drafts),
      orderedCount: ordered.length,
      orderedCopies: sumQty(ordered),
      closedCount: closed.length,
    }
  }, [batches, batchLines])

  const activeBatchId = batchDetailViewId || selectedBatchId
  const selectedBatch = useMemo(
    () => batches.find((b) => b.id === activeBatchId) || null,
    [batches, activeBatchId],
  )

  const selectedBatchLines = useMemo(
    () => batchLines.filter((l) => l.batch_id === activeBatchId),
    [batchLines, activeBatchId],
  )

  const selectedBatchActivity = useMemo(
    () => batchActivity.filter((a) => a.batch_id === activeBatchId),
    [batchActivity, activeBatchId],
  )

  const selectedDetailLine = useMemo(
    () => selectedBatchLines.find((l) => l.id === selectedLineId) || null,
    [selectedBatchLines, selectedLineId],
  )

  const visibleDetailLines = useMemo(() => {
    if (detailLineFilter === 'pending') return selectedBatchLines.filter((l) => l.status === 'pending')
    if (detailLineFilter === 'received') return selectedBatchLines.filter((l) => l.status === 'received')
    return selectedBatchLines
  }, [selectedBatchLines, detailLineFilter])

  const handleSelectBatch = (batch) => {
    setSelectedBatchId(batch.id)
    setEditBatchName(batch.name || '')
    setEditBatchDate(toLocalDateInput(batch.expected_fulfillment_at))
  }

  const openBatchDetail = (batch) => {
    handleSelectBatch(batch)
    setBatchDetailViewId(batch.id)
    setDetailLineFilter('all')
    const lines = batchLines.filter((l) => l.batch_id === batch.id)
    const firstPending = lines.find((l) => l.status === 'pending') || lines[0] || null
    setSelectedLineId(firstPending?.id || null)
    setReceiveForm({ staging_location: '', discrepancy_note: '' })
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

  const handleRejectGroupInline = async () => {
    if (!selectedGroup) return
    if (!inlineRejectReason.trim()) {
      setInlineRejectError('Please enter a mandatory rejection justification before rejecting.')
      return
    }
    setSubmitting(true)
    setInlineRejectError(null)
    setFeedback(null)
    try {
      const res = await api.invoke('reject-suggestion-group', {
        group_id: selectedGroup.id,
        reason: inlineRejectReason.trim(),
      })
      setInlineRejectReason('')
      setInlineRejectError(null)
      setFeedback({ type: 'success', message: res.message || 'Suggestion group rejected and requesters notified.' })
      await loadData()
    } catch (err) {
      const message = err.message || 'Unable to reject suggestion group.'
      setInlineRejectError(message)
      setFeedback({ type: 'error', message })
    } finally {
      setSubmitting(false)
    }
  }

  const handleCreateBatch = async (e) => {
    e.preventDefault()
    if (!newBatchForm.name.trim()) {
      setModalAttempted(true)
      setModalError('Please enter a batch name before creating the draft batch.')
      return
    }
    setSubmitting(true)
    setModalError(null)
    setFeedback(null)
    try {
      const res = await api.invoke('save-batch', {
        name: newBatchForm.name.trim(),
        expected_fulfillment_at: newBatchForm.expected_fulfillment_at
          ? new Date(`${newBatchForm.expected_fulfillment_at}T17:00:00`).toISOString()
          : null,
      })
      setShowNewBatchModal(false)
      setModalError(null)
      setModalAttempted(false)
      setNewBatchForm({ name: '', expected_fulfillment_at: '' })
      setFeedback({ type: 'success', message: res.message || 'Draft batch created.' })
      await loadData()
      if (res.data?.batch_id) {
        setActiveTab('batches')
        setBatchDetailViewId(null)
        setSelectedBatchId(res.data.batch_id)
        setEditBatchName(res.data.name || '')
      }
    } catch (err) {
      const message = err.message || 'Unable to create batch.'
      setModalError(message)
      setFeedback({ type: 'error', message })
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
      setFeedback({ type: 'success', message: res.message || 'Draft batch saved.' })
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
      setFeedback({ type: 'success', message: res.message || 'Batch marked as Ordered. Lines are now locked.' })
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
    if (!cancelBatchReason.trim()) {
      setModalAttempted(true)
      setModalError('Please enter a mandatory cancellation reason before cancelling this batch.')
      return
    }
    setSubmitting(true)
    setModalError(null)
    setFeedback(null)
    try {
      const res = await api.invoke('cancel-batch', {
        batch_id: selectedBatch.id,
        reason: cancelBatchReason.trim(),
      })
      setCancelBatchModal(false)
      setModalError(null)
      setModalAttempted(false)
      setCancelBatchReason('')
      setFeedback({ type: 'success', message: res.message || 'Batch cancelled and suggestions returned to queue.' })
      await loadData()
    } catch (err) {
      const message = err.message || 'Unable to cancel batch.'
      setModalError(message)
      setFeedback({ type: 'error', message })
    } finally {
      setSubmitting(false)
    }
  }

  const handleExportBatchCsv = (batchToExport = selectedBatch) => {
    const target = batchToExport || selectedBatch
    if (!target) {
      // Export all batches summary if none selected
      const headers = ['Batch Name', 'Status', 'Expected Fulfillment', 'Titles', 'Total Copies', 'Created At']
      const rows = filteredBatches.map((b) => {
        const lines = batchLines.filter((l) => l.batch_id === b.id)
        const totalQty = lines.reduce((acc, l) => acc + (Number(l.qty_expected) || 0), 0)
        return [
          b.name,
          b.status,
          b.expected_fulfillment_at ? formatDate(b.expected_fulfillment_at) : '',
          lines.length,
          totalQty,
          formatDateTime(b.created_at),
        ].map(csvCell).join(',')
      })
      const content = `\uFEFF${[headers.map(csvCell).join(','), ...rows].join('\n')}`
      const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'acquisitions-batches.csv'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      return
    }

    const lines = batchLines.filter((l) => l.batch_id === target.id)
    const headers = ['Title', 'Author', 'ISBN-13', 'Expected Qty', 'Status', 'Staging Location', 'Received At', 'Discrepancy Note']
    const rows = lines.map((l) => [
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
      ['Batch Name', target.name],
      ['Status', target.status],
      ['Expected Fulfillment', target.expected_fulfillment_at ? formatDate(target.expected_fulfillment_at) : '—'],
      [],
    ].map((p) => p.map(csvCell).join(','))
    const content = `\uFEFF${[...meta, headers.map(csvCell).join(','), ...rows].join('\n')}`
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `batch-${target.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const handleReceiveSelectedLine = async (e, explicitBookId = null) => {
    if (e) e.preventDefault()
    if (!selectedDetailLine) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const res = await api.invoke('receive-batch-line', {
        line_id: selectedDetailLine.id,
        staging_location: receiveForm.staging_location.trim() || null,
        discrepancy_note: receiveForm.discrepancy_note.trim() || null,
        book_id: explicitBookId || selectedDetailLine.book_id || null,
      })
      const barcodes = Array.isArray(res?.data?.barcodes) ? res.data.barcodes : []
      const barcodeSuffix = barcodes.length > 0 ? ` Barcodes: ${barcodes.slice(0, 5).join(', ')}${barcodes.length > 5 ? ` (+${barcodes.length - 5} more)` : ''}.` : ''
      setReceiveForm({ staging_location: '', discrepancy_note: '' })
      setFeedback({
        type: 'success',
        message: `${res.message || 'Shipment line received into catalog.'}${barcodeSuffix}`,
      })
      await loadData()
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Unable to receive shipment line.' })
    } finally {
      setSubmitting(false)
    }
  }

  // UC-25 §2.2.1 (POL-12): Create catalog record first if title is not yet in catalog
  const openCreateBookModal = (line) => {
    setModalError(null)
    setModalAttempted(false)
    setCatalogLine(line)
    setCatalogBookForm({
      title: line.title || '',
      authors: line.author || '',
      isbn13: line.isbn13 || '',
      category: 'General',
      collection: 'standard',
      replacement_price: 150000,
      shelf_location: receiveForm.staging_location.trim(),
    })
  }

  const handleCreateBookAndReceive = async (e) => {
    e.preventDefault()
    if (!catalogLine) return
    const missingTitle = !catalogBookForm.title.trim()
    const missingAuthors = !catalogBookForm.authors.split(',').map((a) => a.trim()).filter(Boolean).length
    if (missingTitle || missingAuthors) {
      setModalAttempted(true)
      if (missingTitle && missingAuthors) {
        setModalError('Please enter both the book title and at least one author.')
      } else if (missingTitle) {
        setModalError('Please enter a book title before saving.')
      } else {
        setModalError('Please enter at least one author before saving.')
      }
      return
    }
    setSubmitting(true)
    setModalError(null)
    setFeedback(null)
    try {
      const saved = await api.invoke('save-book', {
        title: catalogBookForm.title.trim(),
        authors: catalogBookForm.authors.split(',').map((a) => a.trim()).filter(Boolean),
        isbn13: catalogBookForm.isbn13.trim() || null,
        category: catalogBookForm.category.trim() || 'General',
        collection: catalogBookForm.collection,
        replacement_price: Number(catalogBookForm.replacement_price) || 150000,
        shelf_location: catalogBookForm.shelf_location.trim() || null,
        status: 'active',
      })
      const createdBookId = saved?.book?.id || saved?.data?.id || saved?.id || null
      setCatalogLine(null)
      setModalError(null)
      setModalAttempted(false)
      await handleReceiveSelectedLine(null, createdBookId)
    } catch (err) {
      const message = err.message || 'Unable to create catalog record.'
      setModalError(message)
      setFeedback({ type: 'error', message })
      setSubmitting(false)
    }
  }

  const floatingToast = feedback && (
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
  )

  // Dedicated Batch Detail View (UC-25)
  if (batchDetailViewId && selectedBatch) {
    const totalCopies = selectedBatchLines.reduce((acc, l) => acc + (Number(l.qty_expected) || 0), 0)
    const receivedLinesCount = selectedBatchLines.filter((l) => l.status === 'received').length
    const totalLinesCount = selectedBatchLines.length
    const pctComplete = totalLinesCount > 0 ? Math.round((receivedLinesCount / totalLinesCount) * 100) : 0
    const canCancel = ['draft', 'ordered'].includes(selectedBatch.status) && receivedLinesCount === 0

    return (
      <div className="acq-page">
        <div className="acq-header">
          <div>
            <button
              type="button"
              className="acq-back-btn"
              onClick={() => setBatchDetailViewId(null)}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
              <span>Back to Batches</span>
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h1 className="acq-title">{selectedBatch.name}</h1>
              <Pill map={BATCH_BADGE} value={selectedBatch.status} />
            </div>
            <p className="acq-subtitle">
              Expected fulfillment: {selectedBatch.expected_fulfillment_at ? formatDate(selectedBatch.expected_fulfillment_at) : 'Not set'}
              {selectedBatch.ordered_at ? ` · Ordered ${formatDateTime(selectedBatch.ordered_at)}` : ''}
              {selectedBatch.closed_at ? ` · Closed ${formatDateTime(selectedBatch.closed_at)}` : ''}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignSelf: 'flex-end' }}>
            <button type="button" className="acq-btn-outline" onClick={() => handleExportBatchCsv(selectedBatch)}>
              ↓ Export CSV
            </button>
            {canCancel && (
              <button
                type="button"
                className="acq-btn-danger-outline"
                onClick={() => { setCancelBatchReason(''); setModalError(null); setModalAttempted(false); setCancelBatchModal(true) }}
              >
                Cancel Batch
              </button>
            )}
          </div>
        </div>

        {/* 2 Summary KPI Cards */}
        <div className="acq-kpi-grid-2">
          <div className="acq-kpi-card">
            <div className="admin-kpi-top">
              <div className="acq-kpi-label">Total Ordered</div>
            </div>
            <div className="admin-kpi-bottom">
              <div className="acq-kpi-val">{totalCopies.toLocaleString('vi-VN')}</div>
              <span className="admin-kpi-sub">
                {totalLinesCount} {totalLinesCount === 1 ? 'title' : 'titles'}
              </span>
            </div>
          </div>

          <div className="acq-kpi-card">
            <div className="admin-kpi-top">
              <div className="acq-kpi-label">Received Intake</div>
            </div>
            <div>
              <div className="admin-kpi-bottom">
                <div className="acq-kpi-val">{receivedLinesCount} / {totalLinesCount}</div>
                <span className="admin-kpi-sub">{pctComplete}% complete</span>
              </div>
              <div className="acq-progress-track">
                <div className="acq-progress-fill" style={{ width: `${pctComplete}%` }} />
              </div>
            </div>
          </div>
        </div>

        <div className="acq-split">
          {/* Batch Items per Line Table */}
          <section className="acq-card">
            <AdminTableToolbar
              meta={(
                <>
                  Batch Items per Line · {formatTableCount(visibleDetailLines.length, 'line', 'lines', totalLinesCount)}
                </>
              )}
              extraActions={(
                <div className="admin-filter-tabs">
                  {[
                    { id: 'all', label: 'All', count: totalLinesCount },
                    { id: 'pending', label: 'Pending', count: totalLinesCount - receivedLinesCount },
                    { id: 'received', label: 'Received', count: receivedLinesCount },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`admin-pill-btn ${detailLineFilter === f.id ? 'active' : ''}`}
                      onClick={() => setDetailLineFilter(f.id)}
                    >
                      {f.label} <span className="admin-pill-count">{f.count}</span>
                    </button>
                  ))}
                </div>
              )}
              onRefresh={() => loadData({ showSkeleton: true })}
              refreshDisabled={loading}
            />

            <div className="acq-table-wrap">
              <table className="acq-table">
                <thead>
                  <tr>
                    <th>Book &amp; Author</th>
                    <th>ISBN</th>
                    <th>Ordered</th>
                    <th>Received</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <AdminTableRowSkeleton colSpan={5} rows={4} label="Loading batch lines" />
                  ) : visibleDetailLines.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: '#786d62', padding: '28px' }}>
                        No lines match this filter.
                      </td>
                    </tr>
                  ) : (
                    visibleDetailLines.map((line) => {
                      const isRec = line.status === 'received'
                      return (
                        <tr
                          key={line.id}
                          className={selectedLineId === line.id ? 'selected' : ''}
                          onClick={() => {
                            setSelectedLineId(line.id)
                            setReceiveForm({
                              staging_location: line.staging_location || '',
                              discrepancy_note: line.discrepancy_note || '',
                            })
                          }}
                        >
                          <td>
                            <div className="admin-book-cell">
                              <AdminBookCover coverPath={line.books?.cover_path} title={line.title} size="sm" />
                              <div className="admin-book-cell-text">
                                <div className="acq-book-title">{line.title}</div>
                                <div className="acq-book-sub">
                                  {line.author || 'Unknown Author'}
                                </div>
                                {!line.book_id && !isRec && (
                                  <span className="admin-badge admin-badge-warn" style={{ marginTop: '4px' }}>
                                    Not yet in catalog
                                  </span>
                                )}
                                {isRec && line.staging_location && (
                                  <span className="acq-meta-chip">Shelf: {line.staging_location}</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            {line.isbn13 ? (
                              <span className="admin-table-barcode">{line.isbn13}</span>
                            ) : (
                              <span style={{ fontSize: '12px', color: '#9d9388' }}>—</span>
                            )}
                          </td>
                          <td style={{ fontWeight: 700 }}>{line.qty_expected}</td>
                          <td>
                            <span style={{ fontWeight: 700, color: isRec ? '#166534' : '#786d62' }}>
                              {isRec ? line.qty_expected : 0} / {line.qty_expected}
                            </span>
                          </td>
                          <td>
                            <span className={`admin-badge ${isRec ? 'admin-badge-success' : 'admin-badge-neutral'}`}>
                              {isRec ? 'Received' : 'Awaiting Shipment'}
                            </span>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Right Column: Receive Shipment Intake + Audit Trail */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <aside className="acq-inspector">
              {!selectedDetailLine ? (
                <div className="acq-inspector-body">
                  <div className="acq-box-head">
                    <span>Receive shipment</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '13px', color: '#786d62' }}>
                    Select a batch line on the left to inspect or confirm receipt.
                  </p>
                </div>
              ) : (
                <>
                  <div className="acq-detail-header">
                    <div className="acq-detail-header-top">
                      <div style={{ minWidth: 0 }}>
                        <div className="acq-detail-badges">
                          <span className={`admin-badge ${selectedDetailLine.status === 'received' ? 'admin-badge-success' : 'admin-badge-neutral'}`}>
                            {selectedDetailLine.status === 'received' ? 'Received' : 'Awaiting Shipment'}
                          </span>
                          {selectedDetailLine.isbn13 && (
                            <span className="admin-table-barcode">{selectedDetailLine.isbn13}</span>
                          )}
                        </div>
                        <h2 className="acq-detail-title">{selectedDetailLine.title}</h2>
                      </div>
                    </div>
                    <div className="acq-detail-sub">
                      <span>{selectedDetailLine.author || 'Unknown Author'}</span>
                      <span>·</span>
                      <span>Ordered: <strong>{selectedDetailLine.qty_expected} {selectedDetailLine.qty_expected === 1 ? 'copy' : 'copies'}</strong></span>
                    </div>
                  </div>

                  <div className="acq-inspector-body">
                    {selectedDetailLine.status === 'received' ? (
                      <div className="acq-feedback success" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '4px' }}>
                        <span>✓ Line Received ({selectedDetailLine.qty_expected} {selectedDetailLine.qty_expected === 1 ? 'copy' : 'copies'} activated)</span>
                        <span style={{ fontSize: '12px', fontWeight: 500 }}>
                          Shelf: {selectedDetailLine.staging_location || 'Auto-assigned'} · {formatDateTime(selectedDetailLine.received_at)}
                        </span>
                        {selectedDetailLine.discrepancy_note && (
                          <span style={{ fontSize: '12px', fontWeight: 500 }}>Note: {selectedDetailLine.discrepancy_note}</span>
                        )}
                      </div>
                    ) : selectedBatch.status !== 'ordered' ? (
                      <p style={{ margin: 0, fontSize: '13px', color: '#786d62' }}>
                        This batch is <strong>{selectedBatch.status}</strong>. Only batches in <em>Ordered</em> status can receive shipment lines.
                      </p>
                    ) : (
                      <form onSubmit={handleReceiveSelectedLine} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div className="acq-decision-box">
                          <div className="acq-box-head">
                            <span>Receive shipment</span>
                          </div>

                          <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--admin-text-muted)' }}>
                              Target shelf location (optional)
                            </span>
                            <input
                              type="text"
                              className="acq-input"
                              placeholder="Leave blank to auto-assign by category"
                              value={receiveForm.staging_location}
                              onChange={(e) => setReceiveForm((f) => ({ ...f, staging_location: e.target.value }))}
                            />
                          </label>

                          <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--admin-text-muted)' }}>
                              Discrepancy / condition note (optional)
                            </span>
                            <textarea
                              rows={3}
                              className="acq-textarea"
                              placeholder="Record binding condition, carton notes, or vendor discrepancies..."
                              value={receiveForm.discrepancy_note}
                              onChange={(e) => setReceiveForm((f) => ({ ...f, discrepancy_note: e.target.value }))}
                            />
                          </label>

                          {!selectedDetailLine.book_id && (
                            <p style={{ margin: 0, fontSize: '12px', lineHeight: 1.45, color: '#786d62' }}>
                              This title is not in the catalog yet. Confirming receipt will auto-create a Standard book entry, or you can customize its metadata below before receiving.
                            </p>
                          )}

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '2px' }}>
                            <button type="submit" className="acq-btn-primary" style={{ width: '100%' }} disabled={submitting}>
                              {submitting
                                ? 'Receiving Shipment…'
                                : `Confirm Receipt (${selectedDetailLine.qty_expected} ${selectedDetailLine.qty_expected === 1 ? 'Copy' : 'Copies'})`}
                            </button>
                            {!selectedDetailLine.book_id && (
                              <button
                                type="button"
                                className="acq-btn-outline"
                                style={{ width: '100%' }}
                                disabled={submitting}
                                onClick={() => openCreateBookModal(selectedDetailLine)}
                              >
                                Customize Book Details &amp; Receive
                              </button>
                            )}
                          </div>
                        </div>
                      </form>
                    )}
                  </div>
                </>
              )}
            </aside>

            <aside className="acq-inspector">
              <div className="acq-box-head">
                <span>Receipt records &amp; activity</span>
                <span className="acq-meta-chip" style={{ margin: 0 }}>Audit Trail</span>
              </div>
              <div className="acq-inspector-body">
                {selectedBatchActivity.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '12.5px', color: '#84786c' }}>No activity recorded yet.</p>
                ) : (
                  <div className="acq-timeline">
                    {selectedBatchActivity.map((act) => (
                      <div key={act.id} className="acq-timeline-item">
                        <div className="acq-timeline-time">{formatDateTime(act.at)} · {act.actor_label}</div>
                        <div className="acq-timeline-action">{act.action.replaceAll('_', ' ')}</div>
                        <div className="acq-timeline-detail">{act.details}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>

        {/* Uncataloged Book Editor Modal (UC-25 §2.2.1) */}
        {catalogLine && (
          <div className="acq-modal-backdrop" role="dialog" aria-modal="true">
            <form className="acq-modal" noValidate onSubmit={handleCreateBookAndReceive}>
              <h2>Customize Book Details &amp; Receive</h2>
              <p style={{ margin: 0, fontSize: '13px', color: '#62584f' }}>
                Set the catalog metadata for <strong>{catalogLine.title}</strong>, then confirm receipt of {catalogLine.qty_expected} {catalogLine.qty_expected === 1 ? 'copy' : 'copies'}.
              </p>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
                Book Title*
                <input
                  className={`acq-input${modalAttempted && !catalogBookForm.title.trim() ? ' is-invalid' : ''}`}
                  required
                  value={catalogBookForm.title}
                  onChange={(e) => {
                    setCatalogBookForm((f) => ({ ...f, title: e.target.value }))
                    if (modalError) setModalError(null)
                  }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
                Authors (comma-separated)*
                <input
                  className={`acq-input${modalAttempted && !catalogBookForm.authors.trim() ? ' is-invalid' : ''}`}
                  required
                  value={catalogBookForm.authors}
                  onChange={(e) => {
                    setCatalogBookForm((f) => ({ ...f, authors: e.target.value }))
                    if (modalError) setModalError(null)
                  }}
                />
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
                  ISBN-13
                  <input className="acq-input" value={catalogBookForm.isbn13} onChange={(e) => setCatalogBookForm((f) => ({ ...f, isbn13: e.target.value }))} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
                  Category
                  <input className="acq-input" value={catalogBookForm.category} onChange={(e) => setCatalogBookForm((f) => ({ ...f, category: e.target.value }))} />
                </label>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
                  Collection
                  <select className="acq-select" value={catalogBookForm.collection} onChange={(e) => setCatalogBookForm((f) => ({ ...f, collection: e.target.value }))}>
                    <option value="standard">Standard</option>
                    <option value="premium">Premium</option>
                  </select>
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
                  Replacement Price (VND)
                  <input
                    type="text"
                    inputMode="numeric"
                    className="acq-input"
                    placeholder="e.g. 150.000"
                    value={formatVndInput(catalogBookForm.replacement_price)}
                    onChange={(e) => handleVndInputChange(e, (digits) => setCatalogBookForm((f) => ({ ...f, replacement_price: digits })))}
                  />
                </label>
              </div>
              {modalError && (
                <div className="admin-modal-error" role="alert">
                  {modalError}
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                <button
                  type="button"
                  className="acq-btn-outline"
                  disabled={submitting}
                  onClick={() => {
                    setCatalogLine(null)
                    setModalError(null)
                    setModalAttempted(false)
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="acq-btn-primary" disabled={submitting}>
                  {submitting ? 'Saving & Receiving…' : 'Save Book & Receive Line'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Cancel Batch Modal */}
        {cancelBatchModal && (
          <div className="acq-modal-backdrop" role="dialog" aria-modal="true">
            <form className="acq-modal" noValidate onSubmit={handleCancelBatch}>
              <h2 style={{ color: 'var(--error-red-hover)' }}>Cancel Acquisition Batch</h2>
              <p style={{ margin: 0, fontSize: '13px', color: '#52473f' }}>
                Cancelling <strong>{selectedBatch.name}</strong> returns all linked suggestions back to Pending Review.
              </p>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '13px', fontWeight: 600 }}>
                Mandatory Cancellation Reason*
                <textarea
                  required
                  rows={3}
                  className={`acq-textarea${modalAttempted && !cancelBatchReason.trim() ? ' is-invalid' : ''}`}
                  placeholder="Explain why this batch is being cancelled..."
                  value={cancelBatchReason}
                  onChange={(e) => {
                    setCancelBatchReason(e.target.value)
                    if (modalError) setModalError(null)
                  }}
                />
              </label>
              {modalError && (
                <div className="admin-modal-error" role="alert">
                  {modalError}
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  className="acq-btn-outline"
                  onClick={() => {
                    setCancelBatchModal(false)
                    setModalError(null)
                    setModalAttempted(false)
                  }}
                  disabled={submitting}
                >
                  Keep Batch
                </button>
                <button type="submit" className="acq-btn-primary" style={{ background: 'var(--error-red)' }} disabled={submitting}>
                  {submitting ? 'Cancelling…' : 'Confirm Cancel Batch'}
                </button>
              </div>
            </form>
          </div>
        )}

        {floatingToast}
      </div>
    )
  }

  return (
    <div className="acq-page">
      <div className="acq-header">
        <div>
          <h1 className="acq-title">Acquisitions</h1>
          <p className="acq-subtitle">
            Transform student book requests into approved purchase orders, catalog call numbers, and inventory stock.
          </p>
        </div>
      </div>

      {/* Underline Tabs matching A-11 / A-12 */}
      <div className="acq-tabs has-ink" role="tablist" ref={acqTabsSlider.containerRef}>
        <span className="admin-tab-ink" ref={acqTabsSlider.indicatorRef} aria-hidden="true" />
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'suggestions'}
          className={`acq-tab ${activeTab === 'suggestions' ? 'active' : ''}`}
          onClick={() => setActiveTab('suggestions')}
        >
          Suggestions
          <span className="acq-tab-badge">{groups.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'batches'}
          className={`acq-tab ${activeTab === 'batches' ? 'active' : ''}`}
          onClick={() => setActiveTab('batches')}
        >
          Batches
          <span className="acq-tab-badge">{batches.length}</span>
        </button>
      </div>

      {activeTab === 'suggestions' ? (
        /* A-11: Suggestions & Inspection Side Panel */
        <>
          <AdminSearchBar
            value={groupSearch}
            onChange={(val) => { setGroupSearch(val); setGroupPage(1) }}
            onLookup={loadData}
            onClear={() => { setGroupSearch(''); setGroupPage(1) }}
            onScan={(code) => { setGroupSearch(code); setGroupPage(1) }}
            placeholder="Search suggested title, author, or ISBN..."
            scanTitle="Scan ISBN or barcode"
          />

          <div className="admin-filter-row">
            <div className="admin-filter-row-group">
              <AdminFilterSelect
                value={groupFilter}
                onChange={(e) => { setGroupFilter(e.target.value); setGroupPage(1) }}
                ariaLabel="Filter suggestion status"
              >
                <option value="all">Status: All statuses</option>
                <option value="pending">Pending Review</option>
                <option value="in_batch">In Batch</option>
                <option value="received">Received</option>
                <option value="rejected">Rejected</option>
              </AdminFilterSelect>
            </div>
          </div>

          <div className={`acq-split ${selectedGroup ? '' : 'single'}`}>
            <section className="acq-card">
              <AdminTableToolbar
                meta={formatTableCount(filteredGroups.length, 'suggestion cluster', 'suggestion clusters', groups.length)}
                sort={{
                  type: 'select',
                  value: groupSort,
                  onChange: (e) => setGroupSort(e.target.value),
                  ariaLabel: 'Sort suggestion groups',
                  options: [
                    { value: 'demand', label: 'Sort: Most Votes' },
                    { value: 'demand_asc', label: 'Sort: Fewest Votes' },
                    { value: 'newest', label: 'Sort: Newest' },
                    { value: 'oldest', label: 'Sort: Oldest' },
                    { value: 'title_asc', label: 'Sort: Title A→Z' },
                    { value: 'status_asc', label: 'Sort: Status' },
                  ],
                }}
                onRefresh={() => loadData({ showSkeleton: true })}
                refreshDisabled={loading}
              />
              <div className="acq-table-wrap">
                <table className="acq-table">
                  <thead>
                    <tr>
                      <th>Book &amp; Author</th>
                      <th>ISBN</th>
                      <th>Demand Votes</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <AdminTableRowSkeleton colSpan={4} rows={5} label="Loading suggestion groups" />
                    ) : filteredGroups.length === 0 ? (
                      <tr>
                        <td colSpan={4} style={{ textAlign: 'center', color: '#786d62', padding: '28px' }}>
                          No student suggestion clusters match your filters.
                        </td>
                      </tr>
                    ) : (
                      visibleGroups.map((g) => (
                        <tr
                          key={g.id}
                          className={selectedGroupId === g.id ? 'selected' : ''}
                          onClick={() => {
                            setSelectedGroupId(g.id)
                            setAddQty(Math.max(1, g.demand || 1))
                            setInlineRejectReason('')
                          }}
                        >
                          <td>
                            <div className="acq-book-title">{g.canonical_title}</div>
                            <div className="acq-book-sub">{g.canonical_author || 'Unknown Author'}</div>
                            {g.category && (
                              <div>
                                <span className="acq-meta-chip">{g.category}</span>
                              </div>
                            )}
                          </td>
                          <td>
                            {g.isbn_norm ? (
                              <span className="admin-table-barcode">{g.isbn_norm}</span>
                            ) : (
                              <span style={{ fontSize: '12px', color: '#9d9388' }}>—</span>
                            )}
                          </td>
                          <td>
                            <span className="acq-vote-pill">
                              {g.demand} Student Vote{g.demand === 1 ? '' : 's'}
                            </span>
                            <div style={{ fontSize: '12px', color: '#84786c', marginTop: '3px' }}>
                              Created {formatDate(g.created_at)}
                            </div>
                          </td>
                          <td>
                            <Pill map={GROUP_BADGE} value={g.status} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <AdminTablePagination
                page={safeGroupPage}
                total={filteredGroups.length}
                pageSize={ACQ_PAGE_SIZE}
                noun="suggestion cluster"
                pluralNoun="suggestion clusters"
                onPageChange={setGroupPage}
              />
            </section>

            {/* Right Inspector: Suggestion Detail */}
            {selectedGroup && (
              <aside className="acq-inspector">
                <div className="acq-detail-header">
                  <div className="acq-detail-header-top">
                    <div style={{ minWidth: 0 }}>
                      <div className="acq-detail-badges">
                        <Pill map={GROUP_BADGE} value={selectedGroup.status} />
                        {selectedGroup.isbn_norm && (
                          <span className="admin-table-barcode">{selectedGroup.isbn_norm}</span>
                        )}
                      </div>
                      <h2 className="acq-detail-title">{selectedGroup.canonical_title}</h2>
                    </div>
                    <button
                      type="button"
                      className="admin-drawer-close"
                      title="Close panel"
                      aria-label="Close detail panel"
                      onClick={() => setSelectedGroupId(null)}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </div>
                  <div className="acq-detail-sub">
                    <span>{selectedGroup.canonical_author || 'Unknown Author'}</span>
                    <span>·</span>
                    <span>{selectedGroup.demand || 0} {Number(selectedGroup.demand) === 1 ? 'vote' : 'votes'}</span>
                  </div>
                </div>

                <div className="acq-inspector-body">
                  {selectedGroup.rejection_reason && (
                    <div className="acq-feedback error" style={{ fontSize: '12.5px' }}>
                      <span><strong>Rejected:</strong> {selectedGroup.rejection_reason}</span>
                    </div>
                  )}

                  {/* Select Target Purchase Batch + Stepper (FR-SUGG-04) */}
                  {['pending', 'in_batch'].includes(selectedGroup.status) && (
                    <div className="acq-decision-box">
                      <div className="acq-box-head">
                        <span>Add to purchase batch</span>
                      </div>
                      {draftBatches.length === 0 ? (
                        <div style={{ fontSize: '12.5px', color: '#786d62' }}>
                          No draft batch available yet.{' '}
                          <button
                            type="button"
                            onClick={() => { setModalError(null); setModalAttempted(false); setShowNewBatchModal(true) }}
                            style={{ border: 'none', background: 'transparent', color: '#6e472a', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}
                          >
                            Create a Draft Batch
                          </button>
                        </div>
                      ) : (
                        <>
                          <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--admin-text-muted)' }}>Target batch</span>
                            <select
                              className="acq-select"
                              value={targetBatchId}
                              onChange={(e) => setTargetBatchId(e.target.value)}
                            >
                              {draftBatches.map((b) => (
                                <option key={b.id} value={b.id}>{b.name} (Draft)</option>
                              ))}
                            </select>
                          </label>

                          <div className="acq-stepper">
                            <button type="button" onClick={() => setAddQty((q) => Math.max(1, q - 1))} aria-label="Decrease copies">−</button>
                            <span>{addQty} Cop{addQty === 1 ? 'y' : 'ies'}</span>
                            <button type="button" onClick={() => setAddQty((q) => Math.min(500, q + 1))} aria-label="Increase copies">+</button>
                          </div>

                          <button
                            type="button"
                            className="acq-btn-primary"
                            style={{ width: '100%' }}
                            disabled={submitting}
                            onClick={handleAddToBatch}
                          >
                            Add to Batch
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {/* Patron Justifications */}
                  <div className="acq-decision-box">
                    <div className="acq-box-head">
                      <span>Patron justifications ({selectedGroupRequests.length})</span>
                    </div>
                    {selectedGroupRequests.length === 0 ? (
                      <p style={{ margin: 0, fontSize: '12.5px', color: '#84786c' }}>No individual patron justifications found.</p>
                    ) : (
                      <div className="acq-just-list">
                        {selectedGroupRequests.map((req) => (
                          <div key={req.id} className="acq-just-card" style={{ background: '#ffffff' }}>
                            <div className="acq-just-top">
                              <div className="acq-just-user">
                                <span className="acq-avatar">{initialsOf(req.profiles?.full_name)}</span>
                                <div>
                                  <strong>{req.profiles?.full_name || 'Student'}</strong>{' '}
                                  <span style={{ color: '#84786c', fontSize: '12px' }}>{req.profiles?.student_id || ''}</span>
                                </div>
                              </div>
                              <span style={{ fontSize: '12px', color: '#84786c' }}>{formatDate(req.created_at)}</span>
                            </div>
                            <div className="acq-just-text">&ldquo;{req.reason}&rdquo;</div>
                            {req.link && (
                              <a href={req.link} target="_blank" rel="noreferrer" style={{ fontSize: '12px', color: '#6e472a', wordBreak: 'break-all' }}>
                                Reference link ↗
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Inline Rejection Justification (FR-SUGG-04) */}
                  {selectedGroup.status === 'pending' && (
                    <div className="acq-decision-box">
                      <div className="acq-box-head">
                        <span>Rejection justification*</span>
                      </div>
                      <textarea
                        rows={2}
                        className={`acq-textarea${inlineRejectError && !inlineRejectReason.trim() ? ' is-invalid' : ''}`}
                        placeholder="Enter mandatory justification (notifies all requesting students)..."
                        value={inlineRejectReason}
                        onChange={(e) => {
                          setInlineRejectReason(e.target.value)
                          if (inlineRejectError) setInlineRejectError(null)
                        }}
                      />
                      {inlineRejectError && (
                        <div className="admin-modal-error" role="alert">
                          {inlineRejectError}
                        </div>
                      )}
                      <button
                        type="button"
                        className="acq-btn-danger-outline"
                        style={{ width: '100%' }}
                        disabled={submitting}
                        onClick={handleRejectGroupInline}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="12" cy="12" r="9" />
                          <line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />
                        </svg>
                        <span>Reject with Reason</span>
                      </button>
                    </div>
                  )}
                </div>
              </aside>
            )}
          </div>
        </>
      ) : (
        /* A-12: Acquisitions — Batches */
        <>
          <AdminSearchBar
            value={batchSearch}
            onChange={(val) => { setBatchSearch(val); setBatchPage(1) }}
            onLookup={loadData}
            onClear={() => { setBatchSearch(''); setBatchPage(1) }}
            onScan={(code) => { setBatchSearch(code); setBatchPage(1) }}
            onExport={() => handleExportBatchCsv(null)}
            exportLabel="Batch Export"
            placeholder="Search acquisition batch by name or ref..."
            scanTitle="Scan batch ref or barcode"
            actions={(
              <button type="button" className="admin-btn-outline" onClick={() => { setModalError(null); setModalAttempted(false); setShowNewBatchModal(true) }}>
                + Create Batch
              </button>
            )}
          />

          <div className="admin-filter-row">
            <div className="admin-filter-row-group">
              <AdminFilterSelect
                value={batchFilter}
                onChange={(e) => { setBatchFilter(e.target.value); setBatchPage(1) }}
                ariaLabel="Filter batch status"
              >
                <option value="all">Status: All statuses</option>
                <option value="draft">Draft (Editable)</option>
                <option value="ordered">Ordered (In-Transit)</option>
                <option value="closed">Closed</option>
                <option value="cancelled">Cancelled</option>
              </AdminFilterSelect>
            </div>
          </div>

          {/* 3 Summary KPI Cards */}
          <div className="acq-kpi-grid-3">
            <div className="acq-kpi-card">
              <div className="admin-kpi-top">
                <div className="acq-kpi-label">Draft Batches</div>
              </div>
              <div className="admin-kpi-bottom">
                <div className="acq-kpi-val">{batchStats.draftCount}</div>
                <span className="admin-kpi-sub">
                  {batchStats.draftTitles} {batchStats.draftTitles === 1 ? 'title' : 'titles'} · {batchStats.draftCopies} {batchStats.draftCopies === 1 ? 'copy' : 'copies'}
                </span>
              </div>
            </div>
            <div className="acq-kpi-card">
              <div className="admin-kpi-top">
                <div className="acq-kpi-label">Ordered &amp; In-Transit</div>
              </div>
              <div className="admin-kpi-bottom">
                <div className="acq-kpi-val">{batchStats.orderedCount}</div>
                <span className="admin-kpi-sub">
                  {batchStats.orderedCopies} {batchStats.orderedCopies === 1 ? 'copy' : 'copies'}
                </span>
              </div>
            </div>
            <div className="acq-kpi-card">
              <div className="admin-kpi-top">
                <div className="acq-kpi-label">Reconciled / Closed</div>
              </div>
              <div className="admin-kpi-bottom">
                <div className="acq-kpi-val">{batchStats.closedCount}</div>
                <span className="admin-kpi-sub">
                  {batches.length > 0
                    ? `${Math.round((batchStats.closedCount / batches.length) * 100)}% of batches`
                    : '0% of batches'}
                </span>
              </div>
            </div>
          </div>

          <div className={`acq-split ${selectedBatch && selectedBatch.status === 'draft' ? '' : 'single'}`}>
            <section className="acq-card">
              <AdminTableToolbar
                meta={(
                  <>
                    Named Acquisitions Batches · {formatTableCount(filteredBatches.length, 'batch', 'batches', batches.length)}
                  </>
                )}
                sort={{
                  type: 'select',
                  value: batchSort,
                  onChange: (e) => setBatchSort(e.target.value),
                  ariaLabel: 'Sort acquisition batches',
                  options: [
                    { value: 'newest', label: 'Sort: Newest' },
                    { value: 'oldest', label: 'Sort: Oldest' },
                    { value: 'target', label: 'Sort: Target Date' },
                    { value: 'name', label: 'Sort: Name A→Z' },
                    { value: 'status_asc', label: 'Sort: Status' },
                    { value: 'copies_desc', label: 'Sort: Most Copies' },
                  ],
                }}
                onRefresh={() => loadData({ showSkeleton: true })}
                refreshDisabled={loading}
              />
              <div className="acq-table-wrap">
                <table className="acq-table">
                  <thead>
                    <tr>
                      <th>Batch Name</th>
                      <th>Status</th>
                      <th>Timeline</th>
                      <th>Titles / Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <AdminTableRowSkeleton colSpan={4} rows={5} label="Loading acquisition batches" />
                    ) : filteredBatches.length === 0 ? (
                      <tr>
                        <td colSpan={4} style={{ textAlign: 'center', color: '#786d62', padding: '28px' }}>
                          No acquisition batches found. Click &ldquo;Create Batch&rdquo; to start a new draft.
                        </td>
                      </tr>
                    ) : (
                      visibleBatches.map((b) => {
                        const lines = batchLines.filter((l) => l.batch_id === b.id)
                        const totalQty = lines.reduce((acc, l) => acc + (Number(l.qty_expected) || 0), 0)
                        const recCount = lines.filter((l) => l.status === 'received').length
                        return (
                          <tr
                            key={b.id}
                            className={selectedBatchId === b.id ? 'selected' : ''}
                            onClick={() => (b.status === 'draft' ? handleSelectBatch(b) : openBatchDetail(b))}
                          >
                            <td>
                              <div className="acq-book-title">{b.name}</div>
                              <div className="acq-book-sub">Ref: #{b.id.slice(0, 8).toUpperCase()}</div>
                            </td>
                            <td>
                              <Pill map={BATCH_BADGE} value={b.status} />
                            </td>
                            <td style={{ fontSize: '12.5px', color: '#5c5147' }}>
                              <div>Created: {formatDate(b.created_at)}</div>
                              <div>Target: {b.expected_fulfillment_at ? formatDate(b.expected_fulfillment_at) : '—'}</div>
                            </td>
                            <td style={{ fontSize: '12.5px', color: '#5c5147' }}>
                              <div><strong>{lines.length}</strong> title{lines.length === 1 ? '' : 's'} ({totalQty} copies)</div>
                              {b.status !== 'draft' && <div>{recCount}/{lines.length} received</div>}
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <AdminTablePagination
                page={safeBatchPage}
                total={filteredBatches.length}
                pageSize={ACQ_PAGE_SIZE}
                noun="batch"
                pluralNoun="batches"
                onPageChange={setBatchPage}
              />
            </section>

            {/* Right Draft Editor Panel (matching A-12) */}
            {selectedBatch && selectedBatch.status === 'draft' && (
              <aside className="acq-inspector">
                <div className="acq-detail-header">
                  <div className="acq-detail-header-top">
                    <div style={{ minWidth: 0 }}>
                      <div className="acq-detail-badges">
                        <Pill map={BATCH_BADGE} value={selectedBatch.status} />
                      </div>
                      <h2 className="acq-detail-title">{selectedBatch.name}</h2>
                    </div>
                    <button
                      type="button"
                      className="admin-drawer-close"
                      title="Close panel"
                      aria-label="Close detail panel"
                      onClick={() => setSelectedBatchId(null)}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </div>
                  <div className="acq-detail-sub">
                    <span>Draft Batch</span>
                    <span>·</span>
                    <span>{selectedBatchLines.length} {selectedBatchLines.length === 1 ? 'title' : 'titles'}</span>
                  </div>
                </div>

                <div className="acq-inspector-body">
                  <form onSubmit={handleUpdateDraftBatch} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <span className="acq-field-label">Batch Name</span>
                      <input
                        type="text"
                        className="acq-input"
                        required
                        value={editBatchName}
                        onChange={(e) => setEditBatchName(e.target.value)}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <span className="acq-field-label">Target Fulfillment Date</span>
                      <input
                        type="date"
                        className="acq-input"
                        value={editBatchDate}
                        onChange={(e) => setEditBatchDate(e.target.value)}
                      />
                    </label>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
                      <span className="acq-field-label">Lines in this Batch ({selectedBatchLines.length})</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('suggestions')}
                        style={{ border: 'none', background: 'transparent', color: '#6e472a', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        + Add from Suggestions
                      </button>
                    </div>

                    {selectedBatchLines.length === 0 ? (
                      <div style={{ padding: '14px', borderRadius: '9px', background: '#faf7f2', border: '1px dashed #dcd2c4', fontSize: '12.5px', color: '#786d62' }}>
                        No titles added yet. Open the <strong>Suggestions</strong> tab to add student requests to this batch.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '280px', overflowY: 'auto' }}>
                        {selectedBatchLines.map((line) => (
                          <div key={line.id} className="acq-line-card">
                            <div className="acq-line-card-top">
                              <div>
                                <div className="acq-book-title">{line.title}</div>
                                <div className="acq-book-sub">
                                  {line.author || 'Unknown'} {line.isbn13 ? `· ISBN ${line.isbn13}` : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="acq-close-btn"
                                title="Remove title from batch"
                                disabled={submitting}
                                onClick={() => handleUpdateLineQty(line.id, 0)}
                              >
                                🗑
                              </button>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontSize: '12px', color: '#786d62' }}>Qty:</span>
                              <div className="acq-mini-stepper">
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleUpdateLineQty(line.id, line.qty_expected - 1)}
                                >
                                  −
                                </button>
                                <span>{line.qty_expected}</span>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleUpdateLineQty(line.id, line.qty_expected + 1)}
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginTop: '6px' }}>
                      <button type="submit" className="acq-btn-outline" disabled={submitting}>
                        Save Draft
                      </button>
                      <button
                        type="button"
                        className="acq-btn-primary"
                        disabled={submitting || selectedBatchLines.length === 0}
                        onClick={handleMarkOrdered}
                      >
                        Mark as Ordered
                      </button>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', paddingTop: '8px', borderTop: '1px solid #ede6db' }}>
                      <button
                        type="button"
                        className="acq-btn-outline"
                        style={{ height: '32px', fontSize: '12px' }}
                        onClick={() => handleExportBatchCsv(selectedBatch)}
                      >
                        ↓ Export CSV
                      </button>
                      <button
                        type="button"
                        className="acq-btn-danger-outline"
                        style={{ height: '32px', fontSize: '12px' }}
                        onClick={() => { setCancelBatchReason(''); setModalError(null); setModalAttempted(false); setCancelBatchModal(true) }}
                      >
                        Cancel Batch
                      </button>
                    </div>
                  </form>
                </div>
              </aside>
            )}
          </div>
        </>
      )}

      {/* Create New Draft Batch Modal */}
      {showNewBatchModal && (
        <div className="acq-modal-backdrop" role="dialog" aria-modal="true">
          <form className="acq-modal" noValidate onSubmit={handleCreateBatch}>
            <h2>Create New Acquisition Batch</h2>
            <p style={{ margin: 0, fontSize: '13px', color: '#62584f' }}>
              Create a named draft batch with an expected fulfillment date. Titles are added directly from student suggestions.
            </p>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '13px', fontWeight: 600 }}>
              Batch Name*
              <input
                type="text"
                className={`acq-input${modalAttempted && !newBatchForm.name.trim() ? ' is-invalid' : ''}`}
                required
                placeholder="e.g., Semester 2, 2026"
                value={newBatchForm.name}
                onChange={(e) => {
                  setNewBatchForm((f) => ({ ...f, name: e.target.value }))
                  if (modalError) setModalError(null)
                }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '13px', fontWeight: 600 }}>
              Expected Fulfillment Date (optional)
              <input
                type="date"
                className="acq-input"
                value={newBatchForm.expected_fulfillment_at}
                onChange={(e) => setNewBatchForm((f) => ({ ...f, expected_fulfillment_at: e.target.value }))}
              />
            </label>
            {modalError && (
              <div className="admin-modal-error" role="alert">
                {modalError}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="acq-btn-outline"
                onClick={() => {
                  setShowNewBatchModal(false)
                  setModalError(null)
                  setModalAttempted(false)
                }}
                disabled={submitting}
              >
                Cancel
              </button>
              <button type="submit" className="acq-btn-primary" disabled={submitting}>
                {submitting ? 'Creating…' : 'Create Draft Batch'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancel Batch Modal */}
      {cancelBatchModal && selectedBatch && (
        <div className="acq-modal-backdrop" role="dialog" aria-modal="true">
          <form className="acq-modal" noValidate onSubmit={handleCancelBatch}>
            <h2 style={{ color: 'var(--error-red-hover)' }}>Cancel Acquisition Batch</h2>
            <p style={{ margin: 0, fontSize: '13px', color: '#52473f' }}>
              Cancelling <strong>{selectedBatch.name}</strong> will return all linked suggestions back to Pending Review.
            </p>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '13px', fontWeight: 600 }}>
              Mandatory Cancellation Reason*
              <textarea
                required
                rows={3}
                className={`acq-textarea${modalAttempted && !cancelBatchReason.trim() ? ' is-invalid' : ''}`}
                placeholder="Explain why this acquisition batch is being cancelled..."
                value={cancelBatchReason}
                onChange={(e) => {
                  setCancelBatchReason(e.target.value)
                  if (modalError) setModalError(null)
                }}
              />
            </label>
            {modalError && (
              <div className="admin-modal-error" role="alert">
                {modalError}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="acq-btn-outline"
                onClick={() => {
                  setCancelBatchModal(false)
                  setModalError(null)
                  setModalAttempted(false)
                }}
                disabled={submitting}
              >
                Keep Batch
              </button>
              <button type="submit" className="acq-btn-primary" style={{ background: 'var(--error-red)' }} disabled={submitting}>
                {submitting ? 'Cancelling…' : 'Confirm Cancel Batch'}
              </button>
            </div>
          </form>
        </div>
      )}

      {floatingToast}
    </div>
  )
}
