function pad2(n) {
  return String(n).padStart(2, '0')
}

function toValidDate(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatDate(value, fallback = '—') {
  const date = toValidDate(value)
  if (!date) return fallback
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`
}

export function formatDateTime(value, fallback = '—') {
  const date = toValidDate(value)
  if (!date) return fallback
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function formatDayMonth(value, fallback = '—') {
  const date = toValidDate(value)
  if (!date) return fallback
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}`
}
