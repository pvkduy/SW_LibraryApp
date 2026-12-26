import { useCallback, useEffect, useRef, useState } from 'react'
import { createBarcodeDecoder, decodeBarcodeFromImage, formatCameraError, requestCameraStream } from '../../../lib/barcodeScanner'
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
 * Desktop/mobile webcam barcode & pickup QR scanner modal for the Circulation desk.
 * Uses native BarcodeDetector when available and falls back to ZXing JS decoder for Windows/Firefox/Safari.
 */
export function DeskScannerModal({ onClose, onDetected }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const intervalRef = useRef(null)
  const handleSuccessRef = useRef(null)
  const scanningFrameRef = useRef(false)

  const [cameraState, setCameraState] = useState('initializing') // initializing | active | paused | unavailable
  const [cameraError, setCameraError] = useState('')
  const [imageError, setImageError] = useState('')
  const [decodingImage, setDecodingImage] = useState(false)
  const [cameraRestartKey, setCameraRestartKey] = useState(0)
  const [manualCode, setManualCode] = useState('')
  const [detectorSupported, setDetectorSupported] = useState(true)
  const fileInputRef = useRef(null)

  const stopCamera = useCallback(() => {
    if (intervalRef.current) {
      window.clearInterval(intervalRef.current)
      intervalRef.current = null
    }
    scanningFrameRef.current = false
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

        try {
          const decoder = await createBarcodeDecoder('desk')
          if (!active) return
          setDetectorSupported(true)
          intervalRef.current = window.setInterval(async () => {
            if (scanningFrameRef.current) return
            const el = videoRef.current
            if (!el || el.readyState < 2) return
            scanningFrameRef.current = true
            try {
              const rawValue = await decoder.detect(el)
              if (rawValue && active) {
                handleSuccessRef.current?.(rawValue)
              }
            } catch {
              // ignore transient frame decode errors
            } finally {
              scanningFrameRef.current = false
            }
          }, 250)
        } catch {
          if (active) setDetectorSupported(false)
        }
      } catch (err) {
        if (active) {
          setCameraError(formatCameraError(err, 'Enter the code manually below.'))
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

  const handleImageFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setImageError('')
    setDecodingImage(true)
    try {
      const code = await decodeBarcodeFromImage(file, 'desk')
      if (code) {
        handleSuccess(code)
      } else {
        setImageError('No barcode or QR code detected in that image. Try a clearer crop or enter manually.')
      }
    } catch {
      setImageError('Could not read barcode from that image.')
    } finally {
      setDecodingImage(false)
    }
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

        {imageError && (
          <p className="admin-scanner-note" style={{ color: '#b91c1c' }}>
            {imageError}
          </p>
        )}

        <form className="admin-scanner-manual" onSubmit={handleManualSubmit}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageFile}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            className="admin-btn-outline"
            disabled={decodingImage}
            onClick={() => fileInputRef.current?.click()}
            title="Decode a barcode or pickup QR from a saved image"
          >
            {decodingImage ? 'Reading…' : 'Scan Image'}
          </button>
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
