import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../../../lib/api'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { formatDate } from '../../../lib/dateFormat'
import { isValidIsbn, normalizeIsbn } from '../catalog/cartHelpers'
import { BookCoverImage } from '../components/BookCoverImage'
import './suggestions.css'

const MAX_OPEN_SUGGESTIONS = 5

const CATEGORIES = [
  'Computer Science & Engineering',
  'Architecture, Human Factors & UI/UX',
  'Mathematics & Data Science',
  'Natural Sciences',
  'Economics & Business',
  'Social Sciences & Humanities',
  'Literature & Arts',
  'General Reference',
]

const STATUS_META = {
  pending: { label: 'Under Review', className: 'pending' },
  in_batch: { label: 'Approved', className: 'in_batch' },
  received: { label: 'Received', className: 'received' },
  rejected: { label: 'Rejected', className: 'rejected' },
  withdrawn: { label: 'Withdrawn', className: 'withdrawn' },
}

const TIMELINE_STEPS = [
  { key: 'pending', label: 'Submitted' },
  { key: 'in_batch', label: 'Approved / In Batch' },
  { key: 'received', label: 'Received' },
]

function isValidHttpUrl(value) {
  if (!value || !value.trim()) return false
  try {
    const parsed = new URL(value.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function SuggestionsPage({
  user,
  profile,
  initialPrefill = null,
  initialTab = 'new',
  onBack,
  onOpenBook,
}) {
  const [activeTab, setActiveTab] = useState(initialTab) // 'new' | 'history'
  const suggCacheKey = user?.id ? `reader:suggestions:${user.id}` : ''
  const cachedSuggestions = getCachedView(suggCacheKey)
  const [suggestions, setSuggestions] = useState(() => cachedSuggestions || [])
  const [loadingList, setLoadingList] = useState(() => cachedSuggestions === undefined)

  // Form state
  const [title, setTitle] = useState(initialPrefill?.title || '')
  const [author, setAuthor] = useState(initialPrefill?.author || '')
  const [isbn, setIsbn] = useState(initialPrefill?.isbn || '')
  const [link, setLink] = useState(initialPrefill?.link || '')
  const [edition, setEdition] = useState('')
  const [publishYear, setPublishYear] = useState('')
  const [category, setCategory] = useState(CATEGORIES[0])
  const [reason, setReason] = useState(initialPrefill?.reason || '')
  const [attachedGroup, setAttachedGroup] = useState(null)

  // Live deduplication state
  const [matches, setMatches] = useState({ catalog_matches: [], group_matches: [] })
  const [checkingMatches, setCheckingMatches] = useState(false)

  // Submit & withdraw feedback
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [withdrawTarget, setWithdrawTarget] = useState(null)
  const [withdrawing, setWithdrawing] = useState(false)

  // Sync tab when deep-linked (e.g. from Notifications -> My Suggestions)
  useEffect(() => {
    if (initialTab) setActiveTab(initialTab)
  }, [initialTab])

  // Sync prefill if opened from ShelfHelp AI or Scan ISBN
  useEffect(() => {
    if (!initialPrefill) return
    if (initialPrefill.title) setTitle(initialPrefill.title)
    if (initialPrefill.author) setAuthor(initialPrefill.author)
    if (initialPrefill.isbn) setIsbn(initialPrefill.isbn)
    if (initialPrefill.reason) setReason(initialPrefill.reason)
    if (initialPrefill.title || initialPrefill.isbn || initialPrefill.reason) {
      setActiveTab('new')
    }
  }, [initialPrefill])

  const loadMySuggestions = useCallback(async () => {
    if (!user?.id) return
    if (getCachedView(suggCacheKey) === undefined) setLoadingList(true)
    try {
      const { data, error } = await supabase
        .from('suggestions')
        .select('id, group_id, title, author, isbn_norm, link, reason, edition, publish_year, category, status, rejection_reason, created_at, updated_at, suggestion_groups:group_id ( id, demand, status, book_id, rejection_reason )')
        .eq('uid', user.id)
        .order('created_at', { ascending: false })

      if (error) throw error
      const rows = data || []
      setCachedView(suggCacheKey, rows)
      setSuggestions(rows)
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Unable to load your suggestions.' })
    } finally {
      setLoadingList(false)
    }
  }, [user?.id, suggCacheKey])

  useEffect(() => {
    loadMySuggestions()
  }, [loadMySuggestions])

  const openCount = useMemo(
    () => suggestions.filter((s) => s.status === 'pending').length,
    [suggestions],
  )

  const isRestricted = profile?.status !== 'active'
  const isQuotaFull = openCount >= MAX_OPEN_SUGGESTIONS

  // Debounced live deduplication against catalog & open suggestion groups (FR-SUGG-01)
  useEffect(() => {
    const cleanTitle = title.trim()
    const cleanIsbn = normalizeIsbn(isbn)
    if (cleanTitle.length < 3 && cleanIsbn.length < 10) {
      setMatches({ catalog_matches: [], group_matches: [] })
      return undefined
    }

    let cancelled = false
    const timer = window.setTimeout(async () => {
      setCheckingMatches(true)
      try {
        const { data, error } = await supabase.rpc('rpc_find_suggestion_matches', {
          p_title: cleanTitle || null,
          p_author: author.trim() || null,
          p_isbn: cleanIsbn || null,
        })
        if (!cancelled && !error && data) {
          setMatches({
            catalog_matches: Array.isArray(data.catalog_matches) ? data.catalog_matches : [],
            group_matches: Array.isArray(data.group_matches) ? data.group_matches : [],
          })
        }
      } catch {
        // non-blocking live helper
      } finally {
        if (!cancelled) setCheckingMatches(false)
      }
    }, 350)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [title, author, isbn])

  // Client-side validation (mirrors server FR-SUGG-01)
  const validationError = useMemo(() => {
    const cleanIsbn = normalizeIsbn(isbn)
    if (isbn.trim() && !isValidIsbn(cleanIsbn)) {
      return 'Invalid ISBN-10 or ISBN-13 checksum.'
    }
    if (link.trim() && !isValidHttpUrl(link)) {
      return 'Reference link must be a valid http:// or https:// URL.'
    }
    if (publishYear.trim()) {
      const y = Number(publishYear)
      if (!Number.isInteger(y) || y < 1400 || y > 2100) {
        return 'Year of publication must be a valid 4-digit year.'
      }
    }
    return null
  }, [isbn, link, publishYear])

  const canSubmit = useMemo(() => {
    if (isRestricted || isQuotaFull || submitting || validationError) return false
    if (title.trim().length < 2 || author.trim().length < 2) return false
    if (!normalizeIsbn(isbn) && !link.trim()) return false
    const rLen = reason.trim().length
    if (rLen < 10 || rLen > 500) return false
    return true
  }, [isRestricted, isQuotaFull, submitting, validationError, title, author, isbn, link, reason])

  const handleAttachGroup = (grp) => {
    setAttachedGroup(grp)
    if (!title.trim() && grp.canonical_title) setTitle(grp.canonical_title)
    if (!author.trim() && grp.canonical_author) setAuthor(grp.canonical_author)
    if (!isbn.trim() && grp.isbn_norm) setIsbn(grp.isbn_norm)
    setFeedback({
      type: 'info',
      message: `Supporting existing request "${grp.canonical_title}". Add your academic justification below and submit.`,
    })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setFeedback(null)

    const cleanIsbn = normalizeIsbn(isbn)
    if (title.trim().length < 2 || author.trim().length < 2) {
      setFeedback({ type: 'error', message: 'Please provide both book title and author.' })
      return
    }
    if (!cleanIsbn && !link.trim()) {
      setFeedback({ type: 'error', message: 'Please provide either a valid ISBN-10/13 or an http(s) reference link.' })
      return
    }
    if (cleanIsbn && !isValidIsbn(cleanIsbn)) {
      setFeedback({ type: 'error', message: 'ISBN checksum is invalid. Enter a valid ISBN-10 or ISBN-13.' })
      return
    }
    if (link.trim() && !isValidHttpUrl(link)) {
      setFeedback({ type: 'error', message: 'Reference link must start with http:// or https://.' })
      return
    }
    if (reason.trim().length < 10 || reason.trim().length > 500) {
      setFeedback({ type: 'error', message: 'Justification must be between 10 and 500 characters.' })
      return
    }

    setSubmitting(true)
    try {
      const res = await api.invoke('submit-suggestion', {
        title: title.trim(),
        author: author.trim(),
        isbn: cleanIsbn || null,
        link: link.trim() || null,
        reason: reason.trim(),
        group_id: attachedGroup?.id || null,
        edition: edition.trim() || null,
        publish_year: publishYear.trim() ? Number(publishYear.trim()) : null,
        category: category || null,
      })

      setFeedback({
        type: 'success',
        message: res?.message || 'Suggestion submitted successfully! You will be notified when librarians review your request.',
      })
      setTitle('')
      setAuthor('')
      setIsbn('')
      setLink('')
      setEdition('')
      setPublishYear('')
      setReason('')
      setAttachedGroup(null)
      setMatches({ catalog_matches: [], group_matches: [] })
      await loadMySuggestions()
      setActiveTab('history')
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Unable to submit suggestion.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleConfirmWithdraw = async () => {
    if (!withdrawTarget) return
    setWithdrawing(true)
    setFeedback(null)
    try {
      const res = await api.invoke('withdraw-suggestion', { suggestion_id: withdrawTarget.id })
      setFeedback({ type: 'success', message: res?.message || 'Suggestion withdrawn.' })
      setWithdrawTarget(null)
      await loadMySuggestions()
    } catch (err) {
      setFeedback({ type: 'error', message: err?.message || 'Unable to withdraw suggestion.' })
    } finally {
      setWithdrawing(false)
    }
  }

  return (
    <div className="sug-shell">
      <header className="sug-topbar">
        <div className="sug-topbar-inner">
          <button
            type="button"
            className="sug-back-btn"
            aria-label="Back"
            onClick={onBack}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
          </button>
          <h1 className="sug-topbar-title">Procurement Suggestion</h1>
          <div />
        </div>
      </header>

      <main className="sug-body">
        {/* Segmented Tabs matching Reader Figma */}
        <div className="sug-tabs" data-active={activeTab} role="tablist" aria-label="Book suggestion views">
          <span className="sug-tab-thumb" aria-hidden="true" />
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'new'}
            className={`sug-tab-btn ${activeTab === 'new' ? 'active' : ''}`}
            onClick={() => setActiveTab('new')}
          >
            New Suggestion
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            className={`sug-tab-btn ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => setActiveTab('history')}
          >
            My Suggestions
            {suggestions.length > 0 && <span className="sug-tab-count">{suggestions.length}</span>}
          </button>
        </div>

        {feedback && (
          <div className={`sug-alert ${feedback.type} sh-reveal`} role="status">
            <span>{feedback.message}</span>
          </div>
        )}

        {activeTab === 'new' && (
          <div className="sug-new-stack sh-stagger">
            <section className="sug-intro-card">
              <div className="sug-intro-head">
                <h2 className="sug-intro-title">Expand Our Shared Library</h2>
                <span className={`sug-quota-pill ${isQuotaFull ? 'full' : ''}`}>
                  Open: {openCount} / {MAX_OPEN_SUGGESTIONS}
                </span>
              </div>
              <p className="sug-intro-desc">
                Can&apos;t find a volume in our stacks? Submit an acquisitions suggestion for coursework or research.
                Our library curation committee reviews all requests within <strong>3–5 business days</strong>.
              </p>
            </section>

            {isRestricted && (
              <div className="sug-alert error" role="alert">
                <strong>Account restricted:</strong> You cannot submit new book suggestions until your account restriction is resolved.
              </div>
            )}

            {!isRestricted && isQuotaFull && (
              <div className="sug-alert warning" role="alert">
                <strong>Open suggestion limit reached ({MAX_OPEN_SUGGESTIONS}/{MAX_OPEN_SUGGESTIONS}):</strong>{' '}
                You can submit new requests once existing ones are reviewed or withdrawn from <em>My Suggestions</em>.
              </div>
            )}

            {/* Live Catalog Match Warning (UC-16 §2.2.1) */}
            {matches.catalog_matches.length > 0 && (
              <div className="sug-alert warning" role="status">
                <strong>This book may already be in the library catalog:</strong>
                <span>You do not need to suggest a title the library already carries. Check the catalog entry below:</span>
                <div className="sug-match-list">
                  {matches.catalog_matches.map((book) => (
                    <div key={book.id} className="sug-match-item">
                      <div className="sug-match-left">
                        <div className="sug-match-cover">
                          <BookCoverImage
                            coverPath={book.cover_path}
                            alt={book.title}
                            fallback={<span aria-hidden="true">{(book.title || 'B').slice(0, 1).toUpperCase()}</span>}
                          />
                        </div>
                        <div className="sug-match-info">
                          <span className="sug-match-title">{book.title}</span>
                          <span className="sug-match-meta">
                            {book.authors} {book.isbn13 ? `· ISBN ${book.isbn13}` : ''} ·{' '}
                            {book.available_copies > 0
                              ? `${book.available_copies} available now`
                              : 'Currently checked out (can reserve/wishlist)'}
                          </span>
                        </div>
                      </div>
                      {onOpenBook && (
                        <button
                          type="button"
                          className="sug-match-btn"
                          onClick={() => onOpenBook(book.id)}
                        >
                          View in Catalog
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Live Open Suggestion Group Match (UC-16 §2.2.2) */}
            {matches.group_matches.length > 0 && !attachedGroup && (
              <div className="sug-alert info" role="status">
                <strong>Similar open suggestion(s) found:</strong>
                <span>Attach your vote to boost demand instead of creating a duplicate cluster.</span>
                <div className="sug-match-list">
                  {matches.group_matches.map((grp) => (
                    <div key={grp.id} className="sug-match-item">
                      <div className="sug-match-info">
                        <span className="sug-match-title">{grp.canonical_title}</span>
                        <span className="sug-match-meta">
                          {grp.canonical_author || 'Unknown Author'} · {grp.demand} student{grp.demand === 1 ? '' : 's'} requested this
                        </span>
                      </div>
                      <button
                        type="button"
                        className="sug-match-btn secondary"
                        disabled={grp.already_voted || isQuotaFull || isRestricted}
                        onClick={() => handleAttachGroup(grp)}
                      >
                        {grp.already_voted ? 'Already Supported' : 'Attach My Vote'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {attachedGroup && (
              <div className="sug-attached-pill">
                <span>
                  Attaching vote to: <strong>{attachedGroup.canonical_title}</strong> ({attachedGroup.demand} vote{attachedGroup.demand === 1 ? '' : 's'})
                </span>
                <button
                  type="button"
                  className="sug-attached-detach"
                  onClick={() => setAttachedGroup(null)}
                >
                  Change
                </button>
              </div>
            )}

            <h3 className="sug-section-heading">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6e472a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
              </svg>
              Book Information
              {checkingMatches && <span className="sug-opt" style={{ marginLeft: 'auto' }}>Checking catalog…</span>}
            </h3>

            <form className="sug-form" onSubmit={handleSubmit} noValidate>
              <div className="sug-field">
                <label className="sug-label" htmlFor="sug-title">
                  Book Title<span className="sug-req">*</span>
                </label>
                <input
                  id="sug-title"
                  type="text"
                  className="sug-input"
                  placeholder="e.g., Designing Data-Intensive Applications"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={isRestricted || isQuotaFull}
                  required
                />
              </div>

              <div className="sug-field">
                <label className="sug-label" htmlFor="sug-author">
                  Author<span className="sug-req">*</span>
                </label>
                <input
                  id="sug-author"
                  type="text"
                  className="sug-input"
                  placeholder="e.g., Martin Kleppmann"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  disabled={isRestricted || isQuotaFull}
                  required
                />
              </div>

              <div className="sug-field">
                <div className="sug-label-row">
                  <label className="sug-label" htmlFor="sug-isbn">
                    ISBN-10 or ISBN-13
                  </label>
                  <span className="sug-opt">ISBN or Web Link required</span>
                </div>
                <input
                  id="sug-isbn"
                  type="text"
                  className="sug-input"
                  placeholder="978-1449373320"
                  value={isbn}
                  onChange={(e) => setIsbn(e.target.value)}
                  disabled={isRestricted || isQuotaFull}
                />
              </div>

              <div className="sug-field">
                <div className="sug-label-row">
                  <label className="sug-label" htmlFor="sug-link">
                    Reference Web Link (URL)
                  </label>
                  <span className="sug-opt">Publisher / store link</span>
                </div>
                <input
                  id="sug-link"
                  type="url"
                  className="sug-input"
                  placeholder="https://www.oreilly.com/library/view/..."
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  disabled={isRestricted || isQuotaFull}
                />
              </div>

              <div className="sug-row-2">
                <div className="sug-field">
                  <label className="sug-label" htmlFor="sug-edition">
                    Edition
                  </label>
                  <input
                    id="sug-edition"
                    type="text"
                    className="sug-input"
                    placeholder="e.g., 2nd Edition"
                    value={edition}
                    onChange={(e) => setEdition(e.target.value)}
                    disabled={isRestricted || isQuotaFull}
                  />
                </div>
                <div className="sug-field">
                  <label className="sug-label" htmlFor="sug-year">
                    Year of Pub.
                  </label>
                  <input
                    id="sug-year"
                    type="number"
                    min="1400"
                    max="2100"
                    className="sug-input"
                    placeholder="e.g., 2023"
                    value={publishYear}
                    onChange={(e) => setPublishYear(e.target.value)}
                    disabled={isRestricted || isQuotaFull}
                  />
                </div>
              </div>

              <div className="sug-field">
                <label className="sug-label" htmlFor="sug-category">
                  Category
                </label>
                <select
                  id="sug-category"
                  className="sug-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  disabled={isRestricted || isQuotaFull}
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              <div className="sug-field">
                <div className="sug-label-row">
                  <label className="sug-label" htmlFor="sug-reason">
                    Justification &amp; Value to Patrons<span className="sug-req">*</span>
                  </label>
                  <span className={`sug-opt ${reason.trim().length > 500 ? 'error' : ''}`}>
                    {reason.trim().length} / 500
                  </span>
                </div>
                <textarea
                  id="sug-reason"
                  className="sug-textarea"
                  maxLength={500}
                  placeholder="Explain how this acquisition supports your academic goals, research studio, or fellow library patrons (10–500 characters)..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={isRestricted || isQuotaFull}
                  required
                />
                {validationError && <span className="sug-helper error">{validationError}</span>}
                {!validationError && reason.trim().length > 0 && reason.trim().length < 10 && (
                  <span className="sug-helper error">Please enter at least 10 characters for your justification.</span>
                )}
              </div>

              <button
                type="submit"
                className="sug-submit-btn"
                disabled={!canSubmit}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m22 2-7 20-4-9-9-4Z" />
                  <path d="M22 2 11 13" />
                </svg>
                {submitting ? 'Submitting Request…' : attachedGroup ? 'Attach Vote & Submit Request' : 'Submit Procurement Request'}
              </button>
            </form>
          </div>
        )}

        {activeTab === 'history' && (
          <section
            className={`sug-history-list ${!loadingList && suggestions.length > 0 ? 'sh-stagger' : ''}`}
            aria-label="My book suggestions"
          >
            {loadingList ? (
              <div style={{ display: 'grid', gap: '12px' }} aria-busy="true" aria-label="Loading your suggestions">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="sh-skeleton-card" style={{ display: 'grid', gap: '10px', padding: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                      <span className="sh-skeleton" style={{ width: '56%', height: '16px', borderRadius: '6px' }} />
                      <span className="sh-skeleton" style={{ width: '84px', height: '22px', borderRadius: '999px' }} />
                    </div>
                    <span className="sh-skeleton" style={{ width: '38%', height: '13px', borderRadius: '6px' }} />
                    <span className="sh-skeleton" style={{ width: '100%', height: '32px', borderRadius: '8px' }} />
                  </div>
                ))}
              </div>
            ) : suggestions.length === 0 ? (
              <div className="sug-empty sh-reveal">
                <h3>No suggestions yet</h3>
                <p>Submit a book title you would like the library to acquire and track its status here.</p>
                <button
                  type="button"
                  className="sug-match-btn"
                  onClick={() => setActiveTab('new')}
                >
                  Suggest a Book
                </button>
              </div>
            ) : (
              suggestions.map((item) => {
                const statusInfo = STATUS_META[item.status] || { label: item.status, className: 'pending' }
                const grp = item.suggestion_groups
                const linkedBookId = grp?.book_id || null
                const rejectionNote = item.rejection_reason || grp?.rejection_reason || null
                const stepIdx = item.status === 'pending' ? 0 : item.status === 'in_batch' ? 1 : item.status === 'received' ? 2 : -1

                return (
                  <article key={item.id} className="sug-card">
                    <div className="sug-card-top">
                      <div className="sug-card-main">
                        <span className={`sug-status-pill ${statusInfo.className}`}>
                          {statusInfo.label}
                        </span>
                        <h3 className="sug-card-title">{item.title}</h3>
                        <div className="sug-card-meta">
                          {item.author || 'Unknown Author'} · Submitted {formatDate(item.created_at)}
                          {grp?.demand > 1 ? ` · ${grp.demand} student votes` : ''}
                        </div>
                      </div>

                      {item.status === 'pending' && (
                        <button
                          type="button"
                          className="sug-trash-btn"
                          title="Withdraw suggestion"
                          aria-label={`Withdraw suggestion ${item.title}`}
                          onClick={() => setWithdrawTarget(item)}
                        >
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 6h18" />
                            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                            <line x1="10" x2="10" y1="11" y2="17" />
                            <line x1="14" x2="14" y1="11" y2="17" />
                          </svg>
                        </button>
                      )}
                    </div>

                    {/* Status Timeline (subtle footer on card) */}
                    {stepIdx >= 0 && (
                      <div className="sug-timeline" aria-label="Suggestion progress">
                        {TIMELINE_STEPS.map((st, idx) => {
                          const stateClass = idx < stepIdx ? 'done' : idx === stepIdx ? 'current' : ''
                          return (
                            <span key={st.key} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                              <span className={`sug-step ${stateClass}`}>
                                <span className="sug-step-dot" />
                                {st.label}
                              </span>
                              {idx < TIMELINE_STEPS.length - 1 && <span className="sug-step-sep">→</span>}
                            </span>
                          )
                        })}
                      </div>
                    )}

                    {/* Rejection Rationale */}
                    {item.status === 'rejected' && rejectionNote && (
                      <div className="sug-rejection-box">
                        <strong>Librarian Decision Note:</strong>
                        <span>{rejectionNote}</span>
                        {linkedBookId && onOpenBook && (
                          <div>
                            <button
                              type="button"
                              className="sug-match-btn secondary"
                              onClick={() => onOpenBook(linkedBookId)}
                            >
                              Open Existing Book in Catalog
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Direct link when received */}
                    {item.status === 'received' && linkedBookId && onOpenBook && (
                      <div>
                        <button
                          type="button"
                          className="sug-match-btn"
                          onClick={() => onOpenBook(linkedBookId)}
                        >
                          View Now in Catalog
                        </button>
                      </div>
                    )}
                  </article>
                )
              })
            )}
          </section>
        )}
      </main>

      {/* Withdraw confirmation modal (UC-16 §2.2.5) */}
      {withdrawTarget && (
        <div className="sug-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="withdraw-modal-title">
          <div className="sug-modal">
            <h3 id="withdraw-modal-title">Withdraw Suggestion?</h3>
            <p>
              Are you sure you want to withdraw <strong>{withdrawTarget.title}</strong>?
              This will immediately free up one slot in your open suggestion quota.
            </p>
            <div className="sug-modal-actions">
              <button
                type="button"
                className="sug-btn-ghost"
                disabled={withdrawing}
                onClick={() => setWithdrawTarget(null)}
              >
                Keep Request
              </button>
              <button
                type="button"
                className="sug-btn-danger"
                disabled={withdrawing}
                onClick={handleConfirmWithdraw}
              >
                {withdrawing ? 'Withdrawing…' : 'Withdraw Suggestion'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
