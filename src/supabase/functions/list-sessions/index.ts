import { authenticate, verifiedJwtSessionId } from '../_shared/auth.ts'
import { fail, handleOptions, json } from '../_shared/http.ts'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const auth = await authenticate(req)
  if (auth.errorResponse) return auth.errorResponse
  if (
    !['student', 'admin'].includes(auth.profile.role) ||
    auth.user.app_metadata?.role !== auth.profile.role
  ) {
    return fail('FORBIDDEN_ROLE', 'A valid reader or librarian account is required')
  }
  if (auth.profile.status !== 'active') {
    return fail('ACCOUNT_NOT_ACTIVE', 'An active account is required')
  }

  const requestBody = await req.text()
  if (requestBody.trim() && requestBody.trim() !== '{}') {
    return fail('VALIDATION_FAILED', 'This endpoint does not accept a request body')
  }

  const sessionId = verifiedJwtSessionId(req)
  if (!sessionId) return fail('UNAUTHENTICATED', 'The current session could not be identified')

  const { data, error } = await auth.supabaseAdmin.rpc('rpc_list_own_sessions_for_user', {
    p_user_id: auth.user.id,
    p_current_session_id: sessionId,
  })
  if (error) return fail('INTERNAL', error.message)

  return json({ sessions: data ?? [] })
})
