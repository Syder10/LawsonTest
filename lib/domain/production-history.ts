import { SHIFT_ORDER } from "@/lib/shift-config"
import type { DaySeriesPoint, GroupSeriesPoint, ShiftSeriesPoint } from "@/lib/domain/analytics-contract"

// ============================================================================
// Production history for the manager overview — all-time totals, the year/month
// trend and the shift/group split.
//
// The sums themselves are done in Postgres (cartons_produced_by_period and
// cartons_produced_by_crew, migration 0016) because PostgREST truncates every
// response at its row cap without an error; summing raw packaging rows in the
// route reads LOW once history outgrows the cap. This module holds the rules that
// sit on top of those sums, declared once and imported by the route
// (/api/analytics/production) and by the components that render it:
//
//   • Number() coercion of every numeric the RPCs return (PostgREST sends
//     numeric as a string; `+` would concatenate).
//   • The average per day: total ÷ WORKING days — days on which cartons were
//     actually produced (business decision, 2026-12-05). It was total ÷ calendar
//     days since the first record, which counted Sundays, holidays and no-work days
//     as days of zero output and so read low. Same basis as the pivot tables' daily
//     average (production-pivot: total ÷ days with output), so the two now agree.
//   • The month trend: only the span of months that hold records, with any month
//     in between that recorded nothing shown as 0 — skipping it would draw the
//     line straight across a stoppage and hide it.
//   • The crew order, and the period window a year/month selection covers.
//
// All date arithmetic is UTC: Ghana is UTC+0 and every record date is a UTC
// calendar date (see lib/domain/period.ts).
// ============================================================================

const num = (v: unknown): number => (typeof v === "number" ? v : Number(v) || 0)
const dateOrNull = (v: unknown): string | null => (typeof v === "string" && v.length >= 10 ? v.slice(0, 10) : null)
const iso = (d: Date) => d.toISOString().slice(0, 10)

// ── RPC rows ────────────────────────────────────────────────────────────────

/** One row of cartons_produced_by_period, coerced. */
export interface PeriodTotals {
  /** First day of the period (YYYY-MM-DD): the day, the 1st of the month, or 1 Jan. */
  period: string
  bitters: number
  ginger: number
  total: number
  /** Earliest / latest packaging record date inside the period. */
  firstDate: string | null
  lastDate: string | null
}

export function periodTotalsFrom(raw: ReadonlyArray<Record<string, unknown>> | null | undefined): PeriodTotals[] {
  return (raw ?? [])
    .map((r) => ({
      period: String(r.period).slice(0, 10),
      bitters: num(r.bitters),
      ginger: num(r.ginger),
      total: num(r.total),
      firstDate: dateOrNull(r.first_date),
      lastDate: dateOrNull(r.last_date),
    }))
    .sort((a, b) => a.period.localeCompare(b.period))
}

/** One row of cartons_produced_by_crew, coerced. */
export interface CrewTotals {
  shift: string
  crew: string
  bitters: number
  ginger: number
  total: number
}

export function crewTotalsFrom(raw: ReadonlyArray<Record<string, unknown>> | null | undefined): CrewTotals[] {
  return (raw ?? []).map((r) => ({
    shift: String(r.shift),
    crew: String(r.crew),
    bitters: num(r.bitters),
    ginger: num(r.ginger),
    total: num(r.total),
  }))
}

// ── All time ────────────────────────────────────────────────────────────────

/** Calendar days from `from` to `to`, both inclusive. Never below 1. */
export function calendarDaysInclusive(from: string, to: string): number {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  return Number.isFinite(days) ? Math.max(1, days) : 1
}

export interface AllTimeProduction {
  bitters: number
  ginger: number
  total: number
  /** Date of the first packaging record on file; null when nothing has been filed. */
  firstDate: string | null
  /** Days on which cartons were produced (a packaging total above zero), all time. */
  workingDays: number
  /** total ÷ workingDays; null when no day has output yet (shown as "—", never 0). */
  averagePerDay: number | null
}

/**
 * Folds the all-time year rows into one summary.
 *
 * `workingDays` is counted by the database: the route asks cartons_produced_by_period
 * at day grain for the NUMBER of days with total > 0 (a count, not the rows — a row
 * list would be cut off at PostgREST's row cap once history passed ~3 years and the
 * average would quietly read high).
 */
export function allTimeProduction(years: ReadonlyArray<PeriodTotals>, workingDays: number): AllTimeProduction {
  let bitters = 0
  let ginger = 0
  let total = 0
  let firstDate: string | null = null
  for (const y of years) {
    bitters += y.bitters
    ginger += y.ginger
    total += y.total
    if (y.firstDate && (firstDate === null || y.firstDate < firstDate)) firstDate = y.firstDate
  }
  // Number(): the count arrives over the wire; a missing or odd value means "none".
  const days = Math.max(0, Math.floor(Number(workingDays) || 0))
  return { bitters, ginger, total, firstDate, workingDays: days, averagePerDay: days > 0 ? total / days : null }
}

/** Years that hold packaging records, newest first. */
export function yearsOnRecord(years: ReadonlyArray<PeriodTotals>): number[] {
  return [...new Set(years.map((y) => Number(y.period.slice(0, 4))))]
    .filter((y) => Number.isInteger(y))
    .sort((a, b) => b - a)
}

// ── Period selection ────────────────────────────────────────────────────────

export interface ProductionPeriod {
  year: number
  /** 1–12, or null for the whole year. */
  month: number | null
  /** Inclusive window the selection covers (YYYY-MM-DD). */
  from: string
  to: string
}

/** The calendar window of a year, or of one month of it. */
export function periodWindow(year: number, month: number | null): ProductionPeriod {
  if (month === null) return { year, month, from: `${year}-01-01`, to: `${year}-12-31` }
  return {
    year,
    month,
    from: iso(new Date(Date.UTC(year, month - 1, 1))),
    // Day 0 of the next month is the last day of this one (handles February).
    to: iso(new Date(Date.UTC(year, month, 0))),
  }
}

const parseIntParam = (v: string | null | undefined): number | null => {
  if (v === null || v === undefined || v.trim() === "") return null
  return /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN
}

/**
 * Resolves the requested ?year=&month= against the years on record.
 *
 *   • A malformed year or month is an error (the route answers 400) — never
 *     silently replaced by a default, or the screen would show a period nobody
 *     asked for under the label of the one they did.
 *   • No year asked for: the current year if it holds records, else the latest
 *     year that does, else the current year (an empty chart, honestly labelled).
 *   • A valid year with no records is allowed — the chart is simply empty.
 */
export function resolveProductionPeriod(
  params: { year?: string | null; month?: string | null },
  yearsAvailable: ReadonlyArray<number>,
  currentYear: number,
): { ok: true; period: ProductionPeriod } | { ok: false; error: string } {
  const y = parseIntParam(params.year)
  const m = parseIntParam(params.month)
  if (Number.isNaN(y) || (y !== null && (y < 2000 || y > 2100))) return { ok: false, error: "year must be a four-digit year" }
  if (Number.isNaN(m) || (m !== null && (m < 1 || m > 12))) return { ok: false, error: "month must be 1–12" }

  const year =
    y ?? (yearsAvailable.includes(currentYear) || yearsAvailable.length === 0 ? currentYear : Math.max(...yearsAvailable))
  return { ok: true, period: periodWindow(year, m) }
}

// ── Trend ───────────────────────────────────────────────────────────────────

/**
 * Month points for one year: from the first month holding records to the last,
 * with any month between them that recorded nothing filled in as 0. Months
 * outside that span are not drawn — two months of data shows two months, twelve
 * shows the year. Each point's `date` is the 1st of its month.
 */
export function monthTrend(months: ReadonlyArray<PeriodTotals>, year: number): DaySeriesPoint[] {
  const inYear = months.filter((m) => m.period.startsWith(`${year}-`))
  if (inYear.length === 0) return []
  const byMonth = new Map(inYear.map((m) => [Number(m.period.slice(5, 7)), m]))
  const first = Math.min(...byMonth.keys())
  const last = Math.max(...byMonth.keys())
  const points: DaySeriesPoint[] = []
  for (let mo = first; mo <= last; mo++) {
    const row = byMonth.get(mo)
    points.push({
      date: `${year}-${String(mo).padStart(2, "0")}-01`,
      total: row?.total ?? 0,
      bitters: row?.bitters ?? 0,
      ginger: row?.ginger ?? 0,
    })
  }
  return points
}

/**
 * Day points for one month: every day that holds a packaging record, plus every
 * day that logged an official no-work (with its reason, total 0) — the same
 * points the overview's day series has always drawn.
 */
export function dayTrend(
  days: ReadonlyArray<PeriodTotals>,
  noWork: ReadonlyMap<string, string>,
): DaySeriesPoint[] {
  const points = new Map<string, DaySeriesPoint>()
  for (const d of days) {
    points.set(d.period, { date: d.period, total: d.total, bitters: d.bitters, ginger: d.ginger, noWorkReason: null })
  }
  for (const [date, reason] of noWork) {
    const p = points.get(date)
    if (p) p.noWorkReason = reason
    else points.set(date, { date, total: 0, bitters: 0, ginger: 0, noWorkReason: reason })
  }
  return [...points.values()].sort((a, b) => a.date.localeCompare(b.date))
}

// ── Shift and crew ──────────────────────────────────────────────────────────

/** Crews in display order. Matches the labels cartons_produced_by_crew emits. */
export const CREWS = ["Group 1", "Group 2", "Group 3", "Part Time"] as const

/**
 * The SQL's fallback for a row with no group and no part-time flag. Every
 * submission carries a group (confirmed 2026-11-24), so this should never be
 * non-zero; it is shown only if it ever is, so the bars still sum to the total.
 */
export const UNASSIGNED_CREW = "Unassigned"

/**
 * The crew a record belongs to — the rule cartons_produced_by_crew (0016) applies
 * in SQL, written here for the routes that group rows themselves: a part-time row
 * is "Part Time" whatever its group; otherwise "Group N"; a row with neither is
 * "Unassigned" rather than dropped, so the crews always add up to the total.
 */
export function crewOf(isPartTime: unknown, groupNumber: unknown): string {
  if (isPartTime === true) return "Part Time"
  const g = Number(groupNumber)
  return groupNumber !== null && groupNumber !== undefined && Number.isInteger(g) && g > 0 ? `Group ${g}` : UNASSIGNED_CREW
}

const add = (a: { total: number; bitters: number; ginger: number }, r: CrewTotals) => {
  a.total += r.total
  a.bitters += r.bitters
  a.ginger += r.ginger
}

export function crewSeries(rows: ReadonlyArray<CrewTotals>): GroupSeriesPoint[] {
  const series: GroupSeriesPoint[] = CREWS.map((group) => ({ group, total: 0, bitters: 0, ginger: 0 }))
  const unassigned: GroupSeriesPoint = { group: UNASSIGNED_CREW, total: 0, bitters: 0, ginger: 0 }
  for (const r of rows) add(series.find((s) => s.group === r.crew) ?? unassigned, r)
  return unassigned.total !== 0 ? [...series, unassigned] : series
}

export function shiftSeries(rows: ReadonlyArray<CrewTotals>): ShiftSeriesPoint[] {
  const series: ShiftSeriesPoint[] = SHIFT_ORDER.map((shift) => ({ shift, total: 0, bitters: 0, ginger: 0 }))
  for (const r of rows) {
    const s = series.find((x) => x.shift === r.shift)
    if (s) add(s, r)
  }
  return series
}
