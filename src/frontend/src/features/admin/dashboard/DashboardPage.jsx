import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../lib/supabase'

const PRESET_RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'custom', label: 'Custom Range' },
]

const CHART_PALETTE = [
  '#6e472a',
  '#b45309',
  '#2e7d32',
  '#1d4ed8',
  '#7c3aed',
  '#be123c',
  '#0f766e',
  '#475569',
]

function isoDateOffset(daysAgo) {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  return d.toISOString().slice(0, 10)
}

function buildRangeIso(preset, customFrom, customTo) {
  const now = new Date()
  if (preset === 'today') {
    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    return { from: start.toISOString(), to: now.toISOString() }
  }
  if (preset === '7d') {
    const start = new Date(now.getTime() - 7 * 24 * 3600 * 1000)
    return { from: start.toISOString(), to: now.toISOString() }
  }
  if (preset === '30d') {
    const start = new Date(now.getTime() - 30 * 24 * 3600 * 1000)
    return { from: start.toISOString(), to: now.toISOString() }
  }
  const from = customFrom ? new Date(`${customFrom}T00:00:00`).toISOString() : new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString()
  const to = customTo ? new Date(`${customTo}T23:59:59.999`).toISOString() : now.toISOString()
  return { from, to }
}

function formatVnd(amount) {
  const num = Number(amount) || 0
  const prefix = num < 0 ? '-' : ''
  return `${prefix}${Math.abs(num).toLocaleString('vi-VN')} đ`
}

export function DashboardPage({ onNavigate }) {
  const [preset, setPreset] = useState('30d')
  const [customFrom, setCustomFrom] = useState(() => isoDateOffset(30))
  const [customTo, setCustomTo] = useState(() => isoDateOffset(0))

  const [kpis, setKpis] = useState(null)
  const [rankings, setRankings] = useState({ top_titles: [], category_trends: [] })
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState(null)

  const isInvalidCustomRange = preset === 'custom' && customFrom && customTo && customFrom > customTo

  const loadAnalytics = useCallback(async () => {
    if (isInvalidCustomRange) {
      setErrorMessage('Start date must be on or before end date.')
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorMessage(null)
    try {
      const { from, to } = buildRangeIso(preset, customFrom, customTo)
      const [{ data: kpiData, error: kpiErr }, { data: rankData, error: rankErr }] = await Promise.all([
        supabase.rpc('get_dashboard_kpis', { p_from: from, p_to: to }),
        supabase.rpc('get_rankings', { p_from: from, p_to: to }),
      ])

      if (kpiErr) throw kpiErr
      if (rankErr) throw rankErr

      setKpis(kpiData || null)
      setRankings({
        top_titles: Array.isArray(rankData?.top_titles) ? rankData.top_titles : [],
        category_trends: Array.isArray(rankData?.category_trends) ? rankData.category_trends : [],
      })
    } catch (err) {
      setErrorMessage(err?.message || 'Unable to load analytics dashboard.')
    } finally {
      setLoading(false)
    }
  }, [preset, customFrom, customTo, isInvalidCustomRange])

  useEffect(() => {
    loadAnalytics()
  }, [loadAnalytics])

  // Prepare stacked monthly category chart data
  const chartData = useMemo(() => {
    const raw = rankings.category_trends || []
    const monthsSet = new Set()
    const categoriesSet = new Set()
    const lookup = {}

    for (const row of raw) {
      const cat = row.category || 'Uncategorized'
      categoriesSet.add(cat)
      if (row.month && Number(row.loan_count) > 0) {
        monthsSet.add(row.month)
        lookup[`${row.month}::${cat}`] = (lookup[`${row.month}::${cat}`] || 0) + Number(row.loan_count)
      }
    }

    const months = Array.from(monthsSet).sort()
    const categories = Array.from(categoriesSet).sort()
    const monthTotals = months.map((m) => ({
      month: m,
      segments: categories.map((cat, idx) => ({
        category: cat,
        count: lookup[`${m}::${cat}`] || 0,
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
      })),
      total: categories.reduce((sum, cat) => sum + (lookup[`${m}::${cat}`] || 0), 0),
    }))
    const maxTotal = Math.max(1, ...monthTotals.map((m) => m.total))

    return { months, categories, monthTotals, maxTotal }
  }, [rankings.category_trends])

  const topMaxCount = useMemo(() => (
    Math.max(1, ...(rankings.top_titles || []).map((t) => Number(t.loan_count) || 0))
  ), [rankings.top_titles])

  const utilizationPct = kpis && kpis.total_stock > 0
    ? Math.round((Number(kpis.items_on_loan) / Number(kpis.total_stock)) * 100)
    : 0

  return (
    <div className="admin-ledger-page">
      <div className="admin-page-title-row">
        <div>
          <h1 className="admin-page-title">Analytics Dashboard</h1>
          <div className="admin-page-desc">
            Real-time operational KPIs, net signed revenue (including reversals), category loan trends, and top borrowed titles.
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {onNavigate && (
            <button type="button" className="admin-btn-primary" onClick={() => onNavigate('reports')}>
              Open Reports & Exports
            </button>
          )}
          <button type="button" className="admin-btn-outline" onClick={loadAnalytics} disabled={loading}>
            ↻ Refresh
          </button>
        </div>
      </div>

      {/* Date Range Controls */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          flexWrap: 'wrap',
          alignItems: 'center',
          padding: '12px 14px',
          background: '#fff',
          border: '1px solid #ede6db',
          borderRadius: '10px',
        }}
      >
        <span style={{ fontSize: '13px', fontWeight: 600, color: '#52473f', marginRight: '4px' }}>Period:</span>
        {PRESET_RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            className={`admin-pill-btn ${preset === r.id ? 'active' : ''}`}
            onClick={() => setPreset(r.id)}
          >
            {r.label}
          </button>
        ))}

        {preset === 'custom' && (
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginLeft: '8px', flexWrap: 'wrap' }}>
            <input
              type="date"
              aria-label="Start date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #d6cec3', fontSize: '13px' }}
            />
            <span style={{ color: '#8c827a' }}>→</span>
            <input
              type="date"
              aria-label="End date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #d6cec3', fontSize: '13px' }}
            />
          </div>
        )}
      </div>

      {errorMessage && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            backgroundColor: '#fee2e2',
            color: '#991b1b',
            fontWeight: 600,
            fontSize: '14px',
          }}
        >
          {errorMessage}
        </div>
      )}

      {loading && !kpis ? (
        <p style={{ color: '#6e665e' }}>Loading analytics...</p>
      ) : (
        <>
          {/* 8 KPI Cards (FR-ANLY-01) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: '14px',
            }}
          >
            <div className="admin-ledger-card">
              <div className="admin-ledger-label">Items on Loan / Total Stock</div>
              <div className="admin-ledger-value" style={{ color: '#241e19' }}>
                {kpis?.items_on_loan ?? 0} <span style={{ fontSize: '16px', color: '#8c827a', fontWeight: 500 }}>/ {kpis?.total_stock ?? 0}</span>
              </div>
              <div className="admin-ledger-caption">{utilizationPct}% active collection utilization</div>
            </div>

            <div className="admin-ledger-card">
              <div className="admin-ledger-label">Overdue Loans</div>
              <div className="admin-ledger-value" style={{ color: (kpis?.overdue_count ?? 0) > 0 ? '#b3261e' : '#2e7d32' }}>
                {kpis?.overdue_count ?? 0}
              </div>
              <div className="admin-ledger-caption">Past due date, awaiting return</div>
            </div>

            <div className="admin-ledger-card">
              <div className="admin-ledger-label">Damaged / Under-Repair</div>
              <div className="admin-ledger-value" style={{ color: '#b45309' }}>
                {kpis?.damaged_copies ?? 0}
              </div>
              <div className="admin-ledger-caption">Copies quarantined or in repair</div>
            </div>

            <div className="admin-ledger-card">
              <div className="admin-ledger-label">Lost Copies</div>
              <div className="admin-ledger-value" style={{ color: '#7f1d1d' }}>
                {kpis?.lost_copies ?? 0}
              </div>
              <div className="admin-ledger-caption">Declared lost in catalog</div>
            </div>

            <div className="admin-ledger-card">
              <div className="admin-ledger-label">Premium Loan Revenue</div>
              <div className="admin-ledger-value" style={{ color: (kpis?.premium_loan_revenue ?? 0) < 0 ? '#b3261e' : '#2e7d32' }}>
                {formatVnd(kpis?.premium_loan_revenue)}
              </div>
              <div className="admin-ledger-caption">Net signed borrow/premium fees</div>
            </div>

            <div className="admin-ledger-card">
              <div className="admin-ledger-label">Fines & Fees Collected</div>
              <div className="admin-ledger-value" style={{ color: (kpis?.fines_collected ?? 0) < 0 ? '#b3261e' : '#2e7d32' }}>
                {formatVnd(kpis?.fines_collected)}
              </div>
              <div className="admin-ledger-caption">Net overdue, damage & loss receipts</div>
            </div>

            <div className="admin-ledger-card">
              <div className="admin-ledger-label">Membership Revenue</div>
              <div className="admin-ledger-value" style={{ color: (kpis?.membership_revenue ?? 0) < 0 ? '#b3261e' : '#6e472a' }}>
                {formatVnd(kpis?.membership_revenue)}
              </div>
              <div className="admin-ledger-caption">Net yearly premium subscriptions</div>
            </div>

            <div className="admin-ledger-card">
              <div className="admin-ledger-label">Active Reservations</div>
              <div className="admin-ledger-value" style={{ color: '#1d4ed8' }}>
                {kpis?.active_reservations ?? 0}
              </div>
              <div className="admin-ledger-caption">Waiting queue & ready-for-pickup holds</div>
            </div>
          </div>

          {/* Charts & Rankings Grid (FR-ANLY-02) */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: '16px', alignItems: 'start' }}>
            {/* Monthly Loans Trend per Category */}
            <section className="admin-ledger-card" style={{ padding: '18px' }}>
              <div style={{ marginBottom: '12px' }}>
                <h2 style={{ margin: 0, fontSize: '16px', color: '#241e19' }}>Monthly Loans Trend by Category</h2>
                <div style={{ fontSize: '12px', color: '#6e665e', marginTop: '2px' }}>
                  Stacked borrowing volume grouped by catalog category within the selected period.
                </div>
              </div>

              {chartData.monthTotals.length === 0 ? (
                <div style={{ padding: '32px 16px', textAlign: 'center', color: '#8c827a', background: '#faf6f0', borderRadius: '8px', fontSize: '13px' }}>
                  No loan activity recorded in this date range.
                </div>
              ) : (
                <>
                  <div style={{ width: '100%', overflowX: 'auto' }}>
                    <svg
                      viewBox={`0 0 ${Math.max(360, chartData.monthTotals.length * 76 + 56)} 220`}
                      width="100%"
                      height="220"
                      role="img"
                      aria-label="Monthly loans by category chart"
                    >
                      {/* Horizontal grid lines */}
                      {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                        const y = 180 - ratio * 150
                        const labelVal = Math.round(ratio * chartData.maxTotal)
                        return (
                          <g key={ratio}>
                            <line x1="38" y1={y} x2="100%" y2={y} stroke="#ede6db" strokeDasharray={ratio === 0 ? undefined : '3 3'} />
                            <text x="32" y={y + 4} textAnchor="end" fontSize="10" fill="#8c827a">
                              {labelVal}
                            </text>
                          </g>
                        )
                      })}

                      {/* Stacked bars */}
                      {chartData.monthTotals.map((m, mIdx) => {
                        const x = 52 + mIdx * 76
                        let currentY = 180
                        return (
                          <g key={m.month}>
                            {m.segments.map((seg) => {
                              if (seg.count <= 0) return null
                              const segHeight = Math.max(4, (seg.count / chartData.maxTotal) * 150)
                              currentY -= segHeight
                              return (
                                <rect
                                  key={seg.category}
                                  x={x}
                                  y={currentY}
                                  width="38"
                                  height={segHeight}
                                  rx="2"
                                  fill={seg.color}
                                >
                                  <title>{`${m.month} · ${seg.category}: ${seg.count} loan(s)`}</title>
                                </rect>
                              )
                            })}
                            <text x={x + 19} y={Math.max(14, currentY - 5)} textAnchor="middle" fontSize="11" fontWeight="700" fill="#241e19">
                              {m.total}
                            </text>
                            <text x={x + 19} y="198" textAnchor="middle" fontSize="11" fill="#52473f">
                              {m.month}
                            </text>
                          </g>
                        )
                      })}
                    </svg>
                  </div>

                  {/* Category Legend */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '10px' }}>
                    {chartData.categories.map((cat, idx) => (
                      <div key={cat} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#52473f' }}>
                        <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: CHART_PALETTE[idx % CHART_PALETTE.length], display: 'inline-block' }} />
                        <span>{cat}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>

            {/* Top 10 Borrowed Titles */}
            <section className="admin-ledger-card" style={{ padding: '18px' }}>
              <div style={{ marginBottom: '12px' }}>
                <h2 style={{ margin: 0, fontSize: '16px', color: '#241e19' }}>Top 10 Borrowed Titles</h2>
                <div style={{ fontSize: '12px', color: '#6e665e', marginTop: '2px' }}>
                  Most circulated catalog titles during the selected period.
                </div>
              </div>

              {rankings.top_titles.length === 0 ? (
                <div style={{ padding: '32px 16px', textAlign: 'center', color: '#8c827a', background: '#faf6f0', borderRadius: '8px', fontSize: '13px' }}>
                  No borrowed titles found in this period.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {rankings.top_titles.map((item, idx) => {
                    const widthPct = Math.max(8, Math.round(((Number(item.loan_count) || 0) / topMaxCount) * 100))
                    return (
                      <div key={item.book_id} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', fontSize: '13px' }}>
                          <div style={{ fontWeight: 600, color: '#241e19' }}>
                            <span style={{ color: '#8c827a', marginRight: '6px' }}>#{idx + 1}</span>
                            {item.title}
                            <span style={{ fontWeight: 400, color: '#8c827a', marginLeft: '6px', fontSize: '12px' }}>
                              ({item.category})
                            </span>
                          </div>
                          <strong style={{ color: '#6e472a', whiteSpace: 'nowrap' }}>{item.loan_count} loan{item.loan_count === 1 ? '' : 's'}</strong>
                        </div>
                        <div style={{ height: '7px', borderRadius: '999px', background: '#f3eee6', overflow: 'hidden' }}>
                          <div style={{ width: `${widthPct}%`, height: '100%', background: '#6e472a', borderRadius: '999px' }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
