/**
 * Pure book suggestion & acquisition batch rules (UC-16, UC-24, UC-25).
 * Environment-agnostic: runs identically in browser, Deno, and Node.
 */

export const MAX_OPEN_SUGGESTIONS_PER_USER = 5
export const SUGGESTION_REASON_MIN_LENGTH = 10
export const SUGGESTION_REASON_MAX_LENGTH = 500

export interface SuggestionDraft {
  title: string
  author?: string
  reason: string
  isbnOrUrl?: string
}

export function validateSuggestionDraft(draft: SuggestionDraft): { valid: boolean; errors: string[] } {
  const errors: string[] = []
  const title = (draft.title ?? '').trim()
  const reason = (draft.reason ?? '').trim()

  if (title.length < 2) {
    errors.push('Book title must be at least 2 characters.')
  }
  if (reason.length < SUGGESTION_REASON_MIN_LENGTH) {
    errors.push(`Reason must be at least ${SUGGESTION_REASON_MIN_LENGTH} characters.`)
  }
  if (reason.length > SUGGESTION_REASON_MAX_LENGTH) {
    errors.push(`Reason cannot exceed ${SUGGESTION_REASON_MAX_LENGTH} characters.`)
  }

  return { valid: errors.length === 0, errors }
}

export function computeBatchCompletionPercent(
  lines: Array<{ qty_ordered: number; qty_received: number }>,
): number {
  const ordered = lines.reduce((sum, line) => sum + Math.max(0, Number(line.qty_ordered) || 0), 0)
  if (ordered === 0) return 0
  const received = lines.reduce((sum, line) => sum + Math.max(0, Number(line.qty_received) || 0), 0)
  return Math.min(100, Math.round((received / ordered) * 100))
}
