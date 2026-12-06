/**
 * Edge Function: counter-membership
 *
 * Implements UC-31 / FR-MEM-10 (Counter registration / renewal of Yearly Premium).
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

  const studentId = typeof body.student_id === 'string' ? body.student_id.trim() : ''
  const method = typeof body.method === 'string' ? body.method.trim().toLowerCase() : 'cash'
  const notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim() : null

  if (!studentId) return fail('VALIDATION_FAILED', 'student_id is required')

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_counter_membership_for_admin', {
    p_admin_id: auth.user.id,
    p_student_id: studentId,
    p_method: method,
    p_notes: notes,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to register counter membership')
  }

  return json({
    success: true,
    data: result,
    message: `Counter membership activated (${result?.receipt_number || ''}).`,
  })
})
