/**
 * Edge Function: save-batch
 *
 * Implements UC-24 / FR-SUGG-05 (Create or update a draft acquisition batch).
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

  const batchId = typeof body.batch_id === 'string' && body.batch_id.trim() ? body.batch_id.trim() : null
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const expectedFulfillmentAt = typeof body.expected_fulfillment_at === 'string' && body.expected_fulfillment_at.trim()
    ? body.expected_fulfillment_at.trim()
    : null

  if (!name) return fail('VALIDATION_FAILED', 'Batch name is required')

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_save_batch_for_admin', {
    p_admin_id: auth.user.id,
    p_batch_id: batchId,
    p_name: name,
    p_expected_fulfillment_at: expectedFulfillmentAt,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to save acquisition batch')
  }

  return json({
    success: true,
    data: result,
    message: batchId ? 'Draft batch updated.' : `Draft batch "${result?.name || name}" created.`,
  })
})
