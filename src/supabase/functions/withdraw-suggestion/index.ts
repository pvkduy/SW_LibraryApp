/**
 * Edge Function: withdraw-suggestion
 *
 * Implements UC-16 / FR-SUGG-02 (Withdraw a pending book suggestion).
 */

import { fail, handleOptions, json } from '../_shared/http.ts'
import { requireUser } from '../_shared/auth.ts'
import { HttpStatus, type ReasonCode } from '../../../shared/src/reason-codes/index.ts'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const auth = await requireUser(req, ['active', 'restricted'])
  if (auth.errorResponse) return auth.errorResponse

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }

  const suggestionId = typeof body.suggestion_id === 'string' ? body.suggestion_id.trim() : ''
  if (!suggestionId) return fail('VALIDATION_FAILED', 'suggestion_id is required.')

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_withdraw_suggestion_for_user', {
    p_user_id: auth.user.id,
    p_suggestion_id: suggestionId,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode =
      typeof rawReason === 'string' && rawReason in HttpStatus ? (rawReason as ReasonCode) : 'VALIDATION_FAILED'
    return fail(code, rpcErr?.message || result?.error || 'Could not withdraw suggestion.')
  }

  return json({
    success: true,
    data: result,
    message: 'Suggestion withdrawn. Your open suggestion slot has been restored.',
  })
})
