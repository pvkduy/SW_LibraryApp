/**
 * Edge Function: mark-batch-ordered
 *
 * Implements UC-24 / FR-SUGG-06 (Transition draft batch to ordered and lock lines).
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

  const batchId = typeof body.batch_id === 'string' ? body.batch_id.trim() : ''
  if (!batchId) return fail('VALIDATION_FAILED', 'batch_id is required')

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_mark_batch_ordered_for_admin', {
    p_admin_id: auth.user.id,
    p_batch_id: batchId,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to mark batch ordered')
  }

  return json({
    success: true,
    data: result,
    message: 'Batch marked as Ordered. Lines are now locked and ready for shipment receipt.',
  })
})
