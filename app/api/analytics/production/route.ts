import { NextResponse } from "next/server"
import { requireManager } from "@/lib/auth/guards"
import type { ProductionHistoryReport } from "@/lib/domain/analytics-contract"
import {
  allTimeProduction,
  crewSeries,
  crewTotalsFrom,
  dayTrend,
  monthTrend,
  periodTotalsFrom,
  resolveProductionPeriod,
  shiftSeries,
  yearsOnRecord,
} from "@/lib/domain/production-history"

// ============================================================================
// GET /api/analytics/production?year=YYYY[&month=1-12]
//
// The manager overview's production history: all-time cartons produced (with
// the Bitters/Ginger split and the average per day), the trend for the selected
// year (by month) or month (by day), and the shift/group split for the same
// selection.
//
// WHY A SEPARATE ENDPOINT
// -----------------------
// /api/analytics/report computes the stock alerts from the SAME window as its
// production figures. Widening that window to all time would average every burn
// rate over the plant's whole history and hide a material being used fast this
// month. The overview keeps asking it for the last 7 days; this endpoint carries
// the production figures, so no year/month choice can move a stock alert.
//
// WHY RPCs AND NOT ROWS
// ---------------------
// PostgREST caps every response (Supabase default 1000 rows) and truncates
// silently. The sums are done in Postgres (0016) so each read returns a handful
// of rows however much history there is. Both functions are SECURITY INVOKER:
// the caller's RLS applies, exactly as a direct table read would.
// ============================================================================

type Row = Record<string, unknown>

export async function GET(request: Request) {
  const auth = await requireManager()
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const supabase = auth.ctx.supabase

  const url = new URL(request.url)
  const now = new Date()

  // All-time, one row per year: the totals, the first record date and the years
  // on record, in a single small read.
  //
  // Working days for the all-time average: the number of days with cartons
  // produced. Asked as an exact COUNT of the day-grain rows with total > 0 — the
  // count comes back in the Content-Range header and covers every matching row, so
  // PostgREST's row cap cannot truncate it; limit(1) keeps the body to one row.
  //
  // NOT `head: true`: postgrest-js sends a HEAD/GET rpc's arguments as query-string
  // text, so p_from: null would arrive as the string "null" and fail as a date. A
  // POST keeps the arguments in the JSON body, where null stays null.
  const [yearsRes, workingDaysRes] = await Promise.all([
    supabase.rpc("cartons_produced_by_period", { p_from: null, p_to: null, p_grain: "year" }),
    supabase
      .rpc("cartons_produced_by_period", { p_from: null, p_to: null, p_grain: "day" }, { count: "exact" })
      .gt("total", 0)
      .limit(1),
  ])
  if (yearsRes.error) return NextResponse.json({ error: yearsRes.error.message }, { status: 500 })
  if (workingDaysRes.error) return NextResponse.json({ error: workingDaysRes.error.message }, { status: 500 })
  const yearRows = periodTotalsFrom(yearsRes.data as Row[] | null)
  const years = yearsOnRecord(yearRows)

  const resolved = resolveProductionPeriod(
    { year: url.searchParams.get("year"), month: url.searchParams.get("month") },
    years,
    now.getUTCFullYear(),
  )
  if (!resolved.ok) return NextResponse.json({ error: resolved.error }, { status: 400 })
  const period = resolved.period
  const trendGrain = period.month === null ? "month" : "day"

  const [trendRes, crewRes, noWorkRes] = await Promise.all([
    supabase.rpc("cartons_produced_by_period", { p_from: period.from, p_to: period.to, p_grain: trendGrain }),
    supabase.rpc("cartons_produced_by_crew", { p_from: period.from, p_to: period.to }),
    // No-work reasons only label the day view; a month holds a few dozen at most,
    // well under the row cap.
    trendGrain === "day"
      ? supabase.from("no_work_records").select("date, shift, department, reason").gte("date", period.from).lte("date", period.to)
      : Promise.resolve({ data: [] as Row[], error: null }),
  ])
  const failed = trendRes.error ?? crewRes.error ?? noWorkRes.error
  if (failed) return NextResponse.json({ error: failed.message }, { status: 500 })

  // Same reason text the overview's day series has always shown.
  const noWork = new Map<string, string>()
  for (const nw of (noWorkRes.data ?? []) as Row[]) {
    const d = String(nw.date)
    const entry = nw.shift ? `${nw.department} (${nw.shift}): ${nw.reason}` : `${nw.department}: ${nw.reason}`
    const existing = noWork.get(d)
    noWork.set(d, existing ? `${existing}; ${entry}` : entry)
  }

  const trendRows = periodTotalsFrom(trendRes.data as Row[] | null)
  const crewRows = crewTotalsFrom(crewRes.data as Row[] | null)

  const payload: ProductionHistoryReport = {
    allTime: allTimeProduction(yearRows, workingDaysRes.count ?? 0),
    years,
    period,
    trendGrain,
    trend: trendGrain === "month" ? monthTrend(trendRows, period.year) : dayTrend(trendRows, noWork),
    byShift: shiftSeries(crewRows),
    byGroup: crewSeries(crewRows),
    last_updated: now.toISOString(),
  }
  return NextResponse.json(payload)
}
