"use client"

import { Children, Fragment, isValidElement, useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactElement, type ReactNode } from "react"
import { ChevronLeft, ChevronRight, Download, Loader2, RefreshCw, TrendingUp } from "lucide-react"
import { getSupabaseBrowserClient } from "@/lib/supabase/client"
import { fmtNum, getDaysInMonth, type ProductionPivotMatrix, type ProductionPivotRow } from "@/lib/domain/production-pivot"
import type { PackagingPivotMatrix } from "@/lib/domain/packaging-pivot"
import { noWorkCellKey, placeNoWork, type MatrixColumn, type NoWorkPlacement } from "@/lib/domain/department-matrix"
import { Card, SHIFT_STYLE, ShiftIcon, StatTile, ToggleChip, shiftStyle } from "@/components/primitives"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

// ============================================================================
// The department pivot tables — one view, four configurations.
//
// Packaging, Blowing, Filling Line and Alcohol & Blending each had an ~850-line
// file, ~80% identical: the same month navigator, the same fetch of a month of
// records plus no-work records, the same filter toolbars, the same table. A fix to
// one (a colour, a tap target, a label) had to be made four times, and had not
// been — they had drifted in toolbar labels, tile accents and comments.
//
// What stays per department (in its own file): which table it reads, how a record
// becomes a figure (the matrix builder from lib/domain — figures are never computed
// here), its measure or product toggle, its summary tiles and its CSV export.
// Everything else lives here.
// ============================================================================

export type ShiftFilter = "" | "Morning" | "Afternoon" | "Night"
export type PivotViewMode = "groups" | "shifts"

const SHIFTS = ["Morning", "Afternoon", "Night"] as const
type Shift = (typeof SHIFTS)[number]

// Figures take their shift's colour — Morning amber, Afternoon sky, Night indigo —
// so the plant can read the rotation down a column at a glance (restored at the
// business's request, 2026-12-05). Colour is never the only cue: the shift icon sits
// beside every figure in the group view and heads every column in the shift view.
const TONE_OF: Record<Shift, "morning" | "afternoon" | "night"> = { Morning: "morning", Afternoon: "afternoon", Night: "night" }

// ── Month navigation ─────────────────────────────────────────────────────────

export interface PivotMonth {
  year: number
  month: number
  label: string
  prev: () => void
  next: () => void
  current: () => void
}

export function usePivotMonth(initialYear?: number, initialMonth?: number): PivotMonth {
  const now = useMemo(() => new Date(), [])
  const [year, setYear] = useState<number>(() => initialYear ?? now.getFullYear())
  const [month, setMonth] = useState<number>(() => initialMonth ?? now.getMonth() + 1)

  // Fixed English month names, as before: the app's copy is English throughout.
  const label = new Date(year, month - 1, 1).toLocaleString("en-GB", { month: "long" })

  return {
    year,
    month,
    label,
    prev: () => {
      if (month === 1) {
        setMonth(12)
        setYear((y) => y - 1)
      } else setMonth((m) => m - 1)
    },
    next: () => {
      if (month === 12) {
        setMonth(1)
        setYear((y) => y + 1)
      } else setMonth((m) => m + 1)
    },
    current: () => {
      setYear(now.getFullYear())
      setMonth(now.getMonth() + 1)
    },
  }
}

// ── A month of one department's records, plus its no-work records ────────────

export type PivotTable =
  | "packaging_daily_records"
  | "blowing_daily_records"
  | "filling_line_daily_records"
  | "alcohol_blending_daily_records"

export interface PivotData<T> {
  records: T[]
  /** Reasons by "date|shift" (lowercase shift, or "all" for a whole-day record). */
  noWorkMap: Map<string, string>
  /** No-work placed under the group that recorded it — the printed matrix's rule. */
  noWorkCells: NoWorkPlacement
  loading: boolean
  fetchError: string | null
  reload: () => void
}

export function useDepartmentMonth<T>({
  table,
  select,
  read,
  department,
  year,
  month,
}: {
  table: PivotTable
  select: string
  read: (row: Record<string, unknown>) => T
  /** The department name as no_work_records stores it. */
  department: string
  year: number
  month: number
}): PivotData<T> {
  const supabase = getSupabaseBrowserClient()
  const [records, setRecords] = useState<T[]>([])
  const [noWorkMap, setNoWorkMap] = useState<Map<string, string>>(new Map())
  const [noWorkCells, setNoWorkCells] = useState<NoWorkPlacement>({ cells: new Map(), remarks: new Map() })
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    setFetchError(null)

    const pad = (n: number) => String(n).padStart(2, "0")
    const fromDate = `${year}-${pad(month)}-01`
    const toDate = `${year}-${pad(month)}-${pad(getDaysInMonth(year, month))}`

    try {
      const [recRes, nwRes] = await Promise.all([
        supabase.from(table).select(select).gte("date", fromDate).lte("date", toDate).order("date", { ascending: true }),
        supabase
          .from("no_work_records")
          .select("date, shift, group_number, department, reason")
          .eq("department", department)
          .gte("date", fromDate)
          .lte("date", toDate),
      ])

      if (recRes.error) {
        setFetchError(recRes.error.message)
        setRecords([])
      } else {
        // The select string is chosen at runtime, so the client cannot type the rows;
        // each department's reader (lib/domain/department-matrix) does the narrowing.
        setRecords(((recRes.data ?? []) as unknown as Record<string, unknown>[]).map(read))
      }

      // Records with no shift are whole-day no-work, stored under "date|all".
      const map = new Map<string, string>()
      for (const nw of nwRes.data ?? []) {
        const key = `${String(nw.date)}|${nw.shift ? String(nw.shift).toLowerCase() : "all"}`
        const existing = map.get(key)
        const entry = String(nw.reason)
        map.set(key, existing ? `${existing}; ${entry}` : entry)
      }
      setNoWorkMap(map)
      setNoWorkCells(placeNoWork(nwRes.data ?? []))
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : `Could not load ${department} records`)
      setRecords([])
    } finally {
      setLoading(false)
    }
    // `read` is a module-level function in every caller, so it is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, table, select, department, year, month])

  useEffect(() => {
    void reload()
  }, [reload])

  return { records, noWorkMap, noWorkCells, loading, fetchError, reload }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

export function downloadCsv(content: string, filename: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * Packaging's matrix comes from its own builder (lib/domain/packaging-pivot), which
 * names the figure `cartons` where the generic one says `value`. Field-for-field the
 * same shape — this renames and computes nothing, so the figures are exactly the
 * domain's.
 */
export function packagingAsPivot(m: PackagingPivotMatrix): ProductionPivotMatrix {
  const cell = (c: PackagingPivotMatrix["rows"][number]["group1"]) => ({
    value: c.cartons,
    shifts: c.shifts.map((s) => ({ shift: s.shift, value: s.cartons, tone: s.tone })),
  })
  const { totalCartons, peakCartons, ...summary } = m.summary
  return {
    year: m.year,
    month: m.month,
    monthName: m.monthName,
    productFilter: m.productFilter,
    shiftFilter: m.shiftFilter,
    unit: "ctn",
    summary: { ...summary, totalValue: totalCartons, peakValue: peakCartons },
    rows: m.rows.map((r) => ({
      date: r.date,
      dayOfMonth: r.dayOfMonth,
      dayOfWeek: r.dayOfWeek,
      isWeekend: r.isWeekend,
      group1: cell(r.group1),
      group2: cell(r.group2),
      group3: cell(r.group3),
      partTime: cell(r.partTime),
      byShift: {
        Morning: { value: r.byShift.Morning.cartons, groupNumber: r.byShift.Morning.groupNumber },
        Afternoon: { value: r.byShift.Afternoon.cartons, groupNumber: r.byShift.Afternoon.groupNumber },
        Night: { value: r.byShift.Night.cartons, groupNumber: r.byShift.Night.groupNumber },
      },
      total: r.total,
    })),
  }
}

// ── Shared tiles ─────────────────────────────────────────────────────────────

export function GroupTile({ label, total, share, unit }: { label: string; total: number; share: number; unit: string }) {
  return <StatTile label={label} value={total} unit={unit} sub={`${share.toFixed(1)}% of total`} accent="neutral" />
}

export function DailyAverageTile({ matrix, unit }: { matrix: ProductionPivotMatrix; unit: string }) {
  return (
    <StatTile
      label="Daily average"
      value={Math.round(matrix.summary.dailyAverage)}
      // The label already says "daily"; "/day" on the unit only made it wrap.
      unit={unit}
      sub={matrix.summary.peakDate ? `Peak ${fmtNum(matrix.summary.peakValue)} ${unit}` : "No production"}
      icon={<TrendingUp className="h-4 w-4" aria-hidden="true" />}
      accent="neutral"
    />
  )
}

// ── The view ─────────────────────────────────────────────────────────────────

export interface PivotToggle {
  /** Visible label for the group, e.g. "Measure" or "Product". */
  label: string
  value: string
  onChange: (key: string) => void
  items: { key: string; label: string; tone?: "bitters" | "ginger" }[]
}

const NoWork = ({ title }: { title?: string }) => (
  <span className="whitespace-nowrap text-xs font-bold text-warning-ink" title={title}>
    No work
  </span>
)
const Empty = () => <span className="text-xs text-ink-muted/50">—</span>

export function PivotView({
  department,
  measure,
  month,
  data,
  matrix,
  groupCount,
  toggle,
  shiftFilter,
  onShiftFilter,
  viewMode,
  onViewMode,
  onExport,
  tiles,
  onSelectDay,
}: {
  department: string
  /** What the figures are, with their unit — "Preforms used (bags)". */
  measure: string
  month: PivotMonth
  data: Pick<PivotData<unknown>, "noWorkMap" | "noWorkCells" | "loading" | "fetchError" | "reload">
  matrix: ProductionPivotMatrix
  /** Rotation groups this department runs. Alcohol & Blending has two. */
  groupCount: 2 | 3
  toggle?: PivotToggle
  shiftFilter: ShiftFilter
  onShiftFilter: (s: ShiftFilter) => void
  viewMode: PivotViewMode
  onViewMode: (v: PivotViewMode) => void
  onExport: () => void
  /** The department's StatTiles — one per group it runs, plus its own figures. */
  tiles: ReactNode
  onSelectDay?: (date: string) => void
}) {
  const { noWorkMap, noWorkCells, loading, fetchError, reload } = data
  // Callers pass their tiles as a fragment; count what is inside it.
  const tileCount = Children.toArray(
    isValidElement(tiles) && tiles.type === Fragment ? (tiles as ReactElement<{ children: ReactNode }>).props.children : tiles,
  ).length

  const groupCols: { col: MatrixColumn; label: string; cell: (r: ProductionPivotRow) => ProductionPivotRow["group1"]; total: number; share: number }[] = [
    { col: 1, label: "Group 1", cell: (r) => r.group1, total: matrix.summary.group1Total, share: matrix.summary.group1Share },
    { col: 2, label: "Group 2", cell: (r) => r.group2, total: matrix.summary.group2Total, share: matrix.summary.group2Share },
    ...(groupCount === 3
      ? [{ col: 3 as const, label: "Group 3", cell: (r: ProductionPivotRow) => r.group3, total: matrix.summary.group3Total, share: matrix.summary.group3Share }]
      : []),
    { col: "pt", label: "Part time", cell: (r) => r.partTime, total: matrix.summary.partTimeTotal, share: matrix.summary.partTimeShare },
  ]

  const th = "bg-surface-sunken px-3 py-3 text-right"

  return (
    <div className="space-y-4">
      {/* ── Header and controls ───────────────────────────────────────────── */}
      {/* Was: an eyebrow, a "Pivot Analysis" chip, a table icon, a four-part title
          ("Blowing Matrix — Preforms Used (Bags) — May 2026") and an "Excel-style
          monthly pivot breakdown…" line. The month is in the navigator beside it. */}
      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-4">
          <div>
            <h2 className="text-lg font-bold text-ink-primary sm:text-xl">{department} by day</h2>
            <p className="mt-0.5 text-sm text-ink-secondary">{measure}, by group and shift</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-xl border border-hairline bg-surface-sunken p-1">
              <Button type="button" variant="ghost" size="icon-sm" onClick={month.prev} aria-label="Previous month">
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
              <span className="min-w-[8.5rem] px-1 text-center text-sm font-bold text-ink-primary tnum" aria-live="polite">
                {month.label} {month.year}
              </span>
              <Button type="button" variant="ghost" size="icon-sm" onClick={month.next} aria-label="Next month">
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={month.current}>
              This month
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onExport} disabled={loading || matrix.rows.length === 0}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Export CSV
            </Button>
            <Button type="button" variant="outline" size="icon-sm" onClick={reload} disabled={loading} aria-label="Refresh">
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            {toggle && (
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={toggle.label}>
                <span className="mr-1 text-xs font-semibold text-ink-muted">{toggle.label}</span>
                {toggle.items.map((it) => (
                  <ToggleChip key={it.key} tone={it.tone} pressed={toggle.value === it.key} onClick={() => toggle.onChange(it.key)}>
                    {it.label}
                  </ToggleChip>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Shift">
              <span className="mr-1 text-xs font-semibold text-ink-muted">Shift</span>
              <ToggleChip pressed={shiftFilter === ""} onClick={() => onShiftFilter("")}>
                All
              </ToggleChip>
              {SHIFTS.map((s) => (
                <ToggleChip key={s} tone={TONE_OF[s]} pressed={shiftFilter === s} onClick={() => onShiftFilter(s)} icon={<ShiftIcon shift={s} />}>
                  {s}
                </ToggleChip>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Columns">
            <span className="mr-1 text-xs font-semibold text-ink-muted">Columns</span>
            <ToggleChip pressed={viewMode === "groups"} onClick={() => onViewMode("groups")}>
              By group
            </ToggleChip>
            <ToggleChip pressed={viewMode === "shifts"} onClick={() => onViewMode("shifts")}>
              By shift
            </ToggleChip>
          </div>
        </div>
      </Card>

      {/* Columns follow the tile count. Departments carry six or seven tiles (Filling
          Line: three groups plus a per-product split). An auto-fit grid tried here
          first put six on a row and stranded the seventh, full-size and alone, on a
          second row (screenshot, 1440px, 2026-12). Now: one even row from `xl`, where
          the content is ~1100px wide; four columns at `lg`, beside the sidebar; three,
          then two, below that. */}
      <div
        // max-sm: an odd last tile spans the two-column phone row instead of sitting
        // alone at half width.
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-[repeat(var(--tiles),minmax(0,1fr))] max-sm:[&>*:last-child:nth-child(odd)]:col-span-2"
        style={{ "--tiles": tileCount } as CSSProperties}
      >
        {tiles}
      </div>

      {/* ── The table ─────────────────────────────────────────────────────── */}
      <Card>
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-24 text-ink-muted" aria-busy="true">
            <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
            <p className="text-sm font-semibold">
              Loading {month.label} {month.year}…
            </p>
          </div>
        ) : fetchError ? (
          <div className="space-y-3 p-8 text-center">
            <p className="text-sm font-semibold text-critical-ink">{fetchError}</p>
            <Button type="button" onClick={reload}>
              Try again
            </Button>
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse text-left">
              <thead>
                <tr className="sticky top-0 z-10 border-b border-hairline bg-surface-sunken text-xs font-bold uppercase tracking-wider text-ink-muted">
                  <th scope="col" className="w-28 bg-surface-sunken px-3.5 py-3">
                    Date
                  </th>
                  <th scope="col" className="w-16 bg-surface-sunken px-2.5 py-3">
                    Day
                  </th>
                  {viewMode === "groups"
                    ? groupCols.map((g) => (
                        <th key={g.col} scope="col" className={th}>
                          {g.label}
                        </th>
                      ))
                    : SHIFTS.map((s) => (
                        <th key={s} scope="col" className={th}>
                          <span className={cn("inline-flex items-center justify-end gap-1.5", SHIFT_STYLE[s].ink)}>
                            <ShiftIcon shift={s} />
                            {s}
                          </span>
                        </th>
                      ))}
                  <th scope="col" className="w-28 bg-surface-sunken px-4 py-3 text-right text-ink-primary">
                    Total
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-hairline text-sm text-ink-primary">
                {matrix.rows.map((r) => {
                  const isPeak = matrix.summary.peakDate === r.date && r.total > 0
                  const all = noWorkMap.get(`${r.date}|all`)
                  // A whole-day record ("all") also covers every shift.
                  const noWorkFor = (s: Shift) => noWorkMap.get(`${r.date}|${s.toLowerCase()}`) ?? all
                  const dateHasNoWork = SHIFTS.some((s) => noWorkMap.has(`${r.date}|${s.toLowerCase()}`)) || all !== undefined
                  const noWorkSummary = SHIFTS.map(noWorkFor)
                    .filter(Boolean)
                    .filter((v, i, a) => a.indexOf(v) === i)
                    .join("; ")

                  return (
                    <tr
                      key={r.date}
                      onClick={() => onSelectDay?.(r.date)}
                      className={cn(
                        "transition-colors",
                        onSelectDay ? "cursor-pointer hover:bg-brand-subtle/40" : "hover:bg-surface-sunken/40",
                        r.isWeekend && "bg-surface-sunken/30 text-ink-muted",
                        dateHasNoWork && r.total === 0 && !isPeak && "bg-warning-subtle/50",
                        isPeak && "bg-good-subtle/30",
                      )}
                    >
                      <td className="whitespace-nowrap px-3.5 py-2.5 text-xs font-bold tnum">
                        {/* The row is clickable with a mouse; this button is the same
                            action for the keyboard, which a clickable <tr> never was. */}
                        {onSelectDay ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onSelectDay(r.date)
                            }}
                            className={cn(
                              "-mx-1 rounded px-1 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                              isPeak && "text-good-ink",
                            )}
                            aria-label={`Open ${r.date}`}
                          >
                            {r.date.slice(5)}
                          </button>
                        ) : (
                          <span className={cn(isPeak && "text-good-ink")}>{r.date.slice(5)}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-xs font-semibold">
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5",
                            r.isWeekend ? "border border-hairline bg-surface-sunken text-ink-muted" : "text-ink-secondary",
                          )}
                        >
                          {r.dayOfWeek}
                        </span>
                      </td>

                      {viewMode === "groups"
                        ? groupCols.map((g) => {
                            const c = g.cell(r)
                            return (
                              <td key={g.col} className="px-3 py-2.5 text-right">
                                {c.value > 0 ? (
                                  <span className="inline-flex items-center justify-end gap-1">
                                    {c.shifts[0] && <ShiftIcon shift={c.shifts[0].shift} />}
                                    <span className={cn("text-sm font-bold tnum", shiftStyle(c.shifts[0]?.shift)?.ink)}>{fmtNum(c.value)}</span>
                                  </span>
                                ) : noWorkCells.cells.has(noWorkCellKey(r.date, g.col)) ? (
                                  <NoWork title={noWorkCells.remarks.get(r.date)} />
                                ) : (
                                  <Empty />
                                )}
                              </td>
                            )
                          })
                        : SHIFTS.map((s) => {
                            const c = r.byShift[s]
                            const nw = noWorkFor(s)
                            return (
                              <td key={s} className="px-3 py-2.5 text-right">
                                {c.value > 0 ? (
                                  <span className="flex flex-col items-end">
                                    <span className={cn("text-sm font-bold tnum", SHIFT_STYLE[s].ink)}>{fmtNum(c.value)}</span>
                                    {c.groupNumber && <span className="text-xs font-semibold text-ink-muted">Grp {c.groupNumber}</span>}
                                  </span>
                                ) : nw ? (
                                  <NoWork title={nw} />
                                ) : (
                                  <Empty />
                                )}
                              </td>
                            )
                          })}

                      <td className="whitespace-nowrap bg-surface-sunken/20 px-4 py-2.5 text-right text-sm font-bold tnum">
                        {r.total > 0 ? (
                          <span className={isPeak ? "text-good-ink" : "text-ink-primary"}>{fmtNum(r.total)}</span>
                        ) : dateHasNoWork ? (
                          <NoWork title={noWorkSummary} />
                        ) : (
                          <span className="text-xs text-ink-muted/50">0</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>

              <tfoot>
                <tr className="border-t-2 border-hairline bg-surface-sunken text-sm font-bold text-ink-primary">
                  <td colSpan={2} className="px-3.5 py-3 text-xs uppercase tracking-wider">
                    Month total
                  </td>
                  {viewMode === "groups"
                    ? groupCols.map((g) => (
                        <td key={g.col} className="px-3 py-3 text-right tnum">
                          {fmtNum(g.total)}
                        </td>
                      ))
                    : SHIFTS.map((s) => (
                        <td key={s} className={cn("px-3 py-3 text-right tnum", SHIFT_STYLE[s].ink)}>
                          {fmtNum(matrix.rows.reduce((sum, r) => sum + r.byShift[s].value, 0))}
                        </td>
                      ))}
                  <td className="bg-brand-subtle/40 px-4 py-3 text-right text-base font-bold text-brand-subtle-ink tnum">
                    {fmtNum(matrix.summary.totalValue)}
                  </td>
                </tr>
                {viewMode === "groups" && matrix.summary.totalValue > 0 && (
                  <tr className="border-t border-hairline bg-surface-card text-xs font-semibold text-ink-secondary">
                    <td colSpan={2} className="px-3.5 py-2 uppercase tracking-wider text-ink-muted">
                      Share
                    </td>
                    {groupCols.map((g) => (
                      <td key={g.col} className="px-3 py-2 text-right tnum">
                        {g.share.toFixed(1)}%
                      </td>
                    ))}
                    <td className="bg-surface-sunken/40 px-4 py-2 text-right font-bold text-ink-primary tnum">100.0%</td>
                  </tr>
                )}
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
