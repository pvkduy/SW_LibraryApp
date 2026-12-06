/**
 * Edge Function: restore-student
 *
 * Implements UC-31 / FR-AUTH-08 (Restore restricted or inactive student account).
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
  const note = typeof body.note === 'string' ? body.note.trim() : (typeof body.reason === 'string' ? body.reason.trim() : '')

  if (!studentId) return fail('VALIDATION_FAILED', 'student_id is required')
  if (!note) return fail('VALIDATION_FAILED', 'A mandatory restore note is required')

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_restore_student_for_admin', {
    p_admin_id: auth.user.id,
    p_student_id: studentId,
    p_note: note,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to restore student account', result?.blockers)
  }

  if (result?.previous_status === 'inactive') {
    try {
      await auth.supabaseAdmin.auth.admin.updateUserById(studentId, { ban_duration: 'none' })
    } catch (err) {
      console.warn('restore-student: auth unban warning:', err)
    }
  }

  return json({
    success: true,
    data: result,
    message: 'Student account restored to Active.',
  })
})
