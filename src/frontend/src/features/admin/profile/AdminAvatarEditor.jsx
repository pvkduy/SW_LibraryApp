import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../../lib/supabase'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
const MAX_OUTPUT_BYTES = 300 * 1024
const OUTPUT_SIZE = 512
const CROP_VIEWPORT = 260

function initialsOf(name) {
  const parts = String(name || 'LB').trim().split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

async function renderCroppedAvatarBlob(bitmap, zoom, offsetX, offsetY) {
  const baseScale = Math.max(CROP_VIEWPORT / bitmap.width, CROP_VIEWPORT / bitmap.height)
  const effectiveScale = baseScale * zoom
  const displayW = bitmap.width * effectiveScale
  const displayH = bitmap.height * effectiveScale

  const imgLeft = (CROP_VIEWPORT - displayW) / 2 + offsetX
  const imgTop = (CROP_VIEWPORT - displayH) / 2 + offsetY

  const srcX = Math.max(0, -imgLeft / effectiveScale)
  const srcY = Math.max(0, -imgTop / effectiveScale)
  const srcSide = Math.min(
    CROP_VIEWPORT / effectiveScale,
    bitmap.width - srcX,
    bitmap.height - srcY,
  )

  const canvas = document.createElement('canvas')
  canvas.width = OUTPUT_SIZE
  canvas.height = OUTPUT_SIZE
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE)
  ctx.drawImage(bitmap, srcX, srcY, srcSide, srcSide, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE)

  for (const quality of [0.88, 0.78, 0.68, 0.58, 0.48]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (blob && blob.size <= MAX_OUTPUT_BYTES) {
      return new File([blob], 'avatar.jpg', { type: 'image/jpeg' })
    }
  }
  throw new Error('The cropped avatar is still larger than 300 KB. Try a simpler image.')
}

export function AdminAvatarEditor({ userId, profile, onUpdated, onNotify }) {
  const fileInputRef = useRef(null)
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const dragRef = useRef(null)

  const [avatarEntry, setAvatarEntry] = useState({ path: '', url: '' })
  const [removing, setRemoving] = useState(false)

  // Camera capture modal state
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraError, setCameraError] = useState(null)

  // Cropper modal state
  const [cropSource, setCropSource] = useState(null) // { objectUrl, bitmap, width, height }
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [uploading, setUploading] = useState(false)
  const [cropError, setCropError] = useState(null)

  const avatarKey = profile?.avatar_path ? `${profile.avatar_path}|${profile.updated_at || ''}` : ''
  const displayedAvatarUrl = avatarKey && avatarEntry.path === avatarKey ? avatarEntry.url : ''

  // Load current signed avatar URL
  useEffect(() => {
    if (!profile?.avatar_path) return undefined
    let active = true
    const key = `${profile.avatar_path}|${profile.updated_at || ''}`
    supabase.storage
      .from('avatars')
      .createSignedUrl(profile.avatar_path, 900)
      .then(({ data }) => {
        if (active) {
          setAvatarEntry({
            path: key,
            url: data?.signedUrl ? `${data.signedUrl}&t=${encodeURIComponent(profile.updated_at || '')}` : '',
          })
        }
      })
      .catch(() => {
        if (active) setAvatarEntry({ path: key, url: '' })
      })
    return () => { active = false }
  }, [profile?.avatar_path, profile?.updated_at])

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
  }

  useEffect(() => () => {
    stopCamera()
  }, [])

  const handleOpenCamera = () => {
    if (!navigator?.mediaDevices?.getUserMedia || !window.isSecureContext) {
      setCameraError('Camera access is unavailable in this browser context. Use Upload Photo instead.')
      setCameraOpen(true)
      return
    }
    setCameraError(null)
    setCameraOpen(true)
  }

  useEffect(() => {
    if (!cameraOpen || cameraError) {
      stopCamera()
      return undefined
    }
    let active = true
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } }, audio: false })
      .then((stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) videoRef.current.srcObject = stream
      })
      .catch(() => {
        if (active) setCameraError('Camera permission denied or no webcam found.')
      })
    return () => {
      active = false
      stopCamera()
    }
  }, [cameraOpen, cameraError])

  const closeCropper = () => {
    if (cropSource?.objectUrl) URL.revokeObjectURL(cropSource.objectUrl)
    cropSource?.bitmap?.close?.()
    setCropSource(null)
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    setCropError(null)
  }

  const openCropperWithFile = async (file) => {
    if (!ALLOWED_TYPES.includes(file.type)) {
      onNotify?.({ type: 'error', text: 'Please choose a JPEG, PNG, or WebP image.' })
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      onNotify?.({ type: 'error', text: 'Profile picture must be smaller than 5 MB.' })
      return
    }
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      const objectUrl = URL.createObjectURL(file)
      setZoom(1)
      setOffset({ x: 0, y: 0 })
      setCropError(null)
      setCropSource({ objectUrl, bitmap, width: bitmap.width, height: bitmap.height })
    } catch {
      onNotify?.({ type: 'error', text: 'Could not read that image file. Try another photo.' })
    }
  }

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    await openCropperWithFile(file)
  }

  const handleCaptureFrame = async () => {
    const video = videoRef.current
    if (!video || video.readyState < 2) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth || 640
    canvas.height = video.videoHeight || 640
    const ctx = canvas.getContext('2d')
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
    stopCamera()
    setCameraOpen(false)
    if (!blob) return
    const capturedFile = new File([blob], 'capture.jpg', { type: 'image/jpeg' })
    await openCropperWithFile(capturedFile)
  }

  const clampOffset = (nextX, nextY, nextZoom) => {
    if (!cropSource) return { x: 0, y: 0 }
    const baseScale = Math.max(CROP_VIEWPORT / cropSource.width, CROP_VIEWPORT / cropSource.height)
    const displayW = cropSource.width * baseScale * nextZoom
    const displayH = cropSource.height * baseScale * nextZoom
    const maxX = Math.max(0, (displayW - CROP_VIEWPORT) / 2)
    const maxY = Math.max(0, (displayH - CROP_VIEWPORT) / 2)
    return {
      x: Math.max(-maxX, Math.min(maxX, nextX)),
      y: Math.max(-maxY, Math.min(maxY, nextY)),
    }
  }

  const handlePointerDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: offset.x, origY: offset.y }
  }

  const handlePointerMove = (e) => {
    if (!dragRef.current) return
    const dx = e.clientX - dragRef.current.startX
    const dy = e.clientY - dragRef.current.startY
    setOffset(clampOffset(dragRef.current.origX + dx, dragRef.current.origY + dy, zoom))
  }

  const handlePointerUp = () => {
    dragRef.current = null
  }

  const handleSaveCroppedAvatar = async () => {
    if (!cropSource || !userId) return
    setUploading(true)
    setCropError(null)
    try {
      const avatarFile = await renderCroppedAvatarBlob(cropSource.bitmap, zoom, offset.x, offset.y)
      const avatarPath = `${userId}/avatar.jpg`
      const { error: uploadErr } = await supabase.storage
        .from('avatars')
        .upload(avatarPath, avatarFile, { contentType: 'image/jpeg', upsert: true })
      if (uploadErr) throw uploadErr

      const { error: profileErr } = await supabase
        .from('profiles')
        .update({ avatar_path: avatarPath })
        .eq('id', userId)
      if (profileErr) throw profileErr

      closeCropper()
      onNotify?.({ type: 'success', text: 'Profile picture updated.' })
      await onUpdated?.()
    } catch (err) {
      setCropError(err?.message || 'Upload failed. Your previous avatar was kept.')
    } finally {
      setUploading(false)
    }
  }

  const handleRemoveAvatar = async () => {
    if (!userId || !profile?.avatar_path) return
    setRemoving(true)
    try {
      await supabase.storage.from('avatars').remove([profile.avatar_path])
      const { error } = await supabase
        .from('profiles')
        .update({ avatar_path: null })
        .eq('id', userId)
      if (error) throw error
      setAvatarEntry({ path: '', url: '' })
      onNotify?.({ type: 'success', text: 'Profile picture removed.' })
      await onUpdated?.()
    } catch (err) {
      onNotify?.({ type: 'error', text: err?.message || 'Unable to remove profile picture.' })
    } finally {
      setRemoving(false)
    }
  }

  const cropPreviewStyle = cropSource
    ? (() => {
        const baseScale = Math.max(CROP_VIEWPORT / cropSource.width, CROP_VIEWPORT / cropSource.height)
        const w = cropSource.width * baseScale * zoom
        const h = cropSource.height * baseScale * zoom
        return {
          width: `${w}px`,
          height: `${h}px`,
          left: `${(CROP_VIEWPORT - w) / 2 + offset.x}px`,
          top: `${(CROP_VIEWPORT - h) / 2 + offset.y}px`,
        }
      })()
    : null

  return (
    <>
      <div className="admin-profile-avatar-row">
        <div className="admin-profile-avatar-lg">
          {displayedAvatarUrl ? (
            <img src={displayedAvatarUrl} alt={profile?.full_name || 'Staff avatar'} />
          ) : (
            <span>{initialsOf(profile?.full_name)}</span>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="admin-btn-outline"
              onClick={() => fileInputRef.current?.click()}
            >
              Upload Photo
            </button>
            <button
              type="button"
              className="admin-btn-outline"
              onClick={handleOpenCamera}
            >
              Capture Photo
            </button>
            {profile?.avatar_path && (
              <button
                type="button"
                className="admin-btn-outline"
                style={{ borderColor: 'var(--error-red-soft-border)', color: 'var(--error-red)' }}
                disabled={removing}
                onClick={handleRemoveAvatar}
              >
                {removing ? 'Removing…' : 'Remove'}
              </button>
            )}
          </div>
          <div style={{ fontSize: '12px', color: '#72685e' }}>
            JPEG, PNG, or WebP (max 5 MB) · Cropped to 512×512 JPEG
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={handleFileChange}
          />
        </div>
      </div>

      {/* Camera Capture Modal */}
      {cameraOpen && (
        <div className="people-modal-backdrop" role="dialog" aria-modal="true" aria-label="Capture profile photo" onClick={() => setCameraOpen(false)}>
          <div className="people-modal" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <div className="people-modal-header">
              <div>
                <h2 className="people-modal-title">Capture Profile Photo</h2>
                <p className="people-modal-sub">Frame yourself and click Capture to proceed to cropping.</p>
              </div>
              <button type="button" className="admin-drawer-close" aria-label="Close" onClick={() => setCameraOpen(false)}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <div className="people-modal-body" style={{ alignItems: 'center' }}>
              {cameraError ? (
                <div className="people-safeguard-box" style={{ width: '100%' }}>{cameraError}</div>
              ) : (
                <div className="admin-avatar-camera-box">
                  <video ref={videoRef} autoPlay playsInline muted />
                </div>
              )}
            </div>
            <div className="people-modal-footer">
              <button type="button" className="admin-btn-outline" onClick={() => setCameraOpen(false)}>Cancel</button>
              {!cameraError && (
                <button type="button" className="admin-btn-primary" onClick={handleCaptureFrame}>
                  Capture
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Square Crop Modal (Zoom & Pan) */}
      {cropSource && (
        <div className="people-modal-backdrop" role="dialog" aria-modal="true" aria-label="Crop profile photo" onClick={() => !uploading && closeCropper()}>
          <div className="people-modal" style={{ maxWidth: '440px' }} onClick={(e) => e.stopPropagation()}>
            <div className="people-modal-header">
              <div>
                <h2 className="people-modal-title">Crop Profile Picture</h2>
                <p className="people-modal-sub">Drag to reposition and use the slider to zoom.</p>
              </div>
              <button type="button" className="admin-drawer-close" aria-label="Close" onClick={() => !uploading && closeCropper()}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="people-modal-body" style={{ alignItems: 'center' }}>
              <div
                className="admin-avatar-crop-stage"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
              >
                <img
                  src={cropSource.objectUrl}
                  alt="Crop preview"
                  draggable={false}
                  style={cropPreviewStyle}
                />
                <div className="admin-avatar-crop-ring" aria-hidden="true" />
              </div>

              <label style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12.5px', fontWeight: 600, color: '#52473f' }}>
                <span>Zoom</span>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => {
                    const nextZ = Number(e.target.value)
                    setZoom(nextZ)
                    setOffset((prev) => clampOffset(prev.x, prev.y, nextZ))
                  }}
                  style={{ flex: 1, accentColor: '#6e472a' }}
                />
                <span style={{ minWidth: '34px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  {zoom.toFixed(1)}×
                </span>
              </label>

              {cropError && (
                <div style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', background: 'var(--error-red-bg-strong)', color: 'var(--error-red-hover)', fontSize: '12.5px', fontWeight: 600 }}>
                  {cropError}
                </div>
              )}
            </div>

            <div className="people-modal-footer">
              <button type="button" className="admin-btn-outline" disabled={uploading} onClick={closeCropper}>
                Cancel
              </button>
              <button type="button" className="admin-btn-primary" disabled={uploading} onClick={handleSaveCroppedAvatar}>
                {uploading ? 'Uploading…' : cropError ? 'Retry Upload' : 'Save Avatar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
