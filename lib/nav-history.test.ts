import { readdirSync, statSync } from "node:fs"
import { join, relative, sep } from "node:path"
import { describe, expect, it } from "vitest"
import { PAGES, parentOf } from "./nav-history"

// parentOf decides where Back goes when there is no in-app page behind the current
// one (a bookmark, a shared link, a reload). Getting it wrong sends people to a 404
// or out of the section they were in.

describe("parentOf", () => {
  it("goes up one level to an existing page", () => {
    expect(parentOf("/dashboard/stock/dispatch/new")).toBe("/dashboard/stock/dispatch")
    expect(parentOf("/dashboard/stock/returns/new")).toBe("/dashboard/stock/returns")
    expect(parentOf("/dashboard/reports/matrix")).toBe("/dashboard/reports")
    expect(parentOf("/dashboard/qc/standards")).toBe("/dashboard/qc")
    expect(parentOf("/dashboard/qc/new")).toBe("/dashboard/qc")
  })

  it("skips path segments that are not pages", () => {
    // /dashboard/stock/material is not a page; a material's ledger belongs to stock.
    expect(parentOf("/dashboard/stock/material/caps")).toBe("/dashboard/stock")
  })

  it("sends a record id to the list it was opened from", () => {
    // A QC record is opened from the inspection history, not the QC home.
    expect(parentOf("/dashboard/qc/0b6a3c1e-1111-4a1a-9c1d-123456789abc")).toBe("/dashboard/qc/history")
  })

  it("sends a record form to the record types", () => {
    expect(parentOf("/dashboard/forms/packaging")).toBe("/dashboard/forms")
  })

  it("falls back to the dashboard home", () => {
    expect(parentOf("/dashboard/stock")).toBe("/dashboard")
    expect(parentOf("/dashboard/unknown/deep/path")).toBe("/dashboard")
    expect(parentOf("/dashboard/stock/")).toBe("/dashboard")
  })
})

// The known-pages list is hand-written. If a page is added or removed without
// updating it, Back's fallback either skips a real parent or lands on a 404 —
// so the list is checked against the app directory itself.
describe("PAGES matches app/dashboard", () => {
  const root = join(__dirname, "..", "app", "dashboard")

  const staticPages = (dir: string): string[] => {
    const out: string[] = []
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (!statSync(full).isDirectory()) continue
      if (name.startsWith("[") || name.startsWith("_") || name.startsWith("(")) continue
      if (readdirSync(full).includes("page.tsx")) out.push(full)
      out.push(...staticPages(full))
    }
    return out
  }

  const onDisk = new Set([
    "/dashboard",
    ...staticPages(root).map((d) => "/dashboard/" + relative(root, d).split(sep).join("/")),
  ])

  it("lists every static dashboard page", () => {
    expect([...onDisk].filter((p) => !PAGES.has(p))).toEqual([])
  })

  it("lists nothing that is not a page", () => {
    expect([...PAGES].filter((p) => !onDisk.has(p))).toEqual([])
  })
})
