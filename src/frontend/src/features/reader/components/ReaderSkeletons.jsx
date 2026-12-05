/**
 * Geometry-matched warm shimmer skeletons for Reader screens.
 * Uses `.sh-skeleton` and `.sh-skeleton-card` from catalog.css.
 */

export function CatalogGridSkeleton({ count = 6 }) {
  return (
    <div className="sh-book-grid" aria-busy="true" aria-label="Loading books">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="sh-skeleton-book">
          <span className="sh-skeleton sh-skeleton-book-cover" />
          <span className="sh-skeleton" style={{ width: '82%', height: '14px', marginTop: '2px' }} />
          <span className="sh-skeleton" style={{ width: '58%', height: '12px' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px' }}>
            <span className="sh-skeleton" style={{ width: '42%', height: '18px', borderRadius: '999px' }} />
            <span className="sh-skeleton" style={{ width: '28%', height: '14px' }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function BookDetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading book details">
      <div className="sh-detail-hero">
        <span className="sh-skeleton" style={{ width: '112px', height: '156px', borderRadius: '12px', flexShrink: 0 }} />
        <div style={{ flex: 1, display: 'grid', gap: '10px', alignContent: 'start' }}>
          <div style={{ display: 'flex', gap: '6px' }}>
            <span className="sh-skeleton" style={{ width: '64px', height: '20px', borderRadius: '999px' }} />
            <span className="sh-skeleton" style={{ width: '78px', height: '20px', borderRadius: '999px' }} />
          </div>
          <span className="sh-skeleton" style={{ width: '86%', height: '20px' }} />
          <span className="sh-skeleton" style={{ width: '56%', height: '14px' }} />
          <span className="sh-skeleton" style={{ width: '44%', height: '13px' }} />
          <span className="sh-skeleton" style={{ width: '36%', height: '14px', marginTop: '4px' }} />
        </div>
      </div>

      <div className="sh-skeleton-card" style={{ marginBottom: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '14px' }}>
          <span className="sh-skeleton" style={{ width: '136px', height: '16px' }} />
          <span className="sh-skeleton" style={{ width: '110px', height: '22px', borderRadius: '999px' }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
          <span className="sh-skeleton" style={{ height: '62px', borderRadius: '12px' }} />
          <span className="sh-skeleton" style={{ height: '62px', borderRadius: '12px' }} />
          <span className="sh-skeleton" style={{ height: '62px', borderRadius: '12px' }} />
        </div>
      </div>

      <div className="sh-skeleton-card" style={{ marginBottom: '14px', display: 'grid', gap: '12px' }}>
        <span className="sh-skeleton" style={{ width: '140px', height: '16px' }} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <span className="sh-skeleton" style={{ height: '36px' }} />
          <span className="sh-skeleton" style={{ height: '36px' }} />
          <span className="sh-skeleton" style={{ height: '36px' }} />
          <span className="sh-skeleton" style={{ height: '36px' }} />
        </div>
      </div>

      <div className="sh-skeleton-card" style={{ display: 'grid', gap: '8px' }}>
        <span className="sh-skeleton" style={{ width: '150px', height: '16px', marginBottom: '4px' }} />
        <span className="sh-skeleton" style={{ width: '100%', height: '13px' }} />
        <span className="sh-skeleton" style={{ width: '94%', height: '13px' }} />
        <span className="sh-skeleton" style={{ width: '72%', height: '13px' }} />
      </div>
    </div>
  )
}

export function LoansSkeleton({ count = 2 }) {
  return (
    <div style={{ display: 'grid', gap: '14px' }} aria-busy="true" aria-label="Loading loans">
      <div className="sh-skeleton-card" style={{ display: 'grid', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="sh-skeleton" style={{ width: '130px', height: '16px' }} />
          <span className="sh-skeleton" style={{ width: '108px', height: '13px' }} />
        </div>
        <span className="sh-skeleton" style={{ width: '100%', height: '7px', borderRadius: '999px' }} />
      </div>

      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="sh-skeleton-card" style={{ display: 'grid', gap: '14px' }}>
          <div style={{ display: 'flex', gap: '14px' }}>
            <span className="sh-skeleton" style={{ width: '64px', height: '90px', borderRadius: '10px', flexShrink: 0 }} />
            <div style={{ flex: 1, display: 'grid', gap: '8px', alignContent: 'start' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <span className="sh-skeleton" style={{ width: '68%', height: '16px' }} />
                <span className="sh-skeleton" style={{ width: '64px', height: '22px', borderRadius: '999px' }} />
              </div>
              <span className="sh-skeleton" style={{ width: '48%', height: '13px' }} />
              <span className="sh-skeleton" style={{ width: '84px', height: '12px' }} />
              <span className="sh-skeleton" style={{ width: '60%', height: '13px', marginTop: '4px' }} />
            </div>
          </div>
          <span className="sh-skeleton" style={{ width: '100%', height: '6px', borderRadius: '999px' }} />
          <span className="sh-skeleton" style={{ width: '100%', height: '42px', borderRadius: '12px' }} />
        </div>
      ))}
    </div>
  )
}

export function FinesSkeleton({ count = 3 }) {
  return (
    <div style={{ display: 'grid', gap: '12px' }} aria-busy="true" aria-label="Loading charges">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="sh-skeleton-card" style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
          <span className="sh-skeleton" style={{ width: '20px', height: '20px', borderRadius: '6px', flexShrink: 0 }} />
          <span className="sh-skeleton" style={{ width: '56px', height: '78px', borderRadius: '10px', flexShrink: 0 }} />
          <div style={{ flex: 1, display: 'grid', gap: '8px' }}>
            <span className="sh-skeleton" style={{ width: '74%', height: '15px' }} />
            <span className="sh-skeleton" style={{ width: '48%', height: '12px' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
              <span className="sh-skeleton" style={{ width: '82px', height: '16px' }} />
              <span className="sh-skeleton" style={{ width: '110px', height: '20px', borderRadius: '999px' }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

export function ReceiptListSkeleton({ count = 4 }) {
  return (
    <div className="receipt-history-list" aria-busy="true" aria-label="Loading payment history">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="sh-skeleton-card" style={{ minHeight: '92px', display: 'grid', gap: '14px', alignContent: 'center' }}>
          <span className="sh-skeleton" style={{ width: '58%', height: '15px' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="sh-skeleton" style={{ width: '88px', height: '13px' }} />
            <span className="sh-skeleton" style={{ width: '106px', height: '24px', borderRadius: '6px' }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function NotificationsSkeleton({ count = 4 }) {
  return (
    <div style={{ display: 'grid', gap: '10px' }} aria-busy="true" aria-label="Loading notifications">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="sh-skeleton-card" style={{ display: 'grid', gridTemplateColumns: '40px minmax(0, 1fr)', gap: '12px', alignItems: 'start' }}>
          <span className="sh-skeleton" style={{ width: '40px', height: '40px', borderRadius: '12px' }} />
          <div style={{ display: 'grid', gap: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
              <span className="sh-skeleton" style={{ width: '62%', height: '14px' }} />
              <span className="sh-skeleton" style={{ width: '54px', height: '12px' }} />
            </div>
            <span className="sh-skeleton" style={{ width: '92%', height: '12px' }} />
            <span className="sh-skeleton" style={{ width: '68%', height: '12px' }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function SessionsSkeleton({ count = 2 }) {
  return (
    <div style={{ display: 'grid', gap: '12px', padding: '6px 0' }} aria-busy="true" aria-label="Loading sessions">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} style={{ display: 'flex', gap: '12px', alignItems: 'center', padding: '10px 0' }}>
          <span className="sh-skeleton" style={{ width: '36px', height: '36px', borderRadius: '10px', flexShrink: 0 }} />
          <div style={{ flex: 1, display: 'grid', gap: '6px' }}>
            <span className="sh-skeleton" style={{ width: '54%', height: '14px' }} />
            <span className="sh-skeleton" style={{ width: '72%', height: '12px' }} />
            <span className="sh-skeleton" style={{ width: '44%', height: '11px' }} />
          </div>
        </div>
      ))}
    </div>
  )
}
