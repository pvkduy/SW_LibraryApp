/**
 * Edge Function: sign-in
 *
 * Implements UC-02 (§2.1, §2.2.2, §2.2.3, §3.5):
 * - Accepts email or Student ID + password.
 * - Resolves Student ID to canonical email server-side so email and Student ID
 *   share one lockout key.
 * - Enforces server-side failed-attempt lockout (default: 5 failures / 15 min ->
 *   10 min lockout + HTTP 429 + Retry-After) alongside per-IP rate limiting.
 * - Verifies credentials with Supabase Auth and returns session tokens without
 *   ever logging or persisting the password.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fail, handleOptions, json } from '../_shared/http.ts'

const STUDENT_ID_PATTERN = /^[A-Za-z0-9._-]{3,32}$/

function parseEnvInt(name: string, fallback: number): number {
  const raw = Deno.env.get(name)
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function extractClientIp(req: Request): string {
  const cf = req.headers.get('cf-connecting-ip')
  if (cf && cf.trim()) return cf.trim()
  const xff = req.headers.get('x-forwarded-for')
  const firstXff = xff ? (xff.split(',')[0] ?? '').trim() : ''
  if (firstXff) return firstXff
  const realIp = req.headers.get('x-real-ip')
  if (realIp && realIp.trim()) return realIp.trim()
  return 'local'
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }

  const rawIdentifier = typeof body.identifier === 'string' ? body.identifier.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''

  if (!rawIdentifier || !password) {
    return fail('VALIDATION_FAILED', 'Please enter both email/ID and password.')
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54321'
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? serviceRoleKey

  if (!serviceRoleKey || !anonKey) {
    return fail('INTERNAL', 'Server configuration error: missing auth keys')
  }

  const maxAttempts = parseEnvInt('AUTH_LOCKOUT_MAX_ATTEMPTS', 5)
  const windowMinutes = parseEnvInt('AUTH_LOCKOUT_WINDOW_MINUTES', 15)
  const lockoutMinutes = parseEnvInt('AUTH_LOCKOUT_DURATION_MINUTES', 10)
  const ipMaxAttempts = parseEnvInt('AUTH_IP_MAX_ATTEMPTS', 20)

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // Canonicalize identifier so email and Student ID map to the same lockout key (UC-02 §3.5)
  let loginEmail: string | null = null
  let profileId: string | null = null
  let canonicalKey = rawIdentifier.toLowerCase()

  if (rawIdentifier.includes('@')) {
    loginEmail = rawIdentifier.toLowerCase()
    canonicalKey = loginEmail
    const { data: prof } = await supabaseAdmin
      .from('profiles')
      .select('id, email')
      .ilike('email', loginEmail)
      .maybeSingle()
    if (prof?.id) profileId = String(prof.id)
  } else if (STUDENT_ID_PATTERN.test(rawIdentifier)) {
    const { data: prof } = await supabaseAdmin
      .from('profiles')
      .select('id, email')
      .eq('student_id', rawIdentifier)
      .maybeSingle()
    if (prof?.email) {
      loginEmail = String(prof.email).toLowerCase()
      canonicalKey = loginEmail
      profileId = prof.id ? String(prof.id) : null
    } else {
      canonicalKey = `student_id:${rawIdentifier.toLowerCase()}`
    }
  } else {
    canonicalKey = `raw:${rawIdentifier.toLowerCase()}`
  }

  const identifierHash = await sha256Hex(`id:${canonicalKey}`)
  const ipHash = await sha256Hex(`ip:${extractClientIp(req)}`)

  // 1. Check lockout BEFORE verifying password (UC-02 §2.2.3 step 1)
  const { data: lockCheck, error: lockErr } = await supabaseAdmin.rpc('rpc_auth_check_lockout', {
    p_identifier_hash: identifierHash,
    p_ip_hash: ipHash,
    p_window_minutes: windowMinutes,
  })

  if (lockErr) {
    return fail('INTERNAL', 'Unable to verify sign-in rate limit right now.')
  }

  if (lockCheck?.locked) {
    const retryAfter = Number(lockCheck.retry_after_seconds) || lockoutMinutes * 60
    return fail(
      'RATE_LIMITED',
      `Too many failed sign-in attempts. Please try again in ${Math.ceil(retryAfter / 60)} minutes.`,
      {
        retry_after_seconds: retryAfter,
        locked_until: lockCheck.locked_until,
      },
      { 'Retry-After': String(retryAfter) },
    )
  }

  // 2. Verify credentials via Supabase Auth (anon client so built-in Auth rate limits also apply)
  // Forward the caller's User-Agent so auth.sessions records the real browser/device (UC-32).
  const callerUa = req.headers.get('user-agent')?.trim()
  const supabaseAuth = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    ...(callerUa ? { global: { headers: { 'user-agent': callerUa } } } : {}),
  })

  let authData: { session: { access_token: string; refresh_token: string } | null; user: { id: string } | null } | null = null
  let authError: { message?: string; status?: number; code?: string } | null = null

  if (loginEmail) {
    const res = await supabaseAuth.auth.signInWithPassword({
      email: loginEmail,
      password,
    })
    authData = res.data
    authError = res.error
  } else {
    authError = { message: 'Invalid login credentials', status: 400 }
  }

  // 3. Handle Supabase Auth 429 rate-limit response
  if (authError?.status === 429) {
    const retryAfter = lockoutMinutes * 60
    return fail(
      'RATE_LIMITED',
      `Too many failed sign-in attempts. Please try again in ${lockoutMinutes} minutes.`,
      { retry_after_seconds: retryAfter },
      { 'Retry-After': String(retryAfter) },
    )
  }

  // 4. Handle unverified email separately without counting as wrong password (UC-02 §2.2.4)
  if (
    authError &&
    (authError.code === 'email_not_confirmed' ||
      String(authError.message || '').toLowerCase().includes('email not confirmed'))
  ) {
    return fail(
      'ACCOUNT_NOT_ACTIVE',
      'Your email address is not yet verified. Please check your university inbox for the activation link.',
      { unverified: true, email: loginEmail },
    )
  }

  // 5. Failed credentials -> record attempt & enforce lockout (UC-02 §2.2.2, §2.2.3)
  if (authError || !authData?.session) {
    const { data: failRes } = await supabaseAdmin.rpc('rpc_auth_record_failure', {
      p_identifier_hash: identifierHash,
      p_ip_hash: ipHash,
      p_actor_id: profileId,
      p_max_attempts: maxAttempts,
      p_window_minutes: windowMinutes,
      p_lockout_minutes: lockoutMinutes,
      p_ip_max_attempts: ipMaxAttempts,
    })

    if (failRes?.locked) {
      const retryAfter = Number(failRes.retry_after_seconds) || lockoutMinutes * 60
      return fail(
        'RATE_LIMITED',
        `Too many failed sign-in attempts. Please try again in ${lockoutMinutes} minutes.`,
        {
          retry_after_seconds: retryAfter,
          locked_until: failRes.locked_until,
        },
        { 'Retry-After': String(retryAfter) },
      )
    }

    return fail('UNAUTHENTICATED', 'Invalid email or password. Please try again.')
  }

  // 6. Successful sign-in -> reset lockout counter & log event (UC-02 §2.1 step 7, §3.5)
  await supabaseAdmin.rpc('rpc_auth_clear_lockout', {
    p_identifier_hash: identifierHash,
    p_ip_hash: ipHash,
    p_actor_id: authData.user?.id ?? profileId,
    p_event: 'auth_login_succeeded',
  })

  return json({
    success: true,
    session: {
      access_token: authData.session.access_token,
      refresh_token: authData.session.refresh_token,
    },
  })
})
