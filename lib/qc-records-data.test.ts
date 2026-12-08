import { describe, expect, it } from "vitest"
import type { SupabaseClient } from "@supabase/supabase-js"
import { COUNTED_STATUSES, loadQcRecordList } from "./qc-records-data"

// A stand-in client. The list query returns a couple of rows; each count-only query
// (head: true) answers with a count chosen per status — as the database would for a
// busy period whose list is capped. Every call is recorded.

type Call = [string, ...unknown[]]

function fakeClient(opts: { rows: Record<string, unknown>[]; total: number; counts: Record<string, number> }) {
  const queries: { head: boolean; calls: Call[] }[] = []
  const client = {
    from() {
      const q = { head: false, calls: [] as Call[] }
      queries.push(q)
      let status: string | null = null
      const b: Record<string, unknown> = {}
      for (const m of ["order", "limit", "gte", "lte", "or"]) {
        b[m] = (...a: unknown[]) => {
          q.calls.push([m, ...a])
          return b
        }
      }
      b.select = (...a: unknown[]) => {
        q.calls.push(["select", ...a])
        q.head = Boolean((a[1] as { head?: boolean } | undefined)?.head)
        return b
      }
      b.eq = (col: string, val: string) => {
        q.calls.push(["eq", col, val])
        if (col === "record_status" && status === null) status = val
        return b
      }
      b.then = (resolve: (v: unknown) => void) =>
        resolve(q.head ? { count: opts.counts[status ?? ""] ?? 0, error: null } : { data: opts.rows, count: opts.total, error: null })
      return b
    },
  }
  return { client: client as unknown as SupabaseClient, queries }
}

describe("loadQcRecordList", () => {
  it("counts every status over the whole period, not over the rows returned", async () => {
    const { client } = fakeClient({
      rows: [{ id: "a", record_status: "in_range" }, { id: "b", record_status: "in_range" }],
      total: 52,
      counts: { in_range: 40, out_of_range: 7, above_range: 3, below_range: 2 },
    })
    const out = await loadQcRecordList(client, { from: "2026-11-01", to: "2026-11-30" }, 2)
    if ("error" in out) throw new Error(out.error)
    expect(out.records).toHaveLength(2)
    expect(out.statusCounts).toEqual({
      total: 52, in_range: 40, below_range: 2, above_range: 3, out_of_range: 7, standard_not_configured: 0, incomplete: 0,
    })
  })

  it("applies the same filters to the list and to every count", async () => {
    const { client, queries } = fakeClient({ rows: [], total: 0, counts: {} })
    await loadQcRecordList(client, { from: "2026-11-01", to: "2026-11-30", category: "water", search: "B-2" }, 50)
    expect(queries).toHaveLength(1 + COUNTED_STATUSES.length)
    for (const q of queries) {
      expect(q.calls).toContainEqual(["gte", "test_date", "2026-11-01"])
      expect(q.calls).toContainEqual(["lte", "test_date", "2026-11-30"])
      expect(q.calls).toContainEqual(["eq", "category", "water"])
      expect(q.calls.some((c) => c[0] === "or" && String(c[1]).includes("B-2"))).toBe(true)
    }
    // Only the list carries the row cap; the counts are count-only (head) requests.
    expect(queries.filter((q) => q.calls.some((c) => c[0] === "limit"))).toHaveLength(1)
    expect(queries.filter((q) => q.head)).toHaveLength(COUNTED_STATUSES.length)
  })

  it("leaves bounds off when no period is given (all dates)", async () => {
    const { client, queries } = fakeClient({ rows: [], total: 0, counts: {} })
    await loadQcRecordList(client, {}, 10)
    for (const q of queries) {
      expect(q.calls.some((c) => c[0] === "gte" || c[0] === "lte")).toBe(false)
    }
  })
})
