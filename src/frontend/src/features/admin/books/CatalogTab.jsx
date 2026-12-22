import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { IconBook } from './booksIcons'
import { BooksFloatingToast } from './booksComponents'
import { AdminFilterSelect, AdminSearchBar, AdminTablePagination, AdminTableToolbar, formatTableCount } from '../components/AdminTableControls'
import { AdminBookCover } from '../components/AdminBookCover'
import { AdminTableRowSkeleton } from '../components/AdminSkeletons'
import {
  BOOK_COLUMNS,
  COLLECTIONS,
  CONDITIONS,
  copiesTone,
  formatDateTime,
  formatVnd,
  statusLabel,
  statusTone,
} from './booksUtils'
import { AddCopiesModal } from './AddCopiesModal'
import { BookEditorModal } from './BookEditorModal'

const PAGE_SIZE = 25

function Cover({ book, size = 'sm' }) {
  return <AdminBookCover book={book} className={`books-cover books-cover-${size}`} />
}

export function CatalogTab({ focusBookId, onClearFocusBook, onOpenCopies }) {
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const searchRef = useRef(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [condition, setCondition] = useState('all')
  const [sort, setSort] = useState('added_desc')
  const cacheKey = `admin:books:catalog:${page}:${search}:${status}:${condition}:${sort}`
  const initialCatalog = getCachedView(cacheKey)
  const [books, setBooks] = useState(() => initialCatalog?.books || [])
  const [total, setTotal] = useState(() => initialCatalog?.total || 0)
  const [selectedId, setSelectedId] = useState(null)
  const [checked, setChecked] = useState(() => new Set())
  const [copies, setCopies] = useState([])
  const [loading, setLoading] = useState(() => initialCatalog === undefined)
  const [feedback, setFeedback] = useState(null)
  const [editorBook, setEditorBook] = useState(undefined)
  const [addCopiesBook, setAddCopiesBook] = useState(null)
  const [collectionSaving, setCollectionSaving] = useState(false)
  const [pendingTierChange, setPendingTierChange] = useState(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const [expandedDesc, setExpandedDesc] = useState(false)
  const [descOverflows, setDescOverflows] = useState(false)
  const descRef = useRef(null)

  const selectedBook = useMemo(
    () => books.find((book) => book.id === selectedId) ?? null,
    [books, selectedId],
  )

  const selectedDescText = selectedBook?.description || 'No description recorded yet.'

  useEffect(() => {
    setExpandedDesc(false)
    setPendingTierChange(null)
  }, [selectedBook?.id])

  useEffect(() => {
    const el = descRef.current
    if (!el) return undefined
    const measure = () => {
      const lineHeight = parseFloat(window.getComputedStyle(el).lineHeight) || 19.5
      setDescOverflows(el.scrollHeight > lineHeight * 3 + 2)
    }
    measure()
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure)
      ro.observe(el)
      return () => ro.disconnect()
    }
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [selectedDescText, expandedDesc, selectedBook?.id])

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

  useEffect(() => {
    if (focusBookId) {
      setSelectedId(focusBookId)
      setSearchInput('')
      setSearch('')
      setStatus('all')
      setCondition('all')
      setPage(1)
    }
  }, [focusBookId])

  useEffect(() => {
    setChecked(new Set())
  }, [page, search, status, condition])

  const buildQueryFor = useCallback((select, bookIds, all = false) => {
    let query = supabase.from('books').select(select, { count: 'exact' })
    if (status !== 'all') query = query.eq('status', status)
    if (condition === 'damaged') {
      // Copies marked damaged via CopiesTab update `copies.status` while `copies.condition` may remain 'good'.
      query = query.or('condition.eq.damaged,status.eq.damaged', { referencedTable: 'copies' })
    } else if (condition !== 'all') {
      query = query.eq('copies.condition', condition)
    }
    if (search) {
      const needle = search.replace(/[,()]/g, ' ').trim()
      if (needle) {
        const text = `title.ilike.%${needle}%,isbn13.ilike.%${needle}%,isbn10.ilike.%${needle}%,publisher.ilike.%${needle}%`
        query = query.or(bookIds.length ? `id.in.(${bookIds.join(',')}),${text}` : text)
      }
    }
    if (all) return query.range(0, 19999)
    const from = (page - 1) * PAGE_SIZE
    return query.range(from, from + PAGE_SIZE - 1)
  }, [condition, page, search, status])

  const loadBooks = useCallback(async ({ showSkeleton = false } = {}) => {
    const existing = getCachedView(cacheKey)
    if (showSkeleton) {
      setLoading(true)
    } else if (existing) {
      setBooks(existing.books)
      setTotal(existing.total)
      setLoading(false)
    } else {
      setLoading(true)
    }
    try {
      // A copy barcode resolves to its title so the lookup bar matches its hint.
      const bookIds = search
        ? (await supabase.from('copies').select('book_id').ilike('barcode', `%${search}%`).limit(200)).data?.map((row) => row.book_id) ?? []
        : []
      const select = condition === 'all'
        ? `${BOOK_COLUMNS}, copies(id, status, condition, shelf_location, barcode)`
        : `${BOOK_COLUMNS}, copies!inner(id, status, condition, shelf_location, barcode)`
      let query = buildQueryFor(select, bookIds)
      if (sort === 'title_asc') query = query.order('title', { ascending: true })
      else if (sort === 'available_desc') query = query.order('available_copies', { ascending: false }).order('title', { ascending: true })
      else query = query.order('added_at', { ascending: false })
      const { data, error, count } = await query
      if (error) throw error

      const rows = data ?? []
      const nextTotal = count ?? rows.length
      setCachedView(cacheKey, { books: rows, total: nextTotal })
      setBooks(rows)
      setTotal(nextTotal)
      setSelectedId((current) => {
        if (focusBookId && rows.some((book) => book.id === focusBookId)) return focusBookId
        return current && rows.some((book) => book.id === current) ? current : null
      })
      if (focusBookId && rows.some((book) => book.id === focusBookId)) {
        onClearFocusBook?.()
      }
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setLoading(false)
    }
  }, [buildQueryFor, cacheKey, condition, focusBookId, onClearFocusBook, search, sort])

  useEffect(() => {
    loadBooks()
  }, [loadBooks, refreshToken])

  useEffect(() => {
    if (!selectedBook?.id) {
      setCopies([])
      return
    }
    let active = true
    supabase
      .from('copies')
      .select('id, barcode, status, shelf_location, condition, source_type, created_at')
      .eq('book_id', selectedBook.id)
      .order('created_at', { ascending: true })
      .then(({ data, error }) => {
        if (!active) return
        if (error) setFeedback({ type: 'error', message: error.message })
        else setCopies(data ?? [])
      })
    return () => { active = false }
  }, [selectedBook?.id, refreshToken])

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
      if (books.every((book) => current.has(book.id))) return new Set()
      return new Set(books.map((book) => book.id))
    })
  }

  const refresh = () => setRefreshToken((value) => value + 1)

  const handleSavedBook = (data, wasEditing) => {
    setEditorBook(undefined)
    setFeedback({
      type: 'success',
      message: wasEditing ? 'Book metadata updated.' : `Book registered${data?.copies?.length ? ` with ${data.copies.length} copies` : ''}.`,
    })
    refresh()
  }

  const handleAddCopiesSaved = (data) => {
    setAddCopiesBook(null)
    setFeedback({ type: 'success', message: `${data?.copies?.length ?? 0} copy record(s) created. Barcodes are ready to print from the Copies tab.` })
    refresh()
  }

  const handleCollection = async (targetBook, value) => {
    if (!targetBook || targetBook.collection === value) return
    setCollectionSaving(true)
    setFeedback(null)
    try {
      await api.invoke('set-books-collection', { book_ids: [targetBook.id], collection: value })
      setBooks((current) => current.map((book) => book.id === targetBook.id ? { ...book, collection: value } : book))
      setPendingTierChange(null)
      setFeedback({
        type: 'success',
        message: `Collection tier for “${targetBook.title}” changed to ${statusLabel(value)}. Existing loans keep their stored fee.`,
      })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setCollectionSaving(false)
    }
  }

  const handleBulkCollection = async (value) => {
    if (checked.size === 0) {
      setFeedback({ type: 'error', message: 'Select at least one title first.' })
      return
    }
    setCollectionSaving(true)
    try {
      await api.invoke('set-books-collection', { book_ids: [...checked], collection: value })
      setFeedback({ type: 'success', message: `Collection set to ${value} for ${checked.size} title(s). Existing loans keep their stored fee.` })
      setChecked(new Set())
      refresh()
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setCollectionSaving(false)
    }
  }

  return (
    <div className="books-tab">
      {/* UC-19 basic flow: pick an existing title and add copies, or "Add New Book". */}
      <AdminSearchBar
        inputRef={searchRef}
        value={searchInput}
        onChange={setSearchInput}
        onLookup={(val) => { setSearch(String(val ?? searchInput).trim()); setPage(1) }}
        onClear={() => { setSearchInput(''); setSearch(''); setPage(1) }}
        onScan={(code) => { setSearchInput(code); setSearch(code.trim()); setPage(1) }}
        placeholder="Scan or type barcode / ISBN / title…"
        ariaLabel="Lookup titles by barcode, ISBN, title or publisher"
        scanTitle="Scan copy barcode or ISBN"
        actions={(
          <button type="button" className="admin-btn-outline" onClick={() => setEditorBook(null)}>
            Add New Book
          </button>
        )}
      />

      <div className="admin-filter-row">
        <div className="admin-filter-row-group">
          <AdminFilterSelect
            value={status}
            onChange={(event) => { setStatus(event.target.value); setPage(1) }}
            ariaLabel="Status filter"
          >
            <option value="all">Status: All statuses</option>
            <option value="active">Active</option>
            <option value="draft">Draft</option>
          </AdminFilterSelect>
          <AdminFilterSelect
            value={condition}
            onChange={(event) => { setCondition(event.target.value); setPage(1) }}
            ariaLabel="Condition filter"
          >
            <option value="all">Condition: All conditions</option>
            {CONDITIONS.map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}
          </AdminFilterSelect>
        </div>
        {checked.size > 0 && (
          <div className="books-bulk-actions">
            <span>{checked.size} selected</span>
            <button type="button" className="admin-btn-outline books-btn-sm" disabled={collectionSaving} onClick={() => handleBulkCollection('standard')}>Set Standard</button>
            <button type="button" className="admin-btn-outline books-btn-sm" disabled={collectionSaving} onClick={() => handleBulkCollection('premium')}>Set Premium</button>
          </div>
        )}
      </div>

      <div className={`admin-work-layout ${selectedBook ? '' : 'admin-work-layout-single'}`}>
        <div className="admin-table-container">
          <AdminTableToolbar
            meta={(
              <>
                <IconBook size={13} />
                {formatTableCount(total, 'title', 'titles')}
              </>
            )}
            sort={{
              type: 'select',
              value: sort,
              onChange: (event) => { setSort(event.target.value); setPage(1) },
              ariaLabel: 'Sort titles',
              options: [
                { value: 'added_desc', label: 'Sort: Newest' },
                { value: 'title_asc', label: 'Sort: Title A→Z' },
                { value: 'available_desc', label: 'Sort: Most Available' },
              ],
            }}
            onRefresh={() => loadBooks({ showSkeleton: true })}
            refreshDisabled={loading}
          />

          <div className="books-table-scroll">
            <table className="admin-table books-table">
              <thead>
                <tr>
                  <th className="check">
                    <input
                      type="checkbox"
                      checked={books.length > 0 && books.every((book) => checked.has(book.id))}
                      onChange={toggleAll}
                      aria-label="Select all"
                    />
                  </th>
                  <th>Title & author</th>
                  <th>ISBN</th>
                  <th>Collection</th>
                  <th>Copies</th>
                  <th>Shelf</th>
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <AdminTableRowSkeleton colSpan={6} rows={5} label="Loading catalog" />
                )}
                {!loading && books.map((book) => (
                  <tr key={book.id} className={book.id === selectedId ? 'selected' : ''} onClick={() => setSelectedId(book.id)}>
                    <td className="check" onClick={(event) => event.stopPropagation()}>
                      <input type="checkbox" checked={checked.has(book.id)} onChange={() => toggleChecked(book.id)} aria-label={`Select ${book.title}`} />
                    </td>
                    <td className="books-cell-wrap">
                      <div className="books-title-cell">
                        <Cover book={book} size="sm" />
                        <div>
                          <div className="books-title-line">
                            {book.title}
                          </div>
                          <div className="books-subline">{book.authors?.join(', ') || 'Unknown author'}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      {book.isbn13 || book.isbn10 ? (
                        <span className="books-barcode-pill">{book.isbn13 || book.isbn10}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <span className={`books-badge ${book.collection}`}>{statusLabel(book.collection)}</span>
                    </td>
                    <td className={`mono books-copies-cell tone-${copiesTone(book)}`} title={`${book.available_copies ?? 0} of ${book.total_copies ?? 0} copies borrowable`}>
                      {book.available_copies ?? 0} <span className="books-copies-of">/ {book.total_copies ?? 0}</span>
                    </td>
                    <td className="books-cell-wrap" title={book.shelf_location || 'No default shelf'}>{book.shelf_location || '—'}</td>
                  </tr>
                ))}
                {!loading && books.length === 0 && (
                  <tr><td colSpan="6" className="books-table-empty">No titles match the selected filters.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <AdminTablePagination
            page={page}
            total={total}
            pageSize={PAGE_SIZE}
            noun="title"
            pluralNoun="titles"
            onPageChange={setPage}
          />
        </div>

        {selectedBook && (
          <aside className="admin-drawer books-detail">
              <div className="books-detail-hero">
                <Cover book={selectedBook} size="lg" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div className="books-detail-badges">
                      <span className={`books-badge ${selectedBook.collection}`}>{statusLabel(selectedBook.collection)}</span>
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
                  <h2>{selectedBook.title}</h2>
                  <div className="books-muted">{selectedBook.authors?.join(', ') || 'Unknown author'}</div>
                  <p
                    ref={descRef}
                    className={`books-detail-desc ${expandedDesc ? '' : 'clamped'}`}
                  >
                    {selectedDescText}
                  </p>
                  {descOverflows && (
                    <button
                      type="button"
                      className="books-desc-toggle"
                      aria-expanded={expandedDesc}
                      onClick={() => setExpandedDesc((prev) => !prev)}
                    >
                      <span>{expandedDesc ? 'View less' : 'View more'}</span>
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        style={{ transform: expandedDesc ? 'rotate(180deg)' : 'none', transition: 'transform 0.16s ease' }}
                      >
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>

              <div className="books-detail-box">
                <div className="books-box-head">
                  <span>Title metadata</span>
                </div>
                <dl className="books-meta-grid">
                  <div><dt>Publisher & year</dt><dd>{selectedBook.publisher || '—'}{selectedBook.year ? ` · ${selectedBook.year}` : ''}</dd></div>
                  <div><dt>Language</dt><dd>{selectedBook.language || '—'}</dd></div>
                  <div><dt>ISBN</dt><dd className="mono">{selectedBook.isbn13 || selectedBook.isbn10 || '—'}</dd></div>
                  <div><dt>Shelf</dt><dd className="mono">{selectedBook.shelf_location || '—'}</dd></div>
                  <div><dt>Category / field</dt><dd>{[selectedBook.category, selectedBook.field].filter(Boolean).join(' · ') || '—'}</dd></div>
                  <div><dt>Copies</dt><dd>{selectedBook.available_copies ?? 0} / {selectedBook.total_copies ?? 0} available</dd></div>
                  <div><dt>Status</dt><dd><span className={`books-badge tone-${statusTone(selectedBook.status)}`}>{statusLabel(selectedBook.status)}</span></dd></div>
                  <div><dt>Added</dt><dd>{formatDateTime(selectedBook.added_at)}</dd></div>
                </dl>
              </div>

              <div className="books-detail-box">
                <div className="books-box-head"><span>Collection tier selection</span></div>
                <div className="books-collection-options vertical">
                  {COLLECTIONS.map((collection) => (
                    <button
                      key={collection.value}
                      type="button"
                      className={`books-collection-card ${selectedBook.collection === collection.value ? 'active' : ''}`}
                      disabled={collectionSaving}
                      onClick={() => {
                        if (collection.value === selectedBook.collection) return
                        setPendingTierChange({ book: selectedBook, targetCollection: collection.value })
                      }}
                    >
                      <span className="radio-dot" />
                      <span>
                        <strong>{collection.label}</strong>
                        <small>{collection.hint}</small>
                      </span>
                    </button>
                  ))}
                </div>
                <div className="books-value-row">
                  <span>Insured replacement price</span>
                  <strong>{formatVnd(selectedBook.replacement_price)}</strong>
                </div>
              </div>

              <div className="books-detail-box">
                <div className="books-box-head">
                  <span>Physical copies summary ({selectedBook.total_copies ?? 0})</span>
                  <button type="button" className="books-link" onClick={() => setAddCopiesBook(selectedBook)}>+ Add Copies</button>
                </div>
                <div className="books-copy-summary-list">
                  {copies.slice(0, 6).map((copy) => (
                    <div key={copy.id} className="books-copy-summary">
                      <div>
                        <span className="mono strong">{copy.barcode}</span>
                        <div className="books-subline">{copy.shelf_location || selectedBook.shelf_location || 'Unassigned'} · {statusLabel(copy.condition)}</div>
                      </div>
                      <span className={`books-badge tone-${statusTone(copy.status)}`}>{statusLabel(copy.status)}</span>
                    </div>
                  ))}
                  {copies.length === 0 && <div className="books-empty-note">No physical copies yet. Add the first copy to make this title discoverable.</div>}
                  {copies.length > 6 && (
                    <button type="button" className="books-link" onClick={() => onOpenCopies?.(selectedBook.id)}>
                      View all {copies.length} copies in the Copies tab →
                    </button>
                  )}
                </div>
              </div>

              <div className="books-detail-actions">
                <button type="button" className="admin-btn-outline" onClick={() => setEditorBook(selectedBook)}>Edit metadata</button>
                <button type="button" className="admin-btn-primary" onClick={() => setAddCopiesBook(selectedBook)}>Add copies</button>
              </div>
          </aside>
        )}
      </div>

      {editorBook !== undefined && (
        <BookEditorModal
          book={editorBook}
          onClose={() => setEditorBook(undefined)}
          onSaved={handleSavedBook}
        />
      )}
      {addCopiesBook && (
        <AddCopiesModal
          book={addCopiesBook}
          onClose={() => setAddCopiesBook(null)}
          onSaved={handleAddCopiesSaved}
        />
      )}
      {pendingTierChange && (
        <div
          className="books-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !collectionSaving) {
              setPendingTierChange(null)
            }
          }}
        >
          <div
            className="books-modal"
            style={{ maxWidth: 440 }}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm collection tier change"
          >
            <div className="books-modal-head">
              <div>
                <div className="books-eyebrow">Collection tier</div>
                <h2>Confirm tier change</h2>
              </div>
              <button
                type="button"
                className="admin-drawer-close"
                aria-label="Close"
                disabled={collectionSaving}
                onClick={() => setPendingTierChange(null)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="books-modal-body">
              <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.5, color: 'var(--admin-text-main)' }}>
                Change collection tier for <strong>{pendingTierChange.book.title}</strong>?
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '12px' }}>
                <span className={`books-badge ${pendingTierChange.book.collection}`}>
                  {statusLabel(pendingTierChange.book.collection)}
                </span>
                <span style={{ color: 'var(--admin-text-muted)', fontSize: '13px' }}>→</span>
                <span className={`books-badge ${pendingTierChange.targetCollection}`}>
                  {statusLabel(pendingTierChange.targetCollection)}
                </span>
              </div>
              <p className="books-muted" style={{ margin: '12px 0 0', fontSize: '12.5px', lineHeight: 1.5 }}>
                {COLLECTIONS.find((c) => c.value === pendingTierChange.targetCollection)?.hint}. Existing active loans keep their stored fee.
              </p>
            </div>
            <div className="books-modal-actions">
              <button
                type="button"
                className="admin-btn-outline books-btn-ghost"
                disabled={collectionSaving}
                onClick={() => setPendingTierChange(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-btn-primary"
                disabled={collectionSaving}
                onClick={() => handleCollection(pendingTierChange.book, pendingTierChange.targetCollection)}
              >
                {collectionSaving ? 'Updating…' : 'Confirm change'}
              </button>
            </div>
          </div>
        </div>
      )}
      <BooksFloatingToast feedback={feedback} onDismiss={() => setFeedback(null)} />
    </div>
  )
}
