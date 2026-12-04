import { authenticate, verifiedJwtSessionId } from '../_shared/auth.ts'
import { fail, handleOptions, json } from '../_shared/http.ts'
import type { ReasonCode } from '../../../shared/src/reason-codes/index.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const auth = await authenticate(req)
  if (auth.errorResponse) return auth.errorResponse
  if (
    !['student', 'admin'].includes(auth.profile.role) ||
    auth.user.app_metadata?.role !== auth.profile.role ||
    auth.profile.status !== 'active'
  ) {
    return fail('FORBIDDEN_ROLE', 'An active reader or librarian account is required')
  }

  let body: { session_id?: string }
  try {
    body = await req.json()
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }
  if (!body.session_id || !UUID.test(body.session_id)) {
    return fail('VALIDATION_FAILED', 'A valid session_id is required')
  }

  const currentSessionId = verifiedJwtSessionId(req)
  if (!currentSessionId) {
    return fail('UNAUTHENTICATED', 'The current session could not be identified')
  }

  const { data, error } = await auth.supabaseAdmin.rpc('rpc_revoke_own_session_for_user', {
    p_user_id: auth.user.id,
    p_session_id: body.session_id,
    p_current_session_id: currentSessionId,
  })
  if (error) return fail('INTERNAL', error.message)
  if (!data?.success) {
    const reason = (data?.reason as ReasonCode) ?? 'VALIDATION_FAILED'
    return fail(reason, data?.message ?? 'Session revocation failed')
  }
  return json(data)
})
