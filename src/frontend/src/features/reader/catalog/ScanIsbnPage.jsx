import { useCallback, useEffect, useRef, useState } from 'react'
import { createBarcodeDecoder, decodeBarcodeFromImage, formatCameraError, requestCameraStream } from '../../../lib/barcodeScanner'
import { supabase } from '../../../lib/supabase'
import { isValidIsbn, normalizeIsbn } from './cartHelpers'
import { BackArrowIcon, BarcodeIcon } from './CatalogIcons'
import './catalog.css'

/**
 * Figma Screen 1: Scan ISBN (R-07, UC-07, FR-SRCH-07).
 * - Requests camera permission on entry and cleanly stops MediaStream tracks on close,
 *   Escape key, tab backgrounding, or ISBN detection.
 * - Uses native BarcodeDetector when available and falls back to ZXing JS decoder so
 *   Windows/Firefox/Safari browsers scan barcodes automatically too; always provides manual fallback (NFR-08).
 * - Validates EAN-13 (978/979) checksum; flashes red reticle on invalid scan; opens book detail
 *   if found, or shows "Book Not in Catalog" with "Scan Another Book" reset.
 */
export function ScanIsbnPage({ onBack, onBookFound, onSuggestIsbn }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const intervalRef = useRef(null)
  const lookupIsbnRef = useRef(null)
  const scanningFrameRef = useRef(false)
  const lastInvalidAtRef = useRef(0)
  const fileInputRef = useRef(null)

  const [cameraState, setCameraState] = useState('initializing') // initializing | active | paused | unavailable
  const [cameraError, setCameraError] = useState('')
  const [detectorSupported, setDetectorSupported] = useState(true)
  const [decodingImage, setDecodingImage] = useState(false)
  const [cameraRestartKey, setCameraRestartKey] = useState(0)
  const [invalidFlash, setInvalidFlash] = useState(false)
  const [detectedText, setDetectedText] = useState('')
  const [manualIsbn, setManualIsbn] = useState('')
  const [statusError, setStatusError] = useState(null)
  const [notFoundIsbn, setNotFoundIsbn] = useState(null)
  const [searching, setSearching] = useState(false)

  const stopCamera = useCallback(() => {
    if (intervalRef.current) {
      window.clearInterval(intervalRef.current)
      intervalRef.current = null
    }
    scanningFrameRef.current = false
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  const lookupIsbn = useCallback(
    async (raw) => {
      const clean = normalizeIsbn(raw)
      setStatusError(null)
      setNotFoundIsbn(null)

      if (!clean) {
        setStatusError('Please enter or scan an ISBN-13 / ISBN-10 code.')
        return
      }

      if (!isValidIsbn(clean)) {
        setStatusError('Unrecognized or invalid ISBN barcode. Please align clearly or enter manually.')
        setInvalidFlash(true)
        window.setTimeout(() => setInvalidFlash(false), 1200)
        return
      }

      stopCamera()
      setCameraState('paused')
      setSearching(true)
      setDetectedText(`ISBN detected: ${clean}`)

      try {
        const { data, error } = await supabase
          .from('books')
          .select('id, title, isbn13, isbn10')
          .eq('status', 'active')
          .or(`isbn13.eq.${clean},isbn10.eq.${clean}`)
          .limit(1)

        if (error) throw error

        if (data && data.length > 0) {
          onBookFound(data[0].id)
        } else {
          setNotFoundIsbn(clean)
        }
      } catch (err) {
        setStatusError(err.message || 'Could not look up ISBN right now.')
      } finally {
        setSearching(false)
      }
    },
    [onBookFound, stopCamera],
  )

  useEffect(() => {
    lookupIsbnRef.current = lookupIsbn
  }, [lookupIsbn])

  // Dismiss on Escape key & release camera when tab goes to background (UC-07 §2.2.4, §3.1)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        stopCamera()
        onBack()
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
  }, [onBack, stopCamera])

  useEffect(() => {
    let active = true

    async function startCamera() {
      if (!window.isSecureContext) {
        if (active) {
          setCameraError('Camera requires localhost or HTTPS. Use manual ISBN entry below.')
          setCameraState('unavailable')
        }
        return
      }
      if (!navigator?.mediaDevices?.getUserMedia) {
        if (active) {
          setCameraError('This browser does not support camera access. Use manual ISBN entry below.')
          setCameraState('unavailable')
        }
        return
      }

      try {
        const stream = await requestCameraStream()
        if (!active) {
          stream.getTracks().forEach((t) => t.stop())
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

        // Initialize native BarcodeDetector or cross-browser ZXing fallback
        try {
          const decoder = await createBarcodeDecoder('isbn')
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
                const candidate = normalizeIsbn(rawValue)
                if (isValidIsbn(candidate)) {
                  lookupIsbnRef.current?.(candidate)
                } else {
                  const now = Date.now()
                  if (now - lastInvalidAtRef.current > 1500) {
                    lastInvalidAtRef.current = now
                    setInvalidFlash(true)
                    setStatusError('Unrecognized or invalid ISBN barcode. Please align clearly or enter manually.')
                    window.setTimeout(() => setInvalidFlash(false), 1200)
                  }
                }
              }
            } catch {
              // ignore frame errors
            } finally {
              scanningFrameRef.current = false
            }
          }, 250)
        } catch {
          if (active) setDetectorSupported(false)
        }
      } catch (err) {
        if (active) {
          setCameraError(formatCameraError(err, 'Use manual ISBN entry below.'))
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

  const handleScanAnother = () => {
    setNotFoundIsbn(null)
    setStatusError(null)
    setDetectedText('')
    setManualIsbn('')
    setCameraError('')
    setCameraState('initializing')
    setCameraRestartKey((k) => k + 1)
  }

  const handleManualSubmit = (e) => {
    e.preventDefault()
    lookupIsbn(manualIsbn)
  }

  const handleImageFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setStatusError(null)
    setNotFoundIsbn(null)
    setDecodingImage(true)
    try {
      const raw = await decodeBarcodeFromImage(file, 'isbn')
      if (raw) {
        setManualIsbn(raw)
        lookupIsbn(raw)
      } else {
        setStatusError('No ISBN barcode detected in that image. Make sure it is an ISBN-13 / ISBN-10 barcode.')
      }
    } catch {
      setStatusError('Could not read barcode from that image.')
    } finally {
      setDecodingImage(false)
    }
  }

  return (
    <div className="sh-scanner-shell">
      {/* Top Bar: ← Scan ISBN */}
      <header className="sh-topbar">
        <div className="sh-topbar-inner">
          <div className="sh-topbar-left">
            <button
              type="button"
              className="sh-icon-btn sh-icon-btn-ghost"
              onClick={onBack}
              aria-label="Back to catalog"
            >
              <BackArrowIcon size={22} />
            </button>
          </div>
          <div className="sh-topbar-center">
            <span>Scan ISBN</span>
          </div>
          <div className="sh-topbar-right" />
        </div>
      </header>

      {/* Camera Viewfinder Stage */}
      <div style={{ padding: '20px 16px 32px', maxWidth: '500px', width: '100%', margin: '0 auto', boxSizing: 'border-box' }}>
        <div className="sh-scanner-stage">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="sh-scanner-video"
            style={{
              position: 'absolute',
              inset: 0,
              opacity: cameraState === 'active' ? 1 : 0,
              pointerEvents: 'none',
            }}
          />
          {cameraState !== 'active' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '24px', color: '#cfc4b9', zIndex: 2 }}>
              <BarcodeIcon size={44} color="#a99d91" />
              <p style={{ fontSize: '13px', marginTop: '10px', maxWidth: '260px', lineHeight: 1.45 }}>
                {cameraState === 'initializing'
                  ? 'Requesting camera permission...'
                  : cameraError || 'Camera unavailable or permission denied. Use manual ISBN entry below.'}
              </p>
              {(cameraState === 'unavailable' || cameraState === 'paused') && !searching && (
                <button
                  type="button"
                  onClick={handleRetryCamera}
                  style={{
                    marginTop: '12px',
                    padding: '7px 14px',
                    borderRadius: '8px',
                    border: '1px solid rgba(255,255,255,0.28)',
                    background: 'rgba(255,255,255,0.12)',
                    color: '#f5ece4',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {cameraState === 'paused' ? 'Resume Camera' : 'Retry Camera'}
                </button>
              )}
            </div>
          )}

          {/* Green Reticle + Red Laser Line (flashes red on invalid scan per UC-07 §2.2.2) */}
          <div
            className="sh-scanner-reticle"
            style={invalidFlash ? { border: '2px solid #ef4444', borderRadius: '14px', boxShadow: '0 0 18px rgba(239,68,68,0.65)' } : undefined}
          >
            <span className="sh-reticle-corner tl" />
            <span className="sh-reticle-corner tr" />
            <span className="sh-reticle-corner bl" />
            <span className="sh-reticle-corner br" />
            {cameraState === 'active' && <div className="sh-laser-line" />}
          </div>

          <div
            style={{
              position: 'absolute',
              bottom: '18px',
              left: '16px',
              right: '16px',
              textAlign: 'center',
              zIndex: 2,
            }}
          >
            {detectedText && (
              <div
                style={{
                  display: 'inline-block',
                  background: 'rgba(46, 105, 48, 0.92)',
                  color: '#ffffff',
                  padding: '4px 12px',
                  borderRadius: '999px',
                  fontSize: '12px',
                  fontWeight: 700,
                  marginBottom: '8px',
                }}
              >
                {detectedText}
              </div>
            )}
            <p style={{ margin: 0, fontSize: '12.5px', color: '#f3ece4', textShadow: '0 1px 4px rgba(0,0,0,0.8)' }}>
              {cameraState === 'active' && !detectorSupported
                ? 'Camera active. Auto-decode is unavailable in this browser — enter ISBN manually below.'
                : (
                  <>
                    Align barcode within the square to scan.
                    <br />A scan will automatically happen.
                  </>
                )}
            </p>
          </div>
        </div>

        {/* Manual ISBN Entry Fallback (FR-SRCH-07 & NFR-08) */}
        <form
          onSubmit={handleManualSubmit}
          style={{
            marginTop: '18px',
            background: '#2f231a',
            border: '1px solid #4a3729',
            borderRadius: '16px',
            padding: '16px',
          }}
        >
          <label
            htmlFor="manual-isbn-input"
            style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#e6dad0', marginBottom: '8px' }}
          >
            Or enter ISBN-13 / ISBN-10 manually:
          </label>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageFile}
              style={{ display: 'none' }}
            />
            <input
              id="manual-isbn-input"
              type="text"
              placeholder="e.g. 978-0-465-05065-9"
              value={manualIsbn}
              onChange={(e) => setManualIsbn(e.target.value)}
              style={{
                flex: 1,
                height: '42px',
                borderRadius: '10px',
                border: '1px solid #5c4534',
                background: '#1c140e',
                color: '#ffffff',
                padding: '0 12px',
                fontSize: '14px',
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={decodingImage || searching}
              style={{
                height: '42px',
                padding: '0 12px',
                borderRadius: '10px',
                border: '1px solid #634937',
                background: '#3d2d22',
                color: '#f5eae0',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {decodingImage ? 'Reading...' : 'Scan Image'}
            </button>
            <button
              type="submit"
              className="sh-btn-primary"
              disabled={searching}
              style={{ height: '42px', padding: '0 18px' }}
            >
              {searching ? 'Checking...' : 'Lookup'}
            </button>
          </div>

          {/* Quick Demo ISBN buttons for fast testing without physical barcode */}
          <div style={{ marginTop: '12px', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', color: '#b5a698' }}>Quick scan test:</span>
            {[
              { label: 'Design of Everyday Things', isbn: '9780465050659' },
              { label: 'Clean Code', isbn: '9780132350884' },
              { label: 'Atomic Habits', isbn: '9780735211292' },
            ].map((sample) => (
              <button
                key={sample.isbn}
                type="button"
                onClick={() => {
                  setManualIsbn(sample.isbn)
                  lookupIsbn(sample.isbn)
                }}
                style={{
                  background: '#3d2d22',
                  border: '1px solid #634937',
                  color: '#f5eae0',
                  borderRadius: '999px',
                  padding: '4px 10px',
                  fontSize: '11px',
                  cursor: 'pointer',
                }}
              >
                {sample.label}
              </button>
            ))}
          </div>

          {statusError && (
            <p style={{ margin: '10px 0 0', fontSize: '12.5px', color: '#fca5a5' }}>{statusError}</p>
          )}

          {notFoundIsbn && (
            <div
              style={{
                marginTop: '12px',
                padding: '12px',
                borderRadius: '10px',
                background: '#3d251b',
                border: '1px solid #8a4b32',
                fontSize: '13px',
                color: '#fde8df',
              }}
            >
              <strong>Book Not in Catalog:</strong> ISBN <code>{notFoundIsbn}</code> is not currently in the library collection.
              <div style={{ marginTop: '6px', fontSize: '12px', color: '#e5cbbd' }}>
                You can request the library to acquire this title via Book Suggestions.
              </div>
              <div style={{ marginTop: '10px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {onSuggestIsbn && (
                  <button
                    type="button"
                    className="sh-btn-primary"
                    style={{ height: '34px', padding: '0 14px', fontSize: '12px' }}
                    onClick={() => onSuggestIsbn(notFoundIsbn)}
                  >
                    Suggest This Book
                  </button>
                )}
                <button
                  type="button"
                  className={onSuggestIsbn ? 'sh-btn-outline' : 'sh-btn-primary'}
                  style={{ height: '34px', padding: '0 14px', fontSize: '12px', color: onSuggestIsbn ? '#fde8df' : undefined, borderColor: onSuggestIsbn ? '#8a4b32' : undefined }}
                  onClick={handleScanAnother}
                >
                  Scan Another Book
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  )
}
