import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database, Product } from "@/lib/db/types"
import { fetchAllPages } from "@/lib/db/paginate"
import { ALL_TIME_FROM, monthStart } from "@/lib/domain/date-window"
import {
  DISTRIBUTION_COLUMNS,
  buildDistributionSheet,
  parseDistributionProduct,
  type DispatchEvent,
  type DistributionReport,
  type DonationEvent,
  type ReturnEvent,
} from "@/lib/domain/distribution"

// ============================================================================
// Assembles the Daily Distribution Analysis for a window. Shared by the JSON
// route and the Excel download, so the sheet on screen and the file are built
// from the same reads.
//
// Everything is read through the CALLER's RLS. The opening balance and the
// reconciliation figure come from finished_goods_balance_asof() (0017) — the
// one formula "on hand" uses — and every list is read in pages, so "All time"
// is never silently cut short at the PostgREST row cap.
// ============================================================================

type Row = Record<string, unknown>
const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0)
const ISO = /^\d{4}-\d{2}-\d{2}$/
const isIsoDate = (s: string) => ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
const dayBefore = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
// .in() goes on the URL; keep each id list comfortably short.
const ID_CHUNK = 150

export type DistributionLoad =
  | { ok: true; report: DistributionReport }
  | { ok: false; status: number; error: string }

export async function loadDistributionReport(
  supabase: SupabaseClient<Database>,
  params: URLSearchParams,
  now: Date = new Date(),
): Promise<DistributionLoad> {
  const today = now.toISOString().slice(0, 10)
  const from = params.get("from") || monthStart(now)
  const to = params.get("to") || today
  const product = parseDistributionProduct(params.get("product"))

  if (!isIsoDate(from) || !isIsoDate(to)) return { ok: false, status: 400, error: "from and to must be YYYY-MM-DD" }
  if (from > to) return { ok: false, status: 400, error: "from must not be after to" }
  if (product === null) return { ok: false, status: 400, error: "product must be all, Bitters or Ginger" }

  const wants = (p: unknown) => product === "all" || p === product
  const failure = (message: string): DistributionLoad => {
    console.error("[distribution] read error:", message)
    return { ok: false, status: 500, error: "Failed to load the distribution analysis" }
  }

  const [openingRes, closingRes, prodRes, dispatchRes, returnsRes, donationsRes] = await Promise.all([
    // Nothing exists before the all-time floor, so an all-time sheet opens at 0;
    // otherwise the balance through the day before `from`.
    from <= ALL_TIME_FROM
      ? Promise.resolve({ data: [] as Row[], error: null })
      : supabase.rpc("finished_goods_balance_asof", { p_date: dayBefore(from) }),
    supabase.rpc("finished_goods_balance_asof", { p_date: to }),
    supabase.rpc("cartons_produced_by_period", { p_from: from, p_to: to, p_grain: "day" }),
    fetchAllPages<Row>((a, b) =>
      supabase
        .from("dispatches")
        .select("id, date, created_at, destination, driver_name, vehicle_reg, waybill_number, details")
        .gte("date", from)
        .lte("date", to)
        .order("id")
        .range(a, b),
    ),
    fetchAllPages<Row>((a, b) => {
      let q = supabase
        .from("product_returns")
        .select("id, date, created_at, product, cartons, spoilage_cartons, returned_from, driver_name")
        .gte("date", from)
        .lte("date", to)
      if (product !== "all") q = q.eq("product", product)
      return q.order("id").range(a, b)
    }),
    fetchAllPages<Row>((a, b) => {
      let q = supabase
        .from("donations")
        .select("id, date, created_at, product, cartons, recipient")
        .gte("date", from)
        .lte("date", to)
      if (product !== "all") q = q.eq("product", product)
      return q.order("id").range(a, b)
    }),
  ])

  const failed = openingRes.error ?? closingRes.error ?? prodRes.error ?? dispatchRes.error ?? returnsRes.error ?? donationsRes.error
  if (failed) return failure(failed.message)

  // Dispatch cartons for the chosen product(s), per load. Lines are read for the
  // window's loads in chunks; the typed client cannot embed dispatch → lines.
  const headers = dispatchRes.data
  const cartonsByDispatch = new Map<string, number>()
  for (let i = 0; i < headers.length; i += ID_CHUNK) {
    const ids = headers.slice(i, i + ID_CHUNK).map((h) => String(h.id))
    const lines = await fetchAllPages<Row>((a, b) =>
      supabase.from("dispatch_lines").select("id, dispatch_id, product, cartons").in("dispatch_id", ids).order("id").range(a, b),
    )
    if (lines.error) return failure(lines.error.message)
    for (const l of lines.data) {
      if (!wants(l.product)) continue
      const id = String(l.dispatch_id)
      cartonsByDispatch.set(id, (cartonsByDispatch.get(id) ?? 0) + num(l.cartons))
    }
  }

  const dispatches: DispatchEvent[] = headers
    .map((h) => ({
      date: String(h.date),
      createdAt: String(h.created_at),
      destination: String(h.destination),
      cartons: cartonsByDispatch.get(String(h.id)) ?? 0,
      driverName: String(h.driver_name),
      vehicleReg: String(h.vehicle_reg),
      waybillNumber: h.waybill_number ? String(h.waybill_number) : null,
      details: h.details ? String(h.details) : null,
    }))
    // A load that carried none of the chosen product is not on this product's sheet.
    .filter((d) => d.cartons !== 0)

  const returns: ReturnEvent[] = returnsRes.data.map((r) => ({
    date: String(r.date),
    createdAt: String(r.created_at),
    cartons: num(r.cartons),
    spoiled: num(r.spoilage_cartons),
    returnedFrom: r.returned_from ? String(r.returned_from) : null,
    driverName: r.driver_name ? String(r.driver_name) : null,
  }))

  const donations: DonationEvent[] = donationsRes.data.map((d) => ({
    date: String(d.date),
    createdAt: String(d.created_at),
    cartons: num(d.cartons),
    recipient: String(d.recipient),
  }))

  const production = new Map<string, number>()
  for (const p of (prodRes.data ?? []) as Row[]) {
    const n = product === "all" ? num(p.total) : product === "Bitters" ? num(p.bitters) : num(p.ginger)
    production.set(String(p.period).slice(0, 10), n)
  }

  const balanceOf = (rows: Row[] | null) =>
    (rows ?? []).filter((r) => wants(r.product as Product)).reduce((s, r) => s + num(r.available), 0)

  const opening = balanceOf(openingRes.data as Row[] | null)
  const systemClosing = balanceOf(closingRes.data as Row[] | null)
  const sheet = buildDistributionSheet({ opening, production, dispatches, returns, donations })

  return {
    ok: true,
    report: {
      filters: { from, to, product },
      columns: DISTRIBUTION_COLUMNS,
      sheet,
      systemClosing,
      // Cartons carry at most two decimals; compare to the cent, not exactly.
      reconciles: Math.abs(sheet.closing - systemClosing) < 0.005,
      last_updated: now.toISOString(),
    },
  }
}
