import { describe, expect, it } from "vitest"
import type { SupabaseClient } from "@supabase/supabase-js"
import { loadQcReport } from "./qc-report-data"

// A stand-in Supabase client: records every call on each query and serves the
// table's rows a page at a time, so the loader's query shape (filters, total
// order, paging) and its row mapping are checked without a database.

type Call = [string, ...unknown[]]
interface Query { table: string; calls: Call[] }

function fakeClient(tables: Record<string, Record<string, unknown>[]>, pageSize = 2) {
  const queries: Query[] = []
  const client = {
    from(table: string) {
      const q: Query = { table, calls: [] }
      queries.push(q)
      const builder: Record<string, unknown> = {}
      for (const m of ["select", "gte", "lte", "order", "eq"]) {
        builder[m] = (...args: unknown[]) => {
          q.calls.push([m, ...args])
          return builder
        }
      }
      builder.range = (a: number, b: number) => {
        q.calls.push(["range", a, b])
        const rows = tables[table] ?? []
        // Serve at most pageSize rows regardless of the requested span — like a
        // PostgREST row cap smaller than the loader's page size.
        return Promise.resolve({ data: rows.slice(a, Math.min(b + 1, a + pageSize)), error: null })
      }
      return builder
    },
  }
  return { client: client as unknown as SupabaseClient, queries }
}

const record = (id: string, status: string, date = "2026-12-02") => ({
  id, record_reference: `QC-${id}`, category: "water", record_type: "treated_water_ro", test_date: date,
  test_time: "08:00", batch_no: null, record_status: status, submitted_by: "E. Owusu", user_id: "u1",
})

describe("loadQcReport", () => {
  it("reads every page past a small row cap and builds the report", async () => {
    const { client } = fakeClient({
      qc_records: [record("1", "in_range"), record("2", "in_range"), record("3", "above_range"), record("4", "in_range"), record("5", "below_range")],
      qc_record_results: [
        { id: "x1", qc_record_id: "3", parameter_key: "ph", parameter_label: "pH", unit: null, evaluated_status: "above_range", qc_records: { test_date: "2026-12-02" } },
        { id: "x2", qc_record_id: "5", parameter_key: "ph", parameter_label: "pH", unit: null, evaluated_status: "below_range", qc_records: { test_date: "2026-12-02" } },
        { id: "x3", qc_record_id: "1", parameter_key: "ph", parameter_label: "pH", unit: null, evaluated_status: "in_range", qc_records: { test_date: "2026-12-02" } },
      ],
    })
    const out = await loadQcReport(client, { from: "2026-12-01", to: "2026-12-07", includeManagerSections: false })
    if ("error" in out) throw new Error(out.error)
    // All 5 records, though each page returned at most 2.
    expect(out.report.totals.inspections).toBe(5)
    expect(out.report.totals.outOfRange).toBe(2)
    expect(out.report.parameters[0]).toMatchObject({ parameterLabel: "pH", below: 1, above: 1, readings: 3 })
  })

  it("filters both lists to the period and pages them in a total order", async () => {
    const { client, queries } = fakeClient({ qc_records: [], qc_record_results: [] })
    await loadQcReport(client, { from: "2026-12-01", to: "2026-12-07", includeManagerSections: false })
    const recQ = queries.find((q) => q.table === "qc_records")!
    expect(recQ.calls).toContainEqual(["gte", "test_date", "2026-12-01"])
    expect(recQ.calls).toContainEqual(["lte", "test_date", "2026-12-07"])
    expect(recQ.calls).toContainEqual(["order", "id"])
    const resQ = queries.find((q) => q.table === "qc_record_results")!
    // Results are tied to the period through their record's date (inner embed),
    // not a list of ids in the URL.
    expect(String(resQ.calls.find((c) => c[0] === "select")![1])).toContain("qc_records!inner(test_date)")
    expect(resQ.calls).toContainEqual(["gte", "qc_records.test_date", "2026-12-01"])
    expect(resQ.calls).toContainEqual(["order", "id"])
  })

  it("does not even query standard changes for an officer", async () => {
    const { client, queries } = fakeClient({ qc_records: [], qc_record_results: [] })
    const out = await loadQcReport(client, { from: "2026-12-01", to: "2026-12-07", includeManagerSections: false })
    expect(queries.map((q) => q.table)).not.toContain("qc_standard_changes")
    if ("error" in out) throw new Error(out.error)
    expect(out.report.byOfficer).toBeNull()
    expect(out.report.standardChanges).toBeNull()
  })

  it("maps standard changes for the QC Manager, embedded as object or array", async () => {
    const { client } = fakeClient({
      qc_records: [],
      qc_record_results: [],
      qc_standard_changes: [
        { id: "c1", standard_id: "s1", previous_values: null, new_values: { lower_limit: 6.5, upper_limit: 8.5 }, reason: "New spec", created_at: "2026-12-03T10:00:00Z", qc_standards: { record_type: "treated_water_ro", parameter_label: "pH" }, profiles: null },
        { id: "c2", standard_id: "s2", previous_values: null, new_values: {}, reason: "Added", created_at: "2026-12-04T10:00:00Z", qc_standards: [{ record_type: "bitters", parameter_label: "ABV" }], profiles: [{ full_name: "QC Manager" }] },
      ],
    })
    const out = await loadQcReport(client, { from: "2026-12-01", to: "2026-12-07", includeManagerSections: true })
    if ("error" in out) throw new Error(out.error)
    expect(out.report.standardChanges).toEqual([
      expect.objectContaining({ parameter_label: "ABV", changed_by_name: "QC Manager", created_at: "2026-12-04T10:00:00Z" }),
      expect.objectContaining({ parameter_label: "pH", changed_by_name: null, reason: "New spec" }),
    ])
  })
})
