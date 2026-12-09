import { requireUser } from '../_shared/auth.ts'
import { fail, handleOptions, json } from '../_shared/http.ts'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const auth = await requireUser(req)
  if (auth.errorResponse) return auth.errorResponse

  let body: {
    loan_item_id?: string
    pay_renewal_fee?: boolean
    method?: string
    idempotency_key?: string
  }
  try {
    body = await req.json()
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }
  if (!body.loan_item_id) return fail('VALIDATION_FAILED', 'Missing loan_item_id')

  // DEC-52: Fee-bearing renewal path for non-members renewing a Premium book
  if (body.pay_renewal_fee === true) {
    const method = body.method ?? 'mobile_banking'
    if (!['mobile_banking', 'card', 'online'].includes(method)) {
      return fail('VALIDATION_FAILED', 'Unsupported payment method')
    }
    const idempotencyKey =
      (typeof body.idempotency_key === 'string' && body.idempotency_key.trim()) ||
      req.headers.get('idempotency-key')?.trim() ||
      null

    const { data, error } = await auth.supabaseAdmin.rpc('rpc_pay_and_renew_loan_for_user', {
      p_user_id: auth.user.id,
      p_loan_item_id: body.loan_item_id,
      p_method: method,
      p_idempotency_key: idempotencyKey,
    })
    if (error) return fail('INTERNAL', error.message)
    if (!data?.success) {
      if (data?.error === 'LOAN_NOT_FOUND' || data?.error === 'FORBIDDEN') {
        return fail('NOT_FOUND', 'Loan record not found.')
      }
      if (data?.error === 'DEBT_HOLD') {
        return fail('DEBT_HOLD', data?.message || 'Please settle your outstanding balance before renewing.')
      }
      return fail('RENEWAL_NOT_ALLOWED', data?.message || 'Renewal payment could not be completed.')
    }
    return json(data)
  }

  const { data, error } = await auth.supabaseAdmin.rpc('rpc_renew_loan_for_user', {
    p_user_id: auth.user.id,
    p_loan_item_id: body.loan_item_id,
  })
  if (error) return fail('INTERNAL', error.message)
  if (!data?.success) {
    if (data?.error === 'LOAN_NOT_FOUND' || data?.error === 'FORBIDDEN') {
      return fail('NOT_FOUND', 'Loan record not found.')
    }
    if (data?.error === 'DEBT_HOLD') {
      return fail('DEBT_HOLD', data?.message || 'Please settle your outstanding balance before renewing.')
    }
    if (data?.error === 'ACCOUNT_RESTRICTED') {
      return fail('ACCOUNT_RESTRICTED', data?.message || 'Your account is restricted.')
    }
    if (data?.error === 'PAYMENT_REQUIRED') {
      return json(
        {
          error: {
            reason: 'PAYMENT_REQUIRED',
            message: data.message || 'Renewal fee payment is required for this Premium book.',
            details: {
              renewal_fee: data.renewal_fee,
              duration_days: data.duration_days,
              loan_item_id: data.loan_item_id,
            },
          },
        },
        402,
      )
    }
    const message = data?.message || (
      data?.error === 'INVALID_STATUS'
        ? 'Only borrowed loans can be renewed.'
        : data?.error === 'LOAN_OVERDUE'
          ? 'Overdue loans cannot be renewed.'
          : data?.error === 'RENEWAL_LIMIT_REACHED'
            ? 'The renewal limit has been reached.'
            : data?.error === 'RESERVATION_HOLD'
              ? 'This book cannot be renewed while another reader is waiting.'
              : 'Renewal is not allowed.'
    )
    return fail('RENEWAL_NOT_ALLOWED', message)
  }

  return json(data)
})
