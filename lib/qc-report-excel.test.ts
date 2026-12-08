import { describe, expect, it } from "vitest"
import { buildQcReport, type QcReportRecord } from "@/lib/domain/qc-report"
import { buildQcReportWorkbook } from "./qc-report-excel"

const rec = (id: string, status: QcReportRecord["record_status"], by = "E. Owusu"): QcReportRecord => ({
  id, record_reference: `QC-${id}`, category: "water", record_type: "treated_water_ro", test_date: "2026-12-02",
  test_time: "08:00", batch_no: null, record_status: status, submitted_by: by, user_id: null,
})
const period = { from: "2026-12-01", to: "2026-12-07" }

describe("QC report workbook", () => {
  it("has the shared sheets and NO officer or standards sheets for an officer", () => {
    const report = buildQcReport({ ...period, records: [rec("a", "in_range")], results: [] })
    const wb = buildQcReportWorkbook(report)
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "By test type", "Readings out of range", "Needs attention", "Daily trend"])
  })

  it("adds the officer and standards sheets for the QC Manager", () => {
    const report = buildQcReport({ ...period, records: [rec("a", "in_range")], results: [], includeManagerSections: true, standardChanges: [] })
    const names = buildQcReportWorkbook(report).worksheets.map((w) => w.name)
    expect(names).toContain("By officer")
    expect(names).toContain("Standard changes")
  })

  it("carries the same figures as the report it was built from", () => {
    const report = buildQcReport({ ...period, records: [rec("a", "in_range"), rec("b", "above_range"), rec("c", "standard_not_configured")], results: [] })
    const summary = buildQcReportWorkbook(report).getWorksheet("Summary")!
    const value = (label: string) => {
      let found: unknown
      summary.eachRow((row) => {
        if (row.getCell(1).value === label) found = row.getCell(2).value
      })
      return found
    }
    expect(value("Inspections")).toBe(3)
    expect(value("Out of range")).toBe(1)
    expect(value("% in range (of inspections that could be judged)")).toBe(50)
  })

  it("no longer calls itself a draft — the official format is the house document (2026-12-07)", () => {
    const report = buildQcReport({ ...period, records: [], results: [] })
    const text: string[] = []
    buildQcReportWorkbook(report).getWorksheet("Summary")!.eachRow((row) => text.push(String(row.getCell(2).value)))
    expect(text.join(" ")).not.toMatch(/draft|not an official/i)
    expect(text.join(" ")).toMatch(/QC Manager/)
  })
})
