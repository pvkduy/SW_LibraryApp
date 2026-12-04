import { requireUser } from '../_shared/auth.ts'
import { fail, handleOptions, json } from '../_shared/http.ts'
import type { ReasonCode } from '../../../shared/src/reason-codes/index.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const auth = await requireUser(req)
  if (auth.errorResponse) return auth.errorResponse

  let body: { plan_id?: string; idempotency_key?: string }
  try {
    body = await req.json()
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }

  if (!body.plan_id || !UUID.test(body.plan_id)) {
    return fail('VALIDATION_FAILED', 'A valid plan_id is required')
  }
  if (
    !body.idempotency_key ||
    body.idempotency_key.trim().length < 8 ||
    body.idempotency_key.length > 128
  ) {
    return fail('VALIDATION_FAILED', 'A valid idempotency_key is required')
  }

  const { data, error } = await auth.supabaseAdmin.rpc('rpc_purchase_membership_for_user', {
    p_user_id: auth.user.id,
    p_plan_id: body.plan_id,
    p_idempotency_key: body.idempotency_key.trim(),
  })

  if (error) return fail('INTERNAL', error.message)
  if (!data?.success) {
    const reason = (data?.reason as ReasonCode) ?? 'VALIDATION_FAILED'
    return fail(reason, data?.message ?? 'Membership purchase failed', data)
  }
  return json(data, 201)
})
