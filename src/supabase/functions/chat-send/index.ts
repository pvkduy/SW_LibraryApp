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
  isLikelyVietnamese,
  rewriteQueryAndExtractFilters,
  toPgVectorLiteral,
  type CandidateBookForPrompt,
  type ChatTurn,
  type QueryIntent,
} from '../_shared/ai.ts'
import { DEFAULT_SETTINGS } from '../../../shared/src/settings-defaults/index.ts'
import {
  filterGroundedRecommendations,
  normalizeAssistantCategoryFilter,
  normalizeAssistantLanguageFilter,
  replaceBookIdsWithTitles,
  sanitizeReadingOrder,
  validateChatMessage,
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
  shelf_location: string | null
  cover_path: string | null
  total_copies: number
  available_copies: number
  rating_avg: number | null
  rating_count: number | null
  similarity?: number | null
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
  const { rate_per_hour, rate_per_day, top_k, max_recommendations, min_similarity } = DEFAULT_SETTINGS.chat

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
  const vi = isLikelyVietnamese(userMessageText)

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

  // Load recent conversation history (role + text only — zero PII)
  let history: ChatTurn[] = []
  if (chatId) {
    const { data: prevRows } = await auth.supabaseAdmin
      .from('chat_messages')
      .select('role, text')
      .eq('chat_id', chatId)
      .eq('uid', auth.user.id)
      .order('created_at', { ascending: false })
      .limit(6)

    if (Array.isArray(prevRows)) {
      history = prevRows
        .reverse()
        .map((r: { role: string; text: string }) => ({
          role: r.role === 'assistant' ? 'assistant' : 'user',
          text: String(r.text ?? ''),
        }))
    }
  }

  let totalPromptTokens = 0
  let totalCompletionTokens = 0
  let intent: QueryIntent = 'catalog_recommendation'
  let standaloneQuery = userMessageText
  let filterAvailableOnly = false
  let filterLanguage: string | null = null
  let filterCategory: string | null = null
  let shortCircuitReply: string | null = null

  // Step 4: Layer 1 — Intent classification + query rewrite + filter extraction
  try {
    const rewritten = await rewriteQueryAndExtractFilters(history, userMessageText)
    totalPromptTokens += rewritten.promptTokens
    totalCompletionTokens += rewritten.completionTokens
    intent = rewritten.intent
    filterAvailableOnly = rewritten.available_only
    filterLanguage = normalizeAssistantLanguageFilter(rewritten.language)
    filterCategory = normalizeAssistantCategoryFilter(rewritten.category)

    if (rewritten.standalone_query) {
      standaloneQuery = rewritten.standalone_query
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
    const heuristic = extractHeuristicFilters(userMessageText)
    filterAvailableOnly = heuristic.available_only
    filterLanguage = normalizeAssistantLanguageFilter(heuristic.language)
  }

  let assistantText = ''
  let readingOrder = ''
  let degradedMode: 'llm_unavailable' | 'keyword_fallback' | null = null
  let noMatch = false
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
    // Step 5: Retrieval via pgvector HNSW (`rpc_match_books`) with `rpc_search_books` fallback (FR-AI-03, FR-AI-07)
    let candidates: MatchedBookRow[] = []

    try {
      const { vector } = await embedText(standaloneQuery, 'RETRIEVAL_QUERY')
      const queryEmbedding = toPgVectorLiteral(vector)
      const { data: matched, error: matchErr } = await auth.supabaseAdmin.rpc('rpc_match_books', {
        p_query_embedding: queryEmbedding,
        p_limit: top_k,
        p_min_similarity: min_similarity,
        p_available_only: filterAvailableOnly,
        p_category: filterCategory,
        p_language: filterLanguage,
      })

      if (matchErr) throw matchErr
      candidates = Array.isArray(matched) ? (matched as MatchedBookRow[]) : []

      // If a strict category filter yielded zero hits, broaden to full semantic search
      if (candidates.length === 0 && filterCategory) {
        const { data: broadened, error: broadenErr } = await auth.supabaseAdmin.rpc('rpc_match_books', {
          p_query_embedding: queryEmbedding,
          p_limit: top_k,
          p_min_similarity: min_similarity,
          p_available_only: filterAvailableOnly,
          p_category: null,
          p_language: filterLanguage,
        })
        if (!broadenErr && Array.isArray(broadened)) {
          candidates = broadened as MatchedBookRow[]
        }
      }
    } catch (embedErr) {
      console.warn('[chat-send] embedding/vector search failed, falling back to rpc_search_books:', embedErr)
      degradedMode = 'keyword_fallback'
      usageStatus = 'keyword_fallback'

      const { data: kwRows, error: kwErr } = await auth.supabaseAdmin.rpc('rpc_search_books', {
        p_query: standaloneQuery,
        p_category: filterCategory,
        p_language: filterLanguage,
        p_available_only: filterAvailableOnly,
        p_sort: 'relevance',
        p_limit: top_k,
        p_offset: 0,
      })

      if (!kwErr && Array.isArray(kwRows)) {
        candidates = (kwRows as MatchedBookRow[]).map((row) => ({ ...row, similarity: null }))
      }

      if (candidates.length === 0 && filterCategory) {
        const { data: kwBroad, error: kwBroadErr } = await auth.supabaseAdmin.rpc('rpc_search_books', {
          p_query: standaloneQuery,
          p_category: null,
          p_language: filterLanguage,
          p_available_only: filterAvailableOnly,
          p_sort: 'relevance',
          p_limit: top_k,
          p_offset: 0,
        })
        if (!kwBroadErr && Array.isArray(kwBroad)) {
          candidates = (kwBroad as MatchedBookRow[]).map((row) => ({ ...row, similarity: null }))
        }
      }
    }

    // Step 6: No-match branch (UC-17 §2.2.1, FR-AI-05)
    if (candidates.length === 0) {
      noMatch = true
      if (usageStatus === 'ok') usageStatus = 'no_match'
      suggestionPrefill = buildSuggestionPrefill(standaloneQuery)
      assistantText = vi
        ? 'Thư viện hiện chưa có đầu sách chuyên sâu phù hợp với chủ đề này trong danh mục. Bạn có thể gửi đề xuất bổ sung sách cho thư viện để thủ thư xem xét nhập về nhé.'
        : 'The library currently does not have specialized holdings covering this specific subtopic. You can submit a book suggestion so our librarians can consider acquiring it.'
    } else if (degradedMode === 'keyword_fallback') {
      // Embedding failed -> return keyword search results directly with clear notice (FR-AI-07)
      const top = candidates.slice(0, max_recommendations)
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
          keywords: c.keywords ?? [],
          available_copies: Number(c.available_copies ?? 0),
          rating_avg: c.rating_avg != null ? Number(c.rating_avg) : null,
        }))

        const generated = await generateGroundedRecommendations({
          history,
          latestMessage: userMessageText,
          intent: intent === 'study_nudge' ? 'study_nudge' : 'catalog_recommendation',
          candidates: promptCandidates,
          maxRecommendations: max_recommendations,
        })

        totalPromptTokens += generated.promptTokens
        totalCompletionTokens += generated.completionTokens

        const validated = filterGroundedRecommendations(
          generated.recommendations,
          candidateIdSet,
          max_recommendations,
        )

        if (generated.not_in_catalog || validated.length === 0) {
          noMatch = true
          usageStatus = 'no_match'
          suggestionPrefill = buildSuggestionPrefill(standaloneQuery)
          assistantText =
            generated.reply ||
            (vi
              ? 'Thư viện hiện chưa có đầu sách chuyên sâu phù hợp với chủ đề này. Bạn có thể đề xuất thư viện bổ sung sách.'
              : 'The library currently does not have specialized holdings covering this specific subtopic.')
        } else {
          usageStatus = intent === 'study_nudge' ? 'study_nudge' : 'ok'
          assistantText = generated.reply
          readingOrder = generated.reading_order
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
        const top = candidates.slice(0, max_recommendations)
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
    const [{ data: liveBooks }, { data: activeLoans }] = await Promise.all([
      auth.supabaseAdmin
        .from('books')
        .select(
          'id, title, authors, category, field, language, collection, shelf_location, cover_path, total_copies, available_copies, rating_avg, rating_count, status',
        )
        .in('id', finalBookIds)
        .eq('status', 'active'),
      // Local server-only check (POL-15 / SC-002: borrowing data never leaves Supabase to Gemini)
      auth.supabaseAdmin
        .from('loan_items')
        .select('book_id')
        .eq('uid', auth.user.id)
        .in('status', ['awaiting_payment', 'payment_failed', 'ready_for_pickup', 'borrowed', 'overdue'])
        .in('book_id', finalBookIds),
    ])

    const byId = new Map<string, Record<string, unknown>>(
      ((liveBooks ?? []) as Array<Record<string, unknown>>).map((b) => [String(b.id), b]),
    )
    // Preserve ranked recommendation order and drop any inactive book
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
    readingOrder = sanitizeReadingOrder(readingOrder, titleById, vi)
    finalRecommendations = finalRecommendations.map((r) => ({
      ...r,
      reason: replaceBookIdsWithTitles(r.reason, titleById),
    }))

    const onLoanIdSet = new Set(
      ((activeLoans ?? []) as Array<{ book_id: string }>).map((row) => String(row.book_id)),
    )
    const onLoanTitles = orderedLive
      .filter((b) => onLoanIdSet.has(String(b.id)))
      .map((b) => String(b.title ?? '').trim())
      .filter(Boolean)

    if (onLoanTitles.length > 0) {
      const titleList = onLoanTitles.map((t) => `"${t}"`).join(', ')
      const hasSupplements = orderedLive.length > onLoanTitles.length
      let replyProse = assistantText
      for (const b of orderedLive) {
        if (typeof b.title === 'string' && b.title) {
          replyProse = replyProse.replaceAll(b.title, '')
        }
      }
      const replyIsVi = replyProse.trim() ? isLikelyVietnamese(replyProse) : vi
      if (replyIsVi) {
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
