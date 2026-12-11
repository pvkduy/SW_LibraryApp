import React from 'react'

/**
 * Shared shimmer skeletons for Admin Mode screens.
 * Uses `.sh-skeleton` and `.sh-skeleton-card` tokens for a uniform loading
 * experience matching `AdminPageFallback` in `App.jsx`.
 */

const ROW_WIDTHS = ['100%', '96%', '100%', '92%', '84%', '98%']

export function AdminTableSkeleton({
  rows = 5,
  withToolbar = false,
  card = false,
  padding = '18px',
  label = 'Loading records',
}) {
  const inner = (
    <div
      style={{ display: 'grid', gap: '10px', padding }}
      aria-busy="true"
      aria-label={label}
    >
      {withToolbar && (
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '2px' }}>
          <span className="sh-skeleton" style={{ flex: 1, height: '38px', borderRadius: '10px' }} />
          <span className="sh-skeleton" style={{ width: '128px', height: '38px', borderRadius: '10px' }} />
          <span className="sh-skeleton" style={{ width: '128px', height: '38px', borderRadius: '10px' }} />
        </div>
      )}
      {Array.from({ length: rows }).map((_, i) => (
        <span
          key={i}
          className="sh-skeleton"
          style={{
            width: ROW_WIDTHS[i % ROW_WIDTHS.length],
            height: i === 0 ? '40px' : '46px',
            borderRadius: '8px',
          }}
        />
      ))}
    </div>
  )

  if (card) {
    return <div className="sh-skeleton-card">{inner}</div>
  }
  return inner
}

export function AdminTableRowSkeleton({ colSpan = 6, rows = 5, label = 'Loading rows' }) {
  return (
    <tr aria-busy="true" aria-label={label}>
      <td colSpan={colSpan} style={{ padding: '14px 16px' }}>
        <div style={{ display: 'grid', gap: '10px' }}>
          {Array.from({ length: rows }).map((_, i) => (
            <span
              key={i}
              className="sh-skeleton"
              style={{
                width: ROW_WIDTHS[i % ROW_WIDTHS.length],
                height: '38px',
                borderRadius: '8px',
              }}
            />
          ))}
        </div>
      </td>
    </tr>
  )
}

export function AdminDrawerSkeleton({ blocks = 3, label = 'Loading details' }) {
  return (
    <div style={{ display: 'grid', gap: '12px', padding: '6px 2px' }} aria-busy="true" aria-label={label}>
      <div style={{ display: 'grid', gap: '8px' }}>
        <span className="sh-skeleton" style={{ width: '42%', height: '18px', borderRadius: '6px' }} />
        <span className="sh-skeleton" style={{ width: '68%', height: '13px', borderRadius: '6px' }} />
      </div>
      {Array.from({ length: blocks }).map((_, i) => (
        <div
          key={i}
          style={{
            display: 'grid',
            gap: '8px',
            padding: '12px',
            borderRadius: '10px',
            border: '1px solid #ede6db',
            background: '#fbf8f4',
          }}
        >
          <span className="sh-skeleton" style={{ width: '46%', height: '14px', borderRadius: '6px' }} />
          <span className="sh-skeleton" style={{ width: '100%', height: '32px', borderRadius: '8px' }} />
          <span className="sh-skeleton" style={{ width: '78%', height: '13px', borderRadius: '6px' }} />
        </div>
      ))}
    </div>
  )
}

export function AdminDashboardSkeleton() {
  return (
    <div style={{ display: 'grid', gap: '16px' }} aria-busy="true" aria-label="Loading operational indicators">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '12px' }}>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="sh-skeleton-card" style={{ display: 'grid', gap: '10px', padding: '16px' }}>
            <span className="sh-skeleton" style={{ width: '58%', height: '12px', borderRadius: '6px' }} />
            <span className="sh-skeleton" style={{ width: '44%', height: '26px', borderRadius: '8px' }} />
            <span className="sh-skeleton" style={{ width: '72%', height: '12px', borderRadius: '6px' }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: '14px' }}>
        <div className="sh-skeleton-card" style={{ display: 'grid', gap: '12px', padding: '18px' }}>
          <span className="sh-skeleton" style={{ width: '38%', height: '16px', borderRadius: '6px' }} />
          <span className="sh-skeleton" style={{ width: '100%', height: '210px', borderRadius: '10px' }} />
        </div>
        <div className="sh-skeleton-card" style={{ display: 'grid', gap: '10px', padding: '18px' }}>
          <span className="sh-skeleton" style={{ width: '46%', height: '16px', borderRadius: '6px' }} />
          <span className="sh-skeleton" style={{ width: '100%', height: '42px', borderRadius: '8px' }} />
          <span className="sh-skeleton" style={{ width: '100%', height: '42px', borderRadius: '8px' }} />
          <span className="sh-skeleton" style={{ width: '92%', height: '42px', borderRadius: '8px' }} />
          <span className="sh-skeleton" style={{ width: '86%', height: '42px', borderRadius: '8px' }} />
        </div>
      </div>
    </div>
  )
}
