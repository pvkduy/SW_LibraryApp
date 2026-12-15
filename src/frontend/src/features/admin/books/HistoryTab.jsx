import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
// Side-effect import: also keeps the module order stable for Vite's HMR.
import './booksIcons'
import { IconCalendar, IconHistory, IconRefresh } from './booksIcons'
import { AdminExportModal, AdminSearchBar, AdminTablePagination, AdminTableToolbar, formatTableCount } from '../components/AdminTableControls'
import { AdminBookCover } from '../components/AdminBookCover'
import { AdminTableRowSkeleton } from '../components/AdminSkeletons'
import { useAuth } from '../../auth/AuthContext'
import {
  HISTORY_GROUPS,
  downloadExcel,
  formatDateTime,
  printHtml,
  statusLabel,
  toCsv,
  downloadText,
  transactionLabel,
  transactionTone,
} from './booksUtils'

const PAGE_SIZE = 50
const EXPORT_LIMIT = 20000

function isoStart(value) {
  if (!value) return null
  return new Date(`${value}T00:00:00`).toISOString()
}

function isoEnd(value) {
  if (!value) return null
  return new Date(`${value}T23:59:59.999`).toISOString()
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function transitionFromReason(entry) {
  if (!entry?.reason) return '—'
  const match = entry.reason.match(/^([a-z_]+)\s*→\s*([a-z_]+)$/)
  if (match) return `${statusLabel(match[1])} → ${statusLabel(match[2])}`
  return entry.reason
}

export function HistoryTab({ onOpenWriteoff, onOpenCatalog, onOpenBatch }) {
  const { profile } = useAuth()
  const [group, setGroup] = useState('all')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [page, setPage] = useState(1)
  const cacheKey = `admin:books:history:${group}:${search}:${start}:${end}:${page}`
  const initialHistory = getCachedView(cacheKey)
  const [rows, setRows] = useState(() => initialHistory?.rows || [])
  const [coverByBookId, setCoverByBookId] = useState(() => initialHistory?.coverByBookId || {})
  const [total, setTotal] = useState(() => initialHistory?.total || 0)
  const [selectedId, setSelectedId] = useState(null)
  const [loading, setLoading] = useState(() => initialHistory === undefined)
  const [busy, setBusy] = useState(false)
  const [showExportModal, setShowExportModal] = useState(false)
  const [feedback, setFeedback] = useState(null)

  const selected = useMemo(() => rows.find((row) => row.id === selectedId) ?? null, [rows, selectedId])

  const load = useCallback(async ({ showSkeleton = false } = {}) => {
    const existing = getCachedView(cacheKey)
    if (showSkeleton) {
      setLoading(true)
    } else if (existing) {
      setRows(existing.rows)
      setTotal(existing.total)
      if (existing.coverByBookId) setCoverByBookId(existing.coverByBookId)
      setLoading(false)
    } else {
      setLoading(true)
    }
    try {
      const response = await api.invoke('inventory-history', {
        q: search || null,
        type_group: group,
        start: isoStart(start),
        end: isoEnd(end),
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      })
      const data = response.data ?? {}
      const loadedRows = data.rows ?? []
      const nextTotal = Number(data.total ?? 0)
      setRows(loadedRows)
      setTotal(nextTotal)
      setSelectedId((current) => (current && loadedRows.some((row) => row.id === current) ? current : null))
      const bookIds = Array.from(new Set(loadedRows.map((row) => row.book_id).filter(Boolean)))
      let nextCovers = existing?.coverByBookId || {}
      if (bookIds.length > 0) {
        const { data: coverRows } = await supabase.from('books').select('id, cover_path').in('id', bookIds)
        if (Array.isArray(coverRows)) {
          const merged = { ...nextCovers }
          for (const b of coverRows) merged[b.id] = b.cover_path ?? null
          nextCovers = merged
          setCoverByBookId((prev) => ({ ...prev, ...merged }))
        }
      }
      setCachedView(cacheKey, { rows: loadedRows, total: nextTotal, coverByBookId: nextCovers })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setLoading(false)
    }
  }, [cacheKey, end, group, page, search, start])

  useEffect(() => {
    load()
  }, [load])

  const resetFilters = () => {
    setGroup('all')
    setSearchInput('')
    setSearch('')
    setStart('')
    setEnd('')
    setPage(1)
  }

  const fetchForExport = async () => {
    const probe = await api.invoke('inventory-history', {
      q: search || null,
      type_group: group,
      start: isoStart(start),
      end: isoEnd(end),
      limit: 1,
      offset: 0,
    })
    const count = Number(probe.data?.total ?? 0)
    if (count > EXPORT_LIMIT) {
      throw new Error('Export query exceeds the maximum limit of 20,000 records. Please refine your date range or filter criteria before exporting.')
    }
    const response = await api.invoke('inventory-history', {
      q: search || null,
      type_group: group,
      start: isoStart(start),
      end: isoEnd(end),
      limit: EXPORT_LIMIT,
      offset: 0,
    })
    return response.data?.rows ?? []
  }

  const exportMeta = () => [
    ['Generated by', profile?.full_name || profile?.email || 'ShelfHelp admin'],
    ['Generated at', new Date().toISOString()],
    ['Active filters', `${HISTORY_GROUPS.find((item) => item.value === group)?.label ?? group}${search ? ` · search: ${search}` : ''}${start ? ` · from ${start}` : ''}${end ? ` · to ${end}` : ''}`],
    ['Total records', String(total)],
  ]

  const csvColumns = [
    { label: 'Timestamp', value: (row) => row.at },
    { label: 'Operator', value: (row) => row.actor_label },
    { label: 'Book title', value: (row) => row.book_title },
    { label: 'ISBN', value: (row) => row.isbn13 || row.isbn10 },
    { label: 'Barcode', value: (row) => row.copy_barcode },
    { label: 'Transaction type', value: (row) => row.type },
    { label: 'Delta', value: (row) => row.delta },
    { label: 'Reason', value: (row) => row.reason },
    { label: 'Reference', value: (row) => row.writeoff_number || row.ref_type },
  ]

  const handleExportCsv = async () => {
    setBusy(true)
    try {
      const data = await fetchForExport()
      const meta = exportMeta().map(([label, value]) => `${label},${JSON.stringify(value)}`).join('\r\n')
      downloadText('inventory-history.csv', `${meta}\r\n\r\n${toCsv(csvColumns, data)}`)
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setBusy(false)
    }
  }

  const handleExportExcel = async () => {
    setBusy(true)
    try {
      const data = await fetchForExport()
      downloadExcel('inventory-history.xls', 'Inventory audit log', csvColumns, data, exportMeta())
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setBusy(false)
    }
  }

  const handleExportPdf = async () => {
    setBusy(true)
    try {
      const data = await fetchForExport()
      const meta = exportMeta().map(([label, value]) => `<strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}`).join(' · ')
      const head = csvColumns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join('')
      const body = data.map((row) => `<tr>${csvColumns.map((column) => `<td>${escapeHtml(column.value(row) ?? '—')}</td>`).join('')}</tr>`).join('')
      printHtml('Inventory audit log', `<h1>Inventory audit log</h1><div class="meta">${meta}</div>
        <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`)
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setBusy(false)
    }
  }

  const applyCopyFilter = (barcode) => {
    if (!barcode) return
    setSearchInput(barcode)
    setSearch(barcode)
    setGroup('all')
    setPage(1)
  }

  return (
    <div className="books-tab">
      <AdminSearchBar
        value={searchInput}
        onChange={setSearchInput}
        onLookup={(val) => { setSearch(String(val ?? searchInput).trim()); setPage(1) }}
        onClear={() => { setSearchInput(''); setSearch(''); setPage(1) }}
        onScan={(code) => { setSearchInput(code); setSearch(code.trim()); setPage(1) }}
        onExport={() => setShowExportModal(true)}
        exportLabel="Batch Export"
        exportDisabled={busy}
        placeholder="Search book title, author, ISBN, or copy barcode…"
        scanTitle="Scan copy barcode or ISBN"
      />

      {feedback && (
        <div className={`books-alert ${feedback.type === 'error' ? 'danger' : 'success'}`}>
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)}>✕</button>
        </div>
      )}

      <div className="admin-filter-row">
        <div className="admin-filter-row-group">
          <div className="admin-filter-tabs">
            {HISTORY_GROUPS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`admin-pill-btn ${group === item.value ? 'active' : ''}`}
                onClick={() => { setGroup(item.value); setPage(1) }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <label className="admin-date-range">
            <IconCalendar size={13} />
            <span>From</span>
            <input type="date" value={start} onChange={(event) => { setStart(event.target.value); setPage(1) }} />
            <span>to</span>
            <input type="date" value={end} onChange={(event) => { setEnd(event.target.value); setPage(1) }} />
          </label>
        </div>
        <div className="books-inline">
          <button type="button" className="admin-btn-outline books-btn-sm books-btn-ghost" onClick={resetFilters}><IconRefresh size={12} /> Reset filters</button>
        </div>
      </div>

      <div className={`admin-work-layout ${selected ? '' : 'admin-work-layout-single'}`}>
        <div className="admin-table-container">
          <AdminTableToolbar
            meta={(
              <>
                <IconHistory size={13} />
                {formatTableCount(total, 'transaction', 'transactions')}
              </>
            )}
            onRefresh={() => load({ showSkeleton: true })}
            refreshDisabled={loading}
          />

          <div className="books-table-scroll">
            <table className="admin-table books-table history-table">
              <thead>
                <tr>
                  <th>Transaction ID & time</th>
                  <th>Operator</th>
                  <th>Event type</th>
                  <th>Target book & barcode</th>
                  <th>Delta / qty</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {loading && <AdminTableRowSkeleton colSpan={6} rows={5} label="Loading audit log" />}
                {!loading && rows.map((row) => (
                  <tr key={row.id} className={row.id === selected?.id ? 'selected' : ''} onClick={() => setSelectedId(row.id)}>
                    <td>
                      <div className="mono strong">TX-{String(row.id).slice(0, 8).toUpperCase()}</div>
                      <div className="books-subline">{formatDateTime(row.at)}</div>
                    </td>
                    <td>{row.actor_label || 'system'}</td>
                    <td>
                      <span className={`books-event tone-${transactionTone(row.type)}`}>
                        <span className="books-event-dot" />
                        {transactionLabel(row.type)}
                      </span>
                    </td>
                    <td>
                      <div className="admin-book-cell">
                        <AdminBookCover coverPath={coverByBookId[row.book_id]} title={row.book_title} size="sm" />
                        <div className="admin-book-cell-text">
                          <div className="books-title-line">{row.book_title}</div>
                          <div className="books-subline" style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
                            {row.copy_barcode ? <span className="books-barcode-pill">{row.copy_barcode}</span> : <span>Title-level</span>}
                            <span>· ISBN {row.isbn13 || row.isbn10 || '—'}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className={`mono strong ${row.delta < 0 ? 'danger-text' : row.delta > 0 ? 'success-text' : ''}`}>
                        {row.delta > 0 ? `+${row.delta}` : row.delta} {row.delta === 0 ? 'copy' : row.delta === 1 ? 'copy' : 'copies'}
                      </div>
                      {row.type === 'write_off' && <div className="books-subline">(Retired)</div>}
                      {row.type === 'lost' && <div className="books-subline">(Lost)</div>}
                    </td>
                    <td>
                      <div className="books-reason-cell">{row.reason || '—'}</div>
                      {row.writeoff_number && (
                        <button
                          type="button"
                          className="books-link"
                          style={{ marginTop: '3px', display: 'inline-block' }}
                          onClick={(event) => { event.stopPropagation(); onOpenWriteoff?.(row.ref_id) }}
                        >
                          {row.writeoff_number} →
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {!loading && rows.length === 0 && (
                  <tr>
                    <td colSpan="6" className="books-table-empty">
                      No inventory transactions match the selected filters.
                      <button type="button" className="books-link" onClick={resetFilters} style={{ marginLeft: 8 }}>Reset filters</button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <AdminTablePagination
            page={page}
            total={total}
            pageSize={PAGE_SIZE}
            noun="transaction"
            pluralNoun="transactions"
            onPageChange={setPage}
          />
        </div>

        {selected && (
          <aside className="admin-drawer books-detail">
            <div className="books-box-head">
              <span>Audit inspection</span>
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
              <div>
                <div className="books-eyebrow">Transaction detail</div>
                <h2 className="books-detail-id">TX-{String(selected.id).slice(0, 8).toUpperCase()}</h2>
              </div>

              <div className="books-detail-box">
                <div className="books-box-head"><span>Target inventory item</span></div>
                <div className="books-title-line">{selected.book_title}</div>
                <div className="books-subline">{selected.book_authors?.join(', ') || 'Unknown author'}</div>
                <div className="books-inline" style={{ marginTop: 8 }}>
                  {selected.copy_barcode && <span className="books-barcode-pill">{selected.copy_barcode}</span>}
                  <span className="books-muted mono">ISBN {selected.isbn13 || selected.isbn10 || '—'}</span>
                </div>
              </div>

              <div className="books-detail-box">
                <div className="books-box-head"><span>Lifecycle transition</span><span className="books-muted">Copy maintenance intake</span></div>
                <div className="books-transition">
                  <span className={`books-badge tone-${transactionTone(selected.type)}`}>{selected.type === 'status_change' ? 'Status change' : transactionLabel(selected.type)}</span>
                  <span className="books-transition-arrow">→</span>
                  <span className="books-muted">{selected.delta > 0 ? `+${selected.delta}` : selected.delta} copy delta</span>
                </div>
                <div className="books-hint" style={{ marginTop: 8 }}>{transitionFromReason(selected)}</div>
              </div>

              <div className="books-detail-box">
                <div className="books-box-head"><span>Mandatory stated reason</span></div>
                <blockquote className="books-quote">{selected.reason || '—'}</blockquote>
                <div className="books-meta-grid two">
                  <div><dt>Performed by</dt><dd>{selected.actor_label || 'system'}</dd></div>
                  <div><dt>Reference</dt><dd>{selected.writeoff_number || selected.ref_type || '—'}</dd></div>
                  <div><dt>Timestamp</dt><dd>{formatDateTime(selected.at)}</dd></div>
                  <div><dt>Transaction ID</dt><dd className="mono">{String(selected.id).slice(0, 12)}</dd></div>
                </div>
              </div>

              <div className="books-detail-actions">
                {selected.copy_barcode && (
                  <button type="button" className="admin-btn-outline" onClick={() => applyCopyFilter(selected.copy_barcode)}>Drill into copy history</button>
                )}
                {selected.book_id && (
                  <button type="button" className="admin-btn-primary" onClick={() => onOpenCatalog?.(selected.book_id)}>Open title in catalog →</button>
                )}
                {selected.ref_type === 'batch' && selected.ref_id && onOpenBatch && (
                  <button type="button" className="admin-btn-outline" onClick={() => onOpenBatch(selected.ref_id)}>Open acquisition batch →</button>
                )}
                {selected.writeoff_number && onOpenWriteoff && (
                  <button type="button" className="admin-btn-outline" onClick={() => onOpenWriteoff(selected.ref_id)}>Open {selected.writeoff_number} →</button>
                )}
              </div>
          </aside>
        )}
      </div>

      {showExportModal && (
        <AdminExportModal
          title="Batch Export — Inventory History"
          subtitle={`${total.toLocaleString('vi-VN')} matching ${total === 1 ? 'transaction' : 'transactions'} ready to export.`}
          busy={busy}
          onClose={() => setShowExportModal(false)}
          onExportCsv={handleExportCsv}
          onExportExcel={handleExportExcel}
          onExportPdf={handleExportPdf}
        />
      )}
    </div>
  )
}
