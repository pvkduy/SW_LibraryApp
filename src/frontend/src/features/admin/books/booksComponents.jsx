import React, { useEffect } from 'react'
import {
  IconAlert,
  IconArchive,
  IconBook,
  IconCheckCircle,
  IconCopies,
  IconHistory,
  IconUpload,
} from './booksIcons'

const TAB_ICONS = {
  catalog: IconBook,
  copies: IconCopies,
  import: IconUpload,
  history: IconHistory,
  writeoffs: IconArchive,
}

/**
 * Inline notice used inside modals for validation and mandatory-reason messages.
 */
export function BooksAlert({ tone = 'error', title, message, onDismiss }) {
  const Icon = tone === 'error' ? IconAlert : IconCheckCircle
  return (
    <div className={`books-alert ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <span className="books-alert-icon" aria-hidden="true">
        <Icon size={15} />
      </span>
      <div className="books-alert-body">
        {title && <strong className="books-alert-title">{title}</strong>}
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button type="button" className="books-alert-dismiss" aria-label="Dismiss message" onClick={onDismiss}>
          ✕
        </button>
      )}
    </div>
  )
}

/**
 * Ephemeral floating toast matching PeoplePage / AcquisitionsPage / FinancialLedgerPage.
 * Auto-dismisses success messages after 4.5s; errors remain until dismissed.
 */
export function BooksFloatingToast({ feedback, onDismiss }) {
  useEffect(() => {
    if (!feedback || feedback.type === 'error') return undefined
    const timer = window.setTimeout(() => onDismiss?.(), 4500)
    return () => window.clearTimeout(timer)
  }, [feedback, onDismiss])

  if (!feedback) return null
  const isError = feedback.type === 'error'
  return (
    <div className="admin-floating-toast-wrap" role={isError ? 'alert' : 'status'} aria-live="polite">
      <div className={`admin-floating-toast ${isError ? 'is-error' : 'is-success'}`}>
        <span className="admin-floating-toast-copy">
          {isError ? <IconAlert size={15} aria-hidden="true" /> : <IconCheckCircle size={15} aria-hidden="true" />}
          <span>{feedback.message}</span>
        </span>
        <button
          type="button"
          className="admin-floating-toast-close"
          aria-label="Dismiss notification"
          onClick={onDismiss}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    </div>
  )
}

/** A tab in the books page switcher: icon, label and optional count. */
export function TabIcon({ tab }) {
  const Icon = TAB_ICONS[tab] ?? IconBook
  return <Icon size={14} />
}
