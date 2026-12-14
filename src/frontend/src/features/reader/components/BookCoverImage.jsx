import { useState } from 'react'
import { getBookCoverUrl } from '../../../lib/bookCover'

/**
 * Renders a book cover image resolved via `getBookCoverUrl` (handling both
 * external URLs and Supabase `covers` bucket paths) and falls back cleanly
 * if no cover is stored or the image fails to load.
 */
export function BookCoverImage({
  coverPath,
  alt = '',
  className,
  style,
  fallback = null,
  onClick,
  loading = 'lazy',
}) {
  const url = getBookCoverUrl(coverPath)
  const [failedUrl, setFailedUrl] = useState(null)

  if (!url || failedUrl === url) {
    return fallback
  }

  return (
    <img
      src={url}
      alt={alt}
      className={className}
      style={style}
      loading={loading}
      onClick={onClick}
      onError={() => setFailedUrl(url)}
    />
  )
}
