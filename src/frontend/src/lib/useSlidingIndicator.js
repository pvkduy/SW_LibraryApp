import { useLayoutEffect, useRef } from 'react'

/**
 * Tracks the active tab button inside a relative-positioned tablist and moves
 * a sliding indicator element (underline bar or pill thumb) smoothly to match
 * its exact `offsetLeft` and `offsetWidth` without extra React re-renders.
 */
export function useSlidingIndicator(activeKey, depsKey = '') {
  const containerRef = useRef(null)
  const indicatorRef = useRef(null)
  const hasPositionedRef = useRef(false)
  const lastRectRef = useRef({ left: null, width: null })

  useLayoutEffect(() => {
    const container = containerRef.current
    const indicator = indicatorRef.current
    if (!container || !indicator) {
      hasPositionedRef.current = false
      lastRectRef.current = { left: null, width: null }
      return undefined
    }

    const apply = (animate, { skipIfUnchanged = false } = {}) => {
      const target = container.querySelector('.active')
      if (!target) {
        indicator.style.opacity = '0'
        lastRectRef.current = { left: null, width: null }
        return
      }

      const left = target.offsetLeft
      const width = target.offsetWidth
      if (width === 0) return

      if (
        skipIfUnchanged
        && hasPositionedRef.current
        && lastRectRef.current.left === left
        && lastRectRef.current.width === width
      ) {
        return
      }

      lastRectRef.current = { left, width }

      if (!animate) {
        indicator.style.transition = 'none'
        indicator.style.opacity = '1'
        indicator.style.width = `${width}px`
        indicator.style.transform = `translateX(${left}px)`
        // Flush layout so the snapped start position commits before restoring transitions.
        void indicator.offsetWidth
        indicator.style.transition = ''
      } else {
        indicator.style.transition = ''
        indicator.style.opacity = '1'
        indicator.style.width = `${width}px`
        indicator.style.transform = `translateX(${left}px)`
      }

      hasPositionedRef.current = true
    }

    apply(hasPositionedRef.current)

    if (typeof ResizeObserver === 'undefined') {
      return undefined
    }

    const ro = new ResizeObserver(() => {
      apply(false, { skipIfUnchanged: true })
    })
    ro.observe(container)
    const activeEl = container.querySelector('.active')
    if (activeEl) ro.observe(activeEl)

    return () => {
      ro.disconnect()
    }
  }, [activeKey, depsKey])

  return { containerRef, indicatorRef }
}
