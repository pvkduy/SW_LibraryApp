/**
 * Edge Function: clear-auth-lockout
 *
 * Implements UC-02 §2.2.3 step 4 & §3.5:
 * A successful password reset (UC-03) clears the failed-attempt counter and
 * any temporary lockout for the authenticated user's canonical email.
 */

import { authenticate } from '../_shared/auth.ts'
import { fail, handleOptions, json } from '../_shared/http.ts'

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const auth = await authenticate(req)
  if (auth.errorResponse) return auth.errorResponse

  const email = String(auth.user.email || '').trim().toLowerCase()
  if (!email) {
    return json({ success: true })
  }

  const identifierHash = await sha256Hex(`id:${email}`)
  await auth.supabaseAdmin.rpc('rpc_auth_clear_lockout', {
    p_identifier_hash: identifierHash,
    p_ip_hash: null,
    p_actor_id: auth.user.id,
    p_event: 'auth_password_reset_unlocked',
  })

  return json({ success: true })
})
