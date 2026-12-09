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

/**
 * Simple desktop webcam barcode / pickup QR scanner modal for the Circulation desk.
 * Mirrors the reader ScanIsbnPage pattern: native BarcodeDetector + manual fallback.
 */
export function DeskScannerModal({ onClose, onDetected }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const intervalRef = useRef(null)

  const [cameraState, setCameraState] = useState('initializing') // initializing | active | unavailable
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
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        stopCamera()
        onClose()
      }
    }
    const onVisibility = () => {
      if (document.hidden) {
        stopCamera()
        setCameraState('unavailable')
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
      if (!navigator?.mediaDevices?.getUserMedia || !window.isSecureContext) {
        if (active) setCameraState('unavailable')
        return
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        if (!active) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
        }
        setCameraState('active')

        if ('BarcodeDetector' in window) {
          let detector
          try {
            detector = new window.BarcodeDetector({
              formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8'],
            })
          } catch {
            detector = new window.BarcodeDetector()
          }

          intervalRef.current = window.setInterval(async () => {
            if (!videoRef.current || videoRef.current.readyState < 2) return
            try {
              const codes = await detector.detect(videoRef.current)
              if (codes.length > 0 && codes[0].rawValue) {
                handleSuccess(codes[0].rawValue)
              }
            } catch {
              // ignore transient frame decode errors
            }
          }, 400)
        } else if (active) {
          setDetectorSupported(false)
        }
      } catch {
        if (active) setCameraState('unavailable')
      }
    }

    startCamera()
    return () => {
      active = false
      stopCamera()
    }
  }, [handleSuccess, stopCamera])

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
          {cameraState === 'active' ? (
            <video ref={videoRef} autoPlay playsInline muted className="admin-scanner-video" />
          ) : (
            <div className="admin-scanner-fallback">
              <IconBarcode size={42} color="#a99d91" />
              <p>
                {cameraState === 'initializing'
                  ? 'Requesting camera permission…'
                  : 'Camera unavailable or permission denied. Enter the code manually below.'}
              </p>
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
