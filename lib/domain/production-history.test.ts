import { describe, it, expect } from "vitest"
import {
  allTimeProduction,
  calendarDaysInclusive,
  crewSeries,
  crewOf,
  crewTotalsFrom,
  dayTrend,
  monthTrend,
  periodTotalsFrom,
  periodWindow,
  resolveProductionPeriod,
  shiftSeries,
  yearsOnRecord,
  type PeriodTotals,
} from "@/lib/domain/production-history"

// Shaped like what PostgREST actually sends: numeric as strings.
const raw = (period: string, bitters: string, ginger: string, first: string | null = period, last: string | null = period) => ({
  period,
  bitters,
  ginger,
  total: String(Number(bitters) + Number(ginger)),
  first_date: first,
  last_date: last,
})

const pt = (period: string, bitters: number, ginger: number, firstDate: string | null = period): PeriodTotals => ({
  period,
  bitters,
  ginger,
  total: bitters + ginger,
  firstDate,
  lastDate: firstDate,
})

describe("periodTotalsFrom", () => {
  it("coerces numeric strings, so totals add instead of concatenating", () => {
    const rows = periodTotalsFrom([raw("2026-02-01", "100", "50"), raw("2026-01-01", "20", "0")])
    expect(rows[0]).toEqual({ period: "2026-01-01", bitters: 20, ginger: 0, total: 20, firstDate: "2026-01-01", lastDate: "2026-01-01" })
    expect(rows[0].total + rows[1].total).toBe(170)
  })
  it("treats null and missing data as empty", () => {
    expect(periodTotalsFrom(null)).toEqual([])
    expect(periodTotalsFrom([{ period: "2026-01-01", bitters: null, ginger: null, total: null }])[0]).toMatchObject({
      total: 0,
      firstDate: null,
    })
  })
})

describe("calendarDaysInclusive", () => {
  it("counts both ends", () => {
    expect(calendarDaysInclusive("2026-11-18", "2026-11-24")).toBe(7)
    expect(calendarDaysInclusive("2026-11-24", "2026-11-24")).toBe(1)
  })
  it("crosses a leap February correctly", () => {
    expect(calendarDaysInclusive("2028-02-01", "2028-03-01")).toBe(30)
  })
  it("never goes below 1, even for a first date after today", () => {
    expect(calendarDaysInclusive("2026-12-01", "2026-11-24")).toBe(1)
  })
})

// The average is total ÷ WORKING days — days with cartons produced (business
// decision, 2026-12-05), not calendar days since the first record.
describe("allTimeProduction", () => {
  it("sums every year and divides by the working days, not the calendar span", () => {
    // 18–24 Nov is 7 calendar days; production on 5 of them. The old calendar basis
    // gave 100/day; the plant worked 5 days, so it is 140.
    const a = allTimeProduction([pt("2026-01-01", 600, 100, "2026-11-18"), pt("2025-01-01", 0, 0, null)], 5)
    expect(a).toEqual({ bitters: 600, ginger: 100, total: 700, firstDate: "2026-11-18", workingDays: 5, averagePerDay: 140 })
  })
  it("takes the earliest first date across years", () => {
    const a = allTimeProduction([pt("2027-01-01", 10, 0, "2027-01-03"), pt("2026-01-01", 10, 0, "2026-12-30")], 2)
    expect(a.firstDate).toBe("2026-12-30")
    expect(a.averagePerDay).toBe(10)
  })
  it("reports no average (null, not 0) when nothing has been filed", () => {
    expect(allTimeProduction([], 0)).toEqual({
      bitters: 0, ginger: 0, total: 0, firstDate: null, workingDays: 0, averagePerDay: null,
    })
  })
  it("reports no average when records exist but no day had output", () => {
    // Rows of 0 cartons are not working days; dividing by them would show 0/day.
    const a = allTimeProduction([pt("2026-01-01", 0, 0, "2026-11-18")], 0)
    expect(a.averagePerDay).toBeNull()
  })
  it("coerces the count the way every wire numeric is (PostgREST may send a string)", () => {
    const a = allTimeProduction([pt("2026-01-01", 300, 0, "2026-11-18")], "3" as unknown as number)
    expect(a.workingDays).toBe(3)
    expect(a.averagePerDay).toBe(100)
  })
})

describe("yearsOnRecord", () => {
  it("lists years newest first, without duplicates", () => {
    expect(yearsOnRecord([pt("2026-01-01", 1, 0), pt("2027-01-01", 1, 0), pt("2026-01-01", 1, 0)])).toEqual([2027, 2026])
  })
})

describe("periodWindow", () => {
  it("covers a whole year", () => {
    expect(periodWindow(2026, null)).toEqual({ year: 2026, month: null, from: "2026-01-01", to: "2026-12-31" })
  })
  it("covers one month, including a leap February", () => {
    expect(periodWindow(2028, 2)).toMatchObject({ from: "2028-02-01", to: "2028-02-29" })
    expect(periodWindow(2026, 12)).toMatchObject({ from: "2026-12-01", to: "2026-12-31" })
  })
})

describe("resolveProductionPeriod", () => {
  it("defaults to the current year when it holds records", () => {
    const r = resolveProductionPeriod({}, [2026, 2025], 2026)
    expect(r).toEqual({ ok: true, period: periodWindow(2026, null) })
  })
  it("defaults to the latest year on record when the current year has none", () => {
    const r = resolveProductionPeriod({}, [2025, 2024], 2026)
    expect(r.ok && r.period.year).toBe(2025)
  })
  it("defaults to the current year when nothing is on record", () => {
    const r = resolveProductionPeriod({ year: "", month: "" }, [], 2026)
    expect(r.ok && r.period).toEqual(periodWindow(2026, null))
  })
  it("honours an explicit year and month, even with no records in it", () => {
    const r = resolveProductionPeriod({ year: "2024", month: "3" }, [2026], 2026)
    expect(r.ok && r.period).toEqual(periodWindow(2024, 3))
  })
  it("rejects a malformed year or month instead of substituting a default", () => {
    expect(resolveProductionPeriod({ year: "20x6" }, [], 2026).ok).toBe(false)
    expect(resolveProductionPeriod({ year: "1999" }, [], 2026).ok).toBe(false)
    expect(resolveProductionPeriod({ month: "13" }, [], 2026).ok).toBe(false)
    expect(resolveProductionPeriod({ month: "0" }, [], 2026).ok).toBe(false)
    expect(resolveProductionPeriod({ month: "-1" }, [], 2026).ok).toBe(false)
  })
})

describe("monthTrend", () => {
  it("shows only the span of months that hold records — two months, two points", () => {
    const t = monthTrend([pt("2026-10-01", 100, 0), pt("2026-11-01", 50, 25)], 2026)
    expect(t.map((p) => p.date)).toEqual(["2026-10-01", "2026-11-01"])
    expect(t[1]).toMatchObject({ total: 75, bitters: 50, ginger: 25 })
  })
  it("fills a month with no records between two that have them as 0, so a stoppage shows", () => {
    const t = monthTrend([pt("2026-03-01", 10, 0), pt("2026-06-01", 30, 0)], 2026)
    expect(t.map((p) => [p.date, p.total])).toEqual([
      ["2026-03-01", 10],
      ["2026-04-01", 0],
      ["2026-05-01", 0],
      ["2026-06-01", 30],
    ])
  })
  it("draws a full year as twelve points", () => {
    const rows = Array.from({ length: 12 }, (_, i) => pt(`2026-${String(i + 1).padStart(2, "0")}-01`, i, 0))
    expect(monthTrend(rows, 2026)).toHaveLength(12)
  })
  it("ignores rows from another year and is empty when the year has none", () => {
    expect(monthTrend([pt("2025-12-01", 5, 0)], 2026)).toEqual([])
  })
})

describe("dayTrend", () => {
  it("keeps recorded days and adds no-work days with their reason at 0", () => {
    const t = dayTrend(
      [pt("2026-11-03", 10, 5), pt("2026-11-05", 7, 0)],
      new Map([
        ["2026-11-04", "Packaging: power outage"],
        ["2026-11-05", "Blowing (Night): no preforms"],
      ]),
    )
    expect(t).toEqual([
      { date: "2026-11-03", total: 15, bitters: 10, ginger: 5, noWorkReason: null },
      { date: "2026-11-04", total: 0, bitters: 0, ginger: 0, noWorkReason: "Packaging: power outage" },
      { date: "2026-11-05", total: 7, bitters: 7, ginger: 0, noWorkReason: "Blowing (Night): no preforms" },
    ])
  })
})

describe("crewSeries / shiftSeries", () => {
  const rows = crewTotalsFrom([
    { shift: "Morning", crew: "Group 1", bitters: "100", ginger: "50", total: "150" },
    { shift: "Night", crew: "Group 1", bitters: "10", ginger: "0", total: "10" },
    { shift: "Afternoon", crew: "Part Time", bitters: "30", ginger: "0", total: "30" },
  ])

  it("returns every crew in order, zero where nothing was produced", () => {
    expect(crewSeries(rows)).toEqual([
      { group: "Group 1", total: 160, bitters: 110, ginger: 50 },
      { group: "Group 2", total: 0, bitters: 0, ginger: 0 },
      { group: "Group 3", total: 0, bitters: 0, ginger: 0 },
      { group: "Part Time", total: 30, bitters: 30, ginger: 0 },
    ])
  })
  it("shows Unassigned only when it is non-zero, so the bars still sum to the total", () => {
    const withStray = [...rows, ...crewTotalsFrom([{ shift: "Morning", crew: "Unassigned", bitters: "5", ginger: "0", total: "5" }])]
    const s = crewSeries(withStray)
    expect(s.at(-1)).toEqual({ group: "Unassigned", total: 5, bitters: 5, ginger: 0 })
    expect(s.reduce((n, g) => n + g.total, 0)).toBe(195)
  })
  it("sums per shift in shift order", () => {
    expect(shiftSeries(rows).map((s) => [s.shift, s.total])).toEqual([
      ["Morning", 150],
      ["Afternoon", 30],
      ["Night", 10],
    ])
  })
})

describe("crewOf (mirrors cartons_produced_by_crew, 0016)", () => {
  it("puts a part-time row under Part Time whatever its group", () => {
    expect(crewOf(true, 2)).toBe("Part Time")
  })
  it("puts a grouped row under its group, accepting the number as a string", () => {
    expect(crewOf(false, 1)).toBe("Group 1")
    expect(crewOf(false, "3")).toBe("Group 3")
  })
  it("keeps a row with no group visible as Unassigned instead of dropping it", () => {
    expect(crewOf(false, null)).toBe("Unassigned")
    expect(crewOf(null, undefined)).toBe("Unassigned")
  })
  it("names only crews crewSeries knows, so no row can vanish between the two", () => {
    for (const label of [crewOf(true, 1), crewOf(false, 1), crewOf(false, 2), crewOf(false, 3)]) {
      expect(["Group 1", "Group 2", "Group 3", "Part Time"]).toContain(label)
    }
  })
})
