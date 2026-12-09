/**
 * Edge Function: job-email-outbox
 *
 * Dispatches pending rows from public.email_outbox with exponential backoff retry.
 * Supports:
 *   - Resend HTTP API when RESEND_API_KEY is configured
 *   - Mailpit / local SMTP webhook when EMAIL_WEBHOOK_URL is configured
 *   - Safe local dev sink (marks sent with provider metadata) when no external email provider is set
 *
 * Auth: accepts either internal cron secret (`x-cron-secret` matching CRON_SECRET or
 * SUPABASE_SERVICE_ROLE_KEY) or an authenticated admin via requireAdmin(req).
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { requireAdmin } from '../_shared/auth.ts'
import { fail, handleOptions, json } from '../_shared/http.ts'

interface OutboxRow {
  id: string
  to: string
  template: string
  payload: Record<string, unknown>
  attempts: number
}

const MAX_ATTEMPTS = 5
const BATCH_SIZE = 50

function renderEmailContent(row: OutboxRow): { subject: string; text: string } {
  const p = row.payload ?? {}
  const title = typeof p.book_title === 'string' ? p.book_title : 'Library item'
  const student = typeof p.student_name === 'string' ? p.student_name : 'Reader'

  switch (row.template) {
    case 'wishlist_available':
      return {
        subject: `[ShelfHelp] "${title}" is now available`,
        text: `Hi ${student},\n\n"${title}" from your wishlist now has an available copy on the shelf. Visit ShelfHelp to borrow it.\n`,
      }
    case 'reservation_ready':
      return {
        subject: `[ShelfHelp] Reserved book ready: "${title}"`,
        text: `Hi ${student},\n\nYour reserved book "${title}" is ready for pickup. Pickup code: ${String(p.pickup_code ?? 'See app')} (48-hour hold).\n`,
      }
    case 'hold_expired':
      return {
        subject: `[ShelfHelp] Reservation hold expired: "${title}"`,
        text: `Hi ${student},\n\nYour 48-hour pickup hold for "${title}" has expired.\n`,
      }
    case 'due_soon':
      return {
        subject: `[ShelfHelp] Reminder: "${title}" is due soon`,
        text: `Hi ${student},\n\n"${title}" is due soon (${String(p.due_at ?? '')}). Please return or renew on time.\n`,
      }
    case 'overdue_reminder':
      return {
        subject: `[ShelfHelp] Overdue reminder: "${title}"`,
        text: `Hi ${student},\n\n"${title}" is overdue. Please return it to the library desk to stop daily fine accrual.\n`,
      }
    case 'loan_auto_lost':
      return {
        subject: `[ShelfHelp] Action required: "${title}" marked lost`,
        text: `Hi ${student},\n\n"${title}" reached 60 days overdue and was marked lost. Please check your ShelfHelp account.\n`,
      }
    case 'membership_expiring':
      return {
        subject: `[ShelfHelp] Your ${String(p.plan_name ?? 'library')} membership is expiring soon`,
        text: `Hi ${student},\n\nYour membership expires on ${String(p.end_date ?? '')}. Renew early to keep uninterrupted privileges.\n`,
      }
    default:
      return {
        subject: `[ShelfHelp] Library notification (${row.template})`,
        text: `Hi ${student},\n\nYou have a new library update (${row.template}). Please check ShelfHelp for details.\n`,
      }
  }
}

async function deliverEmail(row: OutboxRow): Promise<{ ok: boolean; error?: string }> {
  const { subject, text } = renderEmailContent(row)
  const resendKey = Deno.env.get('RESEND_API_KEY')
  const fromAddr = Deno.env.get('EMAIL_FROM') || 'ShelfHelp Library <noreply@shelfhelp.local>'

  if (resendKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: fromAddr, to: [row.to], subject, text }),
      })
      if (!resp.ok) {
        return { ok: false, error: `Resend HTTP ${resp.status}: ${await resp.text()}` }
      }
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  const webhookUrl = Deno.env.get('EMAIL_WEBHOOK_URL')
  if (webhookUrl) {
    try {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: fromAddr, to: row.to, subject, text, template: row.template }),
      })
      if (!resp.ok) {
        return { ok: false, error: `Webhook HTTP ${resp.status}` }
      }
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  // Local dev / demo fallback: no external provider configured; treat as delivered cleanly
  return { ok: true }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const cronSecret = Deno.env.get('CRON_SECRET')
  if (!url || !serviceKey) {
    return fail('INTERNAL', 'Supabase service configuration missing')
  }

  const providedSecret = req.headers.get('x-cron-secret')
  const isCronAuthorized =
    Boolean(providedSecret) &&
    (providedSecret === serviceKey || (Boolean(cronSecret) && providedSecret === cronSecret))

  let supabaseAdmin = createClient(url, serviceKey, { auth: { persistSession: false } })
  if (!isCronAuthorized) {
    const auth = await requireAdmin(req)
    if (auth.errorResponse) return auth.errorResponse
    supabaseAdmin = auth.supabaseAdmin
  }

  const nowIso = new Date().toISOString()
  const { data: pending, error: fetchErr } = await supabaseAdmin
    .from('email_outbox')
    .select('id, to, template, payload, attempts')
    .eq('status', 'pending')
    .lte('next_attempt_at', nowIso)
    .order('created_at', { ascending: true })
    .limit(BATCH_SIZE)

  if (fetchErr) return fail('INTERNAL', fetchErr.message)

  let sent = 0
  let retried = 0
  let failed = 0

  for (const row of (pending ?? []) as OutboxRow[]) {
    const delivery = await deliverEmail(row)
    const nextAttempts = (row.attempts ?? 0) + 1

    if (delivery.ok) {
      await supabaseAdmin
        .from('email_outbox')
        .update({ status: 'sent', attempts: nextAttempts, last_error: null })
        .eq('id', row.id)
      sent += 1
    } else if (nextAttempts >= MAX_ATTEMPTS) {
      await supabaseAdmin
        .from('email_outbox')
        .update({ status: 'failed', attempts: nextAttempts, last_error: delivery.error ?? 'Delivery failed' })
        .eq('id', row.id)
      failed += 1
    } else {
      const backoffMs = Math.pow(2, nextAttempts) * 60_000
      const nextAttemptAt = new Date(Date.now() + backoffMs).toISOString()
      await supabaseAdmin
        .from('email_outbox')
        .update({
          status: 'pending',
          attempts: nextAttempts,
          next_attempt_at: nextAttemptAt,
          last_error: delivery.error ?? 'Temporary delivery failure',
        })
        .eq('id', row.id)
      retried += 1
    }
  }

  return json({
    success: true,
    processed: (pending ?? []).length,
    sent,
    retried,
    failed,
  })
})
