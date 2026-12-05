import { formatDateTime } from '../../../lib/dateFormat'
import { formatVnd } from '../catalog/cartHelpers'
import { getPickupQrMatrix } from '../catalog/CatalogIcons'

export const RECEIPT_LABELS = {
  loan_checkout: 'Book loan checkout',
  borrow_fee: 'Borrow fee payment',
  premium_fee: 'Premium loan fee',
  membership: 'Premium membership',
  fine: 'Fine payment',
  overdue_fine: 'Overdue fine payment',
  damage: 'Damage fee payment',
  damage_fee: 'Damage fee payment',
  loss: 'Lost item payment',
  loss_fee: 'Lost item payment',
  reversal: 'Payment reversal',
  manual: 'Library payment',
}

export function receiptLabel(receipt) {
  if (receipt?.title) return receipt.title
  return RECEIPT_LABELS[receipt?.type] || 'Library transaction'
}

export function receiptMethod(method) {
  const methods = {
    free: 'Free (Standard Loan)',
    cash: 'Cash',
    card: 'Credit / Debit Card',
    transfer: 'Bank transfer',
    counter: 'Cash at Counter',
    mobile_banking: 'Mobile Banking',
    online: 'Online payment',
    ewallet: 'E-wallet',
  }
  return methods[method] || method || '—'
}

export function receiptHasQr(receipt) {
  if (!receipt) return false
  return Boolean(
    receipt.pickup_code
    || receipt.type === 'loan_checkout'
    || receipt.type === 'borrow_fee'
    || receipt.type === 'premium_fee'
    || receipt.ref_type === 'loan_item',
  )
}

export function receiptQrValue(receipt) {
  if (!receipt) return 'RECEIPT'
  if (receipt.pickup_code) return `RSH-${receipt.pickup_code}`
  return receipt.number || receipt.id?.slice(0, 8).toUpperCase() || 'RECEIPT'
}

export function buildReceiptRows(receipt, patronName) {
  const hasQr = receiptHasQr(receipt)
  const refId = receipt.reference_id || receiptQrValue(receipt)
  const amount = Number(receipt.amount || 0)

  const rows = [
    { label: 'Reference ID', value: refId },
    { label: 'Timestamp', value: formatDateTime(receipt.created_at) },
    { label: 'Patron', value: patronName || 'Library Patron' },
    { label: 'Transaction', value: receiptLabel(receipt) },
  ]
  if (hasQr) {
    rows.push({ label: 'Pickup Location', value: 'Main Library Circulation Desk' })
  }
  if (receipt.receipt_number && receipt.receipt_number !== refId) {
    rows.push({ label: 'Receipt No.', value: receipt.receipt_number })
  }
  if (receipt.notes) {
    rows.push({ label: 'Details', value: receipt.notes })
  }
  if (amount === 0 && (receipt.type === 'loan_checkout' || receipt.method === 'free')) {
    rows.push({ label: 'Payment', value: 'Free (Standard Loan)' })
  } else {
    rows.push({ label: 'Payment Method', value: receiptMethod(receipt.method) })
    rows.push({ label: 'Amount Paid', value: formatVnd(amount) })
  }
  return rows
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/)
  const lines = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else if (!current) {
      let chunk = ''
      for (const ch of word) {
        if (ctx.measureText(chunk + ch).width <= maxWidth) {
          chunk += ch
        } else {
          if (chunk) lines.push(chunk)
          chunk = ch
        }
      }
      current = chunk
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines.length > 0 ? lines : ['']
}

/**
 * Renders the checkout-style receipt screen to a high-DPI PNG and downloads it.
 */
export async function downloadReceiptPng({ receipt, patronName }) {
  if (!receipt) return
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready
    } catch {
      // ignore font loading errors
    }
  }

  const hasQr = receiptHasQr(receipt)
  const qrValue = receiptQrValue(receipt)
  const displayCode = receipt.pickup_code || qrValue
  const isCounterPending = receipt.is_counter_pending === true
  const heading = isCounterPending ? 'Request Confirmed' : 'Transaction Completed'
  const subtitle = isCounterPending
    ? `Awaiting counter payment of ${formatVnd(receipt.amount || 0)} at the circulation desk.`
    : hasQr
      ? 'Show this pickup QR at the circulation desk.'
      : 'Keep this receipt for your records.'
  const rows = buildReceiptRows(receipt, patronName)

  const width = 460
  const padX = 28
  const cardX = padX
  const cardW = width - padX * 2
  const cardPadX = 20
  const fontFamily = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'

  const scratch = document.createElement('canvas').getContext('2d')
  scratch.font = `400 13.5px ${fontFamily}`
  const subtitleLines = wrapText(scratch, subtitle, cardW - 24)

  scratch.font = `600 13px ${fontFamily}`
  const measuredRows = rows.map((row) => {
    const labelWidth = scratch.measureText(row.label).width
    const maxValueWidth = Math.max(140, cardW - cardPadX * 2 - labelWidth - 18)
    const lines = wrapText(scratch, row.value, maxValueWidth)
    const rowHeight = Math.max(20, lines.length * 18) + 14
    return { ...row, lines, rowHeight }
  })

  const qrSectionHeight = hasQr ? 248 : 0
  const cardHeaderHeight = 36
  const cardBodyHeight = measuredRows.reduce((sum, r) => sum + r.rowHeight, 0)
  const cardHeight = 18 + cardHeaderHeight + cardBodyHeight + 10

  const topSectionHeight = 36 + 68 + 18 + 28 + 8 + subtitleLines.length * 20 + 22
  const totalHeight = topSectionHeight + qrSectionHeight + cardHeight + 48

  const dpr = 2
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(totalHeight * dpr)
  const ctx = canvas.getContext('2d')
  ctx.scale(dpr, dpr)

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, totalHeight)

  const centerX = width / 2
  let y = 36
  ctx.beginPath()
  ctx.arc(centerX, y + 34, 34, 0, Math.PI * 2)
  ctx.fillStyle = '#dce8de'
  ctx.fill()

  ctx.strokeStyle = '#3f6a47'
  ctx.lineWidth = 2.6
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.arc(centerX, y + 34, 15, 0, Math.PI * 2)
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(centerX - 6, y + 34.5)
  ctx.lineTo(centerX - 1.5, y + 39)
  ctx.lineTo(centerX + 6.5, y + 30)
  ctx.stroke()

  y += 68 + 20

  ctx.fillStyle = '#241e19'
  ctx.font = `700 22px ${fontFamily}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  ctx.fillText(heading, centerX, y)
  y += 30

  ctx.fillStyle = '#6e665e'
  ctx.font = `400 13.5px ${fontFamily}`
  for (const line of subtitleLines) {
    ctx.fillText(line, centerX, y)
    y += 20
  }
  y += 20

  if (hasQr) {
    const qrBoxW = 220
    const qrBoxH = 224
    const qrBoxX = centerX - qrBoxW / 2
    drawRoundedRect(ctx, qrBoxX, y, qrBoxW, qrBoxH, 18)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.strokeStyle = '#ede6db'
    ctx.lineWidth = 1
    ctx.stroke()

    const matrix = getPickupQrMatrix(qrValue)
    const gridSize = matrix.length
    const qrSize = 154
    const cell = qrSize / gridSize
    const qrStartX = centerX - qrSize / 2
    const qrStartY = y + 18

    ctx.fillStyle = '#18120e'
    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        if (matrix[r][c]) {
          ctx.fillRect(
            qrStartX + c * cell,
            qrStartY + r * cell,
            Math.ceil(cell),
            Math.ceil(cell),
          )
        }
      }
    }

    ctx.fillStyle = '#6e472a'
    ctx.font = `700 14px ${fontFamily}`
    ctx.textAlign = 'center'
    ctx.fillText(displayCode, centerX, qrStartY + qrSize + 14)

    y += qrBoxH + 24
  }

  drawRoundedRect(ctx, cardX, y, cardW, cardHeight, 16)
  ctx.fillStyle = '#f5efe6'
  ctx.fill()
  ctx.strokeStyle = '#e8dfd1'
  ctx.lineWidth = 1
  ctx.stroke()

  let cy = y + 18
  ctx.textAlign = 'left'
  ctx.fillStyle = '#241e19'
  ctx.font = `700 14px ${fontFamily}`
  ctx.fillText('Receipt', cardX + cardPadX, cy)
  cy += 26

  ctx.strokeStyle = '#e2d7c7'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(cardX + cardPadX, cy)
  ctx.lineTo(cardX + cardW - cardPadX, cy)
  ctx.stroke()
  cy += 10

  measuredRows.forEach((row, index) => {
    ctx.textAlign = 'left'
    ctx.fillStyle = '#7c736a'
    ctx.font = `400 13px ${fontFamily}`
    ctx.fillText(row.label, cardX + cardPadX, cy + 2)

    ctx.textAlign = 'right'
    ctx.fillStyle = '#241e19'
    ctx.font = `600 13px ${fontFamily}`
    row.lines.forEach((line, li) => {
      ctx.fillText(line, cardX + cardW - cardPadX, cy + 2 + li * 18)
    })

    cy += row.rowHeight
    if (index < measuredRows.length - 1) {
      ctx.save()
      ctx.setLineDash([4, 4])
      ctx.strokeStyle = '#e2d7c7'
      ctx.beginPath()
      ctx.moveTo(cardX + cardPadX, cy - 6)
      ctx.lineTo(cardX + cardW - cardPadX, cy - 6)
      ctx.stroke()
      ctx.restore()
    }
  })

  ctx.textAlign = 'center'
  ctx.fillStyle = '#9b9187'
  ctx.font = `500 11.5px ${fontFamily}`
  ctx.fillText('ShelfHelp Library', centerX, y + cardHeight + 18)

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) return

  const safeName = String(receipt.reference_id || qrValue).replace(/[^a-zA-Z0-9_-]/g, '_')
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `receipt-${safeName}.png`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
