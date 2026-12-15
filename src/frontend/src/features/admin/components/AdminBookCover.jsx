import { useState } from 'react'
import { getCoverUrl } from '../books/booksUtils'
import { IconBooks } from './AdminIcons'

/**
 * Uniform book cover thumbnail for admin tables and drawers.
 * Renders the actual cover image when available and falls back cleanly
 * to title initials (or a book icon when `fallback="icon"`) if missing or broken.
 */
export function AdminBookCover({
  book,
  coverPath,
  title,
  size = 'sm',
  className = '',
  fallback = 'initials',
  iconSize = 22,
}) {
  const resolvedPath = coverPath ?? book?.cover_path ?? null
  const resolvedTitle = title ?? book?.title ?? ''
  const url = getCoverUrl(resolvedPath)
  const [failedUrl, setFailedUrl] = useState(null)
  const showImage = Boolean(url && failedUrl !== url)

  const initials =
    String(resolvedTitle || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase() || '?'

  const classes = className || `admin-book-cover admin-book-cover-${size}`

  return (
    <div className={classes}>
      {showImage ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          onError={() => setFailedUrl(url)}
        />
      ) : fallback === 'icon' ? (
        <IconBooks size={iconSize} />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  )
}
