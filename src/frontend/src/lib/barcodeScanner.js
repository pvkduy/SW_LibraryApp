/**
 * Shared webcam stream & cross-browser barcode/QR decoder helper.
 * - Uses native window.BarcodeDetector when supported with the required formats.
 * - Automatically falls back to @zxing/browser + @zxing/library (pure JS, offline-safe) so
 *   Chrome/Edge on Windows, Firefox, and Safari iOS decode barcodes & QR codes too.
 * - Also supports decoding directly from an uploaded barcode/QR image file.
 */

export async function requestCameraStream() {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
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

export function formatCameraError(err, fallbackHint = 'Use manual entry below.') {
  const name = err?.name || ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Allow camera access in your browser address bar, then retry.'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No camera device was detected. ${fallbackHint}`
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera is in use by another app or tab. Close it, then retry.'
  }
  return `Camera unavailable or permission denied. ${fallbackHint}`
}

async function tryCreateNativeDetector(formats) {
  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
    return null
  }
  try {
    if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
      const supported = await window.BarcodeDetector.getSupportedFormats()
      const validFormats = formats.filter((f) => supported.includes(f))
      if (validFormats.length > 0) {
        return new window.BarcodeDetector({ formats: validFormats })
      }
      return null
    }
    return new window.BarcodeDetector({ formats })
  } catch {
    try {
      return new window.BarcodeDetector()
    } catch {
      return null
    }
  }
}

async function createZxingReader(mode) {
  const [browserMod, libraryMod] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ])

  const browser = browserMod.default && !browserMod.BrowserMultiFormatReader ? browserMod.default : browserMod
  const lib = libraryMod.default && !libraryMod.DecodeHintType ? libraryMod.default : libraryMod

  const BrowserMultiFormatReader = browser.BrowserMultiFormatReader
  const HTMLCanvasElementLuminanceSource = browser.HTMLCanvasElementLuminanceSource
  const BarcodeFormat = browser.BarcodeFormat || lib.BarcodeFormat
  const DecodeHintType = lib.DecodeHintType
  const BinaryBitmap = lib.BinaryBitmap
  const GlobalHistogramBinarizer = lib.GlobalHistogramBinarizer

  const formats =
    mode === 'desk'
      ? [
          BarcodeFormat.QR_CODE,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
        ]
      : [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.CODE_128]

  const hints = new Map()
  hints.set(DecodeHintType.POSSIBLE_FORMATS, formats)
  hints.set(DecodeHintType.TRY_HARDER, true)

  const reader = new BrowserMultiFormatReader(hints)

  function decodeCanvas(canvas) {
    try {
      const res = reader.decodeFromCanvas(canvas)
      if (res?.getText) return res.getText()
    } catch {
      // Fall through to GlobalHistogramBinarizer for glare/low-contrast screens
    }

    if (HTMLCanvasElementLuminanceSource && BinaryBitmap && GlobalHistogramBinarizer) {
      try {
        const source = new HTMLCanvasElementLuminanceSource(canvas)
        const bitmap = new BinaryBitmap(new GlobalHistogramBinarizer(source))
        const res = reader.decodeBitmap(bitmap)
        if (res?.getText) return res.getText()
      } catch {
        // NotFoundException on empty frame
      }
    }
    return null
  }

  return { decodeCanvas }
}

/**
 * Creates a reusable frame decoder for either 'isbn' (Reader) or 'desk' (Admin).
 * Returns `{ engine: 'native' | 'zxing', detect(videoEl): Promise<string | null> }`.
 */
export async function createBarcodeDecoder(mode = 'isbn') {
  const nativeFormats =
    mode === 'desk'
      ? ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a']
      : ['ean_13', 'ean_8', 'upc_a', 'code_128']

  const nativeDetector = await tryCreateNativeDetector(nativeFormats)
  if (nativeDetector) {
    return {
      engine: 'native',
      async detect(videoEl) {
        if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth) return null
        try {
          const codes = await nativeDetector.detect(videoEl)
          const raw = codes?.[0]?.rawValue
          return raw ? String(raw) : null
        } catch {
          return null
        }
      },
    }
  }

  // Fallback to ZXing pure-JS decoder (works on Windows Chrome/Edge, Firefox, Safari)
  const { decodeCanvas } = await createZxingReader(mode)
  const fullCanvas = document.createElement('canvas')
  const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true })
  const cropCanvas = document.createElement('canvas')
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true })

  return {
    engine: 'zxing',
    async detect(videoEl) {
      if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
        return null
      }

      const vw = videoEl.videoWidth
      const vh = videoEl.videoHeight
      const scale = vw > 1280 ? 1280 / vw : 1
      const dw = Math.round(vw * scale)
      const dh = Math.round(vh * scale)

      // 1) Try full frame
      if (fullCtx) {
        if (fullCanvas.width !== dw || fullCanvas.height !== dh) {
          fullCanvas.width = dw
          fullCanvas.height = dh
        }
        fullCtx.drawImage(videoEl, 0, 0, dw, dh)
        const hit = decodeCanvas(fullCanvas)
        if (hit) return hit
      }

      // 2) Try center-cropped reticle region for small/distant barcodes on desktop webcams
      if (cropCtx) {
        const sx = Math.round(vw * 0.15)
        const sy = Math.round(vh * 0.2)
        const sw = Math.round(vw * 0.7)
        const sh = Math.round(vh * 0.6)
        if (cropCanvas.width !== sw || cropCanvas.height !== sh) {
          cropCanvas.width = sw
          cropCanvas.height = sh
        }
        cropCtx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, sw, sh)
        const hit = decodeCanvas(cropCanvas)
        if (hit) return hit
      }

      return null
    },
  }
}

/**
 * Decodes a barcode or QR code from an uploaded image file (PNG/JPG/WebP).
 */
export async function decodeBarcodeFromImage(file, mode = 'desk') {
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = objectUrl
    await img.decode()

    const maxDim = 1400
    const scale = Math.max(img.naturalWidth, img.naturalHeight) > maxDim
      ? maxDim / Math.max(img.naturalWidth, img.naturalHeight)
      : 1
    const w = Math.max(1, Math.round(img.naturalWidth * scale))
    const h = Math.max(1, Math.round(img.naturalHeight * scale))

    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)

    const { decodeCanvas } = await createZxingReader(mode)
    return decodeCanvas(canvas)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
