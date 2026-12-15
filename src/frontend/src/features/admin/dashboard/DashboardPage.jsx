import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { getCachedView, setCachedView } from '../../../lib/viewCache'
import './analytics.css'
import { AdminBookCover } from '../components/AdminBookCover'
import { AdminDashboardSkeleton } from '../components/AdminSkeletons'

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

  const dashCacheKey = `admin:dashboard:${preset}:${preset === 'custom' ? `${customFrom}:${customTo}` : ''}`
  const initialDash = getCachedView(dashCacheKey)
  const [kpis, setKpis] = useState(() => initialDash?.kpis ?? null)
  const [rankings, setRankings] = useState(() => initialDash?.rankings ?? { top_titles: [], category_trends: [] })
  const [coverByBookId, setCoverByBookId] = useState(() => initialDash?.coverByBookId ?? {})
  const [loading, setLoading] = useState(() => initialDash === undefined)
  const [errorMessage, setErrorMessage] = useState(null)

  const isInvalidCustomRange = preset === 'custom' && customFrom && customTo && customFrom > customTo

  const loadAnalytics = useCallback(async () => {
    if (isInvalidCustomRange) {
      setErrorMessage('Start date must be on or before end date.')
      setLoading(false)
      return
    }
    const existing = getCachedView(dashCacheKey)
    if (existing) {
      setKpis(existing.kpis)
      setRankings(existing.rankings)
      setCoverByBookId(existing.coverByBookId)
      setLoading(false)
    } else {
      setLoading(true)
    }
    setErrorMessage(null)
    try {
      const { from, to } = buildRangeIso(preset, customFrom, customTo)
      const [{ data: kpiData, error: kpiErr }, { data: rankData, error: rankErr }] = await Promise.all([
        supabase.rpc('get_dashboard_kpis', { p_from: from, p_to: to }),
        supabase.rpc('get_rankings', { p_from: from, p_to: to }),
      ])

      if (kpiErr) throw kpiErr
      if (rankErr) throw rankErr

      const nextKpis = kpiData || null
      const topTitles = Array.isArray(rankData?.top_titles) ? rankData.top_titles : []
      const nextRankings = {
        top_titles: topTitles,
        category_trends: Array.isArray(rankData?.category_trends) ? rankData.category_trends : [],
      }
      setKpis(nextKpis)
      setRankings(nextRankings)
      const topIds = Array.from(new Set(topTitles.map((item) => item.book_id).filter(Boolean)))
      let nextCovers = {}
      if (topIds.length > 0) {
        const { data: coverRows } = await supabase.from('books').select('id, cover_path').in('id', topIds)
        if (Array.isArray(coverRows)) {
          const map = {}
          for (const b of coverRows) map[b.id] = b.cover_path ?? null
          nextCovers = map
        }
      }
      setCoverByBookId(nextCovers)
      setCachedView(dashCacheKey, { kpis: nextKpis, rankings: nextRankings, coverByBookId: nextCovers })
    } catch (err) {
      setErrorMessage(err?.message || 'Unable to load analytics dashboard.')
    } finally {
      setLoading(false)
    }
  }, [dashCacheKey, preset, customFrom, customTo, isInvalidCustomRange])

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

  const itemsOnLoan = Number(kpis?.items_on_loan) || 0
  const totalStock = Number(kpis?.total_stock) || 0
  const overdueCount = Number(kpis?.overdue_count) || 0
  const finesCollected = Number(kpis?.fines_collected) || 0
  const membershipRevenue = Number(kpis?.membership_revenue) || 0
  const premiumRevenue = Number(kpis?.premium_loan_revenue) || 0
  const damagedCopies = Number(kpis?.damaged_copies) || 0
  const lostCopies = Number(kpis?.lost_copies) || 0
  const activeReservations = Number(kpis?.active_reservations) || 0

  const utilizationPct = totalStock > 0
    ? Math.min(100, Math.round((itemsOnLoan / totalStock) * 100))
    : 0

  const overdueSharePct = itemsOnLoan > 0
    ? Math.min(100, Math.round((overdueCount / itemsOnLoan) * 100))
    : 0

  const totalPositiveRevenue =
    Math.max(0, finesCollected) + Math.max(0, membershipRevenue) + Math.max(0, premiumRevenue)

  const formatRevenueShare = (amount) => {
    if (amount < 0) return 'Net reversal'
    if (totalPositiveRevenue <= 0) return '0% of revenue'
    return `${Math.round((amount / totalPositiveRevenue) * 100)}% of revenue`
  }

  const formatStockShare = (count) => {
    if (totalStock <= 0 || count <= 0) return '0% of stock'
    const pct = (count / totalStock) * 100
    return `${pct < 1 ? pct.toFixed(1) : Math.round(pct)}% of stock`
  }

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
          <AdminDashboardSkeleton />
        </div>
      ) : (
        <>
          <div className="anly-kpi-grid">
            {/* 1. On Loan vs Total Stock */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">On Loan vs Total Stock</span>
              </div>
              <div>
                <div className="anly-kpi-bottom">
                  <div className="anly-kpi-value">
                    {itemsOnLoan.toLocaleString('vi-VN')}{' '}
                    <span style={{ fontSize: '13.5px', fontWeight: 500, color: '#8b7f73' }}>
                      / {totalStock.toLocaleString('vi-VN')}
                    </span>
                  </div>
                  <span className="anly-kpi-sub">{utilizationPct}% in use</span>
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
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value" style={{ color: overdueCount > 0 ? 'var(--error-red)' : '#241e19' }}>
                  {overdueCount.toLocaleString('vi-VN')}
                </span>
                <span className="anly-kpi-sub">{overdueSharePct}% of loans</span>
              </div>
            </div>

            {/* 3. Fines Collected */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Fines Collected</span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value" style={{ color: finesCollected < 0 ? 'var(--error-red)' : '#241e19' }}>
                  {formatVnd(finesCollected)}
                </span>
                <span className="anly-kpi-sub">{formatRevenueShare(finesCollected)}</span>
              </div>
            </div>

            {/* 4. Membership Revenue */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Membership Revenue</span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value" style={{ color: membershipRevenue < 0 ? 'var(--error-red)' : '#241e19' }}>
                  {formatVnd(membershipRevenue)}
                </span>
                <span className="anly-kpi-sub">{formatRevenueShare(membershipRevenue)}</span>
              </div>
            </div>

            {/* 5. Premium Loan Revenue */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Premium Loan Revenue</span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value" style={{ color: premiumRevenue < 0 ? 'var(--error-red)' : '#241e19' }}>
                  {formatVnd(premiumRevenue)}
                </span>
                <span className="anly-kpi-sub">{formatRevenueShare(premiumRevenue)}</span>
              </div>
            </div>

            {/* 6. Damaged Copies */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Damaged Copies</span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value" style={{ color: damagedCopies > 0 ? '#9a3412' : '#241e19' }}>
                  {damagedCopies.toLocaleString('vi-VN')}
                </span>
                <span className="anly-kpi-sub">{formatStockShare(damagedCopies)}</span>
              </div>
            </div>

            {/* 7. Lost Copies */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Lost Copies</span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value">
                  {lostCopies.toLocaleString('vi-VN')}
                </span>
                <span className="anly-kpi-sub">{formatStockShare(lostCopies)}</span>
              </div>
            </div>

            {/* 8. Active Reservations */}
            <div className="anly-kpi-card">
              <div className="anly-kpi-top">
                <span className="anly-kpi-label">Active Reservations</span>
              </div>
              <div className="anly-kpi-bottom">
                <span className="anly-kpi-value">
                  {activeReservations.toLocaleString('vi-VN')}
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
                            <div className="admin-book-cell">
                              <AdminBookCover coverPath={coverByBookId[item.book_id]} title={item.title} size="sm" />
                              <div className="admin-book-cell-text">
                                <div style={{ fontWeight: 700, color: '#241e19' }}>{item.title}</div>
                                <div style={{ fontSize: '12px', color: '#84786c' }}>{item.authors || 'Unknown Author'}</div>
                              </div>
                            </div>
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
