import { useCallback, useEffect, useRef, useState } from 'react'
import { IconBarcode } from '../components/AdminIcons'

function normalizeScannedCode(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  // Pickup QR codes encode "RSH-XXXXXX"; strip prefix so it matches loan_requests.pickup_code directly
  const rshMatch = trimmed.match(/^RSH[-:\s]?([A-Za-z0-9]{4,12})$/i)
  if (rshMatch) return rshMatch[1]
  return trimmed
}

async function requestCameraStream() {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    })
  } catch (err) {
    if (
      err?.name === 'NotAllowedError' ||
      err?.name === 'PermissionDeniedError' ||
      err?.name === 'SecurityError'
    ) {
      throw err
    }
    return await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: false,
    })
  }
}

function formatCameraError(err) {
  const name = err?.name || ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Allow camera access in your browser address bar, then click Retry Camera.'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera device was detected. Enter the code manually below.'
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera is in use by another app or tab. Close it, then click Retry Camera.'
  }
  return 'Camera unavailable or permission denied. Enter the code manually below.'
}

/**
 * Simple desktop webcam barcode / pickup QR scanner modal for the Circulation desk.
 * Mirrors the reader ScanIsbnPage pattern: native BarcodeDetector + manual fallback.
 */
export function DeskScannerModal({ onClose, onDetected }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const intervalRef = useRef(null)
  const handleSuccessRef = useRef(null)

  const [cameraState, setCameraState] = useState('initializing') // initializing | active | paused | unavailable
  const [cameraError, setCameraError] = useState('')
  const [cameraRestartKey, setCameraRestartKey] = useState(0)
  const [manualCode, setManualCode] = useState('')
  const [detectorSupported, setDetectorSupported] = useState(true)

  const stopCamera = useCallback(() => {
    if (intervalRef.current) {
      window.clearInterval(intervalRef.current)
      intervalRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  const handleSuccess = useCallback(
    (rawValue) => {
      const code = normalizeScannedCode(rawValue)
      if (!code) return
      stopCamera()
      onDetected(code)
      onClose()
    },
    [onClose, onDetected, stopCamera],
  )

  useEffect(() => {
    handleSuccessRef.current = handleSuccess
  }, [handleSuccess])

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        stopCamera()
        onClose()
      }
    }
    const onVisibility = () => {
      if (document.hidden) {
        stopCamera()
        setCameraError('Camera paused while tab was in the background.')
        setCameraState('paused')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [onClose, stopCamera])

  useEffect(() => {
    let active = true

    async function startCamera() {
      if (!window.isSecureContext) {
        if (active) {
          setCameraError('Camera requires localhost or HTTPS. Enter the code manually below.')
          setCameraState('unavailable')
        }
        return
      }
      if (!navigator?.mediaDevices?.getUserMedia) {
        if (active) {
          setCameraError('This browser does not support camera access. Enter the code manually below.')
          setCameraState('unavailable')
        }
        return
      }

      try {
        const stream = await requestCameraStream()
        if (!active) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = stream
        const videoEl = videoRef.current
        if (videoEl) {
          videoEl.srcObject = stream
          try {
            await videoEl.play()
          } catch {
            // autoPlay + muted will start playback once metadata loads
          }
        }
        if (!active) {
          stopCamera()
          return
        }
        setCameraError('')
        setCameraState('active')

        if ('BarcodeDetector' in window) {
          let detector = null
          try {
            detector = new window.BarcodeDetector({
              formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8'],
            })
          } catch {
            try {
              detector = new window.BarcodeDetector()
            } catch {
              detector = null
            }
          }

          if (detector) {
            if (active) setDetectorSupported(true)
            intervalRef.current = window.setInterval(async () => {
              const el = videoRef.current
              if (!el || el.readyState < 2) return
              try {
                const codes = await detector.detect(el)
                if (codes.length > 0 && codes[0].rawValue) {
                  handleSuccessRef.current?.(codes[0].rawValue)
                }
              } catch {
                // ignore transient frame decode errors
              }
            }, 400)
          } else if (active) {
            setDetectorSupported(false)
          }
        } else if (active) {
          setDetectorSupported(false)
        }
      } catch (err) {
        if (active) {
          setCameraError(formatCameraError(err))
          setCameraState('unavailable')
        }
      }
    }

    startCamera()
    return () => {
      active = false
      stopCamera()
    }
  }, [cameraRestartKey, stopCamera])

  useEffect(() => {
    const videoEl = videoRef.current
    const stream = streamRef.current
    if (cameraState === 'active' && videoEl && stream) {
      if (videoEl.srcObject !== stream) {
        videoEl.srcObject = stream
      }
      if (videoEl.paused) {
        videoEl.play().catch(() => {})
      }
    }
  }, [cameraState])

  const handleRetryCamera = () => {
    setCameraError('')
    setCameraState('initializing')
    setCameraRestartKey((k) => k + 1)
  }

  const handleManualSubmit = (e) => {
    e.preventDefault()
    if (!manualCode.trim()) return
    handleSuccess(manualCode)
  }

  return (
    <div
      className="admin-scanner-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Scan barcode or pickup QR"
      onClick={() => {
        stopCamera()
        onClose()
      }}
    >
      <div className="admin-scanner-modal" onClick={(e) => e.stopPropagation()}>
        <div className="admin-scanner-head">
          <div>
            <h3>Scan Barcode or Pickup QR</h3>
            <p>Hold a copy barcode or student pickup QR code inside the frame.</p>
          </div>
          <button
            type="button"
            className="admin-scanner-close"
            onClick={() => {
              stopCamera()
              onClose()
            }}
            aria-label="Close scanner"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="admin-scanner-stage">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="admin-scanner-video"
            style={{
              position: 'absolute',
              inset: 0,
              opacity: cameraState === 'active' ? 1 : 0,
              pointerEvents: 'none',
            }}
          />
          {cameraState !== 'active' && (
            <div className="admin-scanner-fallback">
              <IconBarcode size={42} color="#a99d91" />
              <p>
                {cameraState === 'initializing'
                  ? 'Requesting camera permission…'
                  : cameraError || 'Camera unavailable or permission denied. Enter the code manually below.'}
              </p>
              {(cameraState === 'unavailable' || cameraState === 'paused') && (
                <button
                  type="button"
                  className="admin-btn-outline"
                  onClick={handleRetryCamera}
                  style={{
                    marginTop: '12px',
                    background: 'rgba(255,255,255,0.1)',
                    color: '#f5ece4',
                    borderColor: 'rgba(255,255,255,0.28)',
                    cursor: 'pointer',
                  }}
                >
                  {cameraState === 'paused' ? 'Resume Camera' : 'Retry Camera'}
                </button>
              )}
            </div>
          )}

          <div className="admin-scanner-reticle" aria-hidden="true">
            <span className="tl" />
            <span className="tr" />
            <span className="bl" />
            <span className="br" />
            {cameraState === 'active' && <div className="admin-scanner-laser" />}
          </div>
        </div>

        {cameraState === 'active' && !detectorSupported && (
          <p className="admin-scanner-note">
            Automatic barcode decoding is unavailable in this browser. Type the code below or use a USB scanner.
          </p>
        )}

        <form className="admin-scanner-manual" onSubmit={handleManualSubmit}>
          <input
            type="text"
            placeholder="Or enter barcode / pickup code manually…"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            autoFocus={cameraState === 'unavailable'}
          />
          <button type="submit" className="admin-btn-primary" disabled={!manualCode.trim()}>
            Apply
          </button>
        </form>
      </div>
    </div>
  )
}
