import type { Product } from "@/lib/db/types"
import { DISPATCH_BRANCHES, type DispatchBranch } from "@/lib/domain/dispatch"

// ============================================================================
// Daily Distribution Analysis — the Stock Office's running carton ledger, laid
// out exactly as the business's "DAILY DISTRIBUTION ANALYSIS CHART" template
// (Templates/DAILY DISTRIBUTION TEMPLATE.xlsx), but filled from the system's own
// records instead of typed in (business decision, 2026-11-25).
//
// THE TEMPLATE'S ARITHMETIC, column for column
//   C  OVERALL GOODS PRODUCED      — only on a day's "total production" row
//   D  AVAILABLE STOCK             = previous row's closing + L + C
//   E… DISTRIBUTED GOODS           — one column per dispatch destination
//   K  DONATION, LEAKAGES & SAMPLING
//   L  RETURNS
//   M  CLOSING BALANCE             = D − Σ distributed − K
// The first row of the sheet is "Opening balance", whose available stock is the
// balance carried in from before the period (finished_goods_balance_asof, 0017).
//
// ROW ORDER WITHIN A DAY, as the template:  Opening balance → returns →
// dispatches and donations (in the order they were recorded) → total production.
//
// HOW EACH RECORD LANDS
//   • a dispatch      → its cartons under its destination's column
//   • a donation      → its cartons under K
//   • a product return→ ALL its cartons under L, and its SPOILED cartons under K
//                       on the same row — written off at once, so spoilage never
//                       becomes sellable stock (business decision, 2026-11-25)
//   • production      → the day's cartons produced under C, on the last row
//
// The closing balance therefore follows
//   produced − dispatched + returned − spoiled − donated
// which is exactly finished_goods_balance_asof() (0017). The route checks the
// sheet's final closing against that function and reports any difference rather
// than hiding it.
// ============================================================================

/** The distribution columns, in display order: every dispatch destination. */
export const DISTRIBUTION_COLUMNS: readonly DispatchBranch[] = DISPATCH_BRANCHES

/** "All products" adds Bitters and Ginger together, as the template does. */
export type DistributionProduct = Product | "all"

export type DistributionRowKind = "opening" | "return" | "dispatch" | "donation" | "production"

export interface DistributionRow {
  kind: DistributionRowKind
  /** The DETAILS cell. */
  details: string
  /** C — cartons produced (production row only). */
  produced: number | null
  /** D — previous closing + returns + produced. */
  available: number
  /** E… — cartons per destination; only non-zero entries are present. */
  distributed: Partial<Record<DispatchBranch, number>>
  /** K — donations, leakages (spoiled returns) and sampling. */
  leakage: number | null
  /** L — cartons returned. */
  returns: number | null
  /** M — available − Σ distributed − leakage. */
  closing: number
}

export interface DistributionDay {
  date: string
  /** The DATE cell: "1st", "2nd" … (with the month when the sheet spans months). */
  label: string
  rows: DistributionRow[]
}

export interface DistributionSheet {
  opening: number
  days: DistributionDay[]
  closing: number
  /** Period totals per column, for a reader's check — not a template row. */
  totals: {
    produced: number
    distributed: Partial<Record<DispatchBranch, number>>
    distributedTotal: number
    leakage: number
    returns: number
  }
}

// ── Inputs (already product-filtered and summed by the route) ───────────────

export interface DispatchEvent {
  date: string
  /** For ordering within a day. */
  createdAt: string
  destination: string
  cartons: number
  driverName: string
  vehicleReg: string
  waybillNumber: string | null
  /** Who the load was for, from the dispatch form's Details box (0018); null if not given. */
  details: string | null
}

export interface ReturnEvent {
  date: string
  createdAt: string
  cartons: number
  spoiled: number
  returnedFrom: string | null
  driverName: string | null
}

export interface DonationEvent {
  date: string
  createdAt: string
  cartons: number
  recipient: string
}

export interface DistributionInput {
  opening: number
  /** Cartons produced per date. */
  production: ReadonlyMap<string, number>
  dispatches: readonly DispatchEvent[]
  returns: readonly ReturnEvent[]
  donations: readonly DonationEvent[]
}

// ── Labels ──────────────────────────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** 1 → "1st", 2 → "2nd", 11 → "11th", 22 → "22nd". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13
  const suffix = teen ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"
  return `${n}${suffix}`
}

/** The DATE cell. The month is added only when the sheet spans more than one. */
export function dayLabel(date: string, spansMonths: boolean): string {
  const [y, m, d] = date.split("-").map(Number)
  const base = ordinal(d)
  return spansMonths ? `${base} ${MONTHS[m - 1]} ${y}` : base
}

/**
 * A dispatch's DETAILS cell, in the template's pattern "Who (Driver) Where":
 *   "Esther and Anastasia (Elvis Ofori) Techiman", "Linda Achiaa (Kofi Mensah) Float".
 * Without the form's Details text (loads recorded before 0018, or left blank) it
 * reads "(Driver) Where". Vehicle and waybill stay on the dispatch log, not here,
 * to keep the cell as short as the template's.
 */
export function dispatchDetails(e: DispatchEvent): string {
  const who = e.details?.trim()
  return `${who ? `${who} ` : ""}(${e.driverName}) ${e.destination}`
}

export function returnDetails(e: ReturnEvent): string {
  const from = e.returnedFrom ? ` (${e.returnedFrom})` : ""
  const driver = e.driverName ? ` – ${e.driverName}` : ""
  const spoiled = e.spoiled > 0 ? ` · ${e.spoiled} spoiled` : ""
  return `Returns${from}${driver}${spoiled}`
}

export function donationDetails(e: DonationEvent): string {
  return `${e.recipient} (Donation / sampling)`
}

// ── Build ───────────────────────────────────────────────────────────────────

const isDestination = (d: string): d is DispatchBranch => (DISTRIBUTION_COLUMNS as readonly string[]).includes(d)
const byCreated = <T extends { createdAt: string }>(a: T, b: T) => a.createdAt.localeCompare(b.createdAt)

/**
 * Builds the sheet. Days with no movement and no production are left out, as a
 * hand-kept sheet would; the running balance still carries across them.
 *
 * A dispatch to a destination that is not a current column (a historical
 * free-text destination from before 0010) is NOT dropped: it gets its own row,
 * labelled as such, its cartons still leave the balance and still count in
 * `totals.distributedTotal` — so the closing stays true even though no column
 * shows the figure.
 */
export function buildDistributionSheet(input: DistributionInput): DistributionSheet {
  const dates = new Set<string>()
  for (const [d, n] of input.production) if (n !== 0) dates.add(d)
  for (const e of input.dispatches) dates.add(e.date)
  for (const e of input.returns) dates.add(e.date)
  for (const e of input.donations) dates.add(e.date)
  const sorted = [...dates].sort()
  const spansMonths = new Set(sorted.map((d) => d.slice(0, 7))).size > 1

  const totals: DistributionSheet["totals"] = {
    produced: 0,
    distributed: {},
    distributedTotal: 0,
    leakage: 0,
    returns: 0,
  }

  let balance = input.opening
  const days: DistributionDay[] = []

  for (const date of sorted) {
    const rows: DistributionRow[] = []

    rows.push({
      kind: "opening",
      details: "Opening balance",
      produced: null,
      available: balance,
      distributed: {},
      leakage: null,
      returns: null,
      closing: balance,
    })

    for (const e of input.returns.filter((r) => r.date === date).sort(byCreated)) {
      const available = balance + e.cartons
      const closing = available - e.spoiled
      rows.push({
        kind: "return",
        details: returnDetails(e),
        produced: null,
        available,
        distributed: {},
        leakage: e.spoiled > 0 ? e.spoiled : null,
        returns: e.cartons,
        closing,
      })
      totals.returns += e.cartons
      totals.leakage += e.spoiled
      balance = closing
    }

    type Out = { kind: "dispatch"; e: DispatchEvent } | { kind: "donation"; e: DonationEvent }
    const outflows: Out[] = [
      ...input.dispatches.filter((d) => d.date === date).map((e) => ({ kind: "dispatch" as const, e })),
      ...input.donations.filter((d) => d.date === date).map((e) => ({ kind: "donation" as const, e })),
    ].sort((a, b) => a.e.createdAt.localeCompare(b.e.createdAt))

    for (const o of outflows) {
      if (o.kind === "dispatch") {
        const column: DispatchBranch | null = isDestination(o.e.destination) ? o.e.destination : null
        const closing = balance - o.e.cartons
        rows.push({
          kind: "dispatch",
          details: column ? dispatchDetails(o.e) : `${dispatchDetails(o.e)} (destination not a sheet column)`,
          produced: null,
          available: balance,
          distributed: column ? { [column]: o.e.cartons } : {},
          leakage: null,
          returns: null,
          closing,
        })
        if (column) totals.distributed[column] = (totals.distributed[column] ?? 0) + o.e.cartons
        totals.distributedTotal += o.e.cartons
        balance = closing
      } else {
        const closing = balance - o.e.cartons
        rows.push({
          kind: "donation",
          details: donationDetails(o.e),
          produced: null,
          available: balance,
          distributed: {},
          leakage: o.e.cartons,
          returns: null,
          closing,
        })
        totals.leakage += o.e.cartons
        balance = closing
      }
    }

    const produced = input.production.get(date) ?? 0
    if (produced !== 0) {
      const available = balance + produced
      rows.push({
        kind: "production",
        details: "Total production",
        produced,
        available,
        distributed: {},
        leakage: null,
        returns: null,
        closing: available,
      })
      totals.produced += produced
      balance = available
    }

    days.push({ date, label: dayLabel(date, spansMonths), rows })
  }

  return { opening: input.opening, days, closing: balance, totals }
}

// ── Wire contract: GET /api/stock/distribution ──────────────────────────────

export interface DistributionReport {
  filters: { from: string; to: string; product: DistributionProduct }
  columns: readonly DispatchBranch[]
  sheet: DistributionSheet
  /**
   * The system balance at the end of the period (finished_goods_balance_asof).
   * The sheet's closing must equal it; `reconciles` says whether it does, so a
   * difference is shown to the reader rather than silently papered over.
   */
  systemClosing: number
  reconciles: boolean
  last_updated: string
}

/** "1 Nov 2026" (UTC). */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/**
 * The period a sheet covers, as the page and the download both word it. A `from`
 * at or before the all-time floor (passed in) reads "All time to <to>".
 */
export function distributionPeriodLabel(from: string, to: string, allTimeFloor: string): string {
  const start = from <= allTimeFloor ? "All time" : longDate(from)
  return from === to ? longDate(from) : `${start} to ${longDate(to)}`
}

/** Parses ?product=: "Bitters" | "Ginger" | "all" (default). Anything else is null (400). */
export function parseDistributionProduct(v: string | null): DistributionProduct | null {
  if (v === null || v === "" || v === "all") return "all"
  return v === "Bitters" || v === "Ginger" ? v : null
}

/** Σ of a row's distributed columns. */
export const rowDistributed = (r: DistributionRow): number =>
  Object.values(r.distributed).reduce<number>((s, n) => s + (n ?? 0), 0)
