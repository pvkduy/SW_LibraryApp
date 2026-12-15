import { useState } from 'react'
import { IconBarcode, IconDownload, IconRefresh, IconSearch, IconSliders, IconSort } from './AdminIcons'
import { DeskScannerModal } from '../circulation/DeskScannerModal'

/**
 * Shared top search bar above Admin tables:
 * [ Barcode Scan Button | Search Input ] [ Lookup ] [ Clear? ] [ Batch Export? ] [ extra actions? ]
 */
export function AdminSearchBar({
  value,
  onChange,
  onLookup,
  onClear,
  onScan,
  onExport,
  exportLabel = 'Batch Export',
  exportDisabled = false,
  placeholder = 'Scan or search...',
  ariaLabel,
  inputRef,
  lookupLabel = 'Lookup',
  scanTitle = 'Scan barcode or QR code',
  actions = null,
}) {
  const [scannerOpen, setScannerOpen] = useState(false)

  const handleDetected = (code) => {
    setScannerOpen(false)
    if (typeof onScan === 'function') {
      onScan(code)
    } else {
      onChange?.(code)
      onLookup?.(code)
    }
  }

  return (
    <>
      <div className="admin-search-bar-wrap">
        <div className="admin-barcode-input">
          <button
            type="button"
            className="admin-barcode-icon"
            onClick={() => setScannerOpen(true)}
            title={scanTitle}
            aria-label={scanTitle}
          >
            <IconBarcode size={17} color="#6e472a" />
          </button>
          <input
            ref={inputRef}
            type="text"
            placeholder={placeholder}
            aria-label={ariaLabel || placeholder}
            value={value}
            onChange={(e) => onChange?.(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onLookup?.(value)
            }}
          />
        </div>

        {typeof onLookup === 'function' && (
          <button type="button" className="admin-btn-primary" onClick={() => onLookup(value)}>
            <IconSearch size={13} />
            {lookupLabel}
          </button>
        )}

        {Boolean(value) && typeof onClear === 'function' && (
          <button type="button" className="admin-btn-outline" onClick={onClear}>
            Clear
          </button>
        )}

        {typeof onExport === 'function' && (
          <button
            type="button"
            className="admin-btn-outline"
            onClick={onExport}
            disabled={exportDisabled}
          >
            <IconDownload size={13} />
            {exportLabel}
          </button>
        )}

        {actions}
      </div>

      {scannerOpen && (
        <DeskScannerModal
          onClose={() => setScannerOpen(false)}
          onDetected={handleDetected}
        />
      )}
    </>
  )
}

/**
 * Shared "square-y" filter dropdown with left sliders icon and clean chevron,
 * matching the Books table filter selects.
 */
export function AdminFilterSelect({
  value,
  onChange,
  ariaLabel,
  icon = null,
  children,
  className = '',
}) {
  return (
    <div className={`admin-select-wrap ${className}`.trim()}>
      <span className="admin-select-icon" aria-hidden="true">
        {icon || <IconSliders size={13} />}
      </span>
      <select value={value} onChange={onChange} aria-label={ariaLabel}>
        {children}
      </select>
    </div>
  )
}

/**
 * Shared embedded table toolbar sitting directly above <thead> column headers:
 * Left: record count / meta text
 * Right: optional embedded sort (toggle button or select) + consistent Refresh button
 */
export function AdminTableToolbar({
  meta = null,
  sort = null,
  onRefresh = null,
  refreshDisabled = false,
  refreshLabel = 'Refresh',
  extraActions = null,
  className = '',
}) {
  return (
    <div className={`admin-table-toolbar ${className}`.trim()}>
      <div className="admin-table-toolbar-meta">{meta}</div>
      <div className="admin-table-toolbar-actions">
        {extraActions}

        {sort?.type === 'toggle' && (
          <button
            type="button"
            className="admin-btn-outline admin-table-sort"
            onClick={sort.onClick}
          >
            <IconSort size={12} />
            {sort.label}
          </button>
        )}

        {sort?.type === 'select' && (
          <div className="admin-select-wrap admin-table-sort-select">
            <span className="admin-select-icon" aria-hidden="true">
              <IconSort size={12} />
            </span>
            <select
              value={sort.value}
              onChange={sort.onChange}
              aria-label={sort.ariaLabel || 'Sort records'}
            >
              {sort.options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {typeof onRefresh === 'function' && (
          <button
            type="button"
            className="admin-btn-outline admin-table-refresh"
            onClick={onRefresh}
            disabled={refreshDisabled}
            aria-label={refreshLabel}
            aria-busy={refreshDisabled || undefined}
          >
            <IconRefresh size={12} className={refreshDisabled ? 'admin-icon-spin' : ''} />
            {refreshLabel}
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * Shared top-toolbar dataset count formatter (shows total matching records,
 * never a per-page slice, so it reconciles cleanly with AdminTablePagination).
 */
export function formatTableCount(count, noun, pluralNoun = `${noun}s`, totalUnfiltered = null) {
  const safeCount = Math.max(0, Number(count) || 0)
  const label = safeCount === 1 ? noun : pluralNoun
  if (totalUnfiltered !== null && totalUnfiltered !== safeCount) {
    const safeTotal = Math.max(0, Number(totalUnfiltered) || 0)
    const totalLabel = safeTotal === 1 ? noun : pluralNoun
    return (
      <>
        <strong>{safeCount.toLocaleString('vi-VN')}</strong> of <strong>{safeTotal.toLocaleString('vi-VN')}</strong> {totalLabel}
      </>
    )
  }
  return (
    <>
      <strong>{safeCount.toLocaleString('vi-VN')}</strong> {label}
    </>
  )
}

/**
 * Shared bottom pagination bar embedded inside every Admin table container.
 * Owns the 1-based "Showing X–Y of Z" range and page navigation controls.
 */
export function AdminTablePagination({
  page,
  total,
  pageSize,
  onPageChange,
  noun = 'record',
  pluralNoun = `${noun}s`,
  className = '',
}) {
  const safeTotal = Math.max(0, Number(total) || 0)
  const totalPages = Math.max(1, Math.ceil(safeTotal / pageSize))
  const safePage = Math.min(Math.max(1, Number(page) || 1), totalPages)
  const rangeStart = safeTotal === 0 ? 0 : (safePage - 1) * pageSize + 1
  const rangeEnd = Math.min(safePage * pageSize, safeTotal)
  const label = safeTotal === 1 ? noun : pluralNoun

  const windowSize = Math.min(5, totalPages)
  const startPage = Math.min(Math.max(1, safePage - 2), Math.max(1, totalPages - windowSize + 1))
  const pageNumbers = Array.from({ length: windowSize }, (_, i) => startPage + i)
  const showFirstJump = pageNumbers[0] > 1
  const showLastJump = pageNumbers[pageNumbers.length - 1] < totalPages

  return (
    <div className={`admin-pagination-footer ${className}`.trim()}>
      <span className="admin-pagination-summary">
        {safeTotal === 0 ? (
          <>No {pluralNoun}</>
        ) : rangeStart === rangeEnd ? (
          <>
            Showing <strong>{rangeStart.toLocaleString('vi-VN')}</strong> of <strong>{safeTotal.toLocaleString('vi-VN')}</strong> {label}
          </>
        ) : (
          <>
            Showing <strong>{rangeStart.toLocaleString('vi-VN')}–{rangeEnd.toLocaleString('vi-VN')}</strong> of <strong>{safeTotal.toLocaleString('vi-VN')}</strong> {label}
          </>
        )}
      </span>

      <div className="admin-pagination-controls" role="navigation" aria-label="Pagination">
        <button
          type="button"
          aria-label="Previous page"
          disabled={safePage <= 1}
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
        >
          ‹
        </button>

        {showFirstJump && (
          <>
            <button type="button" onClick={() => onPageChange(1)}>1</button>
            {pageNumbers[0] > 2 && <span className="admin-pagination-ellipsis" aria-hidden="true">…</span>}
          </>
        )}

        {pageNumbers.map((num) => (
          <button
            type="button"
            key={num}
            className={num === safePage ? 'active' : ''}
            aria-current={num === safePage ? 'page' : undefined}
            onClick={() => onPageChange(num)}
          >
            {num}
          </button>
        ))}

        {showLastJump && (
          <>
            {pageNumbers[pageNumbers.length - 1] < totalPages - 1 && (
              <span className="admin-pagination-ellipsis" aria-hidden="true">…</span>
            )}
            <button type="button" onClick={() => onPageChange(totalPages)}>{totalPages}</button>
          </>
        )}

        <button
          type="button"
          aria-label="Next page"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
        >
          ›
        </button>
      </div>
    </div>
  )
}

/**
 * Simple multi-format Batch Export modal (CSV, Excel, Printable PDF)
 * used by Admin tables that support multiple export formats.
 */
export function AdminExportModal({
  title = 'Batch Export',
  subtitle = 'Choose a file format for the current filtered table.',
  busy = false,
  onClose,
  onExportCsv,
  onExportExcel,
  onExportPdf,
}) {
  const options = [
    onExportCsv && {
      key: 'csv',
      label: 'CSV Spreadsheet (.csv)',
      hint: 'UTF-8 with BOM — compatible with Excel, Google Sheets, and accounting tools',
      action: onExportCsv,
    },
    onExportExcel && {
      key: 'excel',
      label: 'Microsoft Excel (.xls)',
      hint: 'Structured workbook with Summary and Data sheets',
      action: onExportExcel,
    },
    onExportPdf && {
      key: 'pdf',
      label: 'Printable PDF',
      hint: 'Formatted archival print view ready to print or save as PDF',
      action: onExportPdf,
    },
  ].filter(Boolean)

  return (
    <div
      className="people-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={() => !busy && onClose?.()}
    >
      <div
        className="people-modal"
        style={{ maxWidth: '440px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="people-modal-header">
          <div>
            <h2 className="people-modal-title">{title}</h2>
            <p className="people-modal-sub">{subtitle}</p>
          </div>
          <button
            type="button"
            className="admin-drawer-close"
            aria-label="Close export modal"
            onClick={() => !busy && onClose?.()}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="people-modal-body" style={{ gap: '8px' }}>
          {options.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className="ledger-choice-card"
              disabled={busy}
              onClick={async () => {
                await opt.action()
                onClose?.()
              }}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 14px' }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <strong>{opt.label}</strong>
                <span>{opt.hint}</span>
              </div>
              <IconDownload size={15} />
            </button>
          ))}
        </div>

        <div className="people-modal-footer">
          <button type="button" className="admin-btn-outline" disabled={busy} onClick={() => onClose?.()}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
