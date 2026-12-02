import { describe, it, expect } from "vitest"
import {
  DISTRIBUTION_COLUMNS,
  buildDistributionSheet,
  dayLabel,
  ordinal,
  rowDistributed,
  type DispatchEvent,
  type DistributionInput,
  type DonationEvent,
  type ReturnEvent,
} from "@/lib/domain/distribution"

const dispatch = (
  date: string, createdAt: string, destination: string, cartons: number, driverName = "Driver", details: string | null = null,
): DispatchEvent => ({
  date, createdAt, destination, cartons, driverName, vehicleReg: "GT-1", waybillNumber: null, details,
})
const ret = (date: string, createdAt: string, cartons: number, spoiled = 0): ReturnEvent => ({
  date, createdAt, cartons, spoiled, returnedFrom: "Accra", driverName: "Charles Dordere",
})
const donation = (date: string, createdAt: string, cartons: number): DonationEvent => ({
  date, createdAt, cartons, recipient: "Festival",
})

const input = (over: Partial<DistributionInput> = {}): DistributionInput => ({
  opening: 0, production: new Map(), dispatches: [], returns: [], donations: [], ...over,
})

describe("columns", () => {
  it("are every dispatch destination, Float included, in display order", () => {
    expect(DISTRIBUTION_COLUMNS.at(0)).toBe("Head Office")
    expect(DISTRIBUTION_COLUMNS.at(-1)).toBe("Float")
    expect(DISTRIBUTION_COLUMNS).toHaveLength(11)
  })
})

describe("ordinal / dayLabel", () => {
  it("writes the template's day labels", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "31st",
    ])
  })
  it("adds the month only when the sheet spans months", () => {
    expect(dayLabel("2026-11-01", false)).toBe("1st")
    expect(dayLabel("2026-11-01", true)).toBe("1st Nov 2026")
  })
})

describe("buildDistributionSheet — the template's worked example", () => {
  // The template's own figures (first three days), re-entered as records:
  //   day 1: opening 1193; return 1 (accra); return 1 (cape coast) — the
  //          template also writes these 1s under K; float 200; production 1226
  //   day 2: float 400; production 1081
  //   day 3: Accra 500; Head Office 100; production 1055
  // The template puts each return's 1 in both L and K. Here that is a return of 1
  // with 1 spoiled — the same arithmetic.
  const sheet = buildDistributionSheet(
    input({
      opening: 1193,
      returns: [ret("2026-11-01", "t1", 1, 1), ret("2026-11-01", "t2", 1, 1)],
      dispatches: [
        dispatch("2026-11-01", "t3", "Float", 200, "Linda Achiaa"),
        dispatch("2026-11-02", "t1", "Float", 400),
        dispatch("2026-11-03", "t1", "Accra", 500),
        dispatch("2026-11-03", "t2", "Head Office", 100),
      ],
      production: new Map([["2026-11-01", 1226], ["2026-11-02", 1081], ["2026-11-03", 1055]]),
    }),
  )

  it("reproduces every closing balance in the template", () => {
    const closings = sheet.days.map((d) => d.rows.map((r) => r.closing))
    expect(closings).toEqual([
      [1193, 1193, 1193, 993, 2219],
      [2219, 1819, 2900],
      [2900, 2400, 2300, 3355],
    ])
    expect(sheet.closing).toBe(3355)
  })

  it("reproduces every available-stock figure in the template", () => {
    expect(sheet.days.map((d) => d.rows.map((r) => r.available))).toEqual([
      [1193, 1194, 1194, 1193, 2219],
      [2219, 2219, 2900],
      [2900, 2900, 2400, 3355],
    ])
  })

  it("orders a day as opening → returns → dispatches/donations → total production", () => {
    expect(sheet.days[0].rows.map((r) => r.kind)).toEqual(["opening", "return", "return", "dispatch", "production"])
    expect(sheet.days[0].label).toBe("1st")
  })

  it("puts each dispatch under its destination column", () => {
    expect(sheet.days[2].rows[1].distributed).toEqual({ Accra: 500 })
    expect(sheet.days[2].rows[2].distributed).toEqual({ "Head Office": 100 })
    expect(rowDistributed(sheet.days[0].rows[3])).toBe(200)
  })

  it("totals each column for the period", () => {
    expect(sheet.totals).toEqual({
      produced: 3362,
      distributed: { Float: 600, Accra: 500, "Head Office": 100 },
      distributedTotal: 1200,
      leakage: 2,
      returns: 2,
    })
  })
})

describe("buildDistributionSheet — rules", () => {
  it("writes spoiled returned cartons off under K on the same row", () => {
    const s = buildDistributionSheet(input({ opening: 100, returns: [ret("2026-11-05", "a", 40, 15)] }))
    const row = s.days[0].rows[1]
    expect(row).toMatchObject({ kind: "return", returns: 40, leakage: 15, available: 140, closing: 125 })
  })

  it("subtracts a donation under K", () => {
    const s = buildDistributionSheet(input({ opening: 100, donations: [donation("2026-11-05", "a", 10)] }))
    expect(s.days[0].rows[1]).toMatchObject({ kind: "donation", leakage: 10, available: 100, closing: 90 })
  })

  it("keeps dispatches and donations in the order they were recorded", () => {
    const s = buildDistributionSheet(
      input({
        opening: 100,
        dispatches: [dispatch("2026-11-05", "t2", "Wa", 5)],
        donations: [donation("2026-11-05", "t1", 3)],
      }),
    )
    expect(s.days[0].rows.map((r) => r.kind)).toEqual(["opening", "donation", "dispatch"])
  })

  it("closes at produced − dispatched + returned − spoiled − donated (finished_goods_balance_asof)", () => {
    const s = buildDistributionSheet(
      input({
        opening: 50,
        production: new Map([["2026-11-05", 1000], ["2026-11-07", 500]]),
        dispatches: [dispatch("2026-11-06", "a", "Float", 300)],
        returns: [ret("2026-11-06", "b", 40, 15)],
        donations: [donation("2026-11-07", "c", 10)],
      }),
    )
    expect(s.closing).toBe(50 + 1500 - 300 + 40 - 15 - 10)
  })

  it("leaves out days with no movement but carries the balance across them", () => {
    const s = buildDistributionSheet(
      input({ opening: 10, production: new Map([["2026-11-01", 5], ["2026-11-09", 0], ["2026-11-20", 5]]) }),
    )
    expect(s.days.map((d) => d.date)).toEqual(["2026-11-01", "2026-11-20"])
    expect(s.days[1].rows[0].available).toBe(15)
  })

  it("never drops a dispatch to a destination that is not a column", () => {
    const s = buildDistributionSheet(input({ opening: 100, dispatches: [dispatch("2026-11-05", "a", "Old Free Text Town", 30)] }))
    const row = s.days[0].rows[1]
    expect(row.distributed).toEqual({})
    expect(row.details).toMatch(/not a sheet column/)
    expect(s.closing).toBe(70)
    expect(s.totals.distributedTotal).toBe(30)
  })

  it("labels days with the month when the sheet spans months", () => {
    const s = buildDistributionSheet(input({ production: new Map([["2026-10-31", 1], ["2026-11-01", 1]]) }))
    expect(s.days.map((d) => d.label)).toEqual(["31st Oct 2026", "1st Nov 2026"])
  })

  it("is an empty sheet, closing at the opening, when nothing moved", () => {
    const s = buildDistributionSheet(input({ opening: 42 }))
    expect(s.days).toEqual([])
    expect(s.closing).toBe(42)
  })
})

describe("dispatch DETAILS cell (2026-11-25)", () => {
  it("reads 'Details (Driver) Destination', the template's pattern", () => {
    const s = buildDistributionSheet(
      input({ opening: 1000, dispatches: [dispatch("2026-11-02", "a", "Techiman", 400, "Elvis Ofori", "Esther and Anastasia")] }),
    )
    expect(s.days[0].rows[1].details).toBe("Esther and Anastasia (Elvis Ofori) Techiman")
  })
  it("falls back to '(Driver) Destination' when no details were entered", () => {
    const s = buildDistributionSheet(input({ opening: 1000, dispatches: [dispatch("2026-11-02", "a", "Float", 200, "Kofi Mensah")] }))
    expect(s.days[0].rows[1].details).toBe("(Kofi Mensah) Float")
  })
  it("treats blank details as none", () => {
    const s = buildDistributionSheet(input({ opening: 1000, dispatches: [dispatch("2026-11-02", "a", "Wa", 5, "Ama", "   ")] }))
    expect(s.days[0].rows[1].details).toBe("(Ama) Wa")
  })
})
