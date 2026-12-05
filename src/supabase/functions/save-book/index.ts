/**
 * Edge Function: save-book (FR-INV-01 / FR-INV-03, UC-19; inline embedding sync FR-AI-02)
 *
 * Creates a new title or edits an existing title and optionally creates the
 * initial physical copies. The PostgreSQL RPC owns validation and transactions
 * so the write is atomic and auditable.
 *
 * PA5 inline embedding sync (FR-AI-02): when `rpc_save_book` leaves
 * `embedding_hash` null (new book or embedded fields modified) and `GEMINI_API_KEY`
 * is configured, computes the embedding inline and saves it via
 * `rpc_update_book_embedding`. Shelf-only edits preserve `embedding_hash` and
 * trigger no embedding call.
 */
import { fail, handleOptions, json } from '../_shared/http.ts'
import { requireAdmin } from '../_shared/auth.ts'
import { embedText, getGeminiConfig, sha256Hex, toPgVectorLiteral } from '../_shared/ai.ts'
import { HttpStatus, type ReasonCode } from '../../../shared/src/reason-codes/index.ts'
import { buildBookEmbeddingText } from '../../../shared/src/domain/assistant.ts'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const auth = await requireAdmin(req)
  if (auth.errorResponse) return auth.errorResponse

  let body: any
  try {
    body = await req.json()
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }

  const book = body.book ?? body
  if (!book || typeof book !== 'object') {
    return fail('VALIDATION_FAILED', 'Missing required parameter: book')
  }
  if (typeof book.title !== 'string' || book.title.trim() === '') {
    return fail('VALIDATION_FAILED', 'Title is required')
  }

  const copies = Array.isArray(body.copies) ? body.copies : []
  if (copies.length > 100) {
    return fail('VALIDATION_FAILED', 'At most 100 copies can be created at once')
  }

  const { data, error } = await auth.supabaseAdmin.rpc('rpc_save_book', {
    p_actor_id: auth.user.id,
    p_book: book,
    p_copies: copies,
  })

  if (error) {
    const message = String(error.message ?? 'Inventory operation failed')
    const token = message.match(/\b([A-Z][A-Z_]+)\b/)?.[1]
    if (token && token in HttpStatus) {
      return fail(token as ReasonCode, message)
    }
    return fail('INTERNAL', message)
  }

  const result = (data ?? {}) as Record<string, any>
  if (result.success === false) {
    const reason = typeof result.reason === 'string' && result.reason in HttpStatus
      ? (result.reason as ReasonCode)
      : 'INTERNAL'
    const message = typeof result.message === 'string' ? result.message : 'Inventory operation failed'
    return fail(reason, message, result)
  }

  // Inline embedding sync (FR-AI-02): only when embedding_hash is null (new book or embedded text changed)
  const savedBook = result.book as Record<string, any> | undefined
  if (savedBook && savedBook.id && !savedBook.embedding_hash) {
    const { apiKey } = getGeminiConfig()
    if (apiKey) {
      try {
        const embeddingText = buildBookEmbeddingText({
          title: savedBook.title,
          authors: savedBook.authors,
          description: savedBook.description,
          toc: savedBook.toc,
          category: savedBook.category,
          field: savedBook.field,
          keywords: savedBook.keywords,
          language: savedBook.language,
        })
        if (embeddingText) {
          const hash = await sha256Hex(embeddingText)
          const { vector, model } = await embedText(embeddingText, 'RETRIEVAL_DOCUMENT')
          const { error: embErr } = await auth.supabaseAdmin.rpc('rpc_update_book_embedding', {
            p_book_id: savedBook.id,
            p_embedding: toPgVectorLiteral(vector),
            p_embedding_hash: hash,
            p_embedding_model: model,
          })
          if (embErr) {
            console.warn('[save-book] inline embedding update failed:', embErr.message)
          } else {
            savedBook.embedding_hash = hash
            savedBook.embedding_model = model
          }
        }
      } catch (embErr) {
        // Non-blocking: catalog save succeeds even if AI provider is temporarily unreachable
        console.warn('[save-book] inline embedding generation failed:', embErr)
      }
    }
  }

  // Never expose raw vector array in API response
  if (savedBook && 'embedding' in savedBook) {
    delete savedBook.embedding
  }

  return json({
    success: true,
    data: result,
    message: book.id ? 'Book updated successfully.' : 'Book registered successfully.',
  })
})
