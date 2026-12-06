/**
 * Edge Function: cancel-batch
 *
 * Implements UC-24 §2.2.4 (Cancel a draft/ordered batch with no received lines).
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
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''

  if (!batchId) return fail('VALIDATION_FAILED', 'batch_id is required')
  if (!reason) return fail('VALIDATION_FAILED', 'A mandatory reason is required to cancel a batch')

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_cancel_batch_for_admin', {
    p_admin_id: auth.user.id,
    p_batch_id: batchId,
    p_reason: reason,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to cancel batch')
  }

  return json({
    success: true,
    data: result,
    message: 'Batch cancelled and linked suggestions returned to the suggestion queue.',
  })
})
