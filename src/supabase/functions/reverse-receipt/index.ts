/**
 * Edge Function: reverse-receipt
 *
 * Implements UC-23 / FR-RCPT-05 & FR-MEM-07.
 * Appends a negative reversal receipt (single-reversal enforced), reverts or
 * waives linked charges, marks online payments refunded, and terminates linked
 * memberships immediately.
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

  const receiptId = typeof body.receipt_id === 'string' ? body.receipt_id.trim() : ''
  const reasonCode = typeof body.reason_code === 'string' ? body.reason_code.trim() : ''
  const notes = typeof body.notes === 'string' ? body.notes.trim() : ''
  const waiveCharge = Boolean(body.waive_charge ?? false)

  if (!receiptId) return fail('VALIDATION_FAILED', 'receipt_id is required')
  if (!reasonCode) return fail('VALIDATION_FAILED', 'reason_code is required')
  if (!notes) return fail('VALIDATION_FAILED', 'Mandatory explanation notes are required')

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_reverse_receipt_for_admin', {
    p_admin_id: auth.user.id,
    p_receipt_id: receiptId,
    p_reason_code: reasonCode,
    p_notes: notes,
    p_waive_charge: waiveCharge,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to reverse receipt')
  }

  const extra = result?.membership_terminated ? ' Linked membership has been terminated.' : ''
  return json({
    success: true,
    data: result,
    message: `Reversal receipt ${result?.reversal_number || ''} recorded.${extra}`,
  })
})
