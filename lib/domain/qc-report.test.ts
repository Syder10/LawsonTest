import { describe, expect, it } from "vitest"
import {
  FLAGGED_STATUSES,
  QC_REPORT_MAX_DAYS,
  buildQcReport,
  datesBetween,
  validateQcPeriod,
  type QcReportRecord,
  type QcReportResult,
} from "./qc-report"
import { deriveOverallRecordStatus } from "./qc"
import type { QcStatus } from "@/lib/db/types"

let seq = 0
const rec = (over: Partial<QcReportRecord> = {}): QcReportRecord => ({
  id: `r${++seq}`,
  record_reference: `QC-${seq}`,
  category: "water",
  record_type: "treated_water_ro",
  test_date: "2026-12-02",
  test_time: "08:00",
  batch_no: null,
  record_status: "in_range",
  submitted_by: "E. Owusu",
  user_id: "u1",
  ...over,
})
const res = (recordId: string, key: string, status: QcStatus, label = key): QcReportResult => ({
  qc_record_id: recordId,
  parameter_key: key,
  parameter_label: label,
  unit: null,
  evaluated_status: status,
})
const P = { from: "2026-12-01", to: "2026-12-07" }

describe("the flagged set", () => {
  it("is exactly what deriveOverallRecordStatus treats as flagging a record", () => {
    for (const s of ["below_range", "above_range", "out_of_range"] as QcStatus[]) {
      expect(deriveOverallRecordStatus([s])).toBe("out_of_range")
      expect(FLAGGED_STATUSES.has(s)).toBe(true)
    }
    for (const s of ["in_range", "standard_not_configured", "incomplete", "not_evaluated"] as QcStatus[]) {
      expect(FLAGGED_STATUSES.has(s)).toBe(false)
    }
  })
})

describe("totals and % in range", () => {
  it("judges only inspections that could pass or fail", () => {
    const r = buildQcReport({
      ...P,
      records: [
        rec({ record_status: "in_range" }),
        rec({ record_status: "in_range" }),
        rec({ record_status: "in_range" }),
        rec({ record_status: "out_of_range" }),
        rec({ record_status: "standard_not_configured" }),
        rec({ record_status: "incomplete" }),
        rec({ record_status: "not_evaluated" }),
      ],
      results: [],
    })
    expect(r.totals).toMatchObject({ inspections: 7, inRange: 3, outOfRange: 1, notConfigured: 1, incomplete: 2 })
    // 3 of the 4 that could be judged — not 3 of 7, which would read as a quality
    // problem when it is a missing standard and two unfinished entries.
    expect(r.totals.inRangePct).toBe(75)
    expect(r.totals.outOfRangePct).toBe(25)
  })

  it("shows no percentage (null, not 0) when nothing could be judged", () => {
    const r = buildQcReport({ ...P, records: [rec({ record_status: "standard_not_configured" })], results: [] })
    expect(r.totals.inRangePct).toBeNull()
    expect(r.totals.outOfRangePct).toBeNull()
  })

  it("counts below and above range as out of range", () => {
    const r = buildQcReport({ ...P, records: [rec({ record_status: "below_range" }), rec({ record_status: "above_range" })], results: [] })
    expect(r.totals.outOfRange).toBe(2)
  })

  it("ignores records outside the period", () => {
    const r = buildQcReport({ ...P, records: [rec({ test_date: "2026-11-30" }), rec({ test_date: "2026-12-08" }), rec()], results: [] })
    expect(r.totals.inspections).toBe(1)
  })

  it("is all zeros for an empty period, with every status listed", () => {
    const r = buildQcReport({ ...P, records: [], results: [] })
    expect(r.totals.inspections).toBe(0)
    expect(r.byStatus).toHaveLength(7)
    expect(r.byStatus.every((s) => s.count === 0)).toBe(true)
    expect(r.attention).toEqual([])
  })
})

describe("breakdowns", () => {
  it("groups by category and by test type, busiest first, with labels from the registry", () => {
    const r = buildQcReport({
      ...P,
      records: [
        rec({ record_type: "treated_water_ro" }),
        rec({ record_type: "treated_water_ro", record_status: "above_range" }),
        rec({ record_type: "treated_water_blending" }),
      ],
      results: [],
    })
    expect(r.byType.map((t) => [t.recordType, t.inspections, t.outOfRange])).toEqual([
      ["treated_water_ro", 2, 1],
      ["treated_water_blending", 1, 0],
    ])
    expect(r.byType[0].label).toBe("Treated Water – Reverse Osmosis")
    expect(r.byType[0].outOfRangePct).toBe(50)
    expect(r.byCategory).toHaveLength(1)
    expect(r.byCategory[0]).toMatchObject({ category: "water", label: "Water Records", inspections: 3, outOfRange: 1 })
  })

  it("falls back to the stored key for a test type no longer in the registry", () => {
    const r = buildQcReport({ ...P, records: [rec({ record_type: "retired_type" })], results: [] })
    expect(r.byType[0].label).toBe("retired_type")
  })
})

describe("parameters out of range", () => {
  it("counts below and above per parameter, worst first, and lists only those that went out", () => {
    const a = rec({ record_status: "out_of_range" })
    const b = rec({ record_status: "out_of_range" })
    const c = rec()
    const r = buildQcReport({
      ...P,
      records: [a, b, c],
      results: [
        res(a.id, "ph", "above_range", "pH"),
        res(b.id, "ph", "below_range", "pH"),
        res(c.id, "ph", "in_range", "pH"),
        res(a.id, "tds", "above_range", "TDS"),
        res(c.id, "temperature", "in_range", "Temperature"),
      ],
    })
    expect(r.parameters.map((p) => [p.parameterLabel, p.readings, p.below, p.above, p.outOfRange])).toEqual([
      ["pH", 3, 1, 1, 2],
      ["TDS", 1, 0, 1, 1],
    ])
    // 2 of 3 judged pH readings were out.
    expect(r.parameters[0].outOfRangePct).toBeCloseTo(66.67, 1)
  })

  it("keeps the same parameter key apart across test types", () => {
    const a = rec({ record_type: "treated_water_ro", record_status: "out_of_range" })
    const b = rec({ record_type: "treated_water_blending", record_status: "out_of_range" })
    const r = buildQcReport({ ...P, records: [a, b], results: [res(a.id, "ph", "above_range"), res(b.id, "ph", "above_range")] })
    expect(r.parameters).toHaveLength(2)
  })

  it("ignores results whose record is outside the period", () => {
    const outside = rec({ test_date: "2026-11-01", record_status: "out_of_range" })
    const r = buildQcReport({ ...P, records: [outside], results: [res(outside.id, "ph", "above_range")] })
    expect(r.parameters).toEqual([])
  })
})

describe("needs attention", () => {
  it("lists flagged inspections newest first, with the readings that flagged them", () => {
    const older = rec({ test_date: "2026-12-02", record_status: "out_of_range" })
    const newer = rec({ test_date: "2026-12-05", record_status: "above_range" })
    const fine = rec({ test_date: "2026-12-06" })
    const r = buildQcReport({
      ...P,
      records: [older, newer, fine],
      results: [res(newer.id, "ph", "above_range", "pH"), res(older.id, "tds", "below_range", "TDS"), res(older.id, "ph", "in_range", "pH")],
    })
    expect(r.attention.map((a) => a.reference)).toEqual([newer.record_reference, older.record_reference])
    expect(r.attention[0].flaggedReadings).toEqual(["pH above"])
    expect(r.attention[1].flaggedReadings).toEqual(["TDS below"])
  })
})

describe("trend", () => {
  it("has a point for every day of the period, zero-filled", () => {
    const r = buildQcReport({
      ...P,
      records: [rec({ test_date: "2026-12-02" }), rec({ test_date: "2026-12-02", record_status: "below_range" })],
      results: [],
    })
    expect(r.trend).toHaveLength(7)
    expect(r.trend[0]).toEqual({ date: "2026-12-01", inspections: 0, outOfRange: 0 })
    expect(r.trend[1]).toEqual({ date: "2026-12-02", inspections: 2, outOfRange: 1 })
    expect(r.period.days).toBe(7)
  })
})

describe("manager-only sections", () => {
  const records = [rec({ submitted_by: "A. Boateng" }), rec({ submitted_by: "A. Boateng", record_status: "above_range" }), rec({ submitted_by: "E. Owusu" })]

  it("are omitted (null) unless asked for — officers never receive them", () => {
    const r = buildQcReport({ ...P, records, results: [] })
    expect(r.byOfficer).toBeNull()
    expect(r.standardChanges).toBeNull()
  })

  it("count each officer's inspections and the out-of-range results they found", () => {
    const r = buildQcReport({ ...P, records, results: [], includeManagerSections: true })
    expect(r.byOfficer).toEqual([
      { officer: "A. Boateng", inspections: 2, outOfRange: 1 },
      { officer: "E. Owusu", inspections: 1, outOfRange: 0 },
    ])
  })

  it("list standard changes newest first", () => {
    const change = (created_at: string) => ({
      standard_id: "s1", record_type: "treated_water_ro", parameter_label: "pH",
      previous_values: null, new_values: { upper_limit: 8.5 }, reason: "Spec update", changed_by_name: "QC Manager", created_at,
    })
    const r = buildQcReport({ ...P, records: [], results: [], includeManagerSections: true, standardChanges: [change("2026-12-01T09:00:00Z"), change("2026-12-04T09:00:00Z")] })
    expect(r.standardChanges!.map((c) => c.created_at)).toEqual(["2026-12-04T09:00:00Z", "2026-12-01T09:00:00Z"])
  })
})

describe("period validation", () => {
  it("accepts a valid range, including a single day", () => {
    expect(validateQcPeriod("2026-12-01", "2026-12-07")).toEqual({ ok: true, from: "2026-12-01", to: "2026-12-07" })
    expect(validateQcPeriod("2026-12-07", "2026-12-07").ok).toBe(true)
  })
  it("rejects missing, malformed, reversed and over-long ranges", () => {
    expect(validateQcPeriod(null, "2026-12-07").ok).toBe(false)
    expect(validateQcPeriod("07/12/2026", "2026-12-07").ok).toBe(false)
    expect(validateQcPeriod("2026-12-08", "2026-12-07").ok).toBe(false)
    expect(validateQcPeriod("2025-01-01", "2026-12-07").ok).toBe(false)
  })
  it("allows exactly the maximum span", () => {
    const days = datesBetween("2025-01-01", "2026-01-01")
    expect(days.length).toBe(366)
    expect(validateQcPeriod("2025-01-01", "2026-01-01").ok).toBe(QC_REPORT_MAX_DAYS >= 366)
  })
})
