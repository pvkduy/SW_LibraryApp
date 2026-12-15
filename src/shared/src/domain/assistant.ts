/**
 * Shared AI Research Assistant domain rules (Spec 012-assistant, UC-17, POL-15).
 *
 * Pure, environment-agnostic TypeScript — runs identically in browser, Node, and Deno.
 * Keep zero relative imports so both Node/Vite (`@shelfhelp/shared`) and Deno Edge Functions
 * (`../../../shared/src/domain/assistant.ts`) import it cleanly without extension mismatches.
 */

export const CHAT_MAX_MESSAGE_CHARS = 1000
export const CHAT_MAX_TITLE_CHARS = 80
export const CHAT_RETENTION_DAYS = 30
export const CHAT_DEFAULT_MAX_RECOMMENDATIONS = 5

export interface EmbeddableBook {
  title: string
  authors?: string[] | null
  description?: string | null
  toc?: string | null
  category?: string | null
  field?: string | null
  keywords?: string[] | null
  language?: string | null
}

export interface RawRecommendationItem {
  book_id?: unknown
  reason?: unknown
}

export interface GroundedRecommendationItem {
  book_id: string
  reason: string
}

export type BookCardActionType =
  | 'add_to_cart'
  | 'in_cart'
  | 'already_borrowed'
  | 'reserve'
  | 'blocked_restricted'
  | 'blocked_debt'

export interface BookCardActionInput {
  availableCopies: number
  isRestricted: boolean
  hasDebtHold: boolean
  inCart: boolean
  hasActiveLoan: boolean
}

export interface AssistantValidationResult {
  ok: boolean
  value: string
  error?: string
}

/**
 * Builds canonical text for semantic embedding (FR-AI-02).
 * Always produces a non-empty string even when `description` is absent
 * (falls back to title, authors, category, field, and keywords/tags).
 */
export function buildBookEmbeddingText(book: EmbeddableBook): string {
  const parts: string[] = []
  const title = (book.title ?? '').trim()
  if (title) parts.push(`Title: ${title}`)

  const authors = Array.isArray(book.authors)
    ? book.authors.map((a) => String(a ?? '').trim()).filter(Boolean)
    : []
  if (authors.length > 0) parts.push(`Authors: ${authors.join(', ')}`)

  const category = (book.category ?? '').trim()
  if (category) parts.push(`Category: ${category}`)

  const field = (book.field ?? '').trim()
  if (field) parts.push(`Field: ${field}`)

  const language = (book.language ?? '').trim()
  if (language) parts.push(`Language: ${language}`)

  const keywords = Array.isArray(book.keywords)
    ? book.keywords.map((k) => String(k ?? '').trim()).filter(Boolean)
    : []
  if (keywords.length > 0) parts.push(`Keywords: ${keywords.join(', ')}`)

  const description = (book.description ?? '').trim()
  if (description) parts.push(`Description: ${description}`)

  const toc = (book.toc ?? '').trim()
  if (toc) parts.push(`Table of Contents: ${toc}`)

  return parts.join('\n')
}

/** Validates a student's chat message against POL-15 (1..1,000 chars). */
export function validateChatMessage(raw: string): AssistantValidationResult {
  const value = typeof raw === 'string' ? raw.trim() : ''
  if (value.length === 0) {
    return { ok: false, value: '', error: 'Please enter a message.' }
  }
  if (value.length > CHAT_MAX_MESSAGE_CHARS) {
    return {
      ok: false,
      value,
      error: `Message must be ${CHAT_MAX_MESSAGE_CHARS.toLocaleString('en-US')} characters or fewer.`,
    }
  }
  return { ok: true, value }
}

/** Validates a chat thread title (1..80 chars). */
export function validateChatTitle(raw: string): AssistantValidationResult {
  const value = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : ''
  if (value.length === 0) {
    return { ok: false, value: '', error: 'Conversation title cannot be empty.' }
  }
  if (value.length > CHAT_MAX_TITLE_CHARS) {
    return {
      ok: false,
      value,
      error: `Conversation title must be ${CHAT_MAX_TITLE_CHARS} characters or fewer.`,
    }
  }
  return { ok: true, value }
}

/** Derives a safe initial conversation title (<= 80 chars) from the first user message. */
export function deriveChatTitle(firstMessage: string): string {
  const cleaned = (firstMessage || '').trim().replace(/\s+/g, ' ')
  if (!cleaned) return 'New research chat'
  if (cleaned.length <= CHAT_MAX_TITLE_CHARS) return cleaned
  const sliced = cleaned.slice(0, CHAT_MAX_TITLE_CHARS - 1).trimEnd()
  return `${sliced}…`
}

/**
 * Server-side anti-hallucination filter (FR-AI-04, SC-001):
 * Drops any recommendation whose `book_id` is not in the retrieved set,
 * removes duplicates, trims reasons, and caps at `maxCount`.
 */
export function filterGroundedRecommendations(
  rawItems: unknown,
  retrievedBookIds: ReadonlySet<string>,
  maxCount = CHAT_DEFAULT_MAX_RECOMMENDATIONS,
): GroundedRecommendationItem[] {
  if (!Array.isArray(rawItems) || retrievedBookIds.size === 0 || maxCount <= 0) {
    return []
  }

  const seen = new Set<string>()
  const result: GroundedRecommendationItem[] = []

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry as RawRecommendationItem
    const bookId = typeof item.book_id === 'string' ? item.book_id.trim() : ''
    if (!bookId || !retrievedBookIds.has(bookId) || seen.has(bookId)) {
      continue
    }

    seen.add(bookId)
    const rawReason = typeof item.reason === 'string' ? item.reason.trim().replace(/\s+/g, ' ') : ''
    const reason = rawReason.length > 280 ? `${rawReason.slice(0, 277).trimEnd()}...` : rawReason
    result.push({ book_id: bookId, reason })

    if (result.length >= maxCount) break
  }

  return result
}

export const CATALOG_CATEGORIES = [
  'Computer Science',
  'Science',
  'Natural Sciences',
  'Non-Fiction',
  'Fiction',
  'Arts',
] as const

const CATEGORY_ALIASES: Record<string, (typeof CATALOG_CATEGORIES)[number]> = {
  'computer science': 'Computer Science',
  cs: 'Computer Science',
  computing: 'Computer Science',
  'khoa học máy tính': 'Computer Science',
  science: 'Science',
  sciences: 'Science',
  'khoa học': 'Science',
  'natural science': 'Natural Sciences',
  'natural sciences': 'Natural Sciences',
  'khoa học tự nhiên': 'Natural Sciences',
  'non-fiction': 'Non-Fiction',
  nonfiction: 'Non-Fiction',
  'non fiction': 'Non-Fiction',
  'phi hư cấu': 'Non-Fiction',
  fiction: 'Fiction',
  novel: 'Fiction',
  novels: 'Fiction',
  'tiểu thuyết': 'Fiction',
  'hư cấu': 'Fiction',
  art: 'Arts',
  arts: 'Arts',
  'nghệ thuật': 'Arts',
  'mỹ thuật': 'Arts',
}

/**
 * Normalizes an extracted language filter (`en`, `vi`, `English`, `Vietnamese`, etc.)
 * to the canonical values stored in `public.books.language` (`English` | `Vietnamese`).
 */
export function normalizeAssistantLanguageFilter(
  raw: string | null | undefined,
): 'English' | 'Vietnamese' | null {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (!value) return null
  if (value === 'en' || value === 'eng' || value === 'english' || value === 'tiếng anh') {
    return 'English'
  }
  if (value === 'vi' || value === 'vn' || value === 'vie' || value === 'vietnamese' || value === 'tiếng việt') {
    return 'Vietnamese'
  }
  return null
}

export type AssistantCollectionFilter = 'standard' | 'premium' | null

const STANDARD_COLLECTION_ALIASES = new Set([
  'standard',
  'standard only',
  'standard collection',
  'standard books',
  'regular',
  'normal',
  'free',
  'free only',
  'non-premium',
  'non premium',
  'no premium',
  'tiêu chuẩn',
  'tieu chuan',
  'thường',
  'thuong',
  'sách thường',
  'sach thuong',
  'miễn phí',
  'mien phi',
])

const PREMIUM_COLLECTION_ALIASES = new Set([
  'premium',
  'premium only',
  'premium collection',
  'premium books',
  'paid',
  'cao cấp',
  'cao cap',
  'trả phí',
  'tra phi',
])

/**
 * Normalizes an extracted collection filter (`standard` | `premium` and aliases)
 * to the canonical values stored in `public.books.collection`.
 */
export function normalizeAssistantCollectionFilter(
  raw: string | null | undefined,
): AssistantCollectionFilter {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/\s+/g, ' ') : ''
  if (!value) return null
  if (STANDARD_COLLECTION_ALIASES.has(value)) return 'standard'
  if (PREMIUM_COLLECTION_ALIASES.has(value)) return 'premium'
  return null
}

export type AssistantSortOption =
  | 'relevance'
  | 'rating'
  | 'popularity'
  | 'newest'
  | 'oldest'
  | 'shortest'
  | 'longest'

export interface AssistantBookFilters {
  available_only: boolean
  language: 'English' | 'Vietnamese' | null
  category: string | null
  collection: AssistantCollectionFilter
  year_min: number | null
  year_max: number | null
  min_rating: number | null
  min_pages: number | null
  max_pages: number | null
  author: string | null
  publisher: string | null
  sort_by: AssistantSortOption
  max_results: number | null
  exclude_borrowed: boolean
}

export interface FilterableCandidateBook {
  id: string
  authors?: string[] | null
  language?: string | null
  category?: string | null
  field?: string | null
  collection?: string | null
  year?: number | null
  pages?: number | null
  publisher?: string | null
  available_copies?: number | null
  rating_avg?: number | null
  rating_count?: number | null
  popularity_score?: number | null
  borrow_count?: number | null
  added_at?: string | null
  similarity?: number | null
}

const SORT_ALIASES: Record<string, AssistantSortOption> = {
  relevance: 'relevance',
  best_match: 'relevance',
  rating: 'rating',
  highest_rated: 'rating',
  top_rated: 'rating',
  best_rated: 'rating',
  popularity: 'popularity',
  popular: 'popularity',
  most_popular: 'popularity',
  most_borrowed: 'popularity',
  trending: 'popularity',
  newest: 'newest',
  recent: 'newest',
  recency: 'newest',
  latest: 'newest',
  oldest: 'oldest',
  earliest: 'oldest',
  classic: 'oldest',
  shortest: 'shortest',
  short: 'shortest',
  brief: 'shortest',
  longest: 'longest',
  long: 'longest',
}

export function normalizeAssistantSortOption(raw: string | null | undefined): AssistantSortOption {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/[\s-]+/g, '_') : ''
  return SORT_ALIASES[value] ?? 'relevance'
}

export function normalizeAssistantYear(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw).trim(), 10)
  if (!Number.isFinite(num)) return null
  const rounded = Math.trunc(num)
  return rounded >= 1400 && rounded <= 2100 ? rounded : null
}

export function normalizeAssistantMinRating(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const num = typeof raw === 'number' ? raw : Number.parseFloat(String(raw).trim())
  if (!Number.isFinite(num) || num <= 0) return null
  const clamped = Math.min(5, Math.max(1, num))
  return Math.round(clamped * 10) / 10
}

export function normalizeAssistantPageBound(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw).trim(), 10)
  if (!Number.isFinite(num)) return null
  const rounded = Math.trunc(num)
  return rounded >= 1 && rounded <= 10000 ? rounded : null
}

export function normalizeAssistantMaxResults(
  raw: unknown,
  cap = CHAT_DEFAULT_MAX_RECOMMENDATIONS,
): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw).trim(), 10)
  if (!Number.isFinite(num) || num < 1) return null
  return Math.min(Math.max(1, Math.trunc(num)), Math.max(1, cap))
}

export function normalizeAssistantTextFilter(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw.trim().replace(/\s+/g, ' ')
  if (cleaned.length < 2 || cleaned.length > 80) return null
  return cleaned
}

function foldForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Deterministic server-side enforcement of all structured book filters.
 */
export function matchesAssistantBookFilters(
  book: FilterableCandidateBook,
  filters: AssistantBookFilters,
  borrowedBookIds?: ReadonlySet<string>,
): boolean {
  if (filters.available_only && Number(book.available_copies ?? 0) <= 0) {
    return false
  }
  if (filters.collection) {
    const bookCol = (book.collection ?? 'standard').toLowerCase()
    if (bookCol !== filters.collection) return false
  }
  if (filters.language) {
    const bookLang = (book.language ?? '').trim().toLowerCase()
    if (bookLang !== filters.language.toLowerCase()) return false
  }
  if (filters.year_min != null) {
    const y = book.year != null ? Number(book.year) : null
    if (y === null || !Number.isFinite(y) || y < filters.year_min) return false
  }
  if (filters.year_max != null) {
    const y = book.year != null ? Number(book.year) : null
    if (y === null || !Number.isFinite(y) || y > filters.year_max) return false
  }
  if (filters.min_rating != null) {
    const r = book.rating_avg != null ? Number(book.rating_avg) : null
    if (r === null || !Number.isFinite(r) || r < filters.min_rating) return false
  }
  if (filters.min_pages != null) {
    const p = book.pages != null ? Number(book.pages) : null
    if (p === null || !Number.isFinite(p) || p < filters.min_pages) return false
  }
  if (filters.max_pages != null) {
    const p = book.pages != null ? Number(book.pages) : null
    if (p === null || !Number.isFinite(p) || p > filters.max_pages) return false
  }
  if (filters.author) {
    const needle = foldForMatch(filters.author)
    if (needle) {
      const authorsText = foldForMatch((book.authors ?? []).join(' '))
      if (!authorsText.includes(needle)) return false
    }
  }
  if (filters.publisher) {
    const needle = foldForMatch(filters.publisher)
    if (needle) {
      const pubText = foldForMatch(book.publisher ?? '')
      if (!pubText.includes(needle)) return false
    }
  }
  if (filters.exclude_borrowed && borrowedBookIds && borrowedBookIds.has(book.id)) {
    return false
  }
  return true
}

export function sortAssistantCandidates<T extends FilterableCandidateBook>(
  candidates: T[],
  sortBy: AssistantSortOption,
): T[] {
  if (sortBy === 'relevance' || candidates.length <= 1) return [...candidates]

  return [...candidates].sort((a, b) => {
    switch (sortBy) {
      case 'rating': {
        const diff = Number(b.rating_avg ?? -1) - Number(a.rating_avg ?? -1)
        if (diff !== 0) return diff
        return Number(b.rating_count ?? 0) - Number(a.rating_count ?? 0)
      }
      case 'popularity': {
        const diff = Number(b.popularity_score ?? 0) - Number(a.popularity_score ?? 0)
        if (diff !== 0) return diff
        return Number(b.borrow_count ?? 0) - Number(a.borrow_count ?? 0)
      }
      case 'newest': {
        const ya = a.year != null ? Number(a.year) : -Infinity
        const yb = b.year != null ? Number(b.year) : -Infinity
        if (yb !== ya) return yb - ya
        return String(b.added_at ?? '').localeCompare(String(a.added_at ?? ''))
      }
      case 'oldest': {
        const ya = a.year != null ? Number(a.year) : Infinity
        const yb = b.year != null ? Number(b.year) : Infinity
        return ya - yb
      }
      case 'shortest': {
        const pa = a.pages != null ? Number(a.pages) : Infinity
        const pb = b.pages != null ? Number(b.pages) : Infinity
        return pa - pb
      }
      case 'longest': {
        const pa = a.pages != null ? Number(a.pages) : -Infinity
        const pb = b.pages != null ? Number(b.pages) : -Infinity
        return pb - pa
      }
      default:
        return 0
    }
  })
}

export function hasStrictStructuredFilters(filters: AssistantBookFilters): boolean {
  return Boolean(
    filters.available_only ||
      filters.language ||
      filters.category ||
      filters.collection ||
      filters.year_min != null ||
      filters.year_max != null ||
      filters.min_rating != null ||
      filters.min_pages != null ||
      filters.max_pages != null ||
      filters.author ||
      filters.publisher ||
      filters.exclude_borrowed,
  )
}

export function describeActiveAssistantFilters(
  filters: AssistantBookFilters,
  isVietnamese = false,
): string {
  const parts: string[] = []
  if (filters.collection) {
    parts.push(
      isVietnamese
        ? `bộ sưu tập ${filters.collection === 'standard' ? 'Standard (tiêu chuẩn)' : 'Premium'}`
        : `${filters.collection === 'standard' ? 'Standard' : 'Premium'} collection`,
    )
  }
  if (filters.available_only) {
    parts.push(isVietnamese ? 'đang có sẵn trên kệ' : 'currently available')
  }
  if (filters.language) {
    parts.push(
      isVietnamese
        ? `sách ${filters.language === 'Vietnamese' ? 'Tiếng Việt' : 'Tiếng Anh'}`
        : `${filters.language} books`,
    )
  }
  if (filters.category) {
    parts.push(isVietnamese ? `danh mục ${filters.category}` : `category "${filters.category}"`)
  }
  if (filters.year_min != null && filters.year_max != null) {
    parts.push(
      isVietnamese
        ? `năm xuất bản ${filters.year_min}–${filters.year_max}`
        : `published ${filters.year_min}–${filters.year_max}`,
    )
  } else if (filters.year_min != null) {
    parts.push(isVietnamese ? `xuất bản từ năm ${filters.year_min}` : `published from ${filters.year_min}`)
  } else if (filters.year_max != null) {
    parts.push(isVietnamese ? `xuất bản đến năm ${filters.year_max}` : `published up to ${filters.year_max}`)
  }
  if (filters.min_rating != null) {
    parts.push(isVietnamese ? `đánh giá từ ${filters.min_rating} sao` : `rated ${filters.min_rating}+ stars`)
  }
  if (filters.min_pages != null && filters.max_pages != null) {
    parts.push(
      isVietnamese ? `${filters.min_pages}–${filters.max_pages} trang` : `${filters.min_pages}–${filters.max_pages} pages`,
    )
  } else if (filters.max_pages != null) {
    parts.push(isVietnamese ? `tối đa ${filters.max_pages} trang` : `under ${filters.max_pages} pages`)
  } else if (filters.min_pages != null) {
    parts.push(isVietnamese ? `từ ${filters.min_pages} trang trở lên` : `${filters.min_pages}+ pages`)
  }
  if (filters.author) {
    parts.push(isVietnamese ? `tác giả "${filters.author}"` : `author "${filters.author}"`)
  }
  if (filters.publisher) {
    parts.push(isVietnamese ? `NXB "${filters.publisher}"` : `publisher "${filters.publisher}"`)
  }
  if (filters.exclude_borrowed) {
    parts.push(isVietnamese ? 'loại trừ sách bạn đang mượn' : 'excluding books already on loan')
  }
  if (filters.sort_by !== 'relevance') {
    parts.push(isVietnamese ? `sắp xếp theo ${filters.sort_by}` : `sorted by ${filters.sort_by}`)
  }
  if (filters.max_results != null) {
    parts.push(isVietnamese ? `tối đa ${filters.max_results} cuốn` : `up to ${filters.max_results} title(s)`)
  }
  return parts.join(', ')
}

/**
 * Detects whether the user explicitly asked for a reading order / progression in the current turn.
 */
export function userExplicitlyAskedForReadingOrder(message: string): boolean {
  const lower = (message ?? '').toLowerCase()
  return (
    /\b(reading\s+order|what\s+order|which\s+(?:one\s+)?(?:should\s+i\s+)?read\s+first|start\s+with\s+which|order\s+to\s+read|sequence\s+to\s+read|progression)\b/.test(
      lower,
    ) ||
    /(thứ tự đọc|thu tu doc|nên đọc.*trước|nen doc.*truoc|đọc cuốn nào trước|doc cuon nao truoc|lộ trình đọc|lo trinh doc)/.test(
      lower,
    )
  )
}

/**
 * Deterministic server guard against repeating a `reading_order` box when the current
 * recommendation set is identical to (or a subset of) a prior assistant turn that already
 * included a reading order — unless the student explicitly asked for a reading order.
 */
export function shouldSuppressRedundantReadingOrder(
  finalBookIds: readonly string[],
  priorReadingOrderSets: ReadonlyArray<ReadonlySet<string>>,
  userMessage: string,
): boolean {
  if (finalBookIds.length < 2) return true
  if (userExplicitlyAskedForReadingOrder(userMessage)) return false
  for (const priorSet of priorReadingOrderSets) {
    if (priorSet.size >= 2 && finalBookIds.every((id) => priorSet.has(id))) {
      return true
    }
  }
  return false
}

/**
 * Detects whether the student is refining the previously recommended roster:
 * - `'strict'`: explicitly narrowing ONLY the previous list ("from those", "out of these", "trong số đó")
 * - `'prefer'`: refining the recommendation roster ("limit the roster to...", "only standard ones", "lọc lại")
 * - `'none'`: new or general query
 */
export function detectRosterRefinementMode(message: string): 'strict' | 'prefer' | 'none' {
  const lower = (message ?? '').toLowerCase()
  const isStrict =
    /\b(from\s+(?:those|these)|out\s+of\s+(?:those|these)|of\s+(?:those|these)|among\s+(?:those|these)|between\s+(?:those|these)|narrow\s+(?:those|these)\s+down|filter\s+(?:those|these))\b/.test(
      lower,
    ) ||
    /(trong\s+số\s+(?:đó|do|này|nay|trên|tren)|từ\s+danh\s+sách\s+(?:trên|tren|đó|do)|giữa\s+(?:những|nhung|các|cac)\s+cuốn\s+(?:đó|do|trên|tren))/.test(
      lower,
    )
  if (isStrict) return 'strict'

  const isPrefer =
    /\b((?:limit|restrict|filter|narrow)\s+(?:the\s+)?(?:recommendation\s+)?(?:roster|list|results|recommendations?)|only\s+the\s+(?:standard|premium|available|english|vietnamese)\s+ones?|keep\s+only|just\s+the\s+(?:standard|premium|available)\s+ones?)\b/.test(
      lower,
    ) ||
    /(lọc\s+lại|loc\s+lai|chỉ\s+giữ\s+lại|chi\s+giu\s+lai|giới\s+hạn\s+danh\s+sách|gioi\s+han\s+danh\s+sach)/.test(
      lower,
    )
  return isPrefer ? 'prefer' : 'none'
}

/**
 * Normalizes an extracted category filter to one of the canonical top-level catalog
 * categories, or returns `null` so subtopics rely on semantic retrieval rather than
 * being wiped out by an exact-match SQL filter.
 */
export function normalizeAssistantCategoryFilter(raw: string | null | undefined): string | null {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/\s+/g, ' ') : ''
  if (!value) return null
  return CATEGORY_ALIASES[value] ?? null
}

const UUID_REGEX = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi

/**
 * Replaces any raw book UUIDs leaked into LLM prose with their quoted book title.
 */
export function replaceBookIdsWithTitles(
  text: string,
  titleById: ReadonlyMap<string, string>,
): string {
  const trimmed = (text ?? '').trim()
  if (!trimmed || titleById.size === 0) return trimmed

  const lowerMap = new Map<string, string>()
  for (const [id, title] of titleById) {
    if (title.trim()) lowerMap.set(id.toLowerCase(), title.trim())
  }

  return trimmed.replace(UUID_REGEX, (match) => {
    const title = lowerMap.get(match.toLowerCase())
    return title ? `"${title}"` : match
  })
}

/**
 * Ensures `reading_order` is always human-readable book titles, never raw UUIDs.
 * - If the model output a bare list of UUIDs (e.g. `id1, id2, id3`), converts it
 *   into a clean `"Title A" → "Title B"` progression note.
 * - If prose contains known UUIDs, replaces them with quoted titles.
 * - Drops the note if unresolved raw UUIDs would still be exposed to the reader.
 */
export function sanitizeReadingOrder(
  rawReadingOrder: string,
  titleById: ReadonlyMap<string, string>,
  isVietnamese = false,
): string {
  const trimmed = (rawReadingOrder ?? '').trim()
  if (!trimmed) return ''

  const lowerMap = new Map<string, string>()
  for (const [id, title] of titleById) {
    if (title.trim()) lowerMap.set(id.toLowerCase(), title.trim())
  }

  const uuidMatches = trimmed.match(UUID_REGEX) ?? []
  if (uuidMatches.length === 0) {
    return trimmed
  }

  // Check whether the string is essentially just a bare list of UUIDs + delimiters/numbering
  const remainder = trimmed
    .replace(UUID_REGEX, '')
    .replace(/[\s,.;:|/\\()[\]{}<>→\-–—>0-9]+/g, '')
    .trim()

  if (remainder.length === 0) {
    const titles: string[] = []
    const seen = new Set<string>()
    for (const id of uuidMatches) {
      const title = lowerMap.get(id.toLowerCase())
      if (title && !seen.has(title)) {
        seen.add(title)
        titles.push(title)
      }
    }
    if (titles.length < 2) return ''
    const chain = titles.map((t) => `"${t}"`).join(' → ')
    return isVietnamese ? `Nên đọc theo thứ tự: ${chain}.` : `Suggested order: ${chain}.`
  }

  const replaced = replaceBookIdsWithTitles(trimmed, titleById)
  // If any unknown/hallucinated UUID still remains, omit rather than exposing raw IDs
  if (UUID_REGEX.test(replaced)) {
    UUID_REGEX.lastIndex = 0
    return ''
  }
  return replaced
}

/**
 * Determines whether ShelfHelp AI should surface the soft "Suggest a new book"
 * prompt alongside closest catalog recommendations (when matches are weak or
 * the requested specific title/subtopic is only partially covered).
 */
export function shouldOfferBookSuggestion(input: {
  noMatch: boolean
  hasExplicitTopic: boolean
  partialMatch: boolean
  recommendations: ReadonlyArray<{ similarity: number | null }>
  softThreshold: number
}): boolean {
  if (input.noMatch || !input.hasExplicitTopic || input.recommendations.length === 0) {
    return false
  }
  if (input.partialMatch) return true

  const numericSims = input.recommendations
    .map((r) => r.similarity)
    .filter((s): s is number => typeof s === 'number' && Number.isFinite(s))

  if (numericSims.length === 0) return false
  const maxSim = Math.max(...numericSims)
  return maxSim < input.softThreshold
}

/**
 * Resolves the primary book card action in `/assistant` (Option A, mirroring BookDetailPage / R-09).
 */
export function resolveBookCardAction(input: BookCardActionInput): BookCardActionType {
  if (input.isRestricted) return 'blocked_restricted'
  if (input.hasDebtHold) return 'blocked_debt'
  if (input.hasActiveLoan) return 'already_borrowed'
  if (input.inCart) return 'in_cart'
  if (input.availableCopies > 0) return 'add_to_cart'
  return 'reserve'
}
