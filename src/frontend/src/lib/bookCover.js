import { supabase } from './supabase'

/**
 * Resolves a book's `cover_path` into a renderable image URL.
 * Supports external http(s) URLs, data/blob/root-relative URLs, and relative
 * paths stored in the public `covers` Supabase Storage bucket.
 */
export function getBookCoverUrl(path) {
  if (!path || typeof path !== 'string') return null
  const trimmed = path.trim()
  if (!trimmed) return null
  if (/^(https?:|data:|blob:|\/)/i.test(trimmed)) return trimmed
  return supabase.storage.from('covers').getPublicUrl(trimmed).data.publicUrl
}
