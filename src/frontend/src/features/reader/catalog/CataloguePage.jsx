import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import { useCart } from './useCart'
import { BOOK_SAFE_COLUMNS, WISHLIST_MAX, getGreeting, rankBooksClient } from './cartHelpers'
import {
  BarcodeIcon,
  HeartIcon,
  SearchIcon,
  ShelfBookLogo,
  SlidersIcon,
  SparklesIcon,
  StarIcon,
} from './CatalogIcons'
import { CatalogGridSkeleton } from '../components/ReaderSkeletons'
import { BookCoverImage } from '../components/BookCoverImage'
import './catalog.css'

const PAGE_SIZE = 20
const CATEGORY_PILLS = ['All', 'Fiction', 'Non-Fiction', 'Science', 'Computer Science', 'Natural Sciences', 'Arts']

const CATEGORY_FIELDS = {
  'Computer Science': [
    'Software Engineering',
    'Algorithms & Data Structures',
    'Artificial Intelligence',
    'Distributed Systems',
    'Databases',
    'Cybersecurity',
    'Computer Networks',
    'Operating Systems',
    'Cloud Architecture',
  ],
  Science: [
    'Physics',
    'Mathematics',
    'Data Science',
    'Astronomy',
    'Neuroscience',
    'Climate Science',
    'Statistics',
    'Quantum Mechanics',
    'Computer Science',
  ],
  'Non-Fiction': [
    'Economics',
    'Psychology',
    'Productivity',
    'History',
    'Philosophy',
    'UX & Design',
    'Management',
    'Sociology',
  ],
  Fiction: [
    'Sci-Fi',
    'Literary Fiction',
    'Mystery & Thriller',
    'Historical Fiction',
    'Fantasy',
    'Short Stories',
  ],
  'Natural Sciences': [
    'Biology',
    'Chemistry',
    'Ecology',
    'Earth Sciences',
    'Biotechnology',
    'Genetics',
  ],
  Arts: [
    'Design',
    'Architecture',
    'Visual Arts',
    'Music Theory',
    'Film Studies',
    'Typography',
    'Culture',
  ],
}

function readUrlParam(key, fallback = '') {
  if (typeof window === 'undefined') return fallback
  return new URLSearchParams(window.location.search).get(key) || fallback
}

/**
 * Figma Screen 2: Catalogue / Discover & Wishlist (R-05, R-06, UC-06, UC-08).
 */
export function CataloguePage({ profile, mode = 'discover', embedded = false, onOpenBook, onOpenScan, onOpenAssistant, onOpenSuggestions }) {
  const { wishlistIds, toggleWishlist, canReserve } = useCart()

  const [query, setQuery] = useState(() => (mode === 'discover' ? readUrlParam('q', '') : ''))
  const [debouncedQuery, setDebouncedQuery] = useState(query)
  const [selectedCategory, setSelectedCategory] = useState(() => {
    if (mode !== 'discover') return 'All'
    const cat = readUrlParam('category', 'All')
    return CATEGORY_PILLS.includes(cat) ? cat : 'All'
  })
  const [fieldFilter, setFieldFilter] = useState(() => (mode === 'discover' ? readUrlParam('field', '') : ''))
  const [collectionFilter, setCollectionFilter] = useState(() => (mode === 'discover' ? readUrlParam('collection', '') : ''))
  const [languageFilter, setLanguageFilter] = useState(() => (mode === 'discover' ? readUrlParam('language', '') : ''))
  const [availableOnly, setAvailableOnly] = useState(() => mode === 'discover' && readUrlParam('available', '') === '1')
  const [yearMin, setYearMin] = useState('')
  const [yearMax, setYearMax] = useState('')
  const [sortBy, setSortBy] = useState(() => (mode === 'discover' ? readUrlParam('sort', 'relevance') : 'relevance'))
  const [page, setPage] = useState(() => {
    if (mode !== 'discover') return 1
    const parsed = Number.parseInt(readUrlParam('page', '1'), 10)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1
  })
  const [hasNextPage, setHasNextPage] = useState(false)
  const [showFilters, setShowFilters] = useState(false)

  const discoverCacheKey = mode === 'discover'
    ? `reader:discover:${JSON.stringify({
        q: debouncedQuery.trim(),
        cat: selectedCategory,
        field: fieldFilter,
        col: collectionFilter,
        lang: languageFilter,
        avail: availableOnly,
        ymin: yearMin,
        ymax: yearMax,
        sort: sortBy,
        page,
      })}`
    : ''
  const wishlistCacheKey = mode === 'wishlist' ? `reader:wishlist:${wishlistIds.join(',')}` : ''
  const activeCacheKey = mode === 'wishlist' ? wishlistCacheKey : discoverCacheKey
  const initialCached = getCachedView(activeCacheKey)
  const [books, setBooks] = useState(() => (
    mode === 'wishlist'
      ? (initialCached || [])
      : (initialCached?.books || [])
  ))
  const [popularBooks, setPopularBooks] = useState(() => (
    mode === 'discover' ? (getCachedView('reader:discover:popular') || []) : []
  ))
  const [loading, setLoading] = useState(() => (
    mode === 'wishlist'
      ? (wishlistIds.length > 0 && initialCached === undefined)
      : initialCached === undefined
  ))
  const [hasLoadedOnce, setHasLoadedOnce] = useState(() => (
    mode === 'wishlist'
      ? (wishlistIds.length === 0 || initialCached !== undefined)
      : initialCached !== undefined
  ))
  const hasLoadedOnceRef = useRef(hasLoadedOnce)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (mode === 'discover' && initialCached?.hasNextPage !== undefined) {
      setHasNextPage(initialCached.hasNextPage)
    }
  }, [mode, initialCached])

  useEffect(() => {
    hasLoadedOnceRef.current = hasLoadedOnce
  }, [hasLoadedOnce])

  const availableFields = useMemo(() => {
    if (selectedCategory === 'All') {
      return [...new Set(Object.values(CATEGORY_FIELDS).flat())].sort()
    }
    return CATEGORY_FIELDS[selectedCategory] || []
  }, [selectedCategory])

  // Debounce search input 250ms (UC-06 §3.2)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [query])

  // Sync discover search/filter/sort/page params to URL (UC-06 §3.2)
  useEffect(() => {
    if (typeof window === 'undefined' || mode !== 'discover') return
    const url = new URL(window.location.href)
    const setOrDel = (k, val, def = '') => {
      if (val && String(val) !== String(def)) url.searchParams.set(k, String(val))
      else url.searchParams.delete(k)
    }
    setOrDel('q', debouncedQuery.trim())
    setOrDel('category', selectedCategory, 'All')
    setOrDel('field', fieldFilter)
    setOrDel('collection', collectionFilter)
    setOrDel('language', languageFilter)
    setOrDel('available', availableOnly ? '1' : '')
    setOrDel('sort', sortBy, 'relevance')
    setOrDel('page', page > 1 ? String(page) : '')
    window.history.replaceState({}, '', url.toString())
  }, [debouncedQuery, selectedCategory, fieldFilter, collectionFilter, languageFilter, availableOnly, sortBy, page, mode])

  // Load "Popular This Week" independently (FR-HOME-01)
  useEffect(() => {
    if (mode !== 'discover') return undefined
    let active = true
    supabase
      .from('books')
      .select('id, title, authors, collection, rating_avg, rating_count, available_copies, total_copies, cover_path, popularity_score, category')
      .eq('status', 'active')
      .order('popularity_score', { ascending: false })
      .order('added_at', { ascending: false })
      .limit(8)
      .then(({ data }) => {
        if (active && data) {
          setCachedView('reader:discover:popular', data)
          setPopularBooks(data)
        }
      })
    return () => {
      active = false
    }
  }, [mode])

  // Load main catalog via rpc_search_books (20/page, UC-06) or wishlist entries directly (UC-08)
  const fetchBooks = useCallback(async () => {
    setError(null)

    try {
      if (mode === 'wishlist') {
        if (wishlistIds.length === 0) {
          setBooks([])
          setHasNextPage(false)
          setLoading(false)
          return
        }
        const key = `reader:wishlist:${wishlistIds.join(',')}`
        if (getCachedView(key) === undefined && !hasLoadedOnceRef.current) {
          setLoading(true)
        }
        const { data, error: wlErr } = await supabase
          .from('books')
          .select(BOOK_SAFE_COLUMNS)
          .eq('status', 'active')
          .in('id', wishlistIds)
          .order('title', { ascending: true })
        if (wlErr) throw wlErr
        const rows = data || []
        setCachedView(key, rows)
        setBooks(rows)
        setHasNextPage(false)
        setLoading(false)
        return
      }

      const cachedDiscover = getCachedView(discoverCacheKey)
      if (cachedDiscover) {
        setBooks(cachedDiscover.books)
        setHasNextPage(cachedDiscover.hasNextPage)
        setHasLoadedOnce(true)
      } else if (!hasLoadedOnceRef.current) {
        setLoading(true)
      }

      const offset = (page - 1) * PAGE_SIZE
      const { data, error: rpcErr } = await supabase.rpc('rpc_search_books', {
        p_query: debouncedQuery.trim() || null,
        p_category: selectedCategory === 'All' ? null : selectedCategory,
        p_field: fieldFilter || null,
        p_collection: collectionFilter || null,
        p_language: languageFilter || null,
        p_year_min: yearMin ? Number(yearMin) : null,
        p_year_max: yearMax ? Number(yearMax) : null,
        p_available_only: availableOnly,
        p_sort: sortBy,
        p_limit: PAGE_SIZE + 1,
        p_offset: offset,
      })

      if (!rpcErr && data) {
        const nextHasMore = data.length > PAGE_SIZE
        const slice = data.slice(0, PAGE_SIZE)
        setCachedView(discoverCacheKey, { books: slice, hasNextPage: nextHasMore })
        setHasNextPage(nextHasMore)
        setBooks(slice)
        setLoading(false)
        return
      }

      // Fallback when rpc_search_books is not available
      let qBuilder = supabase
        .from('books')
        .select('id, title, authors, isbn10, isbn13, publisher, year, language, category, field, description, collection, shelf_location, cover_path, total_copies, available_copies, rating_avg, rating_count, popularity_score, added_at')
        .eq('status', 'active')

      if (selectedCategory !== 'All') qBuilder = qBuilder.ilike('category', selectedCategory)
      if (fieldFilter) qBuilder = qBuilder.ilike('field', fieldFilter)
      if (collectionFilter) qBuilder = qBuilder.eq('collection', collectionFilter)
      if (languageFilter) qBuilder = qBuilder.ilike('language', languageFilter)
      if (availableOnly) qBuilder = qBuilder.gt('available_copies', 0)
      if (yearMin) qBuilder = qBuilder.gte('year', Number(yearMin))
      if (yearMax) qBuilder = qBuilder.lte('year', Number(yearMax))

      const { data: fallbackData, error: fbErr } = await qBuilder.limit(250)
      if (fbErr) throw fbErr

      let list = fallbackData || []
      if (debouncedQuery.trim()) {
        list = rankBooksClient(list, debouncedQuery)
      }
      if (sortBy === 'rating') {
        list = [...list].sort((a, b) => (b.rating_avg || 0) - (a.rating_avg || 0))
      } else if (sortBy === 'recency') {
        list = [...list].sort((a, b) => new Date(b.added_at) - new Date(a.added_at))
      } else if (sortBy === 'popularity') {
        list = [...list].sort((a, b) => (b.popularity_score || 0) - (a.popularity_score || 0))
      }
      const nextHasMore = list.length > offset + PAGE_SIZE
      const slice = list.slice(offset, offset + PAGE_SIZE)
      setCachedView(discoverCacheKey, { books: slice, hasNextPage: nextHasMore })
      setHasNextPage(nextHasMore)
      setBooks(slice)
    } catch (err) {
      setError(err.message || 'Search is temporarily limited. Please retry.')
    } finally {
      setLoading(false)
      setHasLoadedOnce(true)
    }
  }, [
    mode,
    wishlistIds,
    discoverCacheKey,
    page,
    debouncedQuery,
    selectedCategory,
    fieldFilter,
    collectionFilter,
    languageFilter,
    availableOnly,
    yearMin,
    yearMax,
    sortBy,
  ])

  useEffect(() => {
    const t = window.setTimeout(() => {
      fetchBooks()
    }, 0)
    return () => window.clearTimeout(t)
  }, [fetchBooks])

  const displayedBooks = books

  const handleCategoryChange = (cat) => {
    setSelectedCategory(cat)
    setPage(1)
    if (cat !== 'All') {
      const allowed = CATEGORY_FIELDS[cat] || []
      if (fieldFilter && !allowed.includes(fieldFilter)) {
        setFieldFilter('')
      }
    }
  }

  const activeFilterChips = []
  if (selectedCategory !== 'All') {
    activeFilterChips.push({ key: 'cat', label: selectedCategory, clear: () => handleCategoryChange('All') })
  }
  if (fieldFilter) {
    activeFilterChips.push({
      key: 'field',
      label: `Field: ${fieldFilter}`,
      clear: () => {
        setFieldFilter('')
        setPage(1)
      },
    })
  }
  if (collectionFilter) {
    activeFilterChips.push({
      key: 'col',
      label: collectionFilter === 'premium' ? 'Premium' : 'Standard',
      clear: () => {
        setCollectionFilter('')
        setPage(1)
      },
    })
  }
  if (languageFilter) {
    activeFilterChips.push({
      key: 'lang',
      label: languageFilter,
      clear: () => {
        setLanguageFilter('')
        setPage(1)
      },
    })
  }
  if (availableOnly) {
    activeFilterChips.push({
      key: 'avail',
      label: 'Available now',
      clear: () => {
        setAvailableOnly(false)
        setPage(1)
      },
    })
  }
  if (yearMin || yearMax) {
    activeFilterChips.push({
      key: 'year',
      label: `Year: ${yearMin || '…'}–${yearMax || '…'}`,
      clear: () => {
        setYearMin('')
        setYearMax('')
        setPage(1)
      },
    })
  }

  const clearAllFilters = () => {
    setQuery('')
    setSelectedCategory('All')
    setFieldFilter('')
    setCollectionFilter('')
    setLanguageFilter('')
    setAvailableOnly(false)
    setYearMin('')
    setYearMax('')
    setPage(1)
  }

  const renderBookCard = (book) => {
    const hasRatings = Number(book.rating_count || 0) > 0 && Number(book.rating_avg || 0) > 0
    const ratingVal = hasRatings ? Number(book.rating_avg).toFixed(1) : null
    const isOut = (book.available_copies ?? 0) <= 0
    const isSaved = wishlistIds.includes(book.id)

    return (
      <article
        key={book.id}
        className="sh-book-card"
        onClick={() => onOpenBook(book.id)}
      >
        <div className="sh-book-cover">
          <BookCoverImage
            coverPath={book.cover_path}
            alt={book.title}
            fallback={<ShelfBookLogo size={44} color="rgba(255,255,255,0.9)" />}
          />
          <span className={`sh-book-cover-avail ${isOut ? 'out' : ''}`}>
            {isOut
              ? Number(book.queue_length || 0) > 0
                ? `Queue · ${Math.min(5, Number(book.queue_length))}/5`
                : 'On Loan'
              : `${book.available_copies} available`}
          </span>
          {mode === 'wishlist' && (
            <button
              type="button"
              aria-label="Remove from wishlist"
              onClick={(e) => {
                e.stopPropagation()
                toggleWishlist(book.id)
              }}
              style={{
                position: 'absolute',
                top: '8px',
                right: '8px',
                zIndex: 1,
                width: '32px',
                height: '32px',
                padding: 0,
                borderRadius: '50%',
                border: 'none',
                background: 'rgba(255,255,255,0.94)',
                color: '#c85a3e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <HeartIcon size={18} filled={isSaved} />
            </button>
          )}
        </div>

        <div className="sh-book-body">
          <h4 className="sh-book-title">{book.title}</h4>
          <p className="sh-book-author">{book.authors?.join(', ') || 'Unknown author'}</p>
          <div className="sh-book-meta">
            {ratingVal ? (
              <span className="sh-rating-inline">
                <StarIcon size={12} />
                {ratingVal}
              </span>
            ) : (
              <span className="sh-rating-inline" style={{ color: '#8c8277', fontWeight: 500 }}>
                No ratings
              </span>
            )}
            {book.collection === 'premium' && <span className="sh-badge-premium">Premium</span>}
          </div>
        </div>
      </article>
    )
  }

  return (
    <div className={embedded ? '' : 'sh-container'}>
      {mode === 'wishlist' ? (
        <div className="sh-res-meta-bar">
          <span>
            <strong>{wishlistIds.length}</strong> of {WISHLIST_MAX} saved titles
          </span>
        </div>
      ) : (
        <>
          {/* Search Bar with Scan ISBN & Filter Controls (Figma Screen 2) */}
          <div className="sh-search-wrap">
            <SearchIcon size={20} color="#8c8277" />
            <input
              type="search"
              className="sh-search-input"
              placeholder="Search books, authors, ISBN..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPage(1)
              }}
              aria-label="Search books, authors, ISBN"
            />
            <button
              type="button"
              className="sh-search-action"
              title="Scan ISBN Barcode"
              aria-label="Scan ISBN Barcode"
              onClick={onOpenScan}
            >
              <BarcodeIcon size={21} />
            </button>
            <button
              type="button"
              className={`sh-search-action ${showFilters ? 'active' : ''}`}
              title="Filter results"
              aria-label="Filter results"
              onClick={() => setShowFilters((v) => !v)}
            >
              <SlidersIcon size={20} />
            </button>
          </div>

          {/* Expandable Filters (UC-06 §2.2.2, FR-SRCH-02) */}
          {showFilters && (
            <div className="sh-filter-panel">
              <div className="sh-filter-group">
                <label htmlFor="flt-field">Field</label>
                <select
                  id="flt-field"
                  value={fieldFilter}
                  onChange={(e) => {
                    setFieldFilter(e.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">All Fields</option>
                  {availableFields.map((fld) => (
                    <option key={fld} value={fld}>
                      {fld}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sh-filter-group">
                <label htmlFor="flt-collection">Collection</label>
                <select
                  id="flt-collection"
                  value={collectionFilter}
                  onChange={(e) => {
                    setCollectionFilter(e.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">All Collections</option>
                  <option value="standard">Standard (Free)</option>
                  <option value="premium">{canReserve ? 'Premium (Free)' : 'Premium (5.000₫/7d)'}</option>
                </select>
              </div>
              <div className="sh-filter-group">
                <label htmlFor="flt-language">Language</label>
                <select
                  id="flt-language"
                  value={languageFilter}
                  onChange={(e) => {
                    setLanguageFilter(e.target.value)
                    setPage(1)
                  }}
                >
                  <option value="">All Languages</option>
                  <option value="English">English</option>
                  <option value="Vietnamese">Vietnamese</option>
                </select>
              </div>
              <div className="sh-filter-group">
                <label htmlFor="flt-ymin">Published From</label>
                <input
                  id="flt-ymin"
                  type="number"
                  placeholder="e.g. 2000"
                  value={yearMin}
                  onChange={(e) => {
                    setYearMin(e.target.value)
                    setPage(1)
                  }}
                />
              </div>
              <div className="sh-filter-group">
                <label htmlFor="flt-ymax">Published To</label>
                <input
                  id="flt-ymax"
                  type="number"
                  placeholder="e.g. 2026"
                  value={yearMax}
                  onChange={(e) => {
                    setYearMax(e.target.value)
                    setPage(1)
                  }}
                />
              </div>
              <div className="sh-filter-group" style={{ display: 'flex', alignItems: 'flex-end' }}>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    cursor: 'pointer',
                    marginBottom: '8px',
                    fontSize: '13px',
                    color: '#241e19',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={availableOnly}
                    onChange={(e) => {
                      setAvailableOnly(e.target.checked)
                      setPage(1)
                    }}
                  />
                  Available now only
                </label>
              </div>
            </div>
          )}

          {/* Greeting (Figma Screen 2) */}
          <div className="sh-greeting">
            <h2>{getGreeting(profile?.full_name)}</h2>
            <p>What would you like to read today?</p>
          </div>

          {/* Category Filter Pills (Figma Screen 2) */}
          <div className="sh-pill-row" role="tablist" aria-label="Book categories">
            {CATEGORY_PILLS.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={selectedCategory === cat}
                className={`sh-pill ${selectedCategory === cat ? 'active' : ''}`}
                onClick={() => handleCategoryChange(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Active removable filter chips (FR-SRCH-02) */}
          {showFilters && activeFilterChips.some((chip) => chip.key !== 'cat') && (
            <div className="sh-active-chips">
              {activeFilterChips.map((chip) => (
                <span key={chip.key} className="sh-chip">
                  {chip.label}
                  <button type="button" onClick={chip.clear} aria-label={`Remove ${chip.label}`}>
                    ×
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={clearAllFilters}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#6e472a',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
              >
                Clear all
              </button>
            </div>
          )}

          {/* Popular This Week Carousel (hidden while typing search query) */}
          {!debouncedQuery.trim() && selectedCategory === 'All' && popularBooks.length > 0 && (
            <section>
              <div className="sh-section-header">
                <h3>Popular This Week</h3>
              </div>
              <div className="sh-horizontal-scroll">
                {popularBooks.map((book) => renderBookCard(book))}
              </div>
            </section>
          )}
        </>
      )}

      {/* All Titles Grid + Sort By (FR-SRCH-03, UC-06 20/page pagination) */}
      <section>
        <div className="sh-section-header">
          <h3 aria-live="polite">
            {mode === 'wishlist'
              ? 'Saved Titles'
              : debouncedQuery.trim()
                ? `Results for "${debouncedQuery.trim()}" (${displayedBooks.length})`
                : page > 1
                  ? `All Titles — Page ${page}`
                  : 'All Titles'}
          </h3>
          {mode === 'discover' && (
            <select
              className="sh-sort-select"
              aria-label="Sort books"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value)
                setPage(1)
              }}
            >
              <option value="relevance">Sort by: Relevance</option>
              <option value="popularity">Sort by: Popular</option>
              <option value="rating">Sort by: Rating</option>
              <option value="recency">Sort by: Newest</option>
            </select>
          )}
        </div>

        {error && (
          <div className="sh-catalog-error" role="alert">
            <div className="sh-catalog-error-copy">
              <strong>
                {debouncedQuery.trim() || selectedCategory !== 'All' || activeFilterChips.length > 0
                  ? 'Search is temporarily unavailable'
                  : 'Catalog is temporarily unavailable'}
              </strong>
              <span>Unable to load books right now. Please try again in a moment.</span>
            </div>
            <button type="button" className="sh-catalog-error-retry" onClick={fetchBooks}>
              Retry
            </button>
          </div>
        )}

        {loading && !hasLoadedOnce ? (
          <CatalogGridSkeleton count={mode === 'wishlist' ? Math.min(Math.max(wishlistIds.length, 1), 6) : 6} />
        ) : displayedBooks.length === 0 ? (
          error ? null : (() => {
            const hasSearchOrFilters = Boolean(
              debouncedQuery.trim() || selectedCategory !== 'All' || activeFilterChips.length > 0,
            )
            return (
              <div className="sh-card" style={{ textAlign: 'center', padding: '36px 20px' }}>
                <p style={{ margin: '0 0 8px', fontWeight: 700, fontSize: '15px' }}>
                  {mode === 'wishlist'
                    ? 'Your wishlist is empty.'
                    : hasSearchOrFilters
                      ? 'No books matched your search criteria.'
                      : 'No books available right now.'}
                </p>
                <p style={{ margin: '0 0 14px', fontSize: '13px', color: '#7c736a' }}>
                  {mode === 'wishlist'
                    ? 'Tap the heart button on any book detail page to save it here.'
                    : hasSearchOrFilters
                      ? 'Try adjusting your keywords, clearing active filters, or scanning an ISBN barcode.'
                      : 'Check back soon or refresh the catalog.'}
                </p>
                {mode === 'discover' && hasSearchOrFilters && (
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <button type="button" className="sh-btn-outline" onClick={clearAllFilters}>
                      Clear All Filters
                    </button>
                    {onOpenAssistant && (
                      <button
                        type="button"
                        className="sh-btn-primary"
                        onClick={() => onOpenAssistant(query.trim(), { freshChat: true })}
                      >
                        Ask ShelfHelp AI
                      </button>
                    )}
                    {onOpenSuggestions && (
                      <button
                        type="button"
                        className="sh-btn-outline"
                        onClick={() => onOpenSuggestions({ title: query.trim(), author: '', isbn: '', reason: '' })}
                      >
                        Suggest a New Book
                      </button>
                    )}
                    <button type="button" className="sh-btn-outline" onClick={onOpenScan}>
                      Scan ISBN
                    </button>
                  </div>
                )}
              </div>
            )
          })()
        ) : (
          <>
            <div
              className="sh-book-grid sh-stagger"
              style={{
                opacity: loading ? 0.65 : 1,
                transition: 'opacity 0.16s ease',
              }}
            >
              {displayedBooks.map((book) => renderBookCard(book))}
            </div>

            {mode === 'discover' && (page > 1 || hasNextPage) && (
              <nav
                aria-label="Catalog pagination"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '12px',
                  marginTop: '20px',
                  paddingBottom: '8px',
                }}
              >
                <button
                  type="button"
                  className="sh-btn-outline"
                  disabled={page <= 1}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1))
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                >
                  Previous
                </button>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#5b524a' }}>
                  Page {page}
                </span>
                <button
                  type="button"
                  className="sh-btn-outline"
                  disabled={!hasNextPage}
                  onClick={() => {
                    setPage((p) => p + 1)
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </section>

      {/* Floating ShelfHelp AI Button (UC-17, Figma Screen 2) */}
      {mode === 'discover' && onOpenAssistant && (
        <button
          type="button"
          className="sh-ai-fab"
          onClick={() => onOpenAssistant('')}
        >
          <SparklesIcon size={15} />
          ShelfHelp AI
        </button>
      )}
    </div>
  )
}
