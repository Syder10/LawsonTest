import { describe, expect, it } from "vitest"
import {
  cartonsProduced,
  givenOutDates,
  givenOutPcs,
  ledgerTotals,
  preformTotals,
  productionDates,
  receiptForReport,
  receivedPcs,
  type ReceiptRow,
} from "./procurement-aggregates"

// These pin what /api/procurement/report has always computed — the figures behind
// the Stock dashboard and the Procurement Stock Analysis Report — so moving the sums
// out of the route (and off `any`) provably changes nothing. The one intended change
// is the "numbers that arrive as text" case at the end: before, `+` would have glued
// the digits together.

const receipt = (over: Partial<ReceiptRow>): ReceiptRow => ({
  id: "r", date: "2026-12-01", material_type: "tax_stamp", received_by: null,
  stamp_total_pcs: 0, carton_total_pcs: 0, ppe_pcs_in: 0, ppe_given_pcs: 0, ppe_given_to: null, remarks: null,
  ...over,
})

describe("cartons produced (packaging rows)", () => {
  const pkg = [
    { date: "2026-12-01", product: "Bitters", quantity_cartons_produced: 100 },
    { date: "2026-12-01", product: "Ginger", quantity_cartons_produced: 40 },
    { date: "2026-12-02", product: "Bitters", quantity_cartons_produced: 0 },
    { date: "2026-12-03", product: "Bitters", quantity_cartons_produced: 60 },
  ]
  it("sums all rows, or one product's", () => {
    expect(cartonsProduced(pkg)).toBe(200)
    expect(cartonsProduced(pkg, "Bitters")).toBe(160)
    expect(cartonsProduced(pkg, "Ginger")).toBe(40)
  })
  it("lists only dates that produced something (the burn-rate span)", () => {
    expect(productionDates(pkg)).toEqual(["2026-12-01", "2026-12-01", "2026-12-03"])
    expect(productionDates(pkg, "Bitters")).toEqual(["2026-12-01", "2026-12-03"])
  })
  it("treats a missing quantity as 0", () => {
    expect(cartonsProduced([{ date: "2026-12-01", product: "Bitters", quantity_cartons_produced: null }])).toBe(0)
  })
})

describe("receipts (raw materials received)", () => {
  const rows = [
    receipt({ material_type: "tax_stamp", stamp_total_pcs: 5000, carton_total_pcs: 9 }),
    receipt({ material_type: "carton_bitters", carton_total_pcs: 300, stamp_total_pcs: 9 }),
    receipt({ material_type: "gloves", ppe_pcs_in: 20, ppe_given_pcs: 0, date: "2026-12-01" }),
    receipt({ material_type: "gloves", ppe_pcs_in: 0, ppe_given_pcs: 6, date: "2026-12-02" }),
    receipt({ material_type: "gloves", ppe_pcs_in: 0, ppe_given_pcs: 4, date: "2026-12-04" }),
  ]
  it("reads the received column that belongs to each material type", () => {
    expect(receivedPcs(rows, "tax_stamp")).toBe(5000) // stamp_total_pcs, not cartons
    expect(receivedPcs(rows, "carton_bitters")).toBe(300) // carton_total_pcs for any carton_*
    expect(receivedPcs(rows, "gloves")).toBe(20) // ppe_pcs_in for PPE
  })
  it("sums PPE given out and lists the dates it was given", () => {
    expect(givenOutPcs(rows, "gloves")).toBe(10)
    expect(givenOutDates(rows, "gloves")).toEqual(["2026-12-02", "2026-12-04"])
  })
  it("is 0 / empty for a material with no receipts", () => {
    expect(receivedPcs(rows, "hair_net")).toBe(0)
    expect(givenOutDates(rows, "hair_net")).toEqual([])
  })
  it("shapes a receipt for the report with the right received figure", () => {
    expect(receiptForReport(rows[0])).toMatchObject({ material_type: "tax_stamp", received_pcs: 5000, given_pcs: 0, given_to: null, remarks: null })
    expect(receiptForReport(rows[1]).received_pcs).toBe(300)
    expect(receiptForReport(rows[3])).toMatchObject({ received_pcs: 0, given_pcs: 6 })
  })
})

describe("production ledgers (stock records, blowing)", () => {
  const stock = [
    { date: "2026-12-01", material: "labels", product: "Bitters", quantity_received: 10, quantity_used: 2 },
    { date: "2026-12-02", material: "labels", product: "Ginger", quantity_received: 0, quantity_used: 3 },
    { date: "2026-12-03", material: "labels", product: "Bitters", quantity_received: 0, quantity_used: 0 },
    { date: "2026-12-03", material: "alcohol", product: null, quantity_received: 50, quantity_used: 20 },
  ]
  it("totals one material, optionally one product, with the dates it was used", () => {
    expect(ledgerTotals(stock, "labels", "Bitters")).toEqual({ received: 10, used: 2, usedOn: ["2026-12-01"] })
    expect(ledgerTotals(stock, "labels")).toEqual({ received: 10, used: 5, usedOn: ["2026-12-01", "2026-12-02"] })
    expect(ledgerTotals(stock, "alcohol")).toEqual({ received: 50, used: 20, usedOn: ["2026-12-03"] })
  })
  it("totals preforms from the blowing records", () => {
    expect(
      preformTotals([
        { date: "2026-12-01", quantity_received_bags: 40, preforms_used_bags: 12 },
        { date: "2026-12-02", quantity_received_bags: 0, preforms_used_bags: 0 },
      ]),
    ).toEqual({ received: 40, used: 12, usedOn: ["2026-12-01"] })
  })
})

describe("numbers that arrive as text", () => {
  it("adds them as numbers instead of joining the digits", () => {
    // PostgREST sends some numeric values as strings; with `any` and a bare `+`,
    // 0 + "120" + "60" would have been "012060".
    const pkg = [
      { date: "2026-12-01", product: "Bitters", quantity_cartons_produced: "120" },
      { date: "2026-12-02", product: "Bitters", quantity_cartons_produced: "60" },
    ]
    expect(cartonsProduced(pkg)).toBe(180)
    expect(ledgerTotals([{ date: "d", material: "caps", product: null, quantity_received: "5", quantity_used: "2" }], "caps")).toEqual({
      received: 5, used: 2, usedOn: ["d"],
    })
  })
})
