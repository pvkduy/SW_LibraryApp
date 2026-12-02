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
