#!/usr/bin/env node
/**
 * One-time / on-demand book embedding backfill script (FR-AI-02, EC-22).
 *
 * Embeds every book in `public.books` where `embedding is null` or
 * `embedding_model` differs from the active Gemini embedding model.
 *
 * Required environment variables:
 *   - SUPABASE_URL (defaults to http://127.0.0.1:55321)
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - GEMINI_API_KEY
 * Optional:
 *   - GEMINI_EMBEDDING_MODEL (defaults to gemini-embedding-001)
 *   - BACKFILL_FORCE=1 (re-embed all books regardless of existing hash/model)
 *
 * Usage:
 *   npm run backfill:embeddings
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(__dirname, '..', '..')

/** Load key=value pairs from local .env files without overwriting existing process.env vars. */
function loadLocalEnvFiles() {
  const candidates = [
    join(repoRoot, 'src', 'supabase', '.env.local'),
    join(repoRoot, 'src', 'supabase', '.env'),
    join(repoRoot, '.env.local'),
    join(repoRoot, '.env'),
  ]
  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue
    const content = readFileSync(filePath, 'utf8')
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#')) continue
      const eq = line.indexOf('=')
      if (eq <= 0) continue
      const key = line.slice(0, eq).trim()
      let val = line.slice(eq + 1).trim()
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1)
      }
      if (!(key in process.env) || !process.env[key]) {
        process.env[key] = val
      }
    }
  }
}

loadLocalEnvFiles()

function resolveLocalServiceRoleKey() {
  const fromEnv = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || '').trim()
  if (fromEnv) return fromEnv
  try {
    const isWin = process.platform === 'win32'
    const out = execFileSync(
      isWin ? 'cmd.exe' : 'supabase',
      isWin ? ['/d', '/s', '/c', 'supabase', 'status', '--workdir', 'src', '-o', 'env'] : ['status', '--workdir', 'src', '-o', 'env'],
      { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
    const match = out.match(/^SERVICE_ROLE_KEY=["']?([^"'\r\n]+)["']?$/m)
    return match ? match[1].trim() : ''
  } catch {
    return ''
  }
}

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.API_URL || 'http://127.0.0.1:55321').replace(/\/$/, '')
const SERVICE_ROLE_KEY = resolveLocalServiceRoleKey()
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim()
const EMBEDDING_MODEL = (process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001').trim()
const FORCE = process.env.BACKFILL_FORCE === '1'
const EMBEDDING_DIMENSIONS = 1536

if (!SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}
if (!GEMINI_API_KEY) {
  console.error('Missing GEMINI_API_KEY')
  process.exit(1)
}

function buildBookEmbeddingText(book) {
  const parts = []
  if (book.title?.trim()) parts.push(`Title: ${book.title.trim()}`)
  const authors = Array.isArray(book.authors) ? book.authors.map((a) => String(a || '').trim()).filter(Boolean) : []
  if (authors.length) parts.push(`Authors: ${authors.join(', ')}`)
  if (book.category?.trim()) parts.push(`Category: ${book.category.trim()}`)
  if (book.field?.trim()) parts.push(`Field: ${book.field.trim()}`)
  if (book.language?.trim()) parts.push(`Language: ${book.language.trim()}`)
  const keywords = Array.isArray(book.keywords) ? book.keywords.map((k) => String(k || '').trim()).filter(Boolean) : []
  if (keywords.length) parts.push(`Keywords: ${keywords.join(', ')}`)
  if (book.description?.trim()) parts.push(`Description: ${book.description.trim()}`)
  if (book.toc?.trim()) parts.push(`Table of Contents: ${book.toc.trim()}`)
  return parts.join('\n')
}

function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function toPgVectorLiteral(values) {
  return `[${values.map((n) => (Number.isFinite(n) ? Number(n.toFixed(6)) : 0)).join(',')}]`
}

async function fetchBooksToEmbed() {
  const select = 'id,title,authors,description,toc,category,field,language,keywords,embedding_hash,embedding_model'
  const url = `${SUPABASE_URL}/rest/v1/books?select=${encodeURIComponent(select)}&order=added_at.asc&limit=1000`
  const res = await fetch(url, {
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
    },
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch books (${res.status}): ${await res.text()}`)
  }
  const books = await res.json()
  return books.filter((b) => FORCE || !b.embedding_hash || b.embedding_model !== EMBEDDING_MODEL)
}

async function embedDocument(text) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(EMBEDDING_MODEL)}:embedContent?key=${encodeURIComponent(GEMINI_API_KEY)}`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: `models/${EMBEDDING_MODEL}`,
      content: { parts: [{ text }] },
      taskType: 'RETRIEVAL_DOCUMENT',
      outputDimensionality: EMBEDDING_DIMENSIONS,
    }),
  })
  if (!res.ok) {
    throw new Error(`Gemini embedContent failed (${res.status}): ${await res.text()}`)
  }
  const data = await res.json()
  const values = data?.embedding?.values
  if (!Array.isArray(values) || values.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`Unexpected embedding vector length: ${values?.length}`)
  }
  return values
}

async function saveEmbedding(bookId, vector, hash) {
  const url = `${SUPABASE_URL}/rest/v1/rpc/rpc_update_book_embedding`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      p_book_id: bookId,
      p_embedding: toPgVectorLiteral(vector),
      p_embedding_hash: hash,
      p_embedding_model: EMBEDDING_MODEL,
    }),
  })
  if (!res.ok) {
    throw new Error(`rpc_update_book_embedding failed (${res.status}): ${await res.text()}`)
  }
}

async function main() {
  const books = await fetchBooksToEmbed()
  console.log(`Found ${books.length} book(s) to embed with model "${EMBEDDING_MODEL}".`)

  let updated = 0
  let skipped = 0
  let failed = 0

  for (const book of books) {
    const text = buildBookEmbeddingText(book)
    if (!text) {
      skipped++
      continue
    }
    const hash = sha256Hex(text)
    if (!FORCE && book.embedding_hash === hash && book.embedding_model === EMBEDDING_MODEL) {
      skipped++
      continue
    }

    try {
      const vector = await embedDocument(text)
      await saveEmbedding(book.id, vector, hash)
      updated++
      console.log(`  [${updated}/${books.length}] Embedded: ${book.title}`)
      // Gentle pause to respect free-tier Gemini RPM
      await new Promise((r) => setTimeout(r, 120))
    } catch (err) {
      failed++
      console.error(`  [ERROR] ${book.title} (${book.id}): ${err.message}`)
    }
  }

  console.log(`Done. Updated: ${updated}, Skipped: ${skipped}, Failed: ${failed}`)
  if (failed > 0) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
