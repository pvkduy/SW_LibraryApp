/**
 * Edge Function: lookup-isbn (FR-INV-01, UC-19 step 4)
 *
 * Google Books first, Open Library fallback. A lookup failure is not an error
 * for the form: the client keeps the typed ISBN and falls back to manual entry.
 * Hard failures still return NOT_FOUND so the UI can show its warning banner.
 */
import { fail, handleOptions, json } from '../_shared/http.ts'
import { requireAdmin } from '../_shared/auth.ts'

type IsbnMetadata = {
  title: string
  authors: string[]
  isbn10: string | null
  isbn13: string | null
  publisher: string | null
  year: number | null
  language: string | null
  category: string | null
  description: string | null
  cover_url: string | null
  source: 'catalog_db' | 'google_books' | 'open_library'
  existing_book_id?: string | null
}

function normalizeIsbn(raw: string): string | null {
  const digits = raw.replace(/[^0-9Xx]/g, '').toUpperCase()
  if (digits.length === 13) return digits
  if (digits.length === 10) return digits
  return null
}

function parseYear(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const match = value.match(/\d{4}/)
  return match ? Number(match[0]) : null
}

async function fetchJson(url: string, timeoutMs = 4000): Promise<any | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

async function verifyImageUrl(url: string, timeoutMs = 3000): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) return false
    const ct = (res.headers.get('content-type') || '').toLowerCase()
    const len = Number(res.headers.get('content-length') || '0')
    if (!ct.startsWith('image/')) return false
    if (len > 0 && len < 800) return false
    return true
  } catch {
    return false
  }
}

async function resolveFallbackCover(isbn: string): Promise<string | null> {
  const candidate = `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(isbn)}-L.jpg?default=false`
  return (await verifyImageUrl(candidate)) ? candidate : null
}

function googleBooksResult(payload: any): IsbnMetadata | null {
  const info = payload?.items?.[0]?.volumeInfo
  if (!info || typeof info.title !== 'string') return null

  const identifiers: Array<{ type?: string; identifier?: string }> = info.industryIdentifiers ?? []
  const isbn13 = identifiers.find((item) => item.type === 'ISBN_13')?.identifier ?? null
  const isbn10 = identifiers.find((item) => item.type === 'ISBN_10')?.identifier ?? null

  return {
    title: info.title,
    authors: Array.isArray(info.authors) ? info.authors.filter((a: unknown) => typeof a === 'string') : [],
    isbn10,
    isbn13,
    publisher: typeof info.publisher === 'string' ? info.publisher : null,
    year: parseYear(info.publishedDate),
    language: typeof info.language === 'string' ? info.language : null,
    category: Array.isArray(info.categories) && typeof info.categories[0] === 'string'
      ? info.categories[0]
      : null,
    description: typeof info.description === 'string' ? info.description : null,
    cover_url: typeof info.imageLinks?.thumbnail === 'string'
      ? info.imageLinks.thumbnail.replace('http://', 'https://')
      : null,
    source: 'google_books',
  }
}

function openLibraryResult(payload: any): IsbnMetadata | null {
  const key = Object.keys(payload ?? {})[0]
  const entry = key ? payload[key] : null
  if (!entry || typeof entry.title !== 'string') return null

  const authors = Array.isArray(entry.authors)
    ? entry.authors.map((a: any) => a?.name).filter((a: unknown) => typeof a === 'string')
    : []
  const publishers = Array.isArray(entry.publishers)
    ? entry.publishers.map((p: any) => p?.name).filter((p: unknown) => typeof p === 'string')
    : []
  const subjects = Array.isArray(entry.subjects)
    ? entry.subjects.map((s: any) => s?.name).filter((s: unknown) => typeof s === 'string')
    : []
  const identifiers = entry.identifiers ?? {}

  return {
    title: entry.title,
    authors,
    isbn10: Array.isArray(identifiers.isbn_10) ? identifiers.isbn_10[0] ?? null : null,
    isbn13: Array.isArray(identifiers.isbn_13) ? identifiers.isbn_13[0] ?? null : null,
    publisher: publishers[0] ?? null,
    year: parseYear(entry.publish_date),
    language: null,
    category: subjects[0] ?? null,
    description: typeof entry.notes === 'string' ? entry.notes : null,
    cover_url: typeof entry.cover?.large === 'string'
      ? entry.cover.large
      : typeof entry.cover?.medium === 'string'
        ? entry.cover.medium
        : null,
    source: 'open_library',
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions()
  if (req.method !== 'POST') return fail('VALIDATION_FAILED', 'Method must be POST')

  const auth = await requireAdmin(req)
  if (auth.errorResponse) return auth.errorResponse

  let body: any
  try {
    body = await req.json()
  } catch {
    return fail('VALIDATION_FAILED', 'Invalid JSON body')
  }

  const raw = typeof body.isbn === 'string' ? body.isbn : ''
  const isbn = normalizeIsbn(raw)
  if (!isbn) {
    return fail('VALIDATION_FAILED', 'Enter a valid 10- or 13-digit ISBN')
  }

  // 0. Check local catalog DB first (ground truth) before calling external APIs
  const { data: existingBook } = await auth.supabaseAdmin
    .from('books')
    .select('id, title, authors, isbn10, isbn13, publisher, year, language, category, description, cover_path')
    .or(isbn.length === 13 ? `isbn13.eq.${isbn}` : `isbn10.eq.${isbn}`)
    .limit(1)
    .maybeSingle()

  if (existingBook) {
    return json({
      success: true,
      data: {
        title: existingBook.title,
        authors: existingBook.authors ?? [],
        isbn10: existingBook.isbn10 ?? (isbn.length === 10 ? isbn : null),
        isbn13: existingBook.isbn13 ?? (isbn.length === 13 ? isbn : null),
        publisher: existingBook.publisher ?? null,
        year: existingBook.year ?? null,
        language: existingBook.language ?? null,
        category: existingBook.category ?? null,
        description: existingBook.description ?? null,
        cover_url: existingBook.cover_path ?? null,
        source: 'catalog_db',
        existing_book_id: existingBook.id,
      },
    })
  }

  // 1. Google Books fallback; preserve caller's exact 13-digit/10-digit ISBN
  const google = googleBooksResult(await fetchJson(
    `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}&maxResults=1`,
  ))
  if (google) {
    const coverUrl = google.cover_url || await resolveFallbackCover(isbn)
    return json({
      success: true,
      data: {
        ...google,
        cover_url: coverUrl,
        isbn13: isbn.length === 13 ? isbn : (google.isbn13 ?? null),
        isbn10: isbn.length === 10 ? isbn : (google.isbn10 ?? null),
      },
    })
  }

  // 2. Open Library fallback; never let community isbn_13[0] overwrite caller's ISBN-13
  const openLibrary = openLibraryResult(await fetchJson(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(isbn)}&format=json&jscmd=data`,
  ))
  if (openLibrary) {
    const coverUrl = openLibrary.cover_url || await resolveFallbackCover(isbn)
    return json({
      success: true,
      data: {
        ...openLibrary,
        cover_url: coverUrl,
        isbn13: isbn.length === 13 ? isbn : (openLibrary.isbn13 ?? null),
        isbn10: isbn.length === 10 ? isbn : (openLibrary.isbn10 ?? null),
      },
    })
  }

  return fail('NOT_FOUND', 'No metadata found for ISBN. Please enter book details manually.')
})
