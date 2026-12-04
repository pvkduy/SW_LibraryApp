import { authenticate, verifiedJwtSessionId } from '../_shared/auth.ts'
import { fail, handleOptions, json } from '../_shared/http.ts'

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

  if (req.headers.get('Content-Length') !== '0') {
    try {
      const body = await req.text()
      if (body.trim() && body.trim() !== '{}') {
        return fail('VALIDATION_FAILED', 'This endpoint does not accept a request body')
      }
    } catch {
      return fail('VALIDATION_FAILED', 'Invalid request body')
    }
  }

  const currentSessionId = verifiedJwtSessionId(req)
  if (!currentSessionId) {
    return fail('UNAUTHENTICATED', 'The current session could not be identified')
  }

  const { data, error } = await auth.supabaseAdmin.rpc('rpc_revoke_other_sessions_for_user', {
    p_user_id: auth.user.id,
    p_current_session_id: currentSessionId,
  })
  if (error) return fail('INTERNAL', error.message)
  return json(data)
})
