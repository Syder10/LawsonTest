import { describe, it, expect } from "vitest"
import { fetchAllPages } from "@/lib/db/paginate"

// A fake table of n rows behind a server that caps each response at `cap`.
const table = (n: number, cap: number) => {
  const rows = Array.from({ length: n }, (_, i) => i)
  const calls: [number, number][] = []
  const build = (from: number, to: number) => {
    calls.push([from, to])
    return Promise.resolve({ data: rows.slice(from, Math.min(to + 1, from + cap)), error: null })
  }
  return { rows, calls, build }
}

describe("fetchAllPages", () => {
  it("reads every row past the page size", async () => {
    const t = table(2500, 1000)
    const { data } = await fetchAllPages(t.build)
    expect(data).toEqual(t.rows)
  })

  it("reads every row when the server cap is below the page size", async () => {
    const t = table(2500, 300)
    const { data } = await fetchAllPages(t.build)
    expect(data).toEqual(t.rows)
  })

  it("returns an empty list for an empty table", async () => {
    expect((await fetchAllPages(table(0, 1000).build)).data).toEqual([])
  })

  it("stops and reports an error, keeping what it read", async () => {
    let n = 0
    const r = await fetchAllPages<number>(() => {
      n++
      return Promise.resolve(n === 1 ? { data: [1, 2], error: null } : { data: null, error: { message: "boom" } })
    })
    expect(r.error?.message).toBe("boom")
    expect(r.data).toEqual([1, 2])
  })
})
