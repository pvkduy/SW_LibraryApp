/**
 * Edge Function: set-student-inactive
 *
 * Implements UC-31 / FR-AUTH-07 (POL-02 inactivation checklist + Auth ban).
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
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''

  if (!studentId) return fail('VALIDATION_FAILED', 'student_id is required')
  if (!reason) return fail('VALIDATION_FAILED', 'Mandatory reason is required to set account inactive')

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_set_student_inactive_for_admin', {
    p_admin_id: auth.user.id,
    p_student_id: studentId,
    p_reason: reason,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to deactivate student account', result?.blockers)
  }

  // Ban Auth user so existing and future sign-ins are blocked immediately
  try {
    await auth.supabaseAdmin.auth.admin.updateUserById(studentId, { ban_duration: '876000h' })
  } catch (err) {
    console.warn('set-student-inactive: auth ban warning:', err)
  }

  return json({
    success: true,
    data: result,
    message: 'Student account set to Inactive. Active sessions and waiting reservations were cleared.',
  })
})
