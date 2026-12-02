"use client"

import { ArrowLeft } from "lucide-react"
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts"
import { Card, CardHeader, EmptyState, Select } from "@/components/primitives"
import type { ProductionHistoryReport } from "@/lib/domain/analytics-contract"
import { SERIES, GRID, AXIS, fmt, MONTHS, shortDay } from "./viz"

// ============================================================================
// The manager overview's production history: the shared Year/Month filter and
// the trend it drives. The figures arrive already summed and gap-filled from
// /api/analytics/production (lib/domain/production-history); nothing here
// re-derives them — it only labels and draws.
//
// One filter drives BOTH the trend and the shift/group split, so the two charts
// beside each other can never describe different periods.
//
// The trend never scrolls: a year is at most twelve points and a month at most
// 31, drawn across the card's width, with every month labelled (interval 0) in
// the year view.
// ============================================================================

const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const

/** "2026" or "November 2026" — the label of a resolved selection. */
export function periodLabel(period: { year: number; month: number | null }): string {
  return period.month === null ? String(period.year) : `${MONTHS_LONG[period.month - 1]} ${period.year}`
}

export function PeriodFilter({
  years,
  year,
  month,
  onChange,
  disabled,
}: {
  years: number[]
  year: number
  month: number | null
  onChange: (next: { year: number; month: number | null }) => void
  disabled?: boolean
}) {
  // The resolved year is always offered, even when it holds no records yet
  // (a new year before its first submission), so the select never shows blank.
  const options = years.includes(year) ? years : [year, ...years].sort((a, b) => b - a)
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1 min-w-[8rem]">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-secondary">Year</span>
        <Select
          value={year}
          disabled={disabled}
          onChange={(e) => onChange({ year: Number(e.target.value), month })}
          aria-label="Production year"
        >
          {options.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </Select>
      </label>
      <label className="flex flex-col gap-1 min-w-[10rem]">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-secondary">Month</span>
        <Select
          value={month ?? ""}
          disabled={disabled}
          onChange={(e) => onChange({ year, month: e.target.value === "" ? null : Number(e.target.value) })}
          aria-label="Production month"
        >
          <option value="">All months</option>
          {MONTHS_LONG.map((name, i) => (
            <option key={name} value={i + 1}>
              {name}
            </option>
          ))}
        </Select>
      </label>
    </div>
  )
}

interface TooltipEntry {
  dataKey: string
  name: string
  value: number
  color: string
  payload: { noWorkReason?: string | null }
}

function TrendTooltip({ active, payload, label }: { active?: boolean; payload?: TooltipEntry[]; label?: string }) {
  if (!active || !payload?.length) return null
  const reason = payload[0]?.payload?.noWorkReason
  return (
    <div className="rounded-xl border border-hairline bg-surface-raised shadow-lg px-3 py-2 text-xs">
      <p className="font-bold text-ink-primary mb-1">{label}</p>
      {reason && <p className="text-xs text-warning-ink mb-1.5 font-medium max-w-[240px] break-words">No work · {reason}</p>}
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-2 tnum">
          <span className="w-3 h-0.5 rounded-full" style={{ background: p.color }} aria-hidden="true" />
          <span className="text-ink-secondary font-semibold">{p.name}</span>
          <span className="ml-auto font-bold text-ink-primary">{fmt(p.value)}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * Cartons produced for the selected year (one point per month) or month (one
 * point per recorded day). In the year view a click opens that month; in the
 * month view it opens the day's records.
 */
export function ProductionHistoryTrend({
  report,
  onSelectMonth,
  onSelectDay,
  onBackToYear,
}: {
  report: ProductionHistoryReport
  onSelectMonth: (month: number) => void
  onSelectDay: (date: string) => void
  onBackToYear: () => void
}) {
  const byMonth = report.trendGrain === "month"
  const points = report.trend.map((p) => ({
    ...p,
    label: byMonth ? MONTHS[Number(p.date.slice(5, 7)) - 1] : shortDay(p.date),
  }))

  return (
    <Card>
      <CardHeader
        title={`Cartons produced · ${periodLabel(report.period)}`}
        hint={byMonth ? "by month · click a month to see its days" : "by day · click a day to inspect"}
        actions={
          !byMonth ? (
            <button
              type="button"
              onClick={onBackToYear}
              className="min-h-11 px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-bold text-brand hover:bg-brand-subtle transition-colors"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              All of {report.period.year}
            </button>
          ) : undefined
        }
      />
      {points.length === 0 ? (
        <EmptyState
          compact
          title={`Nothing recorded in ${periodLabel(report.period)}`}
          description="Choose another year or month above."
        />
      ) : (
        <div className="p-4 pt-2">
          <ResponsiveContainer width="100%" height={260}>
            <LineChart
              data={points}
              margin={{ top: 8, right: 12, left: -8, bottom: 0 }}
              onClick={(e: { activePayload?: { payload?: { date?: string } }[] } | null) => {
                const date = e?.activePayload?.[0]?.payload?.date
                if (!date) return
                if (byMonth) onSelectMonth(Number(date.slice(5, 7)))
                else onSelectDay(date)
              }}
            >
              <CartesianGrid stroke={GRID} vertical={false} />
              {/* Every month labelled in the year view; days thin out on a phone. */}
              <XAxis
                dataKey="label"
                stroke={AXIS}
                tick={{ fontSize: 11, fill: AXIS }}
                tickLine={false}
                axisLine={{ stroke: GRID }}
                interval={byMonth ? 0 : "preserveStartEnd"}
                minTickGap={byMonth ? 0 : 16}
              />
              <YAxis stroke={AXIS} tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={{ stroke: GRID }} width={48} allowDecimals={false} />
              <Tooltip content={<TrendTooltip />} cursor={{ stroke: AXIS }} />
              <Legend iconType="plainline" wrapperStyle={{ fontSize: 11, fontWeight: 700 }} />
              {/* Dots on: with as few as two points a bare line hides where the data is. */}
              <Line type="monotone" dataKey="total" name="Total" stroke={SERIES.total} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
              <Line type="monotone" dataKey="bitters" name="Bitters" stroke={SERIES.bitters} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
              <Line type="monotone" dataKey="ginger" name="Ginger" stroke={SERIES.ginger} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  )
}
