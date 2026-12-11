#!/usr/bin/env node
/**
 * ShelfHelp — Demo Condition & Write-Off Evidence Photo Uploader
 *
 * Uploads real book condition / damage photos into the private `evidence`
 * Supabase Storage bucket and attaches them to:
 *   1. Student F's W4 overdue loan (`d5000001-0000-4000-8000-000000000003`)
 *      -> `condition_out_media` (baseline checkout photos for W4 damaged return)
 *   2. Draft demo write-off slips (`WO-2026-D001`, `WO-2026-D002`)
 *      -> `writeoff_slips.photos`
 *
 * Looks for images in `src/scripts/demo-media/` (or the repo root as fallback):
 *   - demo-checkout-good-1.{jpg,jpeg,png,webp}
 *   - demo-checkout-good-2.{jpg,jpeg,png,webp}
 *   - demo-writeoff-damaged-1.{jpg,jpeg,png,webp}
 *   - demo-writeoff-damaged-2.{jpg,jpeg,png,webp}
 *
 * Usage:
 *   npm run seed:demo:media
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(__dirname, '..', '..')
const mediaDir = join(__dirname, 'demo-media')

const SUPABASE_URL = (process.env.SUPABASE_URL || 'http://127.0.0.1:55321').replace(/\/+$/, '')

function resolveServiceRoleKey() {
  const fromEnv = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY || '').trim()
  if (fromEnv) return fromEnv
  try {
    const out = execFileSync('npx', ['supabase', 'status', '--workdir', 'src', '-o', 'env'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const match = out.match(/SERVICE_ROLE_KEY="?([^"\r\n]+)"?/)
    if (match) return match[1].trim()
  } catch {
    // Ignore fallback error
  }
  throw new Error('Could not resolve SUPABASE_SERVICE_ROLE_KEY. Ensure local Supabase is running or set SUPABASE_SERVICE_ROLE_KEY.')
}

function findMediaFile(baseName) {
  const exts = ['.jpg', '.jpeg', '.png', '.webp']
  for (const dir of [mediaDir, repoRoot]) {
    for (const ext of exts) {
      const candidate = join(dir, `${baseName}${ext}`)
      if (existsSync(candidate)) return candidate
    }
  }
  return null
}

function mimeFor(filePath) {
  const ext = extname(filePath).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.webp') return 'image/webp'
  return 'image/jpeg'
}

async function uploadEvidence(serviceKey, storagePath, localPath) {
  const bytes = readFileSync(localPath)
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/evidence/${storagePath}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      'Content-Type': mimeFor(localPath),
      'x-upsert': 'true',
    },
    body: bytes,
  })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`Upload failed for ${storagePath} (${res.status}): ${body}`)
  }
  return storagePath
}

async function patchRest(serviceKey, table, filterQuery, payload) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${filterQuery}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`PATCH ${table} failed (${res.status}): ${body}`)
  }
  return res.json()
}

async function main() {
  const specs = [
    { key: 'checkout1', base: 'demo-checkout-good-1', dest: 'demo/checkout-good-1' },
    { key: 'checkout2', base: 'demo-checkout-good-2', dest: 'demo/checkout-good-2' },
    { key: 'writeoff1', base: 'demo-writeoff-damaged-1', dest: 'demo/writeoff-damaged-1' },
    { key: 'writeoff2', base: 'demo-writeoff-damaged-2', dest: 'demo/writeoff-damaged-2' },
  ]

  const found = {}
  const missing = []
  for (const s of specs) {
    const file = findMediaFile(s.base)
    if (file) {
      found[s.key] = { ...s, file, storagePath: `${s.dest}${extname(file).toLowerCase()}` }
    } else {
      missing.push(`${s.base}.{jpg,png,webp}`)
    }
  }

  if (Object.keys(found).length === 0) {
    console.log('No demo evidence images found in src/scripts/demo-media/ or repo root.')
    console.log('Expected filenames:', missing.join(', '))
    process.exit(0)
  }

  const serviceKey = resolveServiceRoleKey()
  const uploaded = {}
  for (const [k, item] of Object.entries(found)) {
    uploaded[k] = await uploadEvidence(serviceKey, item.storagePath, item.file)
    console.log(`Uploaded ${item.file} -> evidence/${item.storagePath}`)
  }

  const checkoutPaths = [uploaded.checkout1, uploaded.checkout2].filter(Boolean)
  if (checkoutPaths.length > 0) {
    await patchRest(
      serviceKey,
      'loan_items',
      'id=eq.d5000001-0000-4000-8000-000000000003',
      { condition_out_media: checkoutPaths },
    )
    console.log(`Attached ${checkoutPaths.length} checkout photo(s) to Student F Loan 1.`)
  }

  const writeoffPaths = [uploaded.writeoff1, uploaded.writeoff2].filter(Boolean)
  if (writeoffPaths.length > 0) {
    await patchRest(
      serviceKey,
      'writeoff_slips',
      'number=eq.WO-2026-D003&status=eq.draft',
      { photos: writeoffPaths },
    )
    console.log(`Uploaded ${writeoffPaths.length} write-off damage photo(s) into evidence bucket (referenced by all damaged_beyond_repair slips & draft WO-2026-D003).`)
  }

  if (missing.length > 0) {
    console.log('Note — optional images not provided yet:', missing.join(', '))
  }
}

main().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
