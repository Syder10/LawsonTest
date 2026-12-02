import ExcelJS from "exceljs"
import type { DistributionReport } from "@/lib/domain/distribution"
import {
  DIST_CHART_NAME,
  DIST_CHART_TITLE,
  DIST_COMPANY,
  DIST_DESTINATION,
  DIST_FIXED,
  DIST_NUMBER_FORMAT,
  DIST_TITLE,
  type CellStyle,
} from "@/lib/domain/distribution-style"

// ============================================================================
// The Daily Distribution Analysis as an .xlsx laid out like the business's
// template: merged title rows, the two-row header, a DATE cell merged down each
// day, the template's colours (lib/domain/distribution-style), its accounting
// number format, and its LIVE formulas:
//
//   AVAILABLE STOCK  = previous row's CLOSING + RETURNS + PRODUCED
//   CLOSING BALANCE  = AVAILABLE − Σ distributed − DONATION/LEAKAGE
//
// Each formula cell also carries the computed value as its cached result, so the
// file shows the right figures before Excel recalculates and matches the screen.
// The very first AVAILABLE cell is the opening balance as a plain number, as in
// the template.
// ============================================================================

const FONT = "Aptos Narrow"
const THIN = { style: "thin" as const }
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN }

const fill = (hex: string | null): ExcelJS.Fill | undefined =>
  hex ? { type: "pattern", pattern: "solid", fgColor: { argb: `FF${hex}` } } : undefined

function styleCell(cell: ExcelJS.Cell, s: CellStyle, opts: { wrap?: boolean; center?: boolean } = {}) {
  cell.font = { name: FONT, size: s.size, bold: s.bold, color: { argb: `FF${s.font}` } }
  const f = fill(s.fill)
  if (f) cell.fill = f
  cell.border = BORDER
  cell.alignment = { horizontal: opts.center === false ? undefined : "center", vertical: "middle", wrapText: !!opts.wrap }
}

function bodyCell(cell: ExcelJS.Cell, bodyFill: string | null, numeric: boolean) {
  cell.font = { name: FONT, size: 11, color: { argb: "FF000000" } }
  const f = fill(bodyFill)
  if (f) cell.fill = f
  cell.border = BORDER
  if (numeric) cell.numFmt = DIST_NUMBER_FORMAT
}

const PRODUCT_LABEL = { all: "ALL PRODUCTS", Bitters: "BITTERS", Ginger: "GINGER" } as const

export async function buildDistributionWorkbook(report: DistributionReport, periodLabel: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet("Daily Distribution")

  const dests = report.columns
  // Column numbers (1-based): A date, B details, C produced, D available,
  // then one per destination, then leakage, returns, closing.
  const C_DATE = 1
  const C_DETAILS = 2
  const C_PRODUCED = 3
  const C_AVAILABLE = 4
  const C_FIRST_DEST = 5
  const C_LAST_DEST = C_FIRST_DEST + dests.length - 1
  const C_LEAKAGE = C_LAST_DEST + 1
  const C_RETURNS = C_LEAKAGE + 1
  const C_CLOSING = C_RETURNS + 1
  const LAST = C_CLOSING
  const col = (n: number) => ws.getColumn(n).letter

  // Widths from the template; the new destination columns take a readable 12.
  ws.getColumn(C_DATE).width = 9
  ws.getColumn(C_DETAILS).width = 49.29
  ws.getColumn(C_PRODUCED).width = 27
  ws.getColumn(C_AVAILABLE).width = 12.14
  for (let c = C_FIRST_DEST; c <= C_LAST_DEST; c++) ws.getColumn(c).width = 12
  ws.getColumn(C_LEAKAGE).width = 33.14
  ws.getColumn(C_RETURNS).width = 11
  ws.getColumn(C_CLOSING).width = 20

  // Rows 1–2: company title, merged across the sheet.
  ws.mergeCells(1, 1, 2, LAST)
  ws.getCell(1, 1).value = DIST_COMPANY
  styleCell(ws.getCell(1, 1), DIST_TITLE)

  // Row 3: the chart title, with the period and product the sheet covers.
  ws.mergeCells(3, 1, 3, LAST)
  ws.getCell(3, 1).value = `${DIST_CHART_NAME} — ${PRODUCT_LABEL[report.filters.product]} — ${periodLabel.toUpperCase()}`
  styleCell(ws.getCell(3, 1), DIST_CHART_TITLE)

  // Rows 4–5: the header.
  const twoRow = (c: number, label: string, s: CellStyle, wrap = true) => {
    ws.mergeCells(4, c, 5, c)
    ws.getCell(4, c).value = label
    styleCell(ws.getCell(4, c), s, { wrap })
  }
  twoRow(C_DATE, DIST_FIXED.date.label, DIST_FIXED.date.head)
  twoRow(C_DETAILS, DIST_FIXED.details.label, DIST_FIXED.details.head)
  twoRow(C_PRODUCED, DIST_FIXED.produced.label, DIST_FIXED.produced.head)
  twoRow(C_AVAILABLE, DIST_FIXED.available.label, DIST_FIXED.available.head)
  ws.mergeCells(4, C_FIRST_DEST, 4, C_LAST_DEST)
  ws.getCell(4, C_FIRST_DEST).value = DIST_FIXED.distributed.label
  styleCell(ws.getCell(4, C_FIRST_DEST), DIST_FIXED.distributed.head)
  dests.forEach((d, i) => {
    const cell = ws.getCell(5, C_FIRST_DEST + i)
    cell.value = DIST_DESTINATION[d].label
    styleCell(cell, DIST_DESTINATION[d].head, { wrap: true })
  })
  twoRow(C_LEAKAGE, DIST_FIXED.leakage.label, DIST_FIXED.leakage.head, false)
  twoRow(C_RETURNS, DIST_FIXED.returns.label, DIST_FIXED.returns.head, false)
  twoRow(C_CLOSING, DIST_FIXED.closing.label, DIST_FIXED.closing.head, false)
  ws.getRow(5).height = 30

  // Body.
  let r = 6
  let first = true
  for (const day of report.sheet.days) {
    const startRow = r
    for (const row of day.rows) {
      const put = (c: number, v: number | null, bodyFill: string | null) => {
        const cell = ws.getCell(r, c)
        if (v !== null) cell.value = v
        bodyCell(cell, bodyFill, true)
      }

      const details = ws.getCell(r, C_DETAILS)
      details.value = row.details
      bodyCell(details, null, false)
      details.alignment = { horizontal: "center" }

      put(C_PRODUCED, row.produced, DIST_FIXED.produced.body)
      dests.forEach((d, i) => put(C_FIRST_DEST + i, row.distributed[d] ?? null, DIST_DESTINATION[d].body))
      put(C_LEAKAGE, row.leakage, DIST_FIXED.leakage.body)
      put(C_RETURNS, row.returns, DIST_FIXED.returns.body)

      // AVAILABLE: the opening figure on the sheet's first row, a formula after.
      const avail = ws.getCell(r, C_AVAILABLE)
      if (first) {
        avail.value = row.available
      } else {
        avail.value = {
          formula: `SUM(${col(C_CLOSING)}${r - 1}+${col(C_RETURNS)}${r}+${col(C_PRODUCED)}${r})`,
          result: row.available,
        }
      }
      bodyCell(avail, DIST_FIXED.available.body, true)
      avail.alignment = { horizontal: "center" }

      const closing = ws.getCell(r, C_CLOSING)
      const minus = [...dests.map((_, i) => `${col(C_FIRST_DEST + i)}${r}`), `${col(C_LEAKAGE)}${r}`].join("-")
      closing.value = { formula: `(${col(C_AVAILABLE)}${r}-${minus})`, result: row.closing }
      bodyCell(closing, DIST_FIXED.closing.body, true)

      first = false
      r++
    }
    // DATE, merged down the day's rows.
    if (r - 1 > startRow) ws.mergeCells(startRow, C_DATE, r - 1, C_DATE)
    const dateCell = ws.getCell(startRow, C_DATE)
    dateCell.value = day.label
    dateCell.font = { name: FONT, size: 11 }
    dateCell.alignment = { horizontal: "center", vertical: "middle", wrapText: true }
    dateCell.border = BORDER
  }

  if (report.sheet.days.length === 0) {
    ws.mergeCells(r, 1, r, LAST)
    ws.getCell(r, 1).value = "No production, dispatch, return or donation in this period."
    ws.getCell(r, 1).alignment = { horizontal: "center" }
    r++
  }

  // Not a template row: say so if the sheet ever disagrees with the system balance.
  if (!report.reconciles) {
    r++
    ws.mergeCells(r, 1, r, LAST)
    ws.getCell(r, 1).value =
      `CHECK: the sheet closes at ${report.sheet.closing} but the system balance at the end of the period is ${report.systemClosing}.`
    ws.getCell(r, 1).font = { name: FONT, size: 11, bold: true, color: { argb: "FFFF0000" } }
  }

  ws.views = [{ state: "frozen", xSplit: 2, ySplit: 5 }]
  return Buffer.from(await wb.xlsx.writeBuffer())
}
