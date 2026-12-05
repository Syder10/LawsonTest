"use client"

import { useMemo, useState } from "react"
import { buildProductionPivotMatrix, exportProductionPivotCsv, fmtNum } from "@/lib/domain/production-pivot"
import { BLENDING_SELECT, readBlendingRow } from "@/lib/domain/department-matrix"
import { StatTile } from "@/components/primitives"
import {
  DailyAverageTile,
  GroupTile,
  PivotView,
  downloadCsv,
  useDepartmentMonth,
  usePivotMonth,
  type PivotViewMode,
  type ShiftFilter,
} from "./pivot-shared"

// Alcohol & Blending's monthly pivot. Two rotation groups, not three. The view,
// month navigation and fetching are shared (pivot-shared.tsx).

type Mode = "alcohol_used" | "blending_products"

export function BlendingPivotTable({
  initialYear,
  initialMonth,
  onSelectDay,
}: {
  initialYear?: number
  initialMonth?: number
  onSelectDay?: (date: string) => void
}) {
  const month = usePivotMonth(initialYear, initialMonth)
  const data = useDepartmentMonth({
    table: "alcohol_blending_daily_records",
    select: BLENDING_SELECT,
    read: readBlendingRow,
    department: "Alcohol and Blending",
    year: month.year,
    month: month.month,
  })
  const [mode, setMode] = useState<Mode>("alcohol_used")
  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>("")
  const [viewMode, setViewMode] = useState<PivotViewMode>("groups")

  const totals = useMemo(() => {
    let drums = 0
    let alcoholLitres = 0
    let tanks = 0
    let productLitres = 0
    for (const r of data.records) {
      drums += r.alcohol_transferred_drums
      alcoholLitres += r.alcohol_transferred_litres
      tanks += r.finished_products_transferred_tanks
      productLitres += r.finished_products_transferred_litres
    }
    return { drums, alcoholLitres, tanks, productLitres }
  }, [data.records])

  const isAlcohol = mode === "alcohol_used"
  const matrix = useMemo(
    () =>
      buildProductionPivotMatrix({
        year: month.year,
        month: month.month,
        records: data.records,
        valueExtractor: (r) => (isAlcohol ? r.alcohol_transferred_drums : r.finished_products_transferred_litres),
        shiftFilter,
        unit: isAlcohol ? "drums" : "litres",
      }),
    [month.year, month.month, data.records, isAlcohol, shiftFilter],
  )

  return (
    <PivotView
      department="Alcohol and blending"
      measure={isAlcohol ? "Alcohol used (drums)" : "Blended product (litres)"}
      month={month}
      data={data}
      matrix={matrix}
      groupCount={2}
      toggle={{
        label: "Measure",
        value: mode,
        onChange: (k) => setMode(k as Mode),
        items: [
          { key: "alcohol_used", label: "Alcohol used" },
          { key: "blending_products", label: "Blended product" },
        ],
      }}
      shiftFilter={shiftFilter}
      onShiftFilter={setShiftFilter}
      viewMode={viewMode}
      onViewMode={setViewMode}
      onSelectDay={onSelectDay}
      onExport={() =>
        downloadCsv(
          exportProductionPivotCsv(matrix, viewMode, isAlcohol ? "Alcohol Used" : "Blending Products", { groupCount: 2 }),
          `blending-${mode}-pivot-${month.year}-${String(month.month).padStart(2, "0")}.csv`,
        )
      }
      tiles={
        <>
          <StatTile
            label={isAlcohol ? "Alcohol used" : "Blended product"}
            value={matrix.summary.totalValue}
            unit={matrix.unit}
            // ×250 L per drum and ×900 L per tank: the database generates the litre
            // columns this way (LITRES_PER_DRUM / LITRES_PER_TANK in department-matrix).
            // Labels only — nothing is converted here.
            sub={isAlcohol ? `${fmtNum(totals.alcoholLitres)} litres (×250)` : `${fmtNum(totals.tanks)} tanks (×900)`}
            accent="brand"
          />
          <StatTile
            label={isAlcohol ? "Blended product" : "Alcohol used"}
            value={isAlcohol ? totals.productLitres : totals.drums}
            unit={isAlcohol ? "litres" : "drums"}
            sub={isAlcohol ? `${fmtNum(totals.tanks)} tanks` : `${fmtNum(totals.alcoholLitres)} L`}
            accent="neutral"
          />
          <GroupTile label="Group 1" total={matrix.summary.group1Total} share={matrix.summary.group1Share} unit={matrix.unit} />
          <GroupTile label="Group 2" total={matrix.summary.group2Total} share={matrix.summary.group2Share} unit={matrix.unit} />
          <GroupTile label="Part time" total={matrix.summary.partTimeTotal} share={matrix.summary.partTimeShare} unit={matrix.unit} />
          <DailyAverageTile matrix={matrix} unit={matrix.unit} />
        </>
      }
    />
  )
}
