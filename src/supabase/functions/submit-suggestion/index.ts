/**
 * Edge Function: submit-suggestion
 *
 * Implements UC-16 / FR-SUGG-01 & FR-SUGG-03 (Student book suggestion submission
 * with validation, 5-open-suggestion quota, and automatic/explicit grouping).
 */

import { fail, handleOptions, json } from '../_shared/http.ts'
import { requireUser } from '../_shared/auth.ts'
import { HttpStatus, type ReasonCode } from '../../../shared/src/reason-codes/index.ts'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const auth = await requireUser(req, ['active'])
  if (auth.errorResponse) return auth.errorResponse

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }

  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const author = typeof body.author === 'string' ? body.author.trim() : ''
  const isbn = typeof body.isbn === 'string' ? body.isbn.trim() : null
  const link = typeof body.link === 'string' ? body.link.trim() : null
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  const groupId = typeof body.group_id === 'string' && body.group_id.trim() ? body.group_id.trim() : null
  const edition = typeof body.edition === 'string' && body.edition.trim() ? body.edition.trim() : null
  const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : null
  const rawYear = body.publish_year
  const publishYear =
    rawYear !== null && rawYear !== undefined && String(rawYear).trim() !== '' && Number.isFinite(Number(rawYear))
      ? Math.trunc(Number(rawYear))
      : null

  if (!title) return fail('VALIDATION_FAILED', 'Book title is required.')
  if (!author) return fail('VALIDATION_FAILED', 'Author is required.')
  if (!isbn && !link) return fail('VALIDATION_FAILED', 'Provide either an ISBN-10/13 or an http(s) reference link.')
  if (reason.length < 10 || reason.length > 500) {
    return fail('VALIDATION_FAILED', 'Academic justification must be between 10 and 500 characters.')
  }

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_submit_suggestion_for_user', {
    p_user_id: auth.user.id,
    p_title: title,
    p_author: author,
    p_isbn: isbn || null,
    p_link: link || null,
    p_reason: reason,
    p_group_id: groupId,
    p_edition: edition,
    p_publish_year: publishYear,
    p_category: category,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode =
      typeof rawReason === 'string' && rawReason in HttpStatus ? (rawReason as ReasonCode) : 'VALIDATION_FAILED'
    return fail(code, rpcErr?.message || result?.error || 'Could not submit book suggestion.')
  }

  return json({
    success: true,
    data: result,
    message: result?.joined_existing
      ? 'You have joined the request group for this book! You will receive updates as its acquisition progresses.'
      : 'Suggestion submitted successfully! You will be notified when librarians review your request.',
  })
})
