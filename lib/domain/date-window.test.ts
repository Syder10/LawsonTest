import { describe, it, expect } from "vitest"
import { ALL_TIME, ALL_TIME_FROM, DATE_PRESETS, DEFAULT_PRESET_FROM, monthStart, requestFrom } from "@/lib/domain/date-window"

describe("date presets (2026-11-25)", () => {
  it("offers All time and This month only — no rolling 7/30/90-day windows", () => {
    expect(DATE_PRESETS.map((p) => p.label)).toEqual(["All time", "This month"])
  })

  it("All time selects the empty sentinel, which requests the floor date", () => {
    const allTime = DATE_PRESETS[0].from()
    expect(allTime).toBe(ALL_TIME)
    expect(requestFrom(allTime)).toBe(ALL_TIME_FROM)
  })

  it("This month starts on the 1st of the current UTC month", () => {
    const now = new Date("2026-11-25T10:00:00Z")
    expect(DATE_PRESETS[1].from(now)).toBe("2026-11-01")
    expect(DEFAULT_PRESET_FROM(now)).toBe("2026-11-01")
  })

  it("uses UTC, so late on the last day of a month stays in that month", () => {
    expect(monthStart(new Date("2026-12-31T23:30:00Z"))).toBe("2026-12-01")
    expect(monthStart(new Date("2027-01-01T00:10:00Z"))).toBe("2027-01-01")
  })
})
