/**
 * Edge Function: reject-suggestion-group
 *
 * Implements UC-24 / FR-SUGG-04 (Reject a pending suggestion group with mandatory reason).
 */

import { fail, handleOptions, json } from '../_shared/http.ts'
import { requireAdmin } from '../_shared/auth.ts'
import { HttpStatus, type ReasonCode } from '../../../shared/src/reason-codes/index.ts'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const auth = await requireAdmin(req)
  if (auth.errorResponse) return auth.errorResponse

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }

  const groupId = typeof body.group_id === 'string' ? body.group_id.trim() : ''
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''

  if (!groupId) return fail('VALIDATION_FAILED', 'group_id is required')
  if (!reason) return fail('VALIDATION_FAILED', 'A mandatory rejection justification is required')

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_reject_suggestion_group_for_admin', {
    p_admin_id: auth.user.id,
    p_group_id: groupId,
    p_reason: reason,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to reject suggestion group')
  }

  return json({
    success: true,
    data: result,
    message: `Suggestion group rejected (${result?.notified ?? 0} requester(s) notified).`,
  })
})
