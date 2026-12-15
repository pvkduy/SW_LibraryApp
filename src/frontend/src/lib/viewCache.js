/**
 * Lightweight in-memory stale-while-revalidate cache for React view states.
 *
 * Prevents flashing loading skeletons when users switch between tabs/screens
 * while still allowing each view to refresh fresh data silently in the
 * background. Cleared automatically on sign-out or user switch in AuthContext
 * so data never leaks across accounts.
 */

const store = new Map()
const MAX_ENTRIES = 120

export function getCachedView(key) {
  if (!key) return undefined
  return store.get(key)
}

export function setCachedView(key, value) {
  if (!key) return
  if (store.has(key)) {
    store.delete(key)
  } else if (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value
    if (oldestKey !== undefined) store.delete(oldestKey)
  }
  store.set(key, value)
}

export function deleteCachedView(key) {
  if (!key) return
  store.delete(key)
}

export function clearViewCache() {
  store.clear()
}
