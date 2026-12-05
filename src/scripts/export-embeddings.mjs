#!/usr/bin/env node
/**
 * Export populated book embeddings from `public.books` into a deterministic
 * SQL seed file (`src/supabase/seed_embeddings.sql`) so every developer machine
 * and `npm run db:reset` gets precomputed embeddings without calling Gemini.
 *
 * Required environment variables (loaded automatically from local .env files):
 *   - SUPABASE_URL (defaults to http://127.0.0.1:55321)
 *   - SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_KEY / SERVICE_ROLE_KEY)
 *
 * Usage:
 *   npm run export:embeddings
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(__dirname, '..', '..')
const outputPath = join(repoRoot, 'src', 'supabase', 'seed_embeddings.sql')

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

if (!SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_SERVICE_ROLE_KEY (and could not read SERVICE_ROLE_KEY from `supabase status`)')
  process.exit(1)
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

async function fetchEmbeddedBooks() {
  const select = 'isbn13,embedding,embedding_hash,embedding_model'
  const url = `${SUPABASE_URL}/rest/v1/books?select=${encodeURIComponent(select)}&embedding=not.is.null&isbn13=not.is.null&order=isbn13.asc&limit=1000`
  const res = await fetch(url, {
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
    },
  })
  if (!res.ok) {
    throw new Error(`Failed to fetch embedded books (${res.status}): ${await res.text()}`)
  }
  return await res.json()
}

async function main() {
  const rows = await fetchEmbeddedBooks()
  if (rows.length === 0) {
    console.error('No embedded books found in public.books. Run `npm run backfill:embeddings` first.')
    process.exit(1)
  }

  const lines = [
    '-- =============================================================================',
    '-- ShelfHelp — Precomputed Book Embeddings Seed (auto-generated)',
    '-- Regenerate with: npm run backfill:embeddings && npm run export:embeddings',
    '-- =============================================================================',
    'begin;',
    '',
  ]

  for (const row of rows) {
    const embeddingLiteral =
      typeof row.embedding === 'string' ? row.embedding : `[${row.embedding.join(',')}]`
    const hashExpr = row.embedding_hash ? sqlString(row.embedding_hash) : 'null'
    const modelExpr = row.embedding_model ? sqlString(row.embedding_model) : 'null'

    lines.push(
      `update public.books set embedding = ${sqlString(embeddingLiteral)}::vector(1536), embedding_hash = ${hashExpr}, embedding_model = ${modelExpr} where isbn13 = ${sqlString(row.isbn13)};`,
    )
  }

  lines.push('', 'commit;', '')

  writeFileSync(outputPath, lines.join('\n'), 'utf8')
  console.log(`Exported ${rows.length} book embedding(s) to src/supabase/seed_embeddings.sql`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
