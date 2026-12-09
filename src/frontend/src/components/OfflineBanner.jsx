import { useEffect, useState } from 'react'

export function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false,
  )

  useEffect(() => {
    const handleOffline = () => setIsOffline(true)
    const handleOnline = () => setIsOffline(false)

    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)
    return () => {
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
    }
  }, [])

  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    document.body.classList.toggle('sh-offline-mode', isOffline)
    return () => {
      document.body.classList.remove('sh-offline-mode')
    }
  }, [isOffline])

  if (!isOffline) return null

  return (
    <div
      role="alert"
      aria-live="assertive"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 9999,
        backgroundColor: '#3b2416',
        color: '#fff8f2',
        padding: '10px 16px',
        textAlign: 'center',
        fontSize: '13px',
        fontWeight: 600,
        borderBottom: '1px solid #6e472a',
      }}
    >
      You are currently offline. Changes and submissions are paused until your connection is restored.
    </div>
  )
}
