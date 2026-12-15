/**
 * Edge Function: receive-batch-line
 *
 * Implements UC-25 / FR-SUGG-07 & FR-SUGG-08.
 * Receives a shipment line from an ordered acquisition batch, generates copies
 * via batch_receipt inventory transactions, notifies requesters, and auto-closes
 * the batch when all lines are received.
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

  const lineId = typeof body.line_id === 'string' ? body.line_id.trim() : ''
  const stagingLocation = typeof body.staging_location === 'string' && body.staging_location.trim()
    ? body.staging_location.trim()
    : null
  const discrepancyNote = typeof body.discrepancy_note === 'string' && body.discrepancy_note.trim()
    ? body.discrepancy_note.trim()
    : null
  const bookId = typeof body.book_id === 'string' && body.book_id.trim() ? body.book_id.trim() : null

  if (!lineId) return fail('VALIDATION_FAILED', 'line_id is required')

  const { data: result, error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_receive_batch_line_for_admin', {
    p_admin_id: auth.user.id,
    p_line_id: lineId,
    p_staging_location: stagingLocation,
    p_discrepancy_note: discrepancyNote,
    p_book_id: bookId,
  })

  if (rpcErr || (result && !result.success)) {
    const rawReason = result?.reason
    const code: ReasonCode = typeof rawReason === 'string' && rawReason in HttpStatus
      ? (rawReason as ReasonCode)
      : 'INTERNAL'
    return fail(code, rpcErr?.message || result?.error || 'Failed to receive batch line')
  }

  const resolvedShelf = typeof result?.shelf_location === 'string' && result.shelf_location.trim()
    ? result.shelf_location.trim()
    : stagingLocation
  const promotedNote = Number(result?.promoted_reservations || 0) > 0
    ? ` Promoted ${result.promoted_reservations} waiting reservation(s).`
    : ''
  const closedNote = result?.batch_closed ? ' All lines received — batch automatically closed.' : ''
  return json({
    success: true,
    data: result,
    message: `Received ${result?.copies_created ?? 0} copy/copies into catalog${resolvedShelf ? ` at ${resolvedShelf}` : ''}.${promotedNote}${closedNote}`,
  })
})
