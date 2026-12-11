#!/usr/bin/env node
/**
 * ShelfHelp — One-time Real Book Catalog Fetcher (Open Library API)
 *
 * Fetches 191 real books (116 English + 75 Vietnamese) across the exact 6
 * ShelfHelp categories, validates EAN-13 ISBNs, checks live cover image URLs,
 * enforces all pgTAP/E2E test guards (no 'hoa', 'dune', 'brief history', or
 * trailing ' Book'), and writes `src/scripts/real-books-catalog.json`.
 *
 * Usage:
 *   node src/scripts/fetch-real-books.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const OUTPUT_PATH = path.join(__dirname, 'real-books-catalog.json')

const EXISTING_ISBN13 = new Set([
  '9780132350884',
  '9786040000001',
  '9786040000002',
  '9786040000003',
  '9780465050659',
  '9780735211292',
  '9780441172719',
  '9780553380163',
  '9780262046305',
])

const EXISTING_TITLES_LOWER = new Set([
  'clean code',
  'hóa học đại cương',
  'họa tiết dân tộc',
  'hoa văn việt nam',
  'the design of everyday things',
  'atomic habits',
  'dune',
  'a brief history of time',
  'introduction to algorithms',
])

function stripDiacritics(input) {
  return String(input || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
}

function validateIsbn13(isbn) {
  if (!/^(978|979)\d{10}$/.test(isbn)) return false
  let sum = 0
  for (let i = 0; i < 12; i += 1) {
    const d = Number(isbn[i])
    sum += i % 2 === 0 ? d : d * 3
  }
  return (10 - (sum % 10)) % 10 === Number(isbn[12])
}

function cleanText(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function isSafeForTests(title, authors, keywords) {
  const t = cleanText(title)
  if (!t || t.length < 3 || t.length > 110) return false
  const lower = t.toLowerCase()
  if (EXISTING_TITLES_LOWER.has(lower)) return false
  if (/\bbook$/i.test(t)) return false
  if (lower.includes('dune') || lower.includes('brief history')) return false
  const searchable = [t, ...authors, ...keywords].join(' ')
  if (stripDiacritics(searchable).includes('hoa')) return false
  return true
}

function extractKeywords(text, fallback) {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'your', 'about',
    'introduction', 'guide', 'practical', 'modern', 'principles', 'handbook',
    'cua', 'cho', 'voi', 'trong', 'nhung', 'mot', 'cac', 'giao', 'trinh', 'nhap', 'mon', 'tap',
  ])
  const words = cleanText(text)
    .toLowerCase()
    .split(/[^a-z0-9àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]+/i)
    .filter((w) => w.length >= 3 && !stop.has(stripDiacritics(w)) && !stripDiacritics(w).includes('hoa'))
  const uniq = []
  for (const w of words) {
    if (!uniq.includes(w)) uniq.push(w)
    if (uniq.length >= 5) break
  }
  for (const fb of fallback) {
    if (!uniq.includes(fb) && !stripDiacritics(fb).includes('hoa')) uniq.push(fb)
    if (uniq.length >= 5) break
  }
  return uniq.slice(0, 5)
}

async function checkImageAlive(url) {
  if (!url) return false
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    const res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: controller.signal })
    clearTimeout(timer)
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

async function fetchOpenLibraryQuery(query, langCode, limit = 80, page = 1) {
  const params = new URLSearchParams({
    q: query,
    language: langCode,
    limit: String(limit),
    page: String(page),
    fields: 'title,author_name,isbn,publisher,first_publish_year,number_of_pages_median,subject,cover_i,language,first_sentence',
  })
  const url = `https://openlibrary.org/search.json?${params.toString()}`
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'ShelfHelpSeedBot/1.0' } })
    if (!res.ok) return []
    const json = await res.json()
    return Array.isArray(json.docs) ? json.docs : []
  } catch {
    return []
  }
}

const TARGETS = [
  {
    category: 'Computer Science',
    enTarget: 22,
    viTarget: 14,
    defaultField: 'Software Engineering',
    fallbackKeywords: ['programming', 'software', 'computing', 'systems'],
    enQueries: [
      'computer science software engineering',
      'algorithms data structures programming',
      'machine learning artificial intelligence databases',
      'operating systems computer networks cybersecurity',
    ],
    viQueries: [
      'lập trình',
      'máy tính',
      'công nghệ thông tin',
      'phần mềm',
      'tin học',
      'dữ liệu',
      'kỹ thuật',
    ],
  },
  {
    category: 'Science',
    enTarget: 21,
    viTarget: 13,
    defaultField: 'Physics',
    fallbackKeywords: ['science', 'physics', 'mathematics', 'research'],
    enQueries: [
      'quantum physics astrophysics cosmology',
      'mathematics calculus linear algebra statistics',
      'neuroscience cognitive science probability',
      'relativity astronomy universe',
    ],
    viQueries: [
      'vật lý',
      'toán học',
      'vũ trụ',
      'thiên văn',
      'thống kê',
      'giải tích',
      'đại số',
    ],
  },
  {
    category: 'Non-Fiction',
    enTarget: 21,
    viTarget: 13,
    defaultField: 'History',
    fallbackKeywords: ['non-fiction', 'history', 'economics', 'society'],
    enQueries: [
      'economics behavioral psychology decision making',
      'world history leadership management strategy',
      'philosophy ethics sociology biography',
      'entrepreneurship innovation productivity',
    ],
    viQueries: [
      'kinh tế',
      'lịch sử',
      'tâm lý',
      'triết học',
      'quản trị',
      'kỹ năng',
      'tài chính',
    ],
  },
  {
    category: 'Fiction',
    enTarget: 20,
    viTarget: 13,
    defaultField: 'Literary Fiction',
    fallbackKeywords: ['fiction', 'novel', 'literature', 'story'],
    enQueries: [
      'classic literature novel',
      'science fiction fantasy mystery',
      'contemporary literary fiction',
      'historical novel short stories',
    ],
    viQueries: [
      'tiểu thuyết',
      'truyện ngắn',
      'văn học',
      'truyện dài',
      'trinh thám',
      'nguyễn nhật ánh',
    ],
  },
  {
    category: 'Natural Sciences',
    enTarget: 17,
    viTarget: 11,
    defaultField: 'Biology',
    fallbackKeywords: ['biology', 'ecology', 'chemistry', 'nature'],
    enQueries: [
      'biology evolution genetics',
      'ecology botany wildlife',
      'chemistry biochemistry molecules',
      'geology earth oceanography climate',
      'darwin origin species nature',
    ],
    viQueries: [
      'sinh học',
      'thiên nhiên',
      'môi trường',
      'địa lý',
      'động vật',
      'thực vật',
      'y học',
      'sức khỏe',
    ],
  },
  {
    category: 'Arts',
    enTarget: 15,
    viTarget: 11,
    defaultField: 'Design',
    fallbackKeywords: ['arts', 'design', 'architecture', 'visual'],
    enQueries: [
      'graphic design typography architecture',
      'art history painting photography',
      'cinema film music theory illustration',
      'industrial design visual arts',
    ],
    viQueries: [
      'nghệ thuật',
      'kiến trúc',
      'âm nhạc',
      'mỹ thuật',
      'nhiếp ảnh',
      'điện ảnh',
      'thiết kế',
      'thơ',
    ],
  },
]

function normalizeOpenLibraryDoc(doc, category, defaultField, language, fallbackKeywords) {
  const title = cleanText(doc?.title)
  const authors = Array.isArray(doc?.author_name) ? doc.author_name.map(cleanText).filter(Boolean).slice(0, 3) : []
  if (!title || authors.length === 0) return null

  const isbns = Array.isArray(doc?.isbn) ? doc.isbn : []
  const isbn13 = isbns
    .map((x) => String(x).replace(/[^0-9]/g, ''))
    .find((x) => validateIsbn13(x))
  if (!isbn13) return null

  if (language === 'Vietnamese') {
    const langs = Array.isArray(doc?.language) ? doc.language : []
    const hasViChars = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(title)
    if (!langs.includes('vie') && !hasViChars) return null
    // Prefer genuine Vietnamese titles (with diacritics) so catalog looks authentically Vietnamese
    if (!hasViChars) return null
  } else {
    const langs = Array.isArray(doc?.language) ? doc.language : []
    if (langs.length > 0 && !langs.includes('eng')) return null
    // Keep English titles in Latin script
    if (/[^\u0000-\u024F\u2000-\u206F]/.test(title)) return null
  }

  const coverUrl = doc.cover_i
    ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`
    : `https://covers.openlibrary.org/b/isbn/${isbn13}-L.jpg?default=false`

  const year = Number(doc.first_publish_year) >= 1950 && Number(doc.first_publish_year) <= 2026
    ? Number(doc.first_publish_year)
    : 2016
  const pages = Number(doc.number_of_pages_median) >= 60 && Number(doc.number_of_pages_median) <= 1800
    ? Number(doc.number_of_pages_median)
    : 304
  const publisher = (Array.isArray(doc.publisher) && cleanText(doc.publisher[0])) ||
    (language === 'Vietnamese' ? 'NXB Tổng hợp TP.HCM' : 'Academic Press')
  const subjects = Array.isArray(doc.subject) ? doc.subject.slice(0, 6).map(cleanText).filter(Boolean) : []
  const field = subjects.find((s) => s.length >= 4 && s.length <= 40 && !stripDiacritics(s).includes('hoa')) || defaultField
  const keywords = extractKeywords(`${title} ${subjects.join(' ')}`, fallbackKeywords)

  const firstSentence = Array.isArray(doc.first_sentence)
    ? cleanText(doc.first_sentence[0])
    : cleanText(doc.first_sentence)

  if (!isSafeForTests(title, authors, keywords)) return null

  return {
    title,
    authors,
    isbn13,
    publisher: publisher.slice(0, 80),
    year,
    pages,
    language,
    category,
    field: field.slice(0, 60),
    keywords,
    description: firstSentence && firstSentence.length >= 30 ? firstSentence.slice(0, 500) : '',
    cover_path: coverUrl,
    hasCoverId: Boolean(doc.cover_i),
    source: 'open_library',
  }
}

async function collectForBucket(spec, language, targetCount, usedIsbns, usedTitles) {
  const candidates = []
  const queries = language === 'Vietnamese' ? spec.viQueries : spec.enQueries
  const langCode = language === 'Vietnamese' ? 'vie' : 'eng'

  for (const q of queries) {
    if (candidates.length >= targetCount * 4) break
    const docs = await fetchOpenLibraryQuery(q, langCode, 80, 1)
    for (const doc of docs) {
      const book = normalizeOpenLibraryDoc(doc, spec.category, spec.defaultField, language, spec.fallbackKeywords)
      if (!book) continue
      const tl = book.title.toLowerCase()
      if (usedIsbns.has(book.isbn13) || usedTitles.has(tl)) continue
      if (candidates.some((c) => c.isbn13 === book.isbn13 || c.title.toLowerCase() === tl)) continue
      candidates.push(book)
    }
  }

  // Fallback general Vietnamese pool if a niche Vietnamese category needs more titles
  if (language === 'Vietnamese' && candidates.length < targetCount * 2) {
    for (let page = 1; page <= 4 && candidates.length < targetCount * 3; page += 1) {
      const docs = await fetchOpenLibraryQuery('việt nam', 'vie', 100, page)
      for (const doc of docs) {
        const book = normalizeOpenLibraryDoc(doc, spec.category, spec.defaultField, language, spec.fallbackKeywords)
        if (!book) continue
        const tl = book.title.toLowerCase()
        if (usedIsbns.has(book.isbn13) || usedTitles.has(tl)) continue
        if (candidates.some((c) => c.isbn13 === book.isbn13 || c.title.toLowerCase() === tl)) continue
        candidates.push(book)
      }
    }
  }

  // Prioritize candidates with explicit cover_i and first_sentence
  candidates.sort((a, b) => {
    const scoreA = (a.hasCoverId ? 3 : 0) + (a.description ? 1 : 0)
    const scoreB = (b.hasCoverId ? 3 : 0) + (b.description ? 1 : 0)
    return scoreB - scoreA
  })

  const accepted = []
  for (let i = 0; i < candidates.length && accepted.length < targetCount; i += 10) {
    const batch = candidates.slice(i, i + 10)
    const checks = await Promise.all(batch.map(async (b) => {
      if (b.cover_path && (await checkImageAlive(b.cover_path))) {
        return { book: b, alive: true }
      }
      const olFallback = `https://covers.openlibrary.org/b/isbn/${b.isbn13}-L.jpg?default=false`
      if (olFallback !== b.cover_path && (await checkImageAlive(olFallback))) {
        return { book: { ...b, cover_path: olFallback }, alive: true }
      }
      return { book: { ...b, cover_path: null }, alive: false }
    }))
    for (const { book, alive } of checks) {
      if (accepted.length >= targetCount) break
      if (!alive) continue
      const tl = book.title.toLowerCase()
      if (usedIsbns.has(book.isbn13) || usedTitles.has(tl)) continue
      usedIsbns.add(book.isbn13)
      usedTitles.add(tl)
      const { hasCoverId, ...cleanBook } = book
      accepted.push(cleanBook)
    }
  }

  // If still short, accept verified real books without cover image
  if (accepted.length < targetCount) {
    for (const book of candidates) {
      if (accepted.length >= targetCount) break
      const tl = book.title.toLowerCase()
      if (usedIsbns.has(book.isbn13) || usedTitles.has(tl)) continue
      usedIsbns.add(book.isbn13)
      usedTitles.add(tl)
      const { hasCoverId, ...cleanBook } = book
      accepted.push({ ...cleanBook, cover_path: null })
    }
  }

  console.log(`  [${spec.category}] ${language}: ${accepted.length}/${targetCount} (with covers: ${accepted.filter((b) => b.cover_path).length})`)
  return accepted
}

async function main() {
  const usedIsbns = new Set(EXISTING_ISBN13)
  const usedTitles = new Set(EXISTING_TITLES_LOWER)
  const allBooks = []

  console.log('Fetching 191 real books from Open Library...')
  for (const spec of TARGETS) {
    const enBooks = await collectForBucket(spec, 'English', spec.enTarget, usedIsbns, usedTitles)
    const viBooks = await collectForBucket(spec, 'Vietnamese', spec.viTarget, usedIsbns, usedTitles)
    allBooks.push(...enBooks, ...viBooks)
  }

  const withCovers = allBooks.filter((b) => b.cover_path).length
  console.log(`\nTotal collected: ${allBooks.length}/191 | With live covers: ${withCovers}/${allBooks.length}`)

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(allBooks, null, 2) + '\n', 'utf8')
  console.log(`Saved to ${OUTPUT_PATH}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
