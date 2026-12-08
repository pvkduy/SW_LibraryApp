/**
 * Shared Edge Function helpers (SRS §10.1, §12.5).
 *
 * Keep this thin: validation, authorization, and the error envelope only.
 * Business rules belong in @shelfhelp/shared.
 */
// Deno resolves relative paths only: the Edge Runtime mounts src/supabase/functions
// into the container and has no node_modules or import map, so the npm workspace
// name `@shelfhelp/shared` cannot be used here (verified: bare specifier fails to
// boot with "Relative import path not prefixed with / or ./ or ../").
// The host path is mirrored into the container, so this relative path resolves
// locally and after `supabase functions deploy` (which bundles the imports).
import { HttpStatus, type ReasonCode } from '../../../shared/src/reason-codes/index.ts'

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Expose-Headers': 'Retry-After',
}

export function json(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', ...(extraHeaders ?? {}) },
  })
}

/** The standard error envelope from SRS §12.5. */
export function fail(
  reason: ReasonCode,
  message: string,
  details?: unknown,
  extraHeaders?: Record<string, string>,
): Response {
  return json(
    { error: { reason, message, ...(details !== undefined ? { details } : {}) } },
    HttpStatus[reason],
    extraHeaders,
  )
}

export function handleOptions(): Response {
  return new Response('ok', { headers: CORS_HEADERS })
}
