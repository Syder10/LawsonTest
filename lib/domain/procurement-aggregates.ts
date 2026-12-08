// ============================================================================
// The sums behind /api/procurement/report — received, used and given-out totals
// and the dates usage was recorded — moved out of the route with real row types.
//
// They used to be inline lambdas typed `any`, which switched type-checking off for
// every column they read: a mistyped column name compiled and summed to 0 (CLAUDE.md
// "a guessed name compiles and returns nothing"). Here each row type names exactly
// the columns read, so a typo fails the build.
//
// Every number goes through `num()` once, at the point it is read: PostgREST can send
// numeric values as strings, and a bare `+` on a string joins digits instead of
// adding (CLAUDE.md rule 2). `num` also maps null/NaN to 0, the `|| 0` the route
// always applied.
// ============================================================================

/** A numeric column as it may arrive over the wire. */
type Wire = number | string | null | undefined

const num = (v: Wire): number => Number(v) || 0

// ── Row shapes (only the columns these sums read) ───────────────────────────

export interface PackagingQtyRow {
  date: string
  product: string | null
  quantity_cartons_produced: Wire
}

export interface ReceiptRow {
  id: string
  date: string
  material_type: string
  received_by: string | null
  stamp_total_pcs: Wire
  carton_total_pcs: Wire
  ppe_pcs_in: Wire
  ppe_given_pcs: Wire
  ppe_given_to: string | null
  remarks: string | null
}

export interface StockLedgerRow {
  date: string
  material: string
  product: string | null
  quantity_received: Wire
  quantity_used: Wire
}

export interface BlowingQtyRow {
  date: string
  quantity_received_bags: Wire
  preforms_used_bags: Wire
}

export interface UsageTotals {
  received: number
  used: number
  /** Every date that recorded usage — the burn-rate span (stock-status). */
  usedOn: string[]
}

// ── Packaging: cartons produced ─────────────────────────────────────────────

const ofProduct = <T extends { product: string | null }>(rows: readonly T[], product?: string) =>
  product ? rows.filter((r) => r.product === product) : rows

/** Cartons produced, all products or one. */
export function cartonsProduced(rows: readonly PackagingQtyRow[], product?: string): number {
  return ofProduct(rows, product).reduce((s, r) => s + num(r.quantity_cartons_produced), 0)
}

/** Dates on which cartons were produced (consumption of cartons and stamps). */
export function productionDates(rows: readonly PackagingQtyRow[], product?: string): string[] {
  return ofProduct(rows, product)
    .filter((r) => num(r.quantity_cartons_produced) > 0)
    .map((r) => r.date)
}

// ── Raw materials received (stamps, cartons, PPE) ───────────────────────────

/** The received figure for a receipt, from the column its material type uses. */
function receivedOf(r: ReceiptRow): number {
  if (r.material_type === "tax_stamp") return num(r.stamp_total_pcs)
  if (r.material_type.startsWith("carton")) return num(r.carton_total_pcs)
  return num(r.ppe_pcs_in)
}

const ofMaterial = (rows: readonly ReceiptRow[], materialType: string) => rows.filter((r) => r.material_type === materialType)

export function receivedPcs(rows: readonly ReceiptRow[], materialType: string): number {
  return ofMaterial(rows, materialType).reduce((s, r) => s + receivedOf(r), 0)
}

export function givenOutPcs(rows: readonly ReceiptRow[], materialType: string): number {
  return ofMaterial(rows, materialType).reduce((s, r) => s + num(r.ppe_given_pcs), 0)
}

export function givenOutDates(rows: readonly ReceiptRow[], materialType: string): string[] {
  return ofMaterial(rows, materialType)
    .filter((r) => num(r.ppe_given_pcs) > 0)
    .map((r) => r.date)
}

/** A receipt as the stock page and the report list it. */
export function receiptForReport(r: ReceiptRow) {
  return {
    id: r.id,
    date: r.date,
    material_type: r.material_type,
    received_by: r.received_by,
    received_pcs: receivedOf(r),
    given_pcs: num(r.ppe_given_pcs),
    given_to: r.ppe_given_to || null,
    remarks: r.remarks || null,
  }
}

// ── Production ledgers ──────────────────────────────────────────────────────

/** Received / used / usage dates for one material (optionally one product) in stock_records. */
export function ledgerTotals(rows: readonly StockLedgerRow[], material: string, product?: string): UsageTotals {
  const mine = rows.filter((r) => r.material === material && (product ? r.product === product : true))
  return {
    received: mine.reduce((s, r) => s + num(r.quantity_received), 0),
    used: mine.reduce((s, r) => s + num(r.quantity_used), 0),
    usedOn: mine.filter((r) => num(r.quantity_used) > 0).map((r) => r.date),
  }
}

/** Preforms received / used, from the blowing records. */
export function preformTotals(rows: readonly BlowingQtyRow[]): UsageTotals {
  return {
    received: rows.reduce((s, r) => s + num(r.quantity_received_bags), 0),
    used: rows.reduce((s, r) => s + num(r.preforms_used_bags), 0),
    usedOn: rows.filter((r) => num(r.preforms_used_bags) > 0).map((r) => r.date),
  }
}
