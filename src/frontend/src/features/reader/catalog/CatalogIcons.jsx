/* Pure SVG icons matching Figma 002 (Catalog/Detail/Scan) & 004 (Cart/Checkout) */
import { BarcodeFormat, EncodeHintType, QRCodeWriter } from '@zxing/library'

export function ShelfBookLogo({ size = 22, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </svg>
  )
}

export function BellIcon({ size = 19, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  )
}

export function CartIcon({ size = 19, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="21" r="1" />
      <circle cx="20" cy="21" r="1" />
      <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
    </svg>
  )
}

export function SearchIcon({ size = 17, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  )
}

export function BarcodeIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <line x1="7" y1="7" x2="7" y2="17" />
      <line x1="11" y1="7" x2="11" y2="17" />
      <line x1="15" y1="7" x2="15" y2="17" />
      <line x1="17" y1="7" x2="17" y2="17" />
    </svg>
  )
}

export function SlidersIcon({ size = 17, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="1" y1="14" x2="7" y2="14" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="17" y1="16" x2="23" y2="16" />
    </svg>
  )
}

export function BackArrowIcon({ size = 20, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </svg>
  )
}

export function ChevronDownIcon({ size = 16, color = 'currentColor', rotated = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{
        transform: rotated ? 'rotate(180deg)' : 'rotate(0deg)',
        transition: 'transform 0.18s ease',
      }}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  )
}

export function StarIcon({ size = 13, filled = true, color = '#d9822b' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? color : 'none'} stroke={color} strokeWidth="2">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  )
}

export function HeartIcon({ size = 18, filled = false, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      {filled ? (
        <path d="M17.5.917a6.4,6.4,0,0,0-5.5,3.3A6.4,6.4,0,0,0,6.5.917,6.8,6.8,0,0,0,0,7.967c0,6.775,10.956,14.6,11.422,14.932l.578.409.578-.409C13.044,22.569,24,14.742,24,7.967A6.8,6.8,0,0,0,17.5.917Z" />
      ) : (
        <path d="M17.5.917a6.4,6.4,0,0,0-5.5,3.3A6.4,6.4,0,0,0,6.5.917,6.8,6.8,0,0,0,0,7.967c0,6.775,10.956,14.6,11.422,14.932l.578.409.578-.409C13.044,22.569,24,14.742,24,7.967A6.8,6.8,0,0,0,17.5.917ZM12,20.846c-3.253-2.43-10-8.4-10-12.879a4.8,4.8,0,0,1,4.5-5.05A4.8,4.8,0,0,1,11,7.967h2a4.8,4.8,0,0,1,4.5-5.05A4.8,4.8,0,0,1,22,7.967C22,12.448,15.253,18.416,12,20.846Z" />
      )}
    </svg>
  )
}

export function CheckCircleIcon({ size = 20, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="9 12 11.2 14.2 15.5 9.8" />
    </svg>
  )
}

export function CloseXIcon({ size = 19, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  )
}

export function SparklesIcon({ size = 15, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" />
    </svg>
  )
}

export function ReceiptIcon({ size = 17, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <path d="M24,19c0,1.654-1.346,3-3,3v1c0,.552-.447,1-1,1s-1-.448-1-1v-1h-.268c-1.067,0-2.063-.574-2.598-1.499-.277-.478-.113-1.089,.364-1.366,.48-.277,1.091-.113,1.366,.365,.179,.308,.511,.5,.867,.5h2.268c.552,0,1-.449,1-1,0-.378-.271-.698-.644-.76l-3.041-.507c-1.342-.223-2.315-1.373-2.315-2.733,0-1.654,1.346-3,3-3v-1c0-.552,.447-1,1-1s1,.448,1,1v1h.268c1.067,0,2.063,.575,2.598,1.5,.277,.478,.113,1.089-.364,1.366-.481,.276-1.091,.112-1.366-.365-.179-.309-.511-.5-.867-.5h-2.268c-.552,0-1,.449-1,1,0,.378,.271,.698,.644,.76l3.041,.507c1.342,.223,2.315,1.373,2.315,2.733ZM13,8h6.54c-.347-.913-.88-1.753-1.591-2.464l-3.484-3.486c-.712-.711-1.552-1.244-2.465-1.59V7c0,.551,.448,1,1,1Zm3.869,15.637c-.578,.234-1.208,.363-1.869,.363H5c-2.757,0-5-2.243-5-5V5C0,2.243,2.243,0,5,0h4.515c.163,0,.324,.013,.485,.024V7c0,1.654,1.346,3,3,3h4.172c-.045,.127-.082,.257-.11,.391-1.23,.519-2.211,1.518-2.708,2.76-.267-.097-.555-.151-.855-.151H6.5c-1.378,0-2.5,1.122-2.5,2.5v2c0,1.378,1.122,2.5,2.5,2.5h7c.171,0,.338-.017,.499-.05-.01,.54,.127,1.074,.404,1.552,.566,.98,1.444,1.724,2.466,2.136ZM4,6c0,.552,.448,1,1,1h2c.552,0,1-.448,1-1s-.448-1-1-1h-2c-.552,0-1,.448-1,1Zm0,4c0,.552,.448,1,1,1h2c.552,0,1-.448,1-1s-.448-1-1-1h-2c-.552,0-1,.448-1,1Zm2.5,5c-.276,0-.5,.224-.5,.5v2c0,.276,.224,.5,.5,.5h7c.276,0,.5-.224,.5-.5v-2c0-.276-.224-.5-.5-.5H6.5Z" />
    </svg>
  )
}

export function InfoIcon({ size = 16, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <path d="M12,24A12,12,0,1,0,0,12,12.013,12.013,0,0,0,12,24ZM12,5a1.5,1.5,0,1,1-1.5,1.5A1.5,1.5,0,0,1,12,5Zm-1,5h1a2,2,0,0,1,2,2v6a1,1,0,0,1-2,0V12H11a1,1,0,0,1,0-2Z" />
    </svg>
  )
}

export function UserNavIcon({ size = 19, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  )
}

export function LoansNavIcon({ size = 19, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
  )
}

/** Real ISO QR matrix generated from a receipt/pickup code (falls back to deterministic grid if unavailable) */
export function getPickupQrMatrix(value = 'RSH-884021') {
  const text = String(value || 'RSH-884021')
  try {
    const writer = new QRCodeWriter()
    const hints = new Map()
    hints.set(EncodeHintType.MARGIN, 0)
    const bitMatrix = writer.encode(text, BarcodeFormat.QR_CODE, 0, 0, hints)
    const width = bitMatrix.getWidth()
    const height = bitMatrix.getHeight()
    const matrix = []
    for (let r = 0; r < height; r++) {
      const row = []
      for (let c = 0; c < width; c++) {
        row.push(Boolean(bitMatrix.get(c, r)))
      }
      matrix.push(row)
    }
    if (matrix.length > 0) return matrix
  } catch {
    // Fall back to deterministic placeholder grid below
  }

  const gridSize = 21
  let seed = 0
  for (let i = 0; i < text.length; i++) {
    seed = (seed * 31 + text.charCodeAt(i)) >>> 0
  }

  const isFinder = (r, c) =>
    (r < 7 && c < 7) || (r < 7 && c >= gridSize - 7) || (r >= gridSize - 7 && c < 7)

  const finderFilled = (r, c) => {
    const lr = r >= gridSize - 7 ? r - (gridSize - 7) : r
    const lc = c >= gridSize - 7 ? c - (gridSize - 7) : c
    if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true
    if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true
    return false
  }

  const matrix = []
  for (let r = 0; r < gridSize; r++) {
    const row = []
    for (let c = 0; c < gridSize; c++) {
      let filled = false
      if (isFinder(r, c)) {
        filled = finderFilled(r, c)
      } else if (r === 6 || c === 6) {
        filled = (r + c) % 2 === 0
      } else {
        const h = ((r * 37 + c * 73) ^ seed) >>> 0
        filled = (h % 5 === 0 || h % 3 === 1)
      }
      row.push(filled)
    }
    matrix.push(row)
  }
  return matrix
}

/** Crisp scannable SVG QR matrix generated from pickup code (for SuccessWithPickupQR) */
export function PickupQrSvg({ value = 'RSH-884021', size = 164 }) {
  const matrix = getPickupQrMatrix(value)
  const gridSize = matrix.length

  const cells = []
  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      if (matrix[r][c]) {
        cells.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#18120e" />)
      }
    }
  }

  return (
    <svg width={size} height={size} viewBox={`-2 -2 ${gridSize + 4} ${gridSize + 4}`} role="img" aria-label={`Pickup QR ${value}`}>
      <rect x={-2} y={-2} width={gridSize + 4} height={gridSize + 4} fill="#ffffff" />
      {cells}
    </svg>
  )
}
