import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../lib/api'
import { BooksFloatingToast } from './booksComponents'
import { AdminFilterSelect, AdminSearchBar, AdminTablePagination, AdminTableToolbar, formatTableCount } from '../components/AdminTableControls'
import { AdminBookCover } from '../components/AdminBookCover'
import { AdminTableRowSkeleton } from '../components/AdminSkeletons'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import {
  CONDITIONS,
  COPY_STATUSES,
  copyShelf,
  formatDateTime,
  printBarcodeLabels,
  statusLabel,
  statusTone,
  transactionLabel,
} from './booksUtils'

const PAGE_SIZE = 25

// Statuses that are set by circulation / write-off flows, never by hand here.
// The manual surface is limited to available / damaged / under_repair (+ found
// to resolve a lost copy), per FR-INV-07 and UC-19 §2.2.4.
const SORT_OPTIONS = [
  { value: 'created_desc', label: 'Sort: Newest' },
  { value: 'barcode_asc', label: 'Sort: Barcode A→Z' },
  { value: 'status_asc', label: 'Sort: Status' },
]

export function CopiesTab({ focusBookId, onClearFocus }) {
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const searchRef = useRef(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [condition, setCondition] = useState('all')
  const [shelf, setShelf] = useState('all')
  const [shelves, setShelves] = useState([])
  const [sort, setSort] = useState('created_desc')
  const cacheKey = `admin:books:copies:${focusBookId || ''}:${page}:${search}:${status}:${condition}:${shelf}:${sort}`
  const initialCopies = getCachedView(cacheKey)
  const [rows, setRows] = useState(() => initialCopies?.rows || [])
  const [total, setTotal] = useState(() => initialCopies?.total || 0)
  const [selectedId, setSelectedId] = useState(null)
  const [checked, setChecked] = useState(() => new Set())
  const [loading, setLoading] = useState(() => initialCopies === undefined)
  const [feedback, setFeedback] = useState(null)
  const [targetStatus, setTargetStatus] = useState('available')
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState('')
  const [destinationShelf, setDestinationShelf] = useState('')
  const [saving, setSaving] = useState(false)
  const [history, setHistory] = useState([])
  const [refreshToken, setRefreshToken] = useState(0)

  const selected = useMemo(() => rows.find((row) => row.id === selectedId) ?? null, [rows, selectedId])

  useEffect(() => {
    if (focusBookId) {
      setSearchInput('')
      setSearch('')
      setPage(1)
    }
  }, [focusBookId])

  // After an update the copy list is reloaded, so only show the feedback banner
  // long enough to read and then clear it (the copy row already shows the status).
  // Error banners stay until dismissed.
  useEffect(() => {
    if (!feedback || feedback.type === 'error') return undefined
    const handle = setTimeout(() => setFeedback(null), 4000)
    return () => clearTimeout(handle)
  }, [feedback])

  useEffect(() => {
    const next = searchInput.trim()
    const handle = setTimeout(() => {
      setSearch((prev) => {
        if (prev === next) return prev
        setPage(1)
        return next
      })
    }, 250)
    return () => clearTimeout(handle)
  }, [searchInput])

  const resolveBookIds = useCallback(async (needle) => {
    const safeNeedle = needle.replace(/[,()]/g, ' ').trim()
    if (!safeNeedle) return []
    const { data } = await supabase
      .from('books')
      .select('id')
      .or(`title.ilike.%${safeNeedle}%,isbn13.ilike.%${safeNeedle}%,isbn10.ilike.%${safeNeedle}%`)
      .limit(200)
    return (data ?? []).map((book) => book.id)
  }, [])

  const loadCopies = useCallback(async ({ showSkeleton = false } = {}) => {
    const existing = getCachedView(cacheKey)
    if (showSkeleton) {
      setLoading(true)
    } else if (existing) {
      setRows(existing.rows)
      setTotal(existing.total)
      setLoading(false)
    } else {
      setLoading(true)
    }
    try {
      const safeSearch = search.replace(/[,()]/g, ' ').trim()
      const bookIds = await resolveBookIds(safeSearch)
      const orParts = []
      if (safeSearch) {
        orParts.push(`barcode.ilike.%${safeSearch}%`)
        if (bookIds.length > 0) orParts.push(`book_id.in.(${bookIds.join(',')})`)
      }

      let query = supabase
        .from('copies')
        .select('*, books(id, title, authors, isbn13, shelf_location, replacement_price, cover_path)', { count: 'exact' })

      if (focusBookId) query = query.eq('book_id', focusBookId)
      if (orParts.length > 0) query = query.or(orParts.join(','))
      if (status !== 'all') query = query.eq('status', status)
      if (condition !== 'all') query = query.eq('condition', condition)
      if (shelf !== 'all') query = query.eq('shelf_location', shelf)

      if (sort === 'barcode_asc') query = query.order('barcode', { ascending: true })
      else if (sort === 'status_asc') query = query.order('status', { ascending: true }).order('created_at', { ascending: false })
      else query = query.order('created_at', { ascending: false })

      const from = (page - 1) * PAGE_SIZE
      const { data, error, count } = await query.range(from, from + PAGE_SIZE - 1)
      if (error) throw error
      const nextRows = data ?? []
      const nextTotal = count ?? 0
      setCachedView(cacheKey, { rows: nextRows, total: nextTotal })
      setRows(nextRows)
      setTotal(nextTotal)
      setSelectedId((current) => (current && nextRows.some((row) => row.id === current) ? current : null))
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setLoading(false)
    }
  }, [cacheKey, condition, focusBookId, page, resolveBookIds, search, shelf, sort, status])

  useEffect(() => {
    loadCopies()
  }, [loadCopies, refreshToken])

  useEffect(() => {
    let active = true
    supabase.from('copies').select('shelf_location').not('shelf_location', 'is', null).limit(1000).then(({ data }) => {
      if (!active) return
      setShelves([...new Set((data ?? []).map((row) => row.shelf_location).filter(Boolean))].sort())
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!selected) {
      setHistory([])
      setReason('')
      setReasonError('')
      return
    }
    setReason('')
    setReasonError('')
    setDestinationShelf(selected.shelf_location ?? '')
    if (selected.status === 'lost') setTargetStatus('found')
    else if (['available', 'damaged', 'under_repair'].includes(selected.status)) setTargetStatus(selected.status)
    else setTargetStatus('available')

    let active = true
    supabase
      .from('inventory_transactions')
      .select('id, at, type, delta, reason, actor_label, to_status')
      .eq('copy_id', selected.id)
      .order('at', { ascending: false })
      .limit(6)
      .then(({ data }) => {
        if (active) setHistory(data ?? [])
      })
    return () => { active = false }
  }, [selected])

  const refresh = () => setRefreshToken((value) => value + 1)

  const statusOptions = useMemo(() => {
    if (!selected) return []
    if (selected.status === 'lost') return ['found', 'damaged']
    if (selected.status === 'retired') return []
    return ['available', 'damaged', 'under_repair']
  }, [selected])

  const toggleChecked = (id) => {
    setChecked((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    setChecked((current) => {
      if (rows.every((row) => current.has(row.id))) return new Set()
      return new Set(rows.map((row) => row.id))
    })
  }

  const selectedCopiesForPrint = () => {
    if (checked.size > 0) return rows.filter((row) => checked.has(row.id))
    return selected ? [selected] : []
  }

  const handlePrint = () => {
    const copies = selectedCopiesForPrint()
    if (copies.length === 0) {
      setFeedback({ type: 'error', message: 'Select at least one copy to print labels.' })
      return
    }
    printBarcodeLabels(copies.map((copy) => ({
      ...copy,
      book_title: copy.books?.title,
      shelf_location: copyShelf(copy, copy.books),
    })))
  }

  const toast = (message, type = 'success') => setFeedback({ message, type, key: crypto.randomUUID() })

  const shelfChanged = Boolean(
    selected && destinationShelf.trim() !== (selected.shelf_location ?? '').trim(),
  )

  const handleStatusSave = async () => {
    if (!selected) return
    if (!reason.trim()) {
      setReasonError('Please enter a mandatory reason for this status change.')
      toast('A mandatory reason is required for a status change.', 'error')
      return
    }
    setReasonError('')
    if (isNoOpTarget(selected, targetStatus) && !shelfChanged) {
      setFeedback({ type: 'error', message: `Copy ${selected.barcode} is ${currentStatusLabel(selected.status)} — pick a different status to change it.` })
      return
    }
    setSaving(true)
    setFeedback(null)
    try {
      const response = await api.invoke('change-copy-status', {
        copy_id: selected.id,
        target_status: targetStatus,
        reason: reason.trim(),
        shelf_location: destinationShelf.trim() || null,
      })
      const result = response.data ?? {}
      const finalStatus = result.status || targetStatus
      await loadCopies()
      if (result.status === 'held') {
        toast(`Copy ${selected.barcode} was promoted to a waiting reservation (held) instead of being re-shelved.`)
      } else if (isNoOpTarget(selected, targetStatus) && shelfChanged) {
        toast(`Copy ${selected.barcode} shelf location updated to ${destinationShelf.trim()}.`)
      } else {
        toast(`Copy ${selected.barcode} is now ${statusLabel(finalStatus)}.`)
      }
      setTargetStatus(finalStatus)
      setReason('')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const currentStatusLocked = selected && ['borrowed', 'retired'].includes(selected.status)
  const noOpTarget = isNoOpTarget(selected, targetStatus) && !shelfChanged
  let submitBlockedReason = ''
  if (selected) {
    if (saving) submitBlockedReason = 'Saving…'
    else if (selected.status === 'retired') submitBlockedReason = 'A retired copy is terminal.'
    else if (selected.status === 'borrowed') submitBlockedReason = 'An on-loan copy must be returned or marked lost from Circulation.'
    else if (!statusOptions.includes(targetStatus)) submitBlockedReason = 'Choose a new status first.'
    else if (noOpTarget) submitBlockedReason = `Copy is ${currentStatusLabel(selected.status)} — choose a different status or change its destination shelf.`
  }

  return (
    <div className="books-tab">
      <AdminSearchBar
        inputRef={searchRef}
        value={searchInput}
        onChange={setSearchInput}
        onLookup={(val) => { setSearch(String(val ?? searchInput).trim()); setPage(1) }}
        onClear={() => { setSearchInput(''); setSearch(''); setPage(1) }}
        onScan={(code) => { setSearchInput(code); setSearch(code.trim()); setPage(1) }}
        placeholder="Scan barcode or search title / ISBN…"
        ariaLabel="Look up copies by barcode, title or ISBN"
        scanTitle="Scan copy barcode or ISBN"
      />

      <div className="admin-filter-row">
        <div className="admin-filter-row-group">
          <AdminFilterSelect
            value={status}
            onChange={(event) => { setStatus(event.target.value); setPage(1) }}
            ariaLabel="Copy status filter"
          >
            <option value="all">Status: All statuses</option>
            {COPY_STATUSES.map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}
          </AdminFilterSelect>
          <AdminFilterSelect
            value={condition}
            onChange={(event) => { setCondition(event.target.value); setPage(1) }}
            ariaLabel="Condition filter"
          >
            <option value="all">Condition: All conditions</option>
            {CONDITIONS.map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}
          </AdminFilterSelect>
          <AdminFilterSelect
            value={shelf}
            onChange={(event) => { setShelf(event.target.value); setPage(1) }}
            ariaLabel="Shelf filter"
          >
            <option value="all">Shelf: All shelves</option>
            {shelves.map((value) => <option key={value} value={value}>{value}</option>)}
          </AdminFilterSelect>
          {focusBookId && (
            <div className="books-focus-chip">
              Showing copies for one title
              <button type="button" className="books-link" onClick={onClearFocus}>Clear</button>
            </div>
          )}
        </div>
        {checked.size > 0 && (
          <div className="admin-bulk-actions">
            <span>{checked.size} selected</span>
            <button type="button" className="admin-btn-outline" onClick={handlePrint}>
              Print Barcode Labels
            </button>
            <button type="button" className="admin-btn-outline" onClick={() => setChecked(new Set())}>
              Clear
            </button>
          </div>
        )}
      </div>

      <div className={`admin-work-layout ${selected ? '' : 'admin-work-layout-single'}`}>
        <div className="admin-table-container">
          <AdminTableToolbar
            meta={formatTableCount(total, 'copy', 'copies')}
            sort={{
              type: 'select',
              value: sort,
              onChange: (event) => setSort(event.target.value),
              ariaLabel: 'Sort copies',
              options: SORT_OPTIONS,
            }}
            onRefresh={() => loadCopies({ showSkeleton: true })}
            refreshDisabled={loading}
          />

          <div className="books-table-scroll">
            <table className="admin-table books-table copies-table">
              <thead>
                <tr>
                  <th className="check">
                    <input type="checkbox" checked={rows.length > 0 && rows.every((row) => checked.has(row.id))} onChange={toggleAll} aria-label="Select all copies" />
                  </th>
                  <th>Barcode</th>
                  <th>Title & author</th>
                  <th>Status</th>
                  <th>Location</th>
                  <th>Condition</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {loading && <AdminTableRowSkeleton colSpan={7} rows={5} label="Loading copies" />}
                {!loading && rows.map((copy) => (
                  <tr key={copy.id} className={copy.id === selectedId ? 'selected' : ''} onClick={() => setSelectedId(copy.id)}>
                    <td className="check" onClick={(event) => event.stopPropagation()}>
                      <input type="checkbox" checked={checked.has(copy.id)} onChange={() => toggleChecked(copy.id)} aria-label={`Select ${copy.barcode}`} />
                    </td>
                    <td><span className="books-barcode-pill">{copy.barcode}</span></td>
                    <td className="books-cell-wrap">
                      <div className="books-title-cell">
                        <AdminBookCover book={copy.books} className="books-cover books-cover-sm" />
                        <div>
                          <div className="books-title-line">{copy.books?.title || 'Unknown title'}</div>
                          <div className="books-subline">{copy.books?.authors?.join(', ') || 'Unknown author'}</div>
                        </div>
                      </div>
                    </td>
                    <td><span className={`books-badge tone-${statusTone(copy.status)}`}>{statusLabel(copy.status)}</span></td>
                    <td className="books-cell-wrap">{copyShelf(copy, copy.books)}</td>
                    <td>{statusLabel(copy.condition)}</td>
                    <td>{statusLabel(copy.source_type || 'manual')}</td>
                  </tr>
                ))}
                {!loading && rows.length === 0 && (
                  <tr><td colSpan="7" className="books-table-empty">No copies match the selected filters.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <AdminTablePagination
            page={page}
            total={total}
            pageSize={PAGE_SIZE}
            noun="copy"
            pluralNoun="copies"
            onPageChange={setPage}
          />
        </div>

        {selected && (
          <aside className="admin-drawer books-detail">
            <div className="books-detail-header">
              <div className="books-detail-header-top">
                <div className="admin-book-cell" style={{ alignItems: 'flex-start', flex: 1 }}>
                  <AdminBookCover book={selected.books} size="md" />
                  <div style={{ minWidth: 0 }}>
                    <div className="books-detail-badges" style={{ marginBottom: '6px' }}>
                      <span className={`books-badge tone-${statusTone(selected.status)}`}>{statusLabel(selected.status)}</span>
                      <span className="books-barcode-pill">{selected.barcode}</span>
                    </div>
                    <h2 className="books-detail-title">{selected.books?.title || 'Untitled copy'}</h2>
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
              <div className="books-detail-sub">
                <span>{selected.books?.authors?.join(', ') || 'Unknown author'}</span>
                <span>·</span>
                <span>Shelf: {copyShelf(selected, selected.books)}</span>
              </div>
            </div>

            <div className="books-detail-box" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="books-box-head" style={{ marginBottom: 0 }}>
                <span>Change copy status</span>
              </div>

              {selected.status === 'retired' && (
                <div className="books-hint">A retired copy is terminal. It cannot be changed; add a new copy to the title instead.</div>
              )}
              {selected.status === 'borrowed' && (
                <div className="books-hint">This copy is on loan. Process its return or mark it lost from the Circulation Desk.</div>
              )}
              {selected.status === 'held' && (
                <div className="books-hint">Held for a waiting reservation. Marking Damaged or Under repair releases the hold.</div>
              )}

              <div className="books-status-options">
                {statusOptions.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`books-status-option ${targetStatus === value ? 'active' : ''}`}
                    onClick={() => setTargetStatus(value)}
                  >
                    <span className="radio-dot" />
                    <span>
                      <strong>{value === 'found' ? 'Found' : statusLabel(value)}</strong>
                      <small>
                        {statusDescription(value)}
                      </small>
                    </span>
                  </button>
                ))}
                {selected.status === 'lost' && (
                  <div className="books-hint">Resolving a lost copy writes a <code>found</code> transaction and resolves any associated lost-book balance.</div>
                )}
                {statusOptions.length === 0 && selected.status !== 'retired' && (
                  <div className="books-hint">No manual transition is available from the current state.</div>
                )}
              </div>

              <div className="books-field">
                <label htmlFor="destination-shelf">Destination shelf</label>
                <input id="destination-shelf" value={destinationShelf} onChange={(event) => setDestinationShelf(event.target.value)} placeholder="Shelf A" />
              </div>

              <div className="books-field">
                <label htmlFor="status-reason">Mandatory reason for status change*</label>
                <textarea
                  id="status-reason"
                  rows="3"
                  className={reasonError && !reason.trim() ? 'is-invalid' : undefined}
                  value={reason}
                  onChange={(event) => {
                    setReason(event.target.value)
                    if (reasonError) setReasonError('')
                  }}
                  placeholder="Describe the inspection finding and the action taken…"
                />
                <div className="books-hint">{reason.length}/280 characters</div>
                {reasonError && (
                  <div className="admin-modal-error" role="alert" style={{ marginTop: '6px' }}>
                    {reasonError}
                  </div>
                )}
              </div>

              <div className="books-detail-actions-stacked">
                <button
                  type="button"
                  className="admin-btn-outline"
                  onClick={() => {
                    setReason('')
                    setReasonError('')
                    setTargetStatus(selected.status === 'lost' ? 'found' : selected.status)
                    setDestinationShelf(copyShelf(selected, selected.books))
                  }}
                >
                  Reset
                </button>
                <button type="button" className="admin-btn-outline" onClick={handlePrint}>Print barcode</button>
                <button
                  type="button"
                  className="admin-btn-primary"
                  disabled={saving || !statusOptions.includes(targetStatus) || currentStatusLocked || noOpTarget}
                  title={submitBlockedReason || 'Update the status and write a status_change transaction'}
                  onClick={handleStatusSave}
                >
                  {saving ? 'Updating…' : 'Update status'}
                </button>
              </div>
            </div>

              <div className="books-detail-box">
                <div className="books-box-head"><span>Recent copy history</span></div>
                <div className="books-timeline">
                  {history.map((entry) => (
                    <div key={entry.id} className="books-timeline-row">
                      <span className={`books-dot tone-${statusTone(entry.type === 'write_off' ? 'retired' : entry.type)}`} />
                      <div>
                        <div className="books-title-line">
                          {entry.type === 'status_change' ? 'Status change' : transactionLabel(entry.type)}
                          {entry.to_status && (
                            <span className="books-muted">
                              {' '}→ <span className={`books-badge tone-${statusTone(entry.to_status === 'retired' && entry.type === 'write_off' ? 'retired' : entry.to_status)}`}>{statusLabel(entry.to_status)}</span>
                            </span>
                          )}
                        </div>
                        <div className="books-subline">{entry.reason || '—'} · {formatDateTime(entry.at)}</div>
                      </div>
                      {entry.delta ? <span className="mono">{entry.delta > 0 ? `+${entry.delta}` : entry.delta}</span> : null}
                    </div>
                  ))}
                  {history.length === 0 && <div className="books-empty-note">No transactions recorded for this copy yet.</div>}
                </div>
              </div>
          </aside>
        )}
      </div>
      <BooksFloatingToast feedback={feedback} onDismiss={() => setFeedback(null)} />
    </div>
  )
}

function statusDescription(status) {
  switch (status) {
    case 'available':
      return 'Back on the public shelves and borrowable'
    case 'damaged':
      return 'Awaiting archival assessment & quarantine'
    case 'under_repair':
      return 'Out for bench restoration, spine fixing, or rebinding'
    case 'found':
      return 'Reinstate a copy documented as lost'
    default:
      return ''
  }
}

/** Human label for the currently stored status of the selected copy. */
function currentStatusLabel(status) {
  switch (status) {
    case 'available':
      return 'already available'
    case 'damaged':
      return 'already damaged'
    case 'under_repair':
      return 'already under repair'
    default:
      return status ? `currently ${statusLabel(status)}` : ''
  }
}

/** True when targetStatus only re-applies the copy's current state (no transaction is written). */
function isNoOpTarget(selected, targetStatus) {
  if (!selected || !targetStatus) return false
  if (targetStatus === 'found') return false
  return targetStatus === selected.status
}
