import type { DispatchBranch } from "@/lib/domain/dispatch"

// ============================================================================
// The Daily Distribution Analysis's look, taken from the business's template
// (Templates/DAILY DISTRIBUTION TEMPLATE.xlsx) cell by cell, and shared by the
// on-screen sheet and the Excel download so the two cannot differ.
//
// These are PAPER colours, deliberately fixed in both themes like a printed
// form — the same exception the chart series colours make to "semantic tokens
// only". They are written here once, not as Tailwind palette classes.
//
// Theme colours in the template were resolved against ITS workbook theme
// (Office 2023: accent1 156082, accent2 E97132, accent3 196B24, accent5 A02B93,
// accent6 4EA72E, dk2 0E2841) with Excel's tint rule:
//   accent2 +40% → F2AA84   accent3 +40% → 47D45A   accent2 −25% → C04F15
//
// Template columns that do not exist one-for-one in the system (2026-11-25):
//   • TOGO and HO were separate; the system has ONE "Ho & Togo" destination —
//     it takes the HO column's colour (A02B93).
//   • Bolgatanga, Koforidua, Takoradi, Tarkwa, Techiman, Wa had no column; they
//     are plain white, like HEAD OFFICE.
// ============================================================================

export interface CellStyle {
  /** Fill, 6-digit hex without '#'; null = no fill (white paper). */
  fill: string | null
  /** Text colour, 6-digit hex. */
  font: string
  bold: boolean
  /** Point size as in the template (screen scales it). */
  size: number
}

const BLACK = "000000"
const WHITE = "FFFFFF"

export const DIST_TITLE: CellStyle = { fill: "00B050", font: WHITE, bold: true, size: 14 }
export const DIST_CHART_TITLE: CellStyle = { fill: "F2AA84", font: BLACK, bold: true, size: 11 }

export const DIST_COMPANY = "LAWSON COMPANY LIMITED"
export const DIST_CHART_NAME = "DAILY DISTRIBUTION ANALYSIS CHART"

/** The fixed (non-destination) columns: header style, and the fill their body cells carry. */
export const DIST_FIXED = {
  date: { label: "DATE", head: { fill: null, font: BLACK, bold: false, size: 11 }, body: null },
  details: { label: "DETAILS", head: { fill: "156082", font: "0E2841", bold: true, size: 14 }, body: null },
  // The template's header reads "OVERALL GOODS PROUCED" — a typo, corrected here.
  produced: { label: "OVERALL GOODS PRODUCED", head: { fill: "FF0000", font: WHITE, bold: true, size: 11 }, body: "FF0000" },
  available: { label: "AVAILABLE STOCK", head: { fill: "7030A0", font: WHITE, bold: true, size: 12 }, body: "7030A0" },
  distributed: { label: "DISTRIBUTED GOODS", head: { fill: "4EA72E", font: "FF0000", bold: true, size: 11 }, body: null },
  leakage: { label: "DONATION,LEAKAGES & SAMPLING", head: { fill: "C04F15", font: BLACK, bold: false, size: 11 }, body: "C04F15" },
  returns: { label: "RETURNS", head: { fill: WHITE, font: BLACK, bold: true, size: 11 }, body: null },
  closing: { label: "CLOSING BALANCE", head: { fill: "FFFF00", font: BLACK, bold: true, size: 11 }, body: "FFFF00" },
} as const satisfies Record<string, { label: string; head: CellStyle; body: string | null }>

/** Each destination column: its header label and style, and its body fill. */
export const DIST_DESTINATION: Record<DispatchBranch, { label: string; head: CellStyle; body: string | null }> = {
  "Head Office": { label: "HEAD OFFICE", head: { fill: WHITE, font: BLACK, bold: true, size: 11 }, body: null },
  Accra: { label: "ACCRA BRANCH", head: { fill: "FF0000", font: WHITE, bold: true, size: 11 }, body: "FF0000" },
  Bolgatanga: { label: "BOLGATANGA", head: { fill: WHITE, font: BLACK, bold: true, size: 11 }, body: null },
  "Cape Coast": { label: "CAPE COAST", head: { fill: "47D45A", font: BLACK, bold: false, size: 11 }, body: "47D45A" },
  "Ho & Togo": { label: "HO & TOGO", head: { fill: "A02B93", font: BLACK, bold: false, size: 11 }, body: "A02B93" },
  Koforidua: { label: "KOFORIDUA", head: { fill: WHITE, font: BLACK, bold: true, size: 11 }, body: null },
  Takoradi: { label: "TAKORADI", head: { fill: WHITE, font: BLACK, bold: true, size: 11 }, body: null },
  Tarkwa: { label: "TARKWA", head: { fill: WHITE, font: BLACK, bold: true, size: 11 }, body: null },
  Techiman: { label: "TECHIMAN", head: { fill: WHITE, font: BLACK, bold: true, size: 11 }, body: null },
  Wa: { label: "WA", head: { fill: WHITE, font: BLACK, bold: true, size: 11 }, body: null },
  Float: { label: "FLOAT", head: { fill: "4EA72E", font: BLACK, bold: false, size: 11 }, body: "4EA72E" },
}

/**
 * A carton figure as the template's accounting format shows it: thousands
 * separators, up to two decimals (cartons are numeric(12,2)), a zero as "-",
 * and a negative in brackets. null → empty cell.
 */
export function formatCartons(n: number | null): string {
  if (n === null) return ""
  if (n === 0) return "-"
  const s = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(Math.abs(n))
  return n < 0 ? `(${s})` : s
}

/**
 * The Excel number format the template uses on every figure, verbatim. (A
 * "#,##0.##" variant would show whole numbers with a trailing dot, "1,193.".)
 * The cell holds the exact value; a fractional carton displays rounded, as in
 * the template.
 */
export const DIST_NUMBER_FORMAT = '_(* #,##0_);_(* (#,##0);_(* "-"??_);_(@_)'
