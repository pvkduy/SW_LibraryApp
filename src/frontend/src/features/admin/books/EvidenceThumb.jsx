import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../../lib/supabase'
import './evidence-thumb.css'

/**
 * Evidence thumbnails live in a private bucket, so previews need a short-lived
 * signed URL. A missing/empty object degrades to a neutral placeholder instead
 * of a broken image. Clicking a loaded thumbnail opens a full-screen lightbox.
 */
export function EvidenceThumb({ path, size = 56, removable = false, onRemove, alt = 'Evidence photo' }) {
  const [state, setState] = useState({ url: null, failed: false })
  const [lightboxOpen, setLightboxOpen] = useState(false)

  useEffect(() => {
    let alive = true
    if (!path) return undefined
    supabase.storage
      .from('evidence')
      .createSignedUrl(path, 60 * 60)
      .then(({ data, error }) => {
        if (!alive) return
        setState(error || !data?.signedUrl ? { url: null, failed: true } : { url: data.signedUrl, failed: false })
      })
    return () => {
      alive = false
    }
  }, [path])

  useEffect(() => {
    if (!lightboxOpen) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setLightboxOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [lightboxOpen])

  const canPreview = Boolean(state.url && !state.failed)
  const fileName = path ? path.split('/').pop() : alt

  return (
    <>
      <span
        className={`books-evidence-thumb ${canPreview ? 'is-clickable' : ''}`}
        style={{ width: size, height: size }}
        title={canPreview ? `Click to preview (${fileName})` : path}
      >
        {canPreview ? (
          <button
            type="button"
            className="books-evidence-preview-trigger"
            aria-label={`Preview ${alt}`}
            onClick={() => setLightboxOpen(true)}
          >
            <img src={state.url} alt={alt} onError={() => setState({ url: null, failed: true })} />
            <span className="books-evidence-hover-veil" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="7" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
                <line x1="11" y1="8" x2="11" y2="14" />
                <line x1="8" y1="11" x2="14" y2="11" />
              </svg>
            </span>
          </button>
        ) : (
          <span className="books-evidence-thumb-fallback" aria-hidden="true">
            {state.failed ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            ) : '…'}
          </span>
        )}
        {removable && (
          <button
            type="button"
            className="books-evidence-remove"
            aria-label="Remove evidence photo"
            title="Remove photo"
            onClick={(event) => {
              event.stopPropagation()
              onRemove?.()
            }}
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        )}
      </span>

      {lightboxOpen && canPreview && typeof document !== 'undefined' && createPortal(
        <div
          className="books-evidence-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${alt}`}
          onClick={() => setLightboxOpen(false)}
        >
          <div className="books-evidence-lightbox-inner" onClick={(event) => event.stopPropagation()}>
            <div className="books-evidence-lightbox-bar">
              <span className="books-evidence-lightbox-caption" title={path}>{fileName}</span>
              <button
                type="button"
                className="books-evidence-lightbox-close"
                aria-label="Close image preview"
                onClick={() => setLightboxOpen(false)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <img className="books-evidence-lightbox-img" src={state.url} alt={alt} />
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
