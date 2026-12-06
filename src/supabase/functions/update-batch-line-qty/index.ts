/**
 * Edge Function: update-batch-line-qty
 *
 * Implements UC-24 / FR-SUGG-06 (Adjust or remove a line in a draft acquisition batch).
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

  const lineId = typeof body.line_id === 'string' ? body.line_id.trim() : ''
  const qty = Number(body.qty ?? body.qty_expected ?? 0)

  if (!lineId) return fail('VALIDATION_FAILED', 'line_id is required')
  if (!Number.isFinite(qty) || Math.trunc(qty) < 0) {
    return fail('VALIDATION_FAILED', 'Quantity must be a non-negative integer')
  }

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_update_batch_line_qty_for_admin', {
    p_admin_id: auth.user.id,
    p_line_id: lineId,
    p_qty: Math.trunc(qty),
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to update batch line')
  }

  return json({
    success: true,
    data: result,
    message: result?.removed ? 'Title removed from draft batch.' : `Updated expected quantity to ${result?.qty_expected}.`,
  })
})
