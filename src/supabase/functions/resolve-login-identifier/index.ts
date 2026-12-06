/**
 * Edge Function: resolve-login-identifier
 *
 * Implements UC-02 (BUG-05 fix): Safely resolves a Student ID to its registered
 * login email server-side using the service role, without exposing public.profiles
 * to anonymous SELECT queries.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fail, handleOptions, json } from '../_shared/http.ts'

const STUDENT_ID_PATTERN = /^[A-Za-z0-9._-]{3,32}$/

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }

  const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : ''
  if (!identifier || identifier.includes('@') || !STUDENT_ID_PATTERN.test(identifier)) {
    return json({ email: null })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321'
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!serviceRoleKey) {
    return fail('INTERNAL', 'Server configuration error: missing service role key')
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data } = await supabaseAdmin
    .from('profiles')
    .select('email')
    .eq('student_id', identifier)
    .maybeSingle()

  return json({ email: data?.email ? String(data.email).toLowerCase() : null })
})
