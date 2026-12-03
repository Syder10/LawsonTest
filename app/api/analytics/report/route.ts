import { NextResponse } from "next/server"
import { requireAnalysis } from "@/lib/auth/guards"
import { bomFor } from "@/lib/domain/bom"
import { operatingDaysBetween } from "@/lib/domain/operating-days"
import { settingsFromRow } from "@/lib/domain/settings"
import { buildMaterialStatus, THRESHOLD_PAYLOAD, type MaterialStatus } from "@/lib/domain/stock-status"
import { cartonsProducedByDay } from "@/lib/domain/production"
import type { DepartmentReport, KpiValue, OverviewReport, GroupSeriesPoint } from "@/lib/domain/analytics-contract"
import {
  allMaterials,
  columnsFor,
  deptMetrics,
  displayKpi,
  evaluate,
  sourceTables,
  trendSeries,
  type DeptMaterial,
} from "@/lib/domain/dept-metrics"
import { SHIFT_ORDER } from "@/lib/shift-config"
import { crewOf, crewSeries } from "@/lib/domain/production-history"
import { fetchAllPages } from "@/lib/db/paginate"
import type { Product, Shift } from "@/lib/db/types"

// ============================================================================
// Filterable analytics for the manager dashboard.
//
// TWO SCOPES, one endpoint:
//
//   no department  -> "overview": company-wide production, finished goods, and
//                     every ledger material.
//   a department   -> "department": THAT department's own metrics and only the
//                     materials it is responsible for.
//
// WHY THE SCOPES DIFFER
// ---------------------
// `department` PARTITIONS the data, it does not slice it: each record type belongs
// to exactly one department. The previous version applied `.eq("department", …)`
// to every query, so selecting (say) Blowing zeroed out packaging cartons, alcohol,
// caps, labels and caramel, while `remaining` and `finishedGoods` stayed global.
// Every material then reported usedInWindow 0 -> avgPerDay 0 -> daysLeft null ->
// level "none", i.e. "no risk", for materials that were actually being consumed.
// A half-empty, internally inconsistent dashboard for 4 of the 5 departments.
//
// What each department measures, which tables it owns and which materials it
// carries all come from lib/domain/dept-metrics — the single registry, which
// derives table membership from the record-type registry. The response shape lives
// in lib/domain/analytics-contract, shared with the components that read it.
// ============================================================================

const daysBetween = (from: string, to: string) =>
  Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1)

type Row = Record<string, unknown>
const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0)

export async function GET(request: Request) {
  const url = new URL(request.url)
  // The manager reads every department and the overview; the stock office only
  // Packaging (analysisScopeFor). The scope is checked against the RESOLVED
  // department, so "packaging" and "Packaging" are the same and an unknown name
  // cannot slip through to the company-wide overview.
  const auth = await requireAnalysis(deptMetrics(url.searchParams.get("department") ?? "")?.department ?? null)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const supabase = auth.ctx.supabase

  const single = url.searchParams.get("date")
  const today = new Date().toISOString().slice(0, 10)
  const from = single || url.searchParams.get("from") || new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10)
  const to = single || url.searchParams.get("to") || today
  const shift = url.searchParams.get("shift") as Shift | null
  const departmentParam = url.searchParams.get("department")
  const product = url.searchParams.get("product") as Product | null
  const opDays = operatingDaysBetween(from, to)

  const filters = {
    from,
    to,
    shift: shift ?? null,
    department: departmentParam ?? null,
    product: product ?? null,
  }
  const common = {
    filters,
    windowDays: daysBetween(from, to),
    operatingDaysInWindow: opDays,
    thresholds: THRESHOLD_PAYLOAD,
    last_updated: new Date().toISOString(),
  }

  // Current balance for a ledger material, via the derived-ledger RPC. Coerced
  // with Number(): PostgREST serialises numeric as a STRING, which would break
  // the arithmetic downstream.
  const remaining = async (material: string, prod?: Product | null, variant?: string | null) =>
    Number(
      (
        await supabase.rpc("stock_remaining_asof", {
          p_material: material,
          p_date: today,
          p_product: prod ?? null,
          p_variant: variant ?? null,
        })
      ).data ?? 0,
    )

  // Windowed movement totals for a ledger material, plus the dates that actually
  // recorded consumption — the burn rate is measured over the span those dates cover,
  // not over every Mon–Sat in the filter window (see usageSpanOperatingDays).
  const movement = async (m: DeptMaterial): Promise<{ used: number; received: number; usedOn: string[] }> => {
    if (m.material === "preform") {
      let q = supabase
        .from("blowing_daily_records")
        .select("date, quantity_received_bags, preforms_used_bags")
        .gte("date", from)
        .lte("date", to)
      if (shift) q = q.eq("shift", shift)
      const rows = ((await q).data ?? []) as Row[]
      return {
        used: rows.reduce((s, r) => s + num(r.preforms_used_bags), 0),
        received: rows.reduce((s, r) => s + num(r.quantity_received_bags), 0),
        usedOn: rows.filter((r) => num(r.preforms_used_bags) > 0).map((r) => String(r.date)),
      }
    }

    // tax_stamp / carton are never recorded as used — consumption is DERIVED from
    // cartons produced × packaging_bom. Mirror that here so "used in window" and
    // the balance agree.
    if (m.material === "tax_stamp" || m.material === "carton") {
      let q = supabase
        .from("packaging_daily_records")
        .select("date, product, quantity_cartons_produced")
        .gte("date", from)
        .lte("date", to)
      if (shift) q = q.eq("shift", shift)
      if (m.product) q = q.eq("product", m.product)
      const rows = ((await q).data ?? []) as Row[]
      const { data: bom } = await supabase.from("packaging_bom").select("product, stamps_per_carton, cartons_per_carton")
      const bomRows = (bom ?? []) as { product: string; stamps_per_carton: number | string | null; cartons_per_carton: number | string | null }[]
      const rate = (p: unknown) => {
        const row = bomRows.find((b) => b.product === p)
        if (!row) return 0
        return m.material === "tax_stamp" ? num(row.stamps_per_carton) : num(row.cartons_per_carton)
      }
      return {
        used: rows.reduce((s, r) => s + num(r.quantity_cartons_produced) * rate(r.product), 0),
        received: 0, // receipts are logged in raw_materials_received, not here
        usedOn: rows.filter((r) => num(r.quantity_cartons_produced) > 0).map((r) => String(r.date)),
      }
    }

    let q = supabase
      .from("stock_records")
      .select("date, quantity_received, quantity_used")
      .eq("material", m.material)
      .gte("date", from)
      .lte("date", to)
    if (shift) q = q.eq("shift", shift)
    if (m.product) q = q.eq("product", m.product)
    if (m.perVariant) {
      // Herb rows are per variant; the tile aggregates them.
    }
    const rows = ((await q).data ?? []) as Row[]
    return {
      used: rows.reduce((s, r) => s + num(r.quantity_used), 0),
      received: rows.reduce((s, r) => s + num(r.quantity_received), 0),
      usedOn: rows.filter((r) => num(r.quantity_used) > 0).map((r) => String(r.date)),
    }
  }

  // The admin-editable forecast, read once for the whole report. A missing row (0006
  // not applied) degrades to the confirmed defaults rather than zeroing every rate.
  const [settingsRes, recipesRes] = await Promise.all([
    supabase.from("app_settings").select("*").maybeSingle(),
    supabase.from("product_recipes").select("product, ingredient, label, litres_per_carton, display_order"),
  ])
  const settings = settingsFromRow(settingsRes.data, recipesRes.data)
  const configuredBom = bomFor(settings)

  const materialStatus = async (m: DeptMaterial): Promise<MaterialStatus> => {
    const [rem, mv] = await Promise.all([remaining(m.material, m.product ?? null), movement(m)])
    return buildMaterialStatus({
      key: m.key,
      label: m.label,
      unit: m.unit,
      remaining: rem,
      usedInWindow: mv.used,
      usageDates: mv.usedOn,
      windowEnd: to,
      fromISO: today,
      settings,
    })
  }

  // ══════════════════════════════════════════════════════════════════════════
  // DEPARTMENT SCOPE
  // ══════════════════════════════════════════════════════════════════════════
  const def = departmentParam ? deptMetrics(departmentParam) : undefined
  if (departmentParam && def) {
    const tables = sourceTables(def.department)

    // Fetch each owned table ONCE with just the columns its KPIs need.
    //
    // `product` is read on the TREND table of a product-split department
    // (Packaging, Filling Line): the Bitters/Ginger split of the trend, by-shift and
    // by-group series is taken from it. It used to be left out of the select, so
    // every row's product was undefined and those charts drew all-zero bars.
    //
    // Rows are read in pages (fetchAllPages): one request is capped at the PostgREST
    // row limit, and an "All time" window would otherwise read low. A failed read is
    // an error, not an empty table — silently-zero figures look real.
    const trendDef = trendSeries(def.department)
    const perTable = new Map<string, Row[]>()
    const readErrors: string[] = []
    await Promise.all(
      tables.map(async (table) => {
        const cols = columnsFor(def.department, table)
        if (cols.length === 0) {
          perTable.set(table, [])
          return
        }
        const baseCols = table === "stock_records" ? ["id", "date", "shift"] : ["id", "date", "shift", "group_number", "is_part_time"]
        const splitCols = def.productSplit && trendDef?.table === table ? ["product"] : []
        const select = [...new Set([...baseCols, ...splitCols, ...cols])].join(", ")
        const res = await fetchAllPages<Row>((a, b) => {
          let q = (supabase.from(table) as any).select(select).gte("date", from).lte("date", to)
          // Every production table stamps `department`, so scoping by it is correct
          // HERE — unlike the old code, which applied it to unrelated tables too.
          q = q.eq("department", def.department)
          if (shift) q = q.eq("shift", shift)
          if (def.productSplit && product) q = q.eq("product", product)
          return q.order("id").range(a, b)
        })
        if (res.error) readErrors.push(`${table}: ${res.error.message}`)
        perTable.set(table, res.data)
      }),
    )
    if (readErrors.length > 0) {
      console.error("[analytics] department read error:", readErrors.join("; "))
      return NextResponse.json({ error: "Could not load this department's records." }, { status: 500 })
    }

    // Query no_work_records to reflect planned / logged no-work days on the analysis
    let nwQ = supabase
      .from("no_work_records")
      .select("date, shift, department, reason")
      .gte("date", from)
      .lte("date", to)
      .eq("department", def.department)
    if (shift) nwQ = nwQ.eq("shift", shift)
    const { data: nwRows } = await nwQ
    const noWorkMap = new Map<string, string>()
    for (const nw of nwRows ?? []) {
      const d = String(nw.date)
      const existing = noWorkMap.get(d)
      const entry = nw.shift ? `${nw.shift}: ${nw.reason}` : String(nw.reason)
      noWorkMap.set(d, existing ? `${existing}; ${entry}` : entry)
    }

    const kpis: KpiValue[] = def.kpis.map((kpi) => {
      const rows = perTable.get(kpi.table) ?? []
      const sums: Record<string, number> = {}
      for (const r of rows) {
        for (const [k, v] of Object.entries(r)) {
          if (k === "date" || k === "shift") continue
          sums[k] = (sums[k] ?? 0) + num(v)
        }
      }
      return {
        key: kpi.key,
        label: kpi.label,
        ...displayKpi(kpi, evaluate(kpi.compute, sums, rows.length), sums, settings.conversions),
        goodDirection: kpi.goodDirection,
        hint: kpi.hint,
      }
    })

    // Per-day / per-shift / per-group series from THIS department's own trend measure.
    const trend = trendSeries(def.department)
    const trendRows = trend ? (perTable.get(trend.table) ?? []) : []
    const dayMap = new Map<string, { total: number; bitters: number; ginger: number }>()
    for (const r of trendRows) {
      const date = String(r.date)
      const v = trend ? num(r[trend.column]) : 0
      const d = dayMap.get(date) ?? { total: 0, bitters: 0, ginger: 0 }
      d.total += v
      if (def.productSplit && r.product === "Bitters") d.bitters += v
      if (def.productSplit && r.product === "Ginger") d.ginger += v
      dayMap.set(date, d)
    }
    const byDay = [...dayMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, v]) => ({
      date,
      ...v,
      noWorkReason: noWorkMap.get(date) ?? null,
    }))
    // Also include any no-work dates that had 0 production records
    for (const [date, reason] of noWorkMap.entries()) {
      if (!dayMap.has(date)) {
        byDay.push({
          date,
          total: 0,
          bitters: 0,
          ginger: 0,
          noWorkReason: reason,
        })
      }
    }
    byDay.sort((a, b) => a.date.localeCompare(b.date))

    const byShift = SHIFT_ORDER.map((s) => {
      const rows = trendRows.filter((r) => r.shift === s)
      const sum = (pred: (r: Row) => boolean) =>
        rows.filter(pred).reduce((x, r) => x + (trend ? num(r[trend.column]) : 0), 0)
      return {
        shift: s,
        total: sum(() => true),
        bitters: def.productSplit ? sum((r) => r.product === "Bitters") : 0,
        ginger: def.productSplit ? sum((r) => r.product === "Ginger") : 0,
      }
    })

    // By group, on the shared crew rule (crewOf / crewSeries): a record with no group
    // and no part-time flag shows as "Unassigned" instead of silently dropping out,
    // so the bars always add up to the department's total.
    const byGroup: GroupSeriesPoint[] = crewSeries(
      trendRows.map((r) => {
        const v = trend ? num(r[trend.column]) : 0
        return {
          shift: String(r.shift),
          crew: crewOf(r.is_part_time, r.group_number),
          total: v,
          bitters: def.productSplit && r.product === "Bitters" ? v : 0,
          ginger: def.productSplit && r.product === "Ginger" ? v : 0,
        }
      }),
    )

    const materials = await Promise.all(def.materials.map(materialStatus))

    const payload: DepartmentReport = {
      ...common,
      scope: "department",
      department: def.department,
      summary: def.summary,
      productSplit: def.productSplit,
      kpis,
      trend: { label: trend?.label ?? "Output", unit: trend?.unit },
      byDay,
      byShift,
      byGroup,
      materials,
    }
    return NextResponse.json(payload)
  }

  // ══════════════════════════════════════════════════════════════════════════
  // OVERVIEW SCOPE — company-wide
  // ══════════════════════════════════════════════════════════════════════════
  const scopeWindow = (q: any, opts: { product?: boolean } = {}) => {
    q = q.gte("date", from).lte("date", to)
    if (shift) q = q.eq("shift", shift)
    if (opts.product && product) q = q.eq("product", product)
    return q
  }

  // Every list below is read in pages (fetchAllPages), ordered by id: the default
  // window here is "All time", and a single request is capped at the PostgREST row
  // limit, which would make every total read low once history outgrows it.
  const paged = (build: () => any) => fetchAllPages<Row>((a, b) => build().order("id").range(a, b))

  // "Cartons loaded" is what the stock dispatch log recorded in the window — the same
  // source finished_goods_stock() deducts — not the packaging form's loaded field.
  // Two reads: the typed client cannot resolve the dispatch → dispatch_lines FK.
  const [pkgRes, alcRes, preRes, nwOverviewRes, dispatchRes] = await Promise.all([
    paged(() =>
      scopeWindow(
        supabase
          .from("packaging_daily_records")
          .select("id, date, shift, product, quantity_cartons_produced, group_number, is_part_time"),
        { product: true },
      ),
    ),
    paged(() => scopeWindow(supabase.from("stock_records").select("id, quantity_used").eq("material", "alcohol"))),
    paged(() => scopeWindow(supabase.from("blowing_daily_records").select("id, preforms_used_bags"))),
    paged(() => scopeWindow(supabase.from("no_work_records").select("id, date, shift, department, reason"))),
    paged(() => scopeWindow(supabase.from("dispatches").select("id"))),
  ])
  const overviewFailed = pkgRes.error ?? alcRes.error ?? preRes.error ?? nwOverviewRes.error ?? dispatchRes.error
  if (overviewFailed) {
    console.error("[analytics] overview read error:", overviewFailed.message)
    return NextResponse.json({ error: "Could not load the production overview." }, { status: 500 })
  }

  // Lines for the window's loads, in small batches: the ids travel on the URL, and
  // an all-time list of ids in one request would be too long.
  const dispatchIds = dispatchRes.data.map((d) => String(d.id))
  let cartonsLoaded = 0
  for (let i = 0; i < dispatchIds.length; i += 150) {
    const ids = dispatchIds.slice(i, i + 150)
    const lines = await fetchAllPages<Row>((a, b) => {
      let q = supabase.from("dispatch_lines").select("id, cartons").in("dispatch_id", ids)
      if (product) q = q.eq("product", product)
      return q.order("id").range(a, b)
    })
    if (lines.error) {
      console.error("[analytics] dispatch lines read error:", lines.error.message)
      return NextResponse.json({ error: "Could not load the production overview." }, { status: 500 })
    }
    cartonsLoaded += lines.data.reduce((s, l) => s + num(l.cartons), 0)
  }

  const pkg = pkgRes.data
  const ofProduct = (p: string) => pkg.filter((r) => r.product === p)
  const sumProduced = (rows: Row[]) => rows.reduce((s, r) => s + num(r.quantity_cartons_produced), 0)

  // No-work overview map
  const noWorkOverviewMap = new Map<string, string>()
  for (const nw of (nwOverviewRes.data ?? []) as Row[]) {
    const d = String(nw.date)
    const existing = noWorkOverviewMap.get(d)
    const entry = nw.shift ? `${nw.department} (${nw.shift}): ${nw.reason}` : `${nw.department}: ${nw.reason}`
    noWorkOverviewMap.set(d, existing ? `${existing}; ${entry}` : entry)
  }

  // Per-day produced series, shared with the stock dashboard via lib/domain/production
  // so the two cannot drift.
  const byDayRaw = cartonsProducedByDay(pkg)
  const byDay = byDayRaw.map((d) => ({
    ...d,
    noWorkReason: noWorkOverviewMap.get(d.date) ?? null,
  }))
  const pkgDateSet = new Set(byDay.map((d) => d.date))
  for (const [date, reason] of noWorkOverviewMap.entries()) {
    if (!pkgDateSet.has(date)) {
      byDay.push({
        date,
        total: 0,
        bitters: 0,
        ginger: 0,
        noWorkReason: reason,
      })
    }
  }
  byDay.sort((a, b) => a.date.localeCompare(b.date))

  const byShift = SHIFT_ORDER.map((s) => {
    const rows = pkg.filter((r) => r.shift === s)
    return {
      shift: s,
      total: sumProduced(rows),
      bitters: sumProduced(rows.filter((r) => r.product === "Bitters")),
      ginger: sumProduced(rows.filter((r) => r.product === "Ginger")),
    }
  })

  // Same shared crew rule as the department scope: ungrouped rows show as Unassigned.
  const byGroup: GroupSeriesPoint[] = crewSeries(
    pkg.map((r) => {
      const v = num(r.quantity_cartons_produced)
      return {
        shift: String(r.shift),
        crew: crewOf(r.is_part_time, r.group_number),
        total: v,
        bitters: r.product === "Bitters" ? v : 0,
        ginger: r.product === "Ginger" ? v : 0,
      }
    }),
  )

  const [materials, fgRes] = await Promise.all([
    Promise.all(allMaterials().map(materialStatus)),
    supabase.rpc("finished_goods_stock"),
  ])
  const fg = (fgRes.data ?? []) as { product: string; available: number | string | null }[]

  const payload: OverviewReport = {
    ...common,
    scope: "overview",
    totals: {
      production_cartons: sumProduced(pkg),
      bitters_cartons: sumProduced(ofProduct("Bitters")),
      ginger_cartons: sumProduced(ofProduct("Ginger")),
      cartons_loaded: cartonsLoaded,
      alcohol_used: ((alcRes.data ?? []) as Row[]).reduce((s, r) => s + num(r.quantity_used), 0),
      preforms_used: ((preRes.data ?? []) as Row[]).reduce((s, r) => s + num(r.preforms_used_bags), 0),
    },
    finishedGoods: {
      bitters: Number(fg.find((r) => r.product === "Bitters")?.available ?? 0),
      ginger: Number(fg.find((r) => r.product === "Ginger")?.available ?? 0),
    },
    // The configured recipe, resolved from the same settings the material rates used.
    bom: [configuredBom.Bitters, configuredBom.Ginger],
    byDay,
    byShift,
    byGroup,
    materials,
  }
  return NextResponse.json(payload)
}
