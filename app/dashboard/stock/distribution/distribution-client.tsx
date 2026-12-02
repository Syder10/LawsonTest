"use client"

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { AlertTriangle, Download, Loader2, RefreshCw } from "lucide-react"
import { Card, EmptyState, PageHeader } from "@/components/primitives"
import {
  ALL_TIME_FROM,
  DATE_PRESETS,
  DEFAULT_PRESET_FROM,
  requestFrom,
} from "@/lib/domain/date-window"
import {
  distributionPeriodLabel,
  type DistributionProduct,
  type DistributionReport,
  type DistributionRow,
} from "@/lib/domain/distribution"
import {
  DIST_CHART_NAME,
  DIST_CHART_TITLE,
  DIST_COMPANY,
  DIST_DESTINATION,
  DIST_FIXED,
  DIST_TITLE,
  formatCartons,
  type CellStyle,
} from "@/lib/domain/distribution-style"

// ============================================================================
// Daily Distribution Analysis — the Stock Office's sheet, drawn like the
// business's template (Templates/DAILY DISTRIBUTION TEMPLATE.xlsx) and filled
// from the records (lib/domain/distribution, /api/stock/distribution).
//
// The sheet is a PAPER surface: white, black text and the template's fixed fill
// colours in both themes, like a printed form. Its colours come from
// lib/domain/distribution-style, which the Excel download also uses.
//
// It is 18 columns wide, so on a phone the sheet scrolls sideways INSIDE its card;
// the page itself never scrolls sideways.
// ============================================================================

const iso = (d: Date) => d.toISOString().slice(0, 10)

const PRODUCTS: { value: DistributionProduct; label: string }[] = [
  { value: "all", label: "All products" },
  { value: "Bitters", label: "Bitters" },
  { value: "Ginger", label: "Ginger" },
]

const PAPER_LINE = "1px solid #000000"

function headStyle(s: CellStyle): CSSProperties {
  return {
    background: s.fill ? `#${s.fill}` : "#FFFFFF",
    color: `#${s.font}`,
    fontWeight: s.bold ? 700 : 400,
    // The template's point sizes, scaled so its 11pt body reads at 12px.
    fontSize: s.size >= 14 ? 15 : s.size >= 12 ? 13 : 12,
    border: PAPER_LINE,
  }
}

const bodyStyle = (fill: string | null): CSSProperties => ({
  background: fill ? `#${fill}` : "#FFFFFF",
  color: "#000000",
  border: PAPER_LINE,
  fontSize: 12,
})

export function DistributionClient() {
  const [from, setFrom] = useState(() => DEFAULT_PRESET_FROM())
  const [to, setTo] = useState(() => iso(new Date()))
  const [product, setProduct] = useState<DistributionProduct>("all")
  const [data, setData] = useState<DistributionReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const seqRef = useRef(0)

  const query = `from=${requestFrom(from)}&to=${to}&product=${product}`

  const load = useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/stock/distribution?${query}`)
      const json = await res.json().catch(() => null)
      if (seq !== seqRef.current) return
      if (!res.ok) {
        setError((json && typeof json.error === "string" && json.error) || "The request failed.")
        return
      }
      setData(json as DistributionReport)
    } catch {
      if (seq === seqRef.current) setError("The request failed. Check your connection and try again.")
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [query])

  useEffect(() => {
    load()
  }, [load])

  const period = data ? distributionPeriodLabel(data.filters.from, data.filters.to, ALL_TIME_FROM) : ""
  const productName = PRODUCTS.find((p) => p.value === (data?.filters.product ?? product))?.label ?? ""
  const dests = data?.columns ?? []
  const totalCols = 4 + dests.length + 3

  return (
    <div className="space-y-5 animate-fade-in-up">
      <PageHeader
        title="Daily Distribution Analysis"
        description={data ? `${productName} · ${period}` : "Finished goods produced, distributed and returned, day by day"}
        actions={
          <>
            <a
              href={`/api/stock/distribution/export?${query}`}
              aria-disabled={!data}
              className={`h-9 px-3 flex items-center gap-1.5 rounded-lg border border-hairline bg-surface-card text-xs font-bold text-ink-secondary hover:border-brand transition-colors ${
                data ? "" : "pointer-events-none opacity-60"
              }`}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download Excel
            </a>
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="h-9 px-3 flex items-center gap-1.5 rounded-lg border border-hairline bg-surface-card text-xs font-bold text-ink-secondary hover:border-brand transition-colors disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Refresh
            </button>
          </>
        }
      />

      {/* Filters: All time / This month / date range, and the product. */}
      <div className="bg-surface-card rounded-2xl border border-hairline p-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 mr-1">
          {DATE_PRESETS.map((p) => {
            const active = p.from() === from && to === iso(new Date())
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setFrom(p.from())
                  setTo(iso(new Date()))
                }}
                aria-pressed={active}
                className={`h-9 px-3 text-xs font-bold rounded-lg border transition-colors ${
                  active
                    ? "bg-brand-solid text-brand-ink border-brand-solid"
                    : "bg-surface-card text-ink-secondary border-hairline hover:border-brand"
                }`}
              >
                {p.label}
              </button>
            )
          })}
        </div>
        <input
          type="date"
          value={from}
          max={to}
          onChange={(e) => setFrom(e.target.value)}
          aria-label="From date"
          className="h-9 min-w-0 flex-1 px-2 text-xs font-semibold rounded-lg border border-hairline bg-surface-card text-ink-secondary focus:border-brand focus:outline-none"
        />
        <span className="text-ink-muted text-xs" aria-hidden="true">
          to
        </span>
        <input
          type="date"
          value={to}
          min={from}
          max={iso(new Date())}
          onChange={(e) => setTo(e.target.value)}
          aria-label="To date"
          className="h-9 min-w-0 flex-1 px-2 text-xs font-semibold rounded-lg border border-hairline bg-surface-card text-ink-secondary focus:border-brand focus:outline-none"
        />
        <label className="flex items-center gap-2">
          <span className="text-xs font-bold text-ink-secondary">Product</span>
          <select
            value={product}
            onChange={(e) => setProduct(e.target.value as DistributionProduct)}
            className="h-9 px-2 text-xs font-semibold rounded-lg border border-hairline bg-surface-card text-ink-secondary focus:border-brand focus:outline-none"
          >
            {PRODUCTS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <Card>
          <EmptyState
            title="Couldn’t load the distribution analysis"
            description={error}
            action={
              <button
                onClick={load}
                className="h-11 px-4 rounded-xl bg-brand-solid text-brand-ink text-sm font-bold active:scale-[0.97]"
              >
                Retry
              </button>
            }
          />
        </Card>
      )}

      {loading && !data && !error && (
        <div className="flex items-center justify-center py-20 text-ink-muted" aria-busy="true">
          <Loader2 className="w-7 h-7 animate-spin" aria-hidden="true" />
          <span className="sr-only">Loading the distribution analysis</span>
        </div>
      )}

      {data && !data.reconciles && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-critical/40 bg-critical-subtle px-4 py-3 text-sm text-critical-ink"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <p className="min-w-0 break-words">
            This sheet closes at <strong className="tnum">{formatCartons(data.sheet.closing)}</strong> cartons, but the
            system balance at the end of the period is{" "}
            <strong className="tnum">{formatCartons(data.systemClosing)}</strong>. A record may have been added or
            changed while the sheet loaded — refresh, and if it persists, report it.
          </p>
        </div>
      )}

      {data && (
        <Card className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
          <div className="overflow-x-auto rounded-2xl">
            <table className="w-max min-w-full border-collapse text-center tnum" style={{ background: "#FFFFFF" }}>
              <caption className="sr-only">
                Daily distribution analysis, {productName}, {period}
              </caption>
              <thead>
                <tr>
                  <th colSpan={totalCols} scope="colgroup" className="h-14 px-3" style={headStyle(DIST_TITLE)}>
                    {DIST_COMPANY}
                  </th>
                </tr>
                <tr>
                  <th colSpan={totalCols} scope="colgroup" className="h-8 px-3" style={headStyle(DIST_CHART_TITLE)}>
                    {DIST_CHART_NAME}
                  </th>
                </tr>
                <tr>
                  <th rowSpan={2} scope="col" className="px-2 min-w-[3.5rem]" style={headStyle(DIST_FIXED.date.head)}>
                    {DIST_FIXED.date.label}
                  </th>
                  <th rowSpan={2} scope="col" className="px-3 min-w-[18rem]" style={headStyle(DIST_FIXED.details.head)}>
                    {DIST_FIXED.details.label}
                  </th>
                  <th rowSpan={2} scope="col" className="px-2 min-w-[7rem]" style={headStyle(DIST_FIXED.produced.head)}>
                    {DIST_FIXED.produced.label}
                  </th>
                  <th rowSpan={2} scope="col" className="px-2 min-w-[6rem]" style={headStyle(DIST_FIXED.available.head)}>
                    {DIST_FIXED.available.label}
                  </th>
                  <th colSpan={dests.length} scope="colgroup" className="px-2 h-8" style={headStyle(DIST_FIXED.distributed.head)}>
                    {DIST_FIXED.distributed.label}
                  </th>
                  <th rowSpan={2} scope="col" className="px-2 min-w-[9rem]" style={headStyle(DIST_FIXED.leakage.head)}>
                    {DIST_FIXED.leakage.label}
                  </th>
                  <th rowSpan={2} scope="col" className="px-2 min-w-[5rem]" style={headStyle(DIST_FIXED.returns.head)}>
                    {DIST_FIXED.returns.label}
                  </th>
                  <th rowSpan={2} scope="col" className="px-2 min-w-[6.5rem]" style={headStyle(DIST_FIXED.closing.head)}>
                    {DIST_FIXED.closing.label}
                  </th>
                </tr>
                <tr>
                  {dests.map((d) => (
                    <th key={d} scope="col" className="px-1.5 h-10 min-w-[5.5rem]" style={headStyle(DIST_DESTINATION[d].head)}>
                      {DIST_DESTINATION[d].label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.sheet.days.length === 0 && (
                  <tr>
                    <td colSpan={totalCols} className="px-3 py-8" style={bodyStyle(null)}>
                      No production, dispatch, return or donation in this period.
                    </td>
                  </tr>
                )}
                {data.sheet.days.map((day) =>
                  day.rows.map((row, i) => (
                    <SheetRow
                      key={`${day.date}-${i}`}
                      row={row}
                      dests={dests}
                      dateCell={
                        i === 0 ? (
                          <th
                            scope="rowgroup"
                            rowSpan={day.rows.length}
                            className="px-1.5 align-middle font-normal whitespace-nowrap"
                            style={bodyStyle(null)}
                          >
                            {day.label}
                          </th>
                        ) : null
                      }
                    />
                  )),
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}

function SheetRow({
  row,
  dests,
  dateCell,
}: {
  row: DistributionRow
  dests: DistributionReport["columns"]
  dateCell: ReactNode
}) {
  const num = (n: number | null, fill: string | null) => (
    <td className="px-2 h-7 text-right" style={bodyStyle(fill)}>
      {formatCartons(n)}
    </td>
  )
  return (
    <tr>
      {dateCell}
      <td className="px-3 h-7 text-center break-words" style={bodyStyle(null)}>
        {row.details}
      </td>
      {num(row.produced, DIST_FIXED.produced.body)}
      <td className="px-2 h-7 text-center" style={bodyStyle(DIST_FIXED.available.body)}>
        {formatCartons(row.available)}
      </td>
      {dests.map((d) => (
        <td key={d} className="px-2 h-7 text-right" style={bodyStyle(DIST_DESTINATION[d].body)}>
          {formatCartons(row.distributed[d] ?? null)}
        </td>
      ))}
      {num(row.leakage, DIST_FIXED.leakage.body)}
      {num(row.returns, DIST_FIXED.returns.body)}
      {num(row.closing, DIST_FIXED.closing.body)}
    </tr>
  )
}
