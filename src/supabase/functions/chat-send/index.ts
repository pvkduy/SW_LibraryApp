/**
 * Edge Function: chat-send (UC-17, Spec 012-assistant, FR-AI-01..07, POL-15)
 *
 * Orchestrates the grounded RAG pipeline:
 *   1. Auth & status check (active or restricted student per POL-15)
 *   2. Input length validation (1..1,000 chars)
 *   3. Global per-student rate limit check (20/hour, 100/day via chat_usage_log)
 *   4. Intent classification + query rewrite + filter extraction (Gemini)
 *   5. Semantic retrieval via pgvector HNSW (`rpc_match_books`) with keyword fallback (`rpc_search_books`)
 *   6. Grounded JSON synthesis (Gemini) with server-side book_id validation & LLM-outage fallback
 *   7. Live DB hydration + persistence in `chats`, `chat_messages`, `chat_usage_log` (no message text in usage log)
 */
import { requireUser } from '../_shared/auth.ts'
import { fail, handleOptions, json } from '../_shared/http.ts'
import {
  embedText,
  extractHeuristicFilters,
  generateGroundedRecommendations,
  resolvePromptLanguage,
  rewriteQueryAndExtractFilters,
  toPgVectorLiteral,
  type CandidateBookForPrompt,
  type ChatTurn,
  type PreviousRosterItem,
  type QueryIntent,
} from '../_shared/ai.ts'
import { DEFAULT_SETTINGS } from '../../../shared/src/settings-defaults/index.ts'
import {
  describeActiveAssistantFilters,
  detectRosterRefinementMode,
  filterGroundedRecommendations,
  hasStrictStructuredFilters,
  matchesAssistantBookFilters,
  normalizeAssistantCategoryFilter,
  normalizeAssistantCollectionFilter,
  normalizeAssistantLanguageFilter,
  normalizeAssistantMaxResults,
  normalizeAssistantMinRating,
  normalizeAssistantPageBound,
  normalizeAssistantSortOption,
  normalizeAssistantTextFilter,
  normalizeAssistantYear,
  replaceBookIdsWithTitles,
  sanitizeReadingOrder,
  shouldOfferBookSuggestion,
  shouldSuppressRedundantReadingOrder,
  sortAssistantCandidates,
  validateChatMessage,
  type AssistantBookFilters,
} from '../../../shared/src/domain/assistant.ts'

interface MatchedBookRow {
  id: string
  title: string
  authors: string[]
  description: string | null
  toc: string | null
  category: string | null
  field: string | null
  language: string | null
  keywords: string[]
  collection: string
  year?: number | null
  pages?: number | null
  publisher?: string | null
  shelf_location: string | null
  cover_path: string | null
  total_copies: number
  available_copies: number
  rating_avg: number | null
  rating_count: number | null
  popularity_score?: number | null
  borrow_count?: number | null
  added_at?: string | null
  similarity?: number | null
}

const BOOK_ENRICH_COLUMNS = 'id, year, pages, publisher, popularity_score, borrow_count, added_at'
const STRUCTURED_BOOK_COLUMNS =
  'id, title, authors, description, toc, category, field, language, keywords, collection, year, pages, publisher, shelf_location, cover_path, total_copies, available_copies, rating_avg, rating_count, popularity_score, borrow_count, added_at'

function mapSortToSearchRpc(sortBy: AssistantBookFilters['sort_by']): string {
  if (sortBy === 'rating') return 'rating'
  if (sortBy === 'popularity') return 'popularity'
  if (sortBy === 'newest') return 'recency'
  return 'relevance'
}

async function enrichCandidatesMetadata(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  rows: MatchedBookRow[],
): Promise<MatchedBookRow[]> {
  if (rows.length === 0) return rows
  const missingMetaIds = rows
    .filter((r) => r.year === undefined || r.pages === undefined || r.publisher === undefined)
    .map((r) => r.id)
  if (missingMetaIds.length === 0) return rows

  const { data: metaRows } = await supabaseAdmin
    .from('books')
    .select(BOOK_ENRICH_COLUMNS)
    .in('id', missingMetaIds)

  if (!Array.isArray(metaRows) || metaRows.length === 0) return rows

  const metaById = new Map<string, Record<string, unknown>>(
    (metaRows as Array<Record<string, unknown>>).map((m) => [String(m.id), m]),
  )
  return rows.map((row) => {
    const meta = metaById.get(row.id)
    if (!meta) return row
    return {
      ...row,
      year: meta.year != null ? Number(meta.year) : null,
      pages: meta.pages != null ? Number(meta.pages) : null,
      publisher: typeof meta.publisher === 'string' ? meta.publisher : null,
      popularity_score: meta.popularity_score != null ? Number(meta.popularity_score) : null,
      borrow_count: meta.borrow_count != null ? Number(meta.borrow_count) : null,
      added_at: typeof meta.added_at === 'string' ? meta.added_at : null,
    }
  })
}

async function queryStructuredBooks(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  filters: AssistantBookFilters,
  borrowedBookIds: ReadonlySet<string>,
  limit = 25,
): Promise<MatchedBookRow[]> {
  let q = supabaseAdmin.from('books').select(STRUCTURED_BOOK_COLUMNS).eq('status', 'active')

  if (filters.available_only) q = q.gt('available_copies', 0)
  if (filters.collection) q = q.eq('collection', filters.collection)
  if (filters.language) q = q.ilike('language', filters.language)
  if (filters.category) {
    const safeCat = filters.category.replace(/[,()]/g, ' ').trim()
    if (safeCat) q = q.or(`category.ilike.${safeCat},field.ilike.${safeCat}`)
  }
  if (filters.year_min != null) q = q.gte('year', filters.year_min)
  if (filters.year_max != null) q = q.lte('year', filters.year_max)
  if (filters.min_rating != null) q = q.gte('rating_avg', filters.min_rating)
  if (filters.min_pages != null) q = q.gte('pages', filters.min_pages)
  if (filters.max_pages != null) q = q.lte('pages', filters.max_pages)
  if (filters.publisher) {
    const safePub = filters.publisher.replace(/[%_]/g, '')
    if (safePub) q = q.ilike('publisher', `%${safePub}%`)
  }

  switch (filters.sort_by) {
    case 'rating':
      q = q.order('rating_avg', { ascending: false, nullsFirst: false }).order('rating_count', { ascending: false })
      break
    case 'newest':
      q = q.order('year', { ascending: false, nullsFirst: false }).order('added_at', { ascending: false })
      break
    case 'oldest':
      q = q.order('year', { ascending: true, nullsFirst: false })
      break
    case 'shortest':
      q = q.order('pages', { ascending: true, nullsFirst: false })
      break
    case 'longest':
      q = q.order('pages', { ascending: false, nullsFirst: false })
      break
    case 'popularity':
    default:
      q = q.order('popularity_score', { ascending: false }).order('borrow_count', { ascending: false })
      break
  }

  // Fetch extra rows if client-side author or borrowed filtering will narrow the list
  const fetchLimit = filters.author || filters.exclude_borrowed ? Math.min(100, Math.max(limit * 3, 40)) : limit
  const { data, error } = await q.limit(fetchLimit)
  if (error || !Array.isArray(data)) return []

  return (data as MatchedBookRow[])
    .filter((row) => matchesAssistantBookFilters(row, filters, borrowedBookIds))
    .slice(0, limit)
    .map((row) => ({ ...row, similarity: null }))
}

function buildSuggestionPrefill(query: string) {
  const cleaned = query.trim().replace(/\s+/g, ' ')
  const shortTitle = cleaned.length > 80 ? `${cleaned.slice(0, 77).trimEnd()}...` : cleaned
  return {
    title: shortTitle,
    reason: `Requested via ShelfHelp AI research assistant: "${cleaned}"`,
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  // POL-15: active and restricted students may query the assistant (restricted = read-only mode)
  const auth = await requireUser(req, ['active', 'restricted'])
  if (auth.errorResponse) return auth.errorResponse

  const startedAt = Date.now()

  let body: { chat_id?: string | null; message?: string; check_only?: boolean }
  try {
    body = await req.json()
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }

  // Global per-student rate limit settings (20/hour, 100/day across all conversations — POL-15)
  const {
    rate_per_hour,
    rate_per_day,
    top_k,
    max_recommendations,
    min_similarity,
    soft_suggest_threshold,
  } = DEFAULT_SETTINGS.chat

  if (body.check_only === true) {
    const { data: rateCheck, error: rateErr } = await auth.supabaseAdmin.rpc('rpc_check_chat_rate_limit', {
      p_uid: auth.user.id,
      p_hour_limit: rate_per_hour,
      p_day_limit: rate_per_day,
    })

    if (rateErr) {
      return fail('INTERNAL', 'Failed to verify message rate limit')
    }

    return json({
      success: true,
      rate_limit: {
        hour_used: Number(rateCheck?.hour_used ?? 0),
        hour_limit: rate_per_hour,
        day_used: Number(rateCheck?.day_used ?? 0),
        day_limit: rate_per_day,
        reset_at: rateCheck?.reset_at ?? null,
        server_now: new Date().toISOString(),
      },
    })
  }

  const msgValidation = validateChatMessage(body.message ?? '')
  if (!msgValidation.ok) {
    return fail('VALIDATION_FAILED', msgValidation.error ?? 'Invalid message')
  }
  const userMessageText = msgValidation.value

  // Verify existing chat ownership if chat_id is supplied
  let chatId: string | null = typeof body.chat_id === 'string' && body.chat_id.trim() ? body.chat_id.trim() : null
  let existingChat: { id: string; title: string; created_at: string; updated_at: string; expires_at: string } | null =
    null

  if (chatId) {
    const { data: chatRow, error: chatErr } = await auth.supabaseAdmin
      .from('chats')
      .select('id, title, created_at, updated_at, expires_at')
      .eq('id', chatId)
      .eq('uid', auth.user.id)
      .maybeSingle()

    if (chatErr) return fail('INTERNAL', 'Failed to load conversation')
    if (!chatRow) return fail('NOT_FOUND', 'Conversation not found')
    existingChat = chatRow
  }

  const { data: rateCheck, error: rateErr } = await auth.supabaseAdmin.rpc('rpc_check_chat_rate_limit', {
    p_uid: auth.user.id,
    p_hour_limit: rate_per_hour,
    p_day_limit: rate_per_day,
  })

  if (rateErr) {
    return fail('INTERNAL', 'Failed to verify message rate limit')
  }

  if (rateCheck && rateCheck.allowed === false) {
    const isHour = Number(rateCheck.hour_used ?? 0) >= rate_per_hour
    const limitLabel = isHour
      ? `Hourly message limit reached (${rateCheck.hour_used}/${rate_per_hour}).`
      : `Daily message limit reached (${rateCheck.day_used}/${rate_per_day}).`
    return fail(
      'RATE_LIMITED',
      `${limitLabel} To ensure fair access for all students, please wait until the reset time before sending your next inquiry.`,
      {
        ...rateCheck,
        server_now: new Date().toISOString(),
      },
    )
  }

  // Load recent conversation history + prior recommended book IDs & reading-order state (zero PII)
  let history: ChatTurn[] = []
  let lastAssistantBookIds: string[] = []
  let lastAssistantRoster: PreviousRosterItem[] = []
  const priorReadingOrderSets: Array<Set<string>> = []
  let priorReadingOrderGiven = false

  if (chatId) {
    const { data: prevRows } = await auth.supabaseAdmin
      .from('chat_messages')
      .select('role, text, book_ids, metadata')
      .eq('chat_id', chatId)
      .eq('uid', auth.user.id)
      .order('created_at', { ascending: false })
      .limit(6)

    if (Array.isArray(prevRows)) {
      const chronological = prevRows.reverse() as Array<{
        role: string
        text: string
        book_ids?: string[] | null
        metadata?: { reading_order?: string | null } | null
      }>

      const allHistoryBookIds = Array.from(
        new Set(
          chronological.flatMap((r) => (Array.isArray(r.book_ids) ? r.book_ids.filter(Boolean) : [])),
        ),
      )

      const historyBookMetaById = new Map<string, { title: string; collection: string }>()
      if (allHistoryBookIds.length > 0) {
        const { data: hBooks } = await auth.supabaseAdmin
          .from('books')
          .select('id, title, collection')
          .in('id', allHistoryBookIds)
        for (const b of (hBooks ?? []) as Array<{ id: string; title: string; collection: string }>) {
          historyBookMetaById.set(String(b.id), {
            title: String(b.title ?? ''),
            collection: String(b.collection ?? 'standard').toLowerCase(),
          })
        }
      }

      history = chronological.map((r) => {
        const role = r.role === 'assistant' ? 'assistant' : 'user'
        const ids = Array.isArray(r.book_ids) ? r.book_ids.filter(Boolean) : []
        const hadOrder = Boolean(
          role === 'assistant' &&
            typeof r.metadata?.reading_order === 'string' &&
            r.metadata.reading_order.trim().length > 0,
        )
        if (role === 'assistant' && ids.length > 0) {
          lastAssistantBookIds = ids
          lastAssistantRoster = ids
            .map((id) => {
              const info = historyBookMetaById.get(id)
              return info ? { id, title: info.title, collection: info.collection } : null
            })
            .filter((item): item is PreviousRosterItem => item !== null)
          if (hadOrder) {
            priorReadingOrderSets.push(new Set(ids))
          }
        }
        const recommendedTitles =
          role === 'assistant' && ids.length > 0
            ? ids.map((id) => historyBookMetaById.get(id)?.title).filter((t): t is string => Boolean(t))
            : null
        return {
          role,
          text: String(r.text ?? ''),
          ...(recommendedTitles && recommendedTitles.length > 0 ? { recommendedTitles } : {}),
          hadReadingOrder: hadOrder,
        }
      })

      priorReadingOrderGiven =
        lastAssistantBookIds.length >= 2 &&
        priorReadingOrderSets.some((s) => lastAssistantBookIds.every((id) => s.has(id)))
    }
  }

  // Derive reply language strictly from the student's prompt (never from book metadata or book-language filters)
  const replyLanguage = resolvePromptLanguage(userMessageText, history)
  const vi = replyLanguage === 'Vietnamese'

  let totalPromptTokens = 0
  let totalCompletionTokens = 0
  let intent: QueryIntent = 'catalog_recommendation'
  let standaloneQuery = userMessageText
  let hasExplicitTopic = true
  let shortCircuitReply: string | null = null
  const heuristicFilters = extractHeuristicFilters(userMessageText)

  const filters: AssistantBookFilters = {
    available_only: heuristicFilters.available_only,
    language: normalizeAssistantLanguageFilter(heuristicFilters.language),
    category: null,
    collection: heuristicFilters.collection,
    year_min: normalizeAssistantYear(heuristicFilters.year_min),
    year_max: normalizeAssistantYear(heuristicFilters.year_max),
    min_rating: normalizeAssistantMinRating(heuristicFilters.min_rating),
    min_pages: normalizeAssistantPageBound(heuristicFilters.min_pages),
    max_pages: normalizeAssistantPageBound(heuristicFilters.max_pages),
    author: null,
    publisher: null,
    sort_by: heuristicFilters.sort_by ?? 'relevance',
    max_results: normalizeAssistantMaxResults(heuristicFilters.max_results, max_recommendations),
    exclude_borrowed: heuristicFilters.exclude_borrowed,
  }

  // Step 4: Layer 1 — Intent classification + query rewrite + filter extraction
  try {
    const rewritten = await rewriteQueryAndExtractFilters(history, userMessageText, replyLanguage)
    totalPromptTokens += rewritten.promptTokens
    totalCompletionTokens += rewritten.completionTokens
    intent = rewritten.intent
    filters.available_only = rewritten.available_only || heuristicFilters.available_only
    filters.language = heuristicFilters.language ?? normalizeAssistantLanguageFilter(rewritten.language)
    filters.category = normalizeAssistantCategoryFilter(rewritten.category)
    filters.collection = heuristicFilters.collection ?? normalizeAssistantCollectionFilter(rewritten.collection)
    filters.year_min = heuristicFilters.year_min ?? normalizeAssistantYear(rewritten.year_min)
    filters.year_max = heuristicFilters.year_max ?? normalizeAssistantYear(rewritten.year_max)
    filters.min_rating = heuristicFilters.min_rating ?? normalizeAssistantMinRating(rewritten.min_rating)
    filters.min_pages = heuristicFilters.min_pages ?? normalizeAssistantPageBound(rewritten.min_pages)
    filters.max_pages = heuristicFilters.max_pages ?? normalizeAssistantPageBound(rewritten.max_pages)
    filters.author = normalizeAssistantTextFilter(rewritten.author)
    filters.publisher = normalizeAssistantTextFilter(rewritten.publisher)
    filters.sort_by = heuristicFilters.sort_by ?? normalizeAssistantSortOption(rewritten.sort_by)
    filters.max_results =
      normalizeAssistantMaxResults(heuristicFilters.max_results, max_recommendations) ??
      normalizeAssistantMaxResults(rewritten.max_results, max_recommendations)
    filters.exclude_borrowed = rewritten.exclude_borrowed || heuristicFilters.exclude_borrowed

    if (rewritten.standalone_query) {
      standaloneQuery = rewritten.standalone_query
      hasExplicitTopic = true
    } else if (hasStrictStructuredFilters(filters) || filters.sort_by !== 'relevance') {
      standaloneQuery = ''
      hasExplicitTopic = false
    }

    if (intent === 'off_topic') {
      shortCircuitReply =
        rewritten.refusal_reply ||
        (vi
          ? 'Mình là ShelfHelp AI — trợ lý tìm sách nghiên cứu của thư viện. Bạn hãy chia sẻ môn học, đề tài hoặc từ khóa nghiên cứu để mình gợi ý những đầu sách phù hợp trong thư viện nhé!'
          : "I'm ShelfHelp AI, your library research assistant! Feel free to share a course, topic, or research question and I'll help you find relevant books in our catalog.")
    } else if (intent === 'prompt_injection') {
      shortCircuitReply =
        rewritten.refusal_reply ||
        (vi
          ? 'Mình chỉ có thể hỗ trợ gợi ý sách từ danh mục thư viện ShelfHelp và không thể thực hiện yêu cầu này. Bạn cần tìm tài liệu về chủ đề học tập nào?'
          : "I can only recommend books from the ShelfHelp library catalog and can't fulfill that request. What academic or research topic can I help you find books for?")
    } else if (intent === 'study_nudge' && !rewritten.standalone_query) {
      shortCircuitReply =
        rewritten.refusal_reply ||
        (vi
          ? 'Mình không thể làm bài tập trực tiếp thay bạn, nhưng mình rất sẵn lòng tìm sách và giáo trình trong thư viện để giúp bạn nắm vững kiến thức! Bài tập của bạn thuộc môn học hoặc chủ đề nào?'
          : "I can't solve assignments directly, but I'd love to recommend library books and textbooks that explain the concepts! What subject or topic is your assignment about?")
    }
  } catch (err) {
    console.warn('[chat-send] rewrite step failed, falling back to raw query + heuristic filters:', err)
  }

  // Normalize inverted numeric bounds defensively
  if (filters.year_min != null && filters.year_max != null && filters.year_min > filters.year_max) {
    ;[filters.year_min, filters.year_max] = [filters.year_max, filters.year_min]
  }
  if (filters.min_pages != null && filters.max_pages != null && filters.min_pages > filters.max_pages) {
    ;[filters.min_pages, filters.max_pages] = [filters.max_pages, filters.min_pages]
  }

  const effectiveMaxRecs = filters.max_results ?? max_recommendations
  const activeFilterSummaryEn = describeActiveAssistantFilters(filters, false)
  const activeFilterSummaryLocalized = describeActiveAssistantFilters(filters, vi)

  // Server-only lookup when student asks to exclude books already on loan (POL-15: never sent to Gemini)
  const borrowedBookIds = new Set<string>()
  if (!shortCircuitReply && filters.exclude_borrowed) {
    const { data: currentLoans } = await auth.supabaseAdmin
      .from('loan_items')
      .select('book_id')
      .eq('uid', auth.user.id)
      .in('status', ['awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue'])

    for (const row of (currentLoans ?? []) as Array<{ book_id?: string | null }>) {
      if (row.book_id) borrowedBookIds.add(String(row.book_id))
    }
  }

  let assistantText = ''
  let readingOrder = ''
  let degradedMode: 'llm_unavailable' | 'keyword_fallback' | null = null
  let noMatch = false
  let partialMatch = false
  let suggestAcquisition = false
  let suggestionPrefill: { title: string; reason: string } | null = null
  let finalBookIds: string[] = []
  let finalRecommendations: Array<{ book_id: string; reason: string; similarity: number | null }> = []
  let usageStatus:
    | 'ok'
    | 'study_nudge'
    | 'off_topic'
    | 'prompt_injection'
    | 'llm_fallback'
    | 'keyword_fallback'
    | 'no_match' = 'ok'

  if (shortCircuitReply) {
    assistantText = shortCircuitReply
    usageStatus = intent === 'prompt_injection' ? 'prompt_injection' : intent === 'off_topic' ? 'off_topic' : 'study_nudge'
  } else {
    // Step 5: Retrieval via pgvector HNSW (`rpc_match_books`) + structured SQL filtering & prior-roster anchoring (FR-AI-03, FR-AI-07)
    let candidates: MatchedBookRow[] = []
    const hasExtraFilters = hasStrictStructuredFilters(filters) || filters.sort_by !== 'relevance'
    const searchSort = mapSortToSearchRpc(filters.sort_by)
    const refinementMode = lastAssistantBookIds.length > 0 ? detectRosterRefinementMode(userMessageText) : 'none'

    // Load surviving books from the previous assistant turn when refining an active roster
    let priorSurvivingCandidates: MatchedBookRow[] = []
    if (refinementMode !== 'none' && lastAssistantBookIds.length > 0) {
      const { data: prevBookRows } = await auth.supabaseAdmin
        .from('books')
        .select(STRUCTURED_BOOK_COLUMNS)
        .in('id', lastAssistantBookIds)
        .eq('status', 'active')

      if (Array.isArray(prevBookRows)) {
        const prevById = new Map<string, MatchedBookRow>(
          (prevBookRows as MatchedBookRow[]).map((b) => [String(b.id), { ...b, similarity: null }]),
        )
        priorSurvivingCandidates = lastAssistantBookIds
          .map((id) => prevById.get(id))
          .filter((b): b is MatchedBookRow => Boolean(b))
          .filter((b) => matchesAssistantBookFilters(b, filters, borrowedBookIds))
      }
    }

    if (refinementMode === 'strict') {
      // Student explicitly asked to narrow ONLY the previous list ("from those", "trong số đó")
      candidates = priorSurvivingCandidates
    } else if (!hasExplicitTopic && hasExtraFilters) {
      // Pure catalog browse/filter query (e.g. "top 3 highest rated standard books available now")
      candidates = await queryStructuredBooks(auth.supabaseAdmin, filters, borrowedBookIds, Math.max(top_k, 15))
    } else {
      try {
        const { vector } = await embedText(standaloneQuery, 'RETRIEVAL_QUERY')
        const queryEmbedding = toPgVectorLiteral(vector)
        const matchLimit = hasExtraFilters ? 25 : top_k
        const { data: matched, error: matchErr } = await auth.supabaseAdmin.rpc('rpc_match_books', {
          p_query_embedding: queryEmbedding,
          p_limit: matchLimit,
          p_min_similarity: min_similarity,
          p_available_only: filters.available_only,
          p_category: filters.category,
          p_language: filters.language,
        })

        if (matchErr) throw matchErr
        const enriched = await enrichCandidatesMetadata(
          auth.supabaseAdmin,
          Array.isArray(matched) ? (matched as MatchedBookRow[]) : [],
        )
        candidates = enriched.filter((c) => matchesAssistantBookFilters(c, filters, borrowedBookIds))

        // If a strict category filter yielded zero hits, broaden to full semantic search
        if (candidates.length === 0 && filters.category) {
          const { data: broadened, error: broadenErr } = await auth.supabaseAdmin.rpc('rpc_match_books', {
            p_query_embedding: queryEmbedding,
            p_limit: matchLimit,
            p_min_similarity: min_similarity,
            p_available_only: filters.available_only,
            p_category: null,
            p_language: filters.language,
          })
          if (!broadenErr && Array.isArray(broadened)) {
            const enrichedBroad = await enrichCandidatesMetadata(auth.supabaseAdmin, broadened as MatchedBookRow[])
            candidates = enrichedBroad.filter((c) => matchesAssistantBookFilters(c, filters, borrowedBookIds))
          }
        }

        // If strict filters narrowed semantic hits below effectiveMaxRecs, supplement via SQL keyword search
        if (hasExtraFilters && candidates.length < effectiveMaxRecs) {
          const { data: kwSupp, error: kwSuppErr } = await auth.supabaseAdmin.rpc('rpc_search_books', {
            p_query: standaloneQuery,
            p_category: filters.category,
            p_collection: filters.collection,
            p_language: filters.language,
            p_year_min: filters.year_min,
            p_year_max: filters.year_max,
            p_available_only: filters.available_only,
            p_sort: searchSort,
            p_limit: 25,
            p_offset: 0,
          })
          if (!kwSuppErr && Array.isArray(kwSupp)) {
            const seenIds = new Set(candidates.map((c) => c.id))
            for (const row of kwSupp as MatchedBookRow[]) {
              if (!seenIds.has(row.id) && matchesAssistantBookFilters(row, filters, borrowedBookIds)) {
                seenIds.add(row.id)
                candidates.push({ ...row, similarity: null })
              }
            }
          }
        }

        if (hasExtraFilters && candidates.length === 0 && filters.category) {
          const { data: kwSuppBroad, error: kwSuppBroadErr } = await auth.supabaseAdmin.rpc('rpc_search_books', {
            p_query: standaloneQuery,
            p_category: null,
            p_collection: filters.collection,
            p_language: filters.language,
            p_year_min: filters.year_min,
            p_year_max: filters.year_max,
            p_available_only: filters.available_only,
            p_sort: searchSort,
            p_limit: 25,
            p_offset: 0,
          })
          if (!kwSuppBroadErr && Array.isArray(kwSuppBroad)) {
            candidates = (kwSuppBroad as MatchedBookRow[])
              .filter((c) => matchesAssistantBookFilters(c, filters, borrowedBookIds))
              .map((row) => ({ ...row, similarity: null }))
          }
        }

        // If explicit author or publisher filter is active and still short, supplement via direct structured query
        if ((filters.author || filters.publisher) && candidates.length < effectiveMaxRecs) {
          const structured = await queryStructuredBooks(auth.supabaseAdmin, filters, borrowedBookIds, top_k)
          const seenIds = new Set(candidates.map((c) => c.id))
          for (const row of structured) {
            if (!seenIds.has(row.id)) {
              seenIds.add(row.id)
              candidates.push(row)
            }
          }
        }
      } catch (embedErr) {
        console.warn('[chat-send] embedding/vector search failed, falling back to rpc_search_books:', embedErr)
        degradedMode = 'keyword_fallback'
        usageStatus = 'keyword_fallback'

        const { data: kwRows, error: kwErr } = await auth.supabaseAdmin.rpc('rpc_search_books', {
          p_query: standaloneQuery,
          p_category: filters.category,
          p_collection: filters.collection,
          p_language: filters.language,
          p_year_min: filters.year_min,
          p_year_max: filters.year_max,
          p_available_only: filters.available_only,
          p_sort: searchSort,
          p_limit: 25,
          p_offset: 0,
        })

        if (!kwErr && Array.isArray(kwRows)) {
          candidates = (kwRows as MatchedBookRow[])
            .filter((c) => matchesAssistantBookFilters(c, filters, borrowedBookIds))
            .map((row) => ({ ...row, similarity: null }))
        }

        if (candidates.length === 0 && filters.category) {
          const { data: kwBroad, error: kwBroadErr } = await auth.supabaseAdmin.rpc('rpc_search_books', {
            p_query: standaloneQuery,
            p_category: null,
            p_collection: filters.collection,
            p_language: filters.language,
            p_year_min: filters.year_min,
            p_year_max: filters.year_max,
            p_available_only: filters.available_only,
            p_sort: searchSort,
            p_limit: 25,
            p_offset: 0,
          })
          if (!kwBroadErr && Array.isArray(kwBroad)) {
            candidates = (kwBroad as MatchedBookRow[])
              .filter((c) => matchesAssistantBookFilters(c, filters, borrowedBookIds))
              .map((row) => ({ ...row, similarity: null }))
          }
        }

        if (candidates.length === 0 && (filters.author || filters.publisher)) {
          candidates = await queryStructuredBooks(auth.supabaseAdmin, filters, borrowedBookIds, top_k)
        }
      }
    }

    // Anchor surviving prior-roster books at the top when refining an active recommendation list
    if (refinementMode === 'prefer' && priorSurvivingCandidates.length > 0) {
      const candidateById = new Map(candidates.map((c) => [c.id, c]))
      const anchored: MatchedBookRow[] = []
      const seenAnchored = new Set<string>()
      for (const priorBook of priorSurvivingCandidates) {
        const matchWithSim = candidateById.get(priorBook.id) ?? priorBook
        anchored.push(matchWithSim)
        seenAnchored.add(priorBook.id)
      }
      for (const c of candidates) {
        if (!seenAnchored.has(c.id)) {
          seenAnchored.add(c.id)
          anchored.push(c)
        }
      }
      candidates = anchored
    }

    // Apply requested sort order deterministically across surviving candidates
    candidates = sortAssistantCandidates(candidates, filters.sort_by).slice(0, top_k)

    // Step 6: No-match branch (UC-17 §2.2.1, FR-AI-05)
    if (candidates.length === 0) {
      noMatch = true
      if (usageStatus === 'ok') usageStatus = 'no_match'
      suggestionPrefill = buildSuggestionPrefill(standaloneQuery || userMessageText)
      if (activeFilterSummaryLocalized) {
        assistantText = vi
          ? `Thư viện hiện chưa có đầu sách nào khớp đồng thời với bộ lọc bạn yêu cầu (${activeFilterSummaryLocalized}). Bạn có thể nới lỏng một điều kiện lọc hoặc gửi đề xuất bổ sung sách cho thư viện nhé.`
          : `The library currently does not have titles matching all of your requested filters (${activeFilterSummaryLocalized}). You can try relaxing one of the filters or submit a book suggestion for our librarians.`
      } else {
        assistantText = vi
          ? 'Thư viện hiện chưa có đầu sách chuyên sâu phù hợp với chủ đề này trong danh mục. Bạn có thể gửi đề xuất bổ sung sách cho thư viện để thủ thư xem xét nhập về nhé.'
          : 'The library currently does not have specialized holdings covering this specific subtopic. You can submit a book suggestion so our librarians can consider acquiring it.'
      }
    } else if (degradedMode === 'keyword_fallback') {
      // Embedding failed -> return keyword search results directly with clear notice (FR-AI-07)
      const top = candidates.slice(0, effectiveMaxRecs)
      finalBookIds = top.map((b) => b.id)
      finalRecommendations = top.map((b) => ({ book_id: b.id, reason: '', similarity: null }))
      assistantText = vi
        ? 'Dịch vụ AI tạm thời gián đoạn — dưới đây là các đầu sách khớp từ khóa trong danh mục thư viện.'
        : 'AI semantic search is temporarily unavailable — here are matching titles from our catalog keyword search.'
    } else {
      // Step 7: Grounded synthesis (FR-AI-04) with server-side validation & LLM outage fallback (FR-AI-07)
      const candidateIdSet = new Set(candidates.map((c) => c.id))
      const similarityById = new Map(candidates.map((c) => [c.id, c.similarity ?? null]))

      try {
        const promptCandidates: CandidateBookForPrompt[] = candidates.map((c) => ({
          id: c.id,
          title: c.title,
          authors: c.authors ?? [],
          description: c.description ?? null,
          toc: c.toc ?? null,
          category: c.category ?? null,
          field: c.field ?? null,
          language: c.language ?? null,
          collection: (c.collection ?? 'standard').toLowerCase(),
          year: c.year ?? null,
          pages: c.pages ?? null,
          publisher: c.publisher ?? null,
          keywords: c.keywords ?? [],
          available_copies: Number(c.available_copies ?? 0),
          rating_avg: c.rating_avg != null ? Number(c.rating_avg) : null,
          rating_count: c.rating_count != null ? Number(c.rating_count) : null,
        }))

        const generated = await generateGroundedRecommendations({
          history,
          latestMessage: userMessageText,
          intent: intent === 'study_nudge' ? 'study_nudge' : 'catalog_recommendation',
          candidates: promptCandidates,
          maxRecommendations: effectiveMaxRecs,
          replyLanguage,
          activeFilterSummary: activeFilterSummaryEn,
          previousRoster: lastAssistantRoster,
          priorReadingOrderGiven,
        })

        totalPromptTokens += generated.promptTokens
        totalCompletionTokens += generated.completionTokens

        const validated = filterGroundedRecommendations(
          generated.recommendations,
          candidateIdSet,
          effectiveMaxRecs,
        )

        if (generated.not_in_catalog || validated.length === 0) {
          noMatch = true
          usageStatus = 'no_match'
          suggestionPrefill = buildSuggestionPrefill(standaloneQuery || userMessageText)
          assistantText =
            generated.reply ||
            (vi
              ? 'Thư viện hiện chưa có đầu sách chuyên sâu phù hợp với chủ đề này. Bạn có thể đề xuất thư viện bổ sung sách.'
              : 'The library currently does not have specialized holdings covering this specific subtopic.')
        } else {
          usageStatus = intent === 'study_nudge' ? 'study_nudge' : 'ok'
          assistantText = generated.reply
          readingOrder = generated.reading_order
          partialMatch = generated.partial_match
          finalBookIds = validated.map((v) => v.book_id)
          finalRecommendations = validated.map((v) => ({
            book_id: v.book_id,
            reason: v.reason,
            similarity: similarityById.get(v.book_id) ?? null,
          }))
        }
      } catch (llmErr) {
        console.warn('[chat-send] LLM synthesis failed, degrading to plain ranked list:', llmErr)
        degradedMode = 'llm_unavailable'
        usageStatus = 'llm_fallback'
        const top = candidates.slice(0, effectiveMaxRecs)
        finalBookIds = top.map((b) => b.id)
        finalRecommendations = top.map((b) => ({
          book_id: b.id,
          reason: '',
          similarity: b.similarity ?? null,
        }))
        assistantText = vi
          ? 'Giải thích từ AI hiện không khả dụng — dưới đây là danh sách các đầu sách phù hợp nhất trong danh mục.'
          : 'AI explanations are unavailable — here are the top matching books from our library catalog.'
      }
    }
  }

  // Step 8: Hydrate live book fields from PostgreSQL (never trust LLM for availability/shelf)
  let hydratedBooks: Array<Record<string, unknown>> = []
  let loanAwarenessNote: string | null = null

  if (finalBookIds.length > 0) {
    let liveBooksQuery = auth.supabaseAdmin
      .from('books')
      .select(
        'id, title, authors, category, field, language, collection, year, pages, publisher, shelf_location, cover_path, total_copies, available_copies, rating_avg, rating_count, status',
      )
      .in('id', finalBookIds)
      .eq('status', 'active')
    if (filters.collection) {
      liveBooksQuery = liveBooksQuery.eq('collection', filters.collection)
    }

    const [{ data: liveBooks }, { data: activeLoans }] = await Promise.all([
      liveBooksQuery,
      // Local server-only check (POL-15 / SC-002: borrowing data never leaves Supabase to Gemini)
      auth.supabaseAdmin
        .from('loan_items')
        .select('book_id')
        .eq('uid', auth.user.id)
        .in('status', ['awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue'])
        .in('book_id', finalBookIds),
    ])

    const onLoanIdSet = new Set(
      ((activeLoans ?? []) as Array<{ book_id: string }>).map((row) => String(row.book_id)),
    )
    const combinedBorrowed = new Set([...borrowedBookIds, ...onLoanIdSet])

    const byId = new Map<string, Record<string, unknown>>(
      ((liveBooks ?? []) as Array<Record<string, unknown>>)
        .filter((b) => matchesAssistantBookFilters(b as unknown as MatchedBookRow, filters, combinedBorrowed))
        .map((b) => [String(b.id), b]),
    )
    // Preserve ranked recommendation order and drop any book violating live DB filters or inactive status
    const orderedLive: Array<Record<string, unknown>> = []
    for (const rec of finalRecommendations) {
      const book = byId.get(rec.book_id)
      if (book) orderedLive.push(book)
    }
    hydratedBooks = orderedLive
    finalBookIds = orderedLive.map((b) => String(b.id))
    finalRecommendations = finalRecommendations.filter((r) => byId.has(r.book_id))

    // Defense-in-depth: ensure no raw book UUIDs leak into reader-facing text
    const titleById = new Map<string, string>(
      orderedLive.map((b) => [String(b.id), String(b.title ?? '').trim()]),
    )
    assistantText = replaceBookIdsWithTitles(assistantText, titleById)
    readingOrder = shouldSuppressRedundantReadingOrder(finalBookIds, priorReadingOrderSets, userMessageText)
      ? ''
      : sanitizeReadingOrder(readingOrder, titleById, vi)
    finalRecommendations = finalRecommendations.map((r) => ({
      ...r,
      reason: replaceBookIdsWithTitles(r.reason, titleById),
    }))

    suggestAcquisition = shouldOfferBookSuggestion({
      noMatch,
      hasExplicitTopic,
      partialMatch,
      recommendations: finalRecommendations,
      softThreshold: soft_suggest_threshold,
    })
    if (suggestAcquisition && !suggestionPrefill) {
      suggestionPrefill = buildSuggestionPrefill(standaloneQuery || userMessageText)
    }

    const onLoanTitles = orderedLive
      .filter((b) => onLoanIdSet.has(String(b.id)))
      .map((b) => String(b.title ?? '').trim())
      .filter(Boolean)

    if (onLoanTitles.length > 0) {
      const titleList = onLoanTitles.map((t) => `"${t}"`).join(', ')
      const hasSupplements = orderedLive.length > onLoanTitles.length
      if (vi) {
        loanAwarenessNote = hasSupplements
          ? `Mình thấy bạn đang mượn ${titleList} — đây là lựa chọn rất phù hợp cho mục tiêu của bạn! Các đầu sách còn lại bên dưới sẽ giúp bổ sung thêm góc nhìn và kiến thức.`
          : `Mình thấy bạn đang mượn ${titleList} — đây là lựa chọn rất phù hợp cho mục tiêu của bạn! Hãy cho mình biết nếu bạn muốn tìm thêm tài liệu bổ trợ theo hướng liên quan nhé.`
      } else {
        loanAwarenessNote = hasSupplements
          ? `I see you already have ${titleList} on loan — a solid choice for your goal! The other titles below are great supplements to build on it.`
          : `I see you already have ${titleList} on loan — a solid choice for your goal! Feel free to ask if you'd like supplementary titles from a related angle.`
      }
    }
  }

  // Step 9: Persist chat, messages, and usage log (without logging message text in chat_usage_log)
  if (!existingChat) {
    const { data: userChats } = await auth.supabaseAdmin
      .from('chats')
      .select('title')
      .eq('uid', auth.user.id)

    let maxNum = 0
    for (const row of (userChats ?? []) as Array<{ title: string }>) {
      const m = /^New Chat (\d+)$/i.exec((row.title ?? '').trim())
      if (m && m[1]) {
        const n = Number.parseInt(m[1], 10)
        if (Number.isFinite(n) && n > maxNum) maxNum = n
      }
    }
    const title = `New Chat ${maxNum + 1}`

    const { data: createdChat, error: createChatErr } = await auth.supabaseAdmin
      .from('chats')
      .insert({ uid: auth.user.id, title })
      .select('id, title, created_at, updated_at, expires_at')
      .single()

    if (createChatErr || !createdChat) {
      return fail('INTERNAL', 'Failed to create conversation')
    }
    existingChat = createdChat
    chatId = createdChat.id
  } else {
    // Touch updated_at so the active thread floats to the top of history
    await auth.supabaseAdmin
      .from('chats')
      .update({ title: existingChat.title })
      .eq('id', existingChat.id)
      .eq('uid', auth.user.id)
  }

  const assistantMetadata = {
    reading_order: finalBookIds.length >= 2 && readingOrder ? readingOrder : null,
    loan_awareness_note: loanAwarenessNote,
    recommendations: finalRecommendations,
    degraded_mode: degradedMode,
    no_match: noMatch,
    suggest_acquisition: suggestAcquisition,
    suggestion_prefill: suggestionPrefill,
  }

  const { data: insertedMessages, error: msgInsertErr } = await auth.supabaseAdmin
    .from('chat_messages')
    .insert([
      {
        chat_id: chatId,
        uid: auth.user.id,
        role: 'user',
        text: userMessageText,
        book_ids: [],
        metadata: {},
      },
      {
        chat_id: chatId,
        uid: auth.user.id,
        role: 'assistant',
        text: assistantText,
        book_ids: finalBookIds,
        metadata: assistantMetadata,
      },
    ])
    .select('id, chat_id, role, text, book_ids, metadata, created_at')

  if (msgInsertErr || !insertedMessages || insertedMessages.length < 2) {
    return fail('INTERNAL', 'Failed to persist conversation messages')
  }

  const latencyMs = Date.now() - startedAt
  await auth.supabaseAdmin.from('chat_usage_log').insert({
    uid: auth.user.id,
    status: usageStatus,
    prompt_tokens: totalPromptTokens || null,
    completion_tokens: totalCompletionTokens || null,
    latency_ms: latencyMs,
  })

  const [userMsgRow, assistantMsgRow] = insertedMessages
  const countedTowardQuota = !['llm_fallback', 'keyword_fallback', 'error'].includes(usageStatus)
  const delta = countedTowardQuota ? 1 : 0
  const nextHourUsed = Number(rateCheck?.hour_used ?? 0) + delta
  const nextDayUsed = Number(rateCheck?.day_used ?? 0) + delta
  let resetAt: string | null = rateCheck?.reset_at ?? null

  if (delta > 0 && (nextHourUsed >= rate_per_hour || nextDayUsed >= rate_per_day)) {
    const { data: postCheck } = await auth.supabaseAdmin.rpc('rpc_check_chat_rate_limit', {
      p_uid: auth.user.id,
      p_hour_limit: rate_per_hour,
      p_day_limit: rate_per_day,
    })
    if (postCheck?.reset_at) {
      resetAt = String(postCheck.reset_at)
    }
  }

  const nextRateLimit = {
    hour_used: nextHourUsed,
    hour_limit: rate_per_hour,
    day_used: nextDayUsed,
    day_limit: rate_per_day,
    reset_at: resetAt,
    server_now: new Date().toISOString(),
  }

  return json({
    success: true,
    chat: existingChat,
    user_message: userMsgRow,
    assistant_message: assistantMsgRow,
    books: hydratedBooks,
    rate_limit: nextRateLimit,
  })
})
