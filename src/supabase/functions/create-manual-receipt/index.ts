/**
 * Edge Function: create-manual-receipt
 *
 * Implements UC-23 / FR-RCPT-04 (Manual Receipt creation).
 * Staff issue a manual receipt with mandatory reason; writes audit_logs.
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

  const uid = typeof body.uid === 'string' ? body.uid.trim() : (typeof body.student_id === 'string' ? body.student_id.trim() : '')
  const amount = Number(body.amount)
  const method = typeof body.method === 'string' ? body.method.trim().toLowerCase() : 'cash'
  const type = typeof body.type === 'string' ? body.type.trim().toLowerCase() : 'manual'
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  const refType = typeof body.ref_type === 'string' && body.ref_type.trim() ? body.ref_type.trim() : null
  const refId = typeof body.ref_id === 'string' && body.ref_id.trim() ? body.ref_id.trim() : null

  if (!uid) return fail('VALIDATION_FAILED', 'Student ID (uid) is required')
  if (!Number.isFinite(amount) || Math.trunc(amount) === 0) {
    return fail('VALIDATION_FAILED', 'Receipt amount must be a non-zero integer')
  }
  if (!reason) return fail('VALIDATION_FAILED', 'A mandatory reason is required for a manual receipt')

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_create_manual_receipt_for_admin', {
    p_admin_id: auth.user.id,
    p_uid: uid,
    p_amount: Math.trunc(amount),
    p_method: method,
    p_type: type,
    p_reason: reason,
    p_ref_type: refType,
    p_ref_id: refId,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const reasonCode: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(reasonCode, rpcErr?.message || result?.error || 'Failed to create manual receipt')
  }

  return json({
    success: true,
    data: result,
    message: `Manual receipt ${result?.number || ''} created successfully.`,
  })
})
