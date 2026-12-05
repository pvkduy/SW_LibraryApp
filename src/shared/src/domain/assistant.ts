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
