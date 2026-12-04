/**
 * Edge Function: correct-return-condition
 *
 * Implements UC-21 §3.1 / FR-COND-01 (audited post-return condition correction).
 * Allows an active admin to correct `loan_items.condition_in` on a completed
 * (`returned`) loan record with a mandatory reason. Writes an immutable entry
 * to `public.audit_logs` and never reverts loan status or alters charges.
 */

import { fail, handleOptions, json } from '../_shared/http.ts'
import { requireAdmin } from '../_shared/auth.ts'
import { HttpStatus, type ReasonCode } from '../../../shared/src/reason-codes/index.ts'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const auth = await requireAdmin(req)
  if (auth.errorResponse) return auth.errorResponse

  const { supabaseAdmin } = auth

  let body: any
  try {
    body = await req.json()
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }

  const loanItemId = typeof (body.loan_item_id ?? body.loanItemId) === 'string'
    ? (body.loan_item_id ?? body.loanItemId).trim()
    : ''
  const conditionIn = typeof (body.condition_in ?? body.conditionIn) === 'string'
    ? (body.condition_in ?? body.conditionIn).trim().toLowerCase()
    : ''
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''

  if (!loanItemId) {
    return fail('VALIDATION_FAILED', 'Missing required parameter: loan_item_id')
  }
  if (!['good', 'fair', 'poor', 'damaged'].includes(conditionIn)) {
    return fail('VALIDATION_FAILED', 'Condition must be good, fair, poor, or damaged')
  }
  if (!reason) {
    return fail('VALIDATION_FAILED', 'A mandatory reason is required for condition correction')
  }

  const { data: result, error: rpcErr } = await supabaseAdmin.rpc('rpc_correct_return_condition_for_admin', {
    p_admin_id: auth.user.id,
    p_loan_item_id: loanItemId,
    p_condition_in: conditionIn,
    p_reason: reason,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to correct return condition')
  }

  return json({
    success: true,
    data: result,
    message: `Return condition corrected from ${result.old_condition} to ${result.new_condition} (audit logged; existing charges unchanged).`,
  })
})
