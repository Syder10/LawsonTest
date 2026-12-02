import { describe, it, expect, beforeAll } from "vitest"
import ExcelJS from "exceljs"
import { buildDistributionWorkbook } from "@/lib/distribution-excel"
import { DISTRIBUTION_COLUMNS, buildDistributionSheet, type DistributionReport } from "@/lib/domain/distribution"

// The template's own first three days, as records (see distribution.test.ts).
const sheet = buildDistributionSheet({
  opening: 1193,
  returns: [
    { date: "2026-11-01", createdAt: "t1", cartons: 1, spoiled: 1, returnedFrom: "Accra", driverName: "Charles Dordere" },
    { date: "2026-11-01", createdAt: "t2", cartons: 1, spoiled: 1, returnedFrom: "Cape Coast", driverName: "Akwasi Afrifa" },
  ],
  dispatches: [
    { date: "2026-11-01", createdAt: "t3", destination: "Float", cartons: 200, driverName: "Linda Achiaa", vehicleReg: "GT-1", waybillNumber: null, details: null },
    { date: "2026-11-02", createdAt: "t1", destination: "Float", cartons: 400, driverName: "Elvis Ofori", vehicleReg: "GT-2", waybillNumber: null, details: null },
    { date: "2026-11-03", createdAt: "t1", destination: "Accra", cartons: 500, driverName: "Samuel Boateng", vehicleReg: "GT-3", waybillNumber: null, details: null },
    { date: "2026-11-03", createdAt: "t2", destination: "Head Office", cartons: 100, driverName: "Anim Emmanuel", vehicleReg: "GT-4", waybillNumber: null, details: null },
  ],
  donations: [],
  production: new Map([["2026-11-01", 1226], ["2026-11-02", 1081], ["2026-11-03", 1055]]),
})

const report: DistributionReport = {
  filters: { from: "2026-11-01", to: "2026-11-03", product: "all" },
  columns: DISTRIBUTION_COLUMNS,
  sheet,
  systemClosing: 3355,
  reconciles: true,
  last_updated: "2026-11-25T00:00:00Z",
}

let ws: ExcelJS.Worksheet
beforeAll(async () => {
  const buf = await buildDistributionWorkbook(report, "1 Nov 2026 to 3 Nov 2026")
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buf as unknown as ArrayBuffer)
  ws = wb.worksheets[0]
})

// A date, B details, C produced, D available, E–O 11 destinations, P leakage, Q returns, R closing.
const LAST = 4 + DISTRIBUTION_COLUMNS.length + 3

const numAt = (r: number, c: number): number => {
  const v = ws.getCell(r, c).value
  if (v === null || v === undefined) return 0
  if (typeof v === "number") return v
  if (typeof v === "object" && "result" in v) return Number(v.result)
  throw new Error(`unexpected cell ${r},${c}: ${JSON.stringify(v)}`)
}

describe("buildDistributionWorkbook", () => {
  it("lays out the template's title and header", () => {
    expect(LAST).toBe(18)
    expect(ws.getCell("A1").value).toBe("LAWSON COMPANY LIMITED")
    expect(String(ws.getCell("A3").value)).toMatch(/^DAILY DISTRIBUTION ANALYSIS CHART — ALL PRODUCTS — 1 NOV 2026 TO 3 NOV 2026$/)
    const merges = ws.model.merges
    expect(merges).toContain("A1:R2")
    expect(merges).toContain("A3:R3")
    expect(merges).toContain("E4:O4")
    expect(ws.getCell("E4").value).toBe("DISTRIBUTED GOODS")
    expect(ws.getCell("E5").value).toBe("HEAD OFFICE")
    expect(ws.getCell("O5").value).toBe("FLOAT")
    expect(ws.getCell("P4").value).toBe("DONATION,LEAKAGES & SAMPLING")
    expect(ws.getCell("R4").value).toBe("CLOSING BALANCE")
    expect((ws.getCell("A1").fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FF00B050")
  })

  it("merges each day's DATE cell down its rows", () => {
    expect(ws.getCell("A6").value).toBe("1st")
    expect(ws.model.merges).toContain("A6:A10")
    expect(ws.model.merges).toContain("A11:A13")
    expect(ws.model.merges).toContain("A14:A17")
  })

  it("writes the template's formulas, and each one recomputes to its cached value", () => {
    const rows = sheet.days.flatMap((d) => d.rows)
    expect(ws.getCell("D6").value).toBe(1193) // the opening, a plain number
    for (let i = 1; i < rows.length; i++) {
      const r = 6 + i
      const d = ws.getCell(r, 4).value as ExcelJS.CellFormulaValue
      expect(d.formula).toBe(`SUM(R${r - 1}+Q${r}+C${r})`)
      // AVAILABLE = previous CLOSING + RETURNS + PRODUCED
      expect(numAt(r - 1, 18) + numAt(r, 17) + numAt(r, 3)).toBe(numAt(r, 4))
    }
    for (let i = 0; i < rows.length; i++) {
      const r = 6 + i
      const m = ws.getCell(r, 18).value as ExcelJS.CellFormulaValue
      expect(m.formula).toBe(`(D${r}-E${r}-F${r}-G${r}-H${r}-I${r}-J${r}-K${r}-L${r}-M${r}-N${r}-O${r}-P${r})`)
      // CLOSING = AVAILABLE − Σ destinations − LEAKAGE
      let out = numAt(r, 16)
      for (let c = 5; c <= 15; c++) out += numAt(r, c)
      expect(numAt(r, 4) - out).toBe(numAt(r, 18))
      expect(numAt(r, 18)).toBe(rows[i].closing)
    }
  })

  it("ends on the template's final closing balance", () => {
    expect(numAt(17, 18)).toBe(3355)
  })

  it("puts each figure in its column with the template's number format", () => {
    expect(numAt(9, 15)).toBe(200) // Float, day 1
    expect(numAt(15, 6)).toBe(500) // Accra, day 3
    expect(numAt(16, 5)).toBe(100) // Head Office, day 3
    expect(numAt(10, 3)).toBe(1226) // production, day 1
    expect(ws.getCell(10, 3).numFmt).toBe('_(* #,##0_);_(* (#,##0);_(* "-"??_);_(@_)')
  })
})
