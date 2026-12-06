/**
 * Edge Function: log-report-export
 *
 * Implements UC-27 §5.2 (Audit entry generated for report exports).
 */

import { fail, handleOptions, json } from '../_shared/http.ts'
import { requireAdmin } from '../_shared/auth.ts'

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

  const moduleName = typeof body.module === 'string' ? body.module.trim() : 'unknown'
  const format = typeof body.format === 'string' ? body.format.trim() : 'csv'
  const dateRange = typeof body.date_range === 'string' ? body.date_range.trim() : ''
  const rowCount = Number.isFinite(Number(body.row_count)) ? Math.trunc(Number(body.row_count)) : 0

  const { error: rpcErr } = await auth.supabaseAdmin.rpc('rpc_log_report_export_for_admin', {
    p_admin_id: auth.user.id,
    p_module: moduleName,
    p_format: format,
    p_date_range: dateRange,
    p_row_count: rowCount,
  })

  if (rpcErr) return fail('INTERNAL', rpcErr.message || 'Failed to log report export')
  return json({ success: true })
})
