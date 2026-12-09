/**
 * Format raw VND digit strings into dot-grouped thousands (e.g. "150000" -> "150.000")
 * while keeping React state as clean digits for numeric math and API payloads.
 */
export function parseVndInput(value) {
  const digits = String(value ?? '').replace(/\D/g, '')
  if (!digits) return ''
  return digits.replace(/^0+(?=\d)/, '')
}

export function formatVndInput(value) {
  const digits = parseVndInput(value)
  if (!digits) return ''
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/**
 * onChange handler for controlled VND inputs that preserves caret position
 * when thousands separators are inserted or removed mid-string.
 */
export function handleVndInputChange(event, onDigitsChange) {
  const input = event.target
  const rawValue = input.value
  const selectionStart = input.selectionStart ?? rawValue.length
  const digitsBeforeCursor = rawValue.slice(0, selectionStart).replace(/\D/g, '').length
  const nextDigits = parseVndInput(rawValue)
  const nextFormatted = formatVndInput(nextDigits)

  onDigitsChange(nextDigits)

  if (typeof window !== 'undefined' && typeof input.setSelectionRange === 'function') {
    window.requestAnimationFrame(() => {
      if (document.activeElement !== input) return
      let seenDigits = 0
      let nextPos = nextFormatted.length
      for (let i = 0; i < nextFormatted.length; i += 1) {
        if (seenDigits === digitsBeforeCursor) {
          nextPos = i
          break
        }
        if (/\d/.test(nextFormatted[i])) seenDigits += 1
      }
      input.setSelectionRange(nextPos, nextPos)
    })
  }
}
