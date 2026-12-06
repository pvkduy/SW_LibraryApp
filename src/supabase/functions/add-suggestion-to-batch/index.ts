/**
 * Edge Function: add-suggestion-to-batch
 *
 * Implements UC-24 / FR-SUGG-05 (Add a suggestion group to a draft acquisition batch).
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
  const batchId = typeof body.batch_id === 'string' ? body.batch_id.trim() : ''
  const qty = Number(body.qty ?? body.qty_expected ?? 1)

  if (!groupId) return fail('VALIDATION_FAILED', 'group_id is required')
  if (!batchId) return fail('VALIDATION_FAILED', 'batch_id is required')
  if (!Number.isFinite(qty) || Math.trunc(qty) < 1) {
    return fail('VALIDATION_FAILED', 'Quantity must be at least 1')
  }

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_add_suggestion_to_batch_for_admin', {
    p_admin_id: auth.user.id,
    p_group_id: groupId,
    p_batch_id: batchId,
    p_qty: Math.trunc(qty),
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to add suggestion to batch')
  }

  return json({
    success: true,
    data: result,
    message: `Added title to acquisition batch (qty: ${result?.qty_expected ?? Math.trunc(qty)}).`,
  })
})
