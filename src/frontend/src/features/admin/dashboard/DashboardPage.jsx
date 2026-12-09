import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import './analytics.css'

const PRESET_RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: 'custom', label: 'Custom' },
]

const CHART_PALETTE = [
  '#7c4d2b',
  '#3e5c4a',
  '#7c2d12',
  '#8c7a6b',
  '#b45309',
  '#1d4ed8',
  '#0f766e',
  '#6b7280',
]

const CATEGORY_BADGE_COLORS = [
  { bg: '#dcfce7', color: '#166534', ring: '#bbf7d0' },
  { bg: '#fef3c7', color: '#92400e', ring: '#fde68a' },
  { bg: '#eef2ff', color: '#4338ca', ring: '#c7d2fe' },
  { bg: '#fce7f3', color: '#9d174d', ring: '#fbcfe8' },
  { bg: '#f5f0e9', color: '#5a4a3c', ring: '#e9e1d6' },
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
  const from = customFrom
    ? new Date(`${customFrom}T00:00:00`).toISOString()
    : new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString()
  const to = customTo
    ? new Date(`${customTo}T23:59:59.999`).toISOString()
    : now.toISOString()
  return { from, to }
}

function formatVnd(amount) {
  const num = Number(amount) || 0
  const prefix = num < 0 ? '-' : ''
  return `${prefix}${Math.abs(num).toLocaleString('vi-VN')} ₫`
}

function categoryBadgeStyle(name) {
  let hash = 0
  for (let i = 0; i < (name || '').length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % CATEGORY_BADGE_COLORS.length
  }
  return CATEGORY_BADGE_COLORS[Math.abs(hash) % CATEGORY_BADGE_COLORS.length]
}

export function DashboardPage() {
  // UC-27 §2.1 Step 2: default range is 30 days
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

  // Stacked monthly loans trend per category (FR-ANLY-02)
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
    const grandTotal = monthTotals.reduce((acc, m) => acc + m.total, 0)
    const yTicks = maxTotal <= 4
      ? Array.from({ length: maxTotal + 1 }, (_, i) => i)
      : Array.from(new Set([0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(r * maxTotal))))

    return { months, categories, monthTotals, maxTotal, grandTotal, yTicks }
  }, [rankings.category_trends])

  const utilizationPct = kpis && kpis.total_stock > 0
    ? Math.min(100, Math.round((Number(kpis.items_on_loan) / Number(kpis.total_stock)) * 100))
    : 0

  const rangeLabel = preset === 'today'
    ? 'Today'
    : preset === '7d'
      ? 'Last 7 days'
      : preset === '30d'
        ? 'Last 30 days'
        : `${customFrom} → ${customTo}`

  return (
    <div className="anly-page">
      <div className="anly-header">
        <div>
          <h1 className="anly-title">Dashboard</h1>
          <p className="anly-subtitle">
            Library operations, circulation speed, and patron inventory demand at a glance.
          </p>
        </div>

        <div className="anly-range-wrap">
          <div className="anly-range-pills" role="group" aria-label="Analytics date range">
            {PRESET_RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`anly-range-btn ${preset === r.id ? 'active' : ''}`}
                onClick={() => setPreset(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="anly-custom-dates">
              <input
                type="date"
                aria-label="Start date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
              <span style={{ color: '#84786c' }}>→</span>
              <input
                type="date"
                aria-label="End date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </div>
          )}
        </div>
      </div>

      {errorMessage && (
        <div role="alert" className="anly-alert error">
          {errorMessage}
        </div>
      )}

      {/* Section: Key Circulation & Financial Indicators (8 KPIs — FR-ANLY-01) */}
      <div className="anly-section-head">
        <h2 className="anly-section-title">Key Circulation &amp; Financial Indicators</h2>
        <span className="anly-section-note">Net signed revenue (reversals deducted) · Range: {rangeLabel}</span>
      </div>

      {loading && !kpis ? (
        <div className="anly-panel">
          <div className="anly-empty">Loading operational indicators…</div>
        </div>
      ) : (
        <>
          <div className="anly-kpi-grid">
            {/* 1. On Loan vs Total Stock */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">On Loan vs Total Stock</span>
                <span className="anly-kpi-badge" style={{ background: '#f2e8dc', color: '#6e472a' }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
                  </svg>
                </span>
              </div>
              <div>
                <div className="anly-kpi-value">
                  {(kpis?.items_on_loan ?? 0).toLocaleString('vi-VN')}{' '}
                  <span style={{ fontSize: '13.5px', fontWeight: 500, color: '#8b7f73' }}>
                    / {(kpis?.total_stock ?? 0).toLocaleString('vi-VN')}
                  </span>
                </div>
                <div className="anly-util-track">
                  <div className="anly-util-fill" style={{ width: `${utilizationPct}%` }} />
                </div>
              </div>
            </div>

            {/* 2. Overdue Count */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Overdue Count</span>
                <span className="anly-kpi-badge" style={{ background: '#fee2e2', color: '#b91c1c' }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                    <path d="M12 9v4M12 17h.01" />
                  </svg>
                </span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value" style={{ color: (kpis?.overdue_count ?? 0) > 0 ? '#b91c1c' : '#241e19' }}>
                  {(kpis?.overdue_count ?? 0).toLocaleString('vi-VN')}
                </span>
                <span className="anly-kpi-sub">items past due</span>
              </div>
            </div>

            {/* 3. Fines Collected */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Fines Collected</span>
                <span className="anly-kpi-badge" style={{ background: '#f2e8dc', color: '#6e472a' }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="2" y="5" width="20" height="14" rx="2" />
                    <line x1="2" x2="22" y1="10" y2="10" />
                  </svg>
                </span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value" style={{ color: (kpis?.fines_collected ?? 0) < 0 ? '#b91c1c' : '#241e19' }}>
                  {formatVnd(kpis?.fines_collected)}
                </span>
                <span className="anly-kpi-sub">net fines</span>
              </div>
            </div>

            {/* 4. Membership Revenue */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Membership Revenue</span>
                <span className="anly-kpi-badge" style={{ background: '#dcfce7', color: '#166534' }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value" style={{ color: (kpis?.membership_revenue ?? 0) < 0 ? '#b91c1c' : '#241e19' }}>
                  {formatVnd(kpis?.membership_revenue)}
                </span>
                <span className="anly-kpi-sub">net plans</span>
              </div>
            </div>

            {/* 5. Premium Loan Revenue */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Premium Loan Revenue</span>
                <span className="anly-kpi-badge" style={{ background: '#fef3c7', color: '#92400e' }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                </span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value" style={{ color: (kpis?.premium_loan_revenue ?? 0) < 0 ? '#b91c1c' : '#241e19' }}>
                  {formatVnd(kpis?.premium_loan_revenue)}
                </span>
                <span className="anly-kpi-sub">net rentals</span>
              </div>
            </div>

            {/* 6. Damaged Copies */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Damaged Copies</span>
                <span className="anly-kpi-badge" style={{ background: '#fae8e8', color: '#9a3412' }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                  </svg>
                </span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value" style={{ color: '#9a3412' }}>
                  {(kpis?.damaged_copies ?? 0).toLocaleString('vi-VN')}
                </span>
                <span className="anly-kpi-sub">copies</span>
              </div>
            </div>

            {/* 7. Lost Copies */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Lost Copies</span>
                <span className="anly-kpi-badge" style={{ background: '#f0ece7', color: '#57534e' }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                </span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value">
                  {(kpis?.lost_copies ?? 0).toLocaleString('vi-VN')}
                </span>
                <span className="anly-kpi-sub">reported</span>
              </div>
            </div>

            {/* 8. Active Reservations */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Active Reservations</span>
                <span className="anly-kpi-badge" style={{ background: '#ffedd5', color: '#c2410c' }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="4" width="18" height="18" rx="2" />
                    <path d="M16 2v4M8 2v4M3 10h18" />
                  </svg>
                </span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value">
                  {(kpis?.active_reservations ?? 0).toLocaleString('vi-VN')}
                </span>
                <span className="anly-kpi-sub">in queue &amp; ready</span>
              </div>
            </div>
          </div>

          {/* Top 10 Borrowed Titles (FR-ANLY-02) */}
          <section className="anly-panel">
            <div className="anly-panel-head">
              <div>
                <h2 className="anly-panel-title">Title Circulation Rankings</h2>
                <p className="anly-panel-sub">
                  Most circulated catalog titles for the selected period ({rangeLabel}).
                </p>
              </div>
              <span className="anly-badge-outline">Top 10 Borrowed</span>
            </div>

            {rankings.top_titles.length === 0 ? (
              <div className="anly-empty">
                No circulation activity recorded for this period.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="anly-table">
                  <thead>
                    <tr>
                      <th style={{ width: '56px' }}>#</th>
                      <th>Book Title &amp; Author</th>
                      <th>Category</th>
                      <th style={{ textAlign: 'right' }}>Loans</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankings.top_titles.map((item, idx) => {
                      const badge = categoryBadgeStyle(item.category)
                      return (
                        <tr key={item.book_id}>
                          <td className="anly-rank-num">{String(idx + 1).padStart(2, '0')}</td>
                          <td>
                            <div style={{ fontWeight: 700, color: '#241e19' }}>{item.title}</div>
                            <div style={{ fontSize: '12px', color: '#84786c' }}>{item.authors || 'Unknown Author'}</div>
                          </td>
                          <td>
                            <span
                              className="anly-cat-pill"
                              style={{
                                background: badge.bg,
                                color: badge.color,
                                boxShadow: `inset 0 0 0 1px ${badge.ring}`,
                              }}
                            >
                              {item.category || 'Uncategorized'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: '#241e19' }}>
                            {Number(item.loan_count || 0).toLocaleString('vi-VN')}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Monthly Loans Trend per Category (FR-ANLY-02) */}
          <section className="anly-panel">
            <div className="anly-panel-head">
              <div>
                <h2 className="anly-panel-title">Monthly Loans Trend per Category</h2>
                <p className="anly-panel-sub">
                  Stacked monthly issuance grouped by catalog category within the selected range.
                </p>
              </div>
              {chartData.categories.length > 0 && (
                <div className="anly-legend">
                  {chartData.categories.map((cat, idx) => (
                    <span key={cat} className="anly-legend-item">
                      <span className="anly-legend-dot" style={{ background: CHART_PALETTE[idx % CHART_PALETTE.length] }} />
                      {cat}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {chartData.monthTotals.length === 0 ? (
              <div className="anly-empty">
                No circulation activity recorded for this period.
              </div>
            ) : (
              <div className="anly-chart-body">
                <div style={{ width: '100%', overflowX: 'auto' }}>
                  <svg
                    viewBox={`0 0 ${Math.max(520, chartData.monthTotals.length * 104 + 64)} 228`}
                    width="100%"
                    height="228"
                    role="img"
                    aria-label="Monthly loans trend per category"
                  >
                    {chartData.yTicks.map((tickVal) => {
                      const ratio = chartData.maxTotal > 0 ? tickVal / chartData.maxTotal : 0
                      const y = 186 - ratio * 150
                      return (
                        <g key={tickVal}>
                          <line x1="40" y1={y} x2="100%" y2={y} stroke="#f0e9df" strokeDasharray={tickVal === 0 ? undefined : '3 3'} />
                          <text x="32" y={y + 4} textAnchor="end" fontSize="10.5" fill="#8b7f73">
                            {tickVal}
                          </text>
                        </g>
                      )
                    })}

                    {chartData.monthTotals.map((m, mIdx) => {
                      const x = 66 + mIdx * 104
                      let currentY = 186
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
                                width="36"
                                height={segHeight}
                                rx="2"
                                fill={seg.color}
                              >
                                <title>{`${m.month} · ${seg.category}: ${seg.count} loan(s)`}</title>
                              </rect>
                            )
                          })}
                          <text x={x + 18} y={Math.max(16, currentY - 6)} textAnchor="middle" fontSize="11" fontWeight="700" fill="#241e19">
                            {m.total}
                          </text>
                          <text x={x + 18} y="206" textAnchor="middle" fontSize="11.5" fill="#6e6359">
                            {m.month}
                          </text>
                        </g>
                      )
                    })}
                  </svg>
                </div>

                <div className="anly-chart-footer">
                  <span>Overall issuance in range: <strong>{chartData.grandTotal.toLocaleString('vi-VN')} loans</strong></span>
                  <span>{chartData.categories.length} active catalog categor{chartData.categories.length === 1 ? 'y' : 'ies'}</span>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
