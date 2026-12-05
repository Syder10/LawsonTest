"use client"

import { useMemo, useState } from "react"
import { buildProductionPivotMatrix, exportProductionPivotCsv } from "@/lib/domain/production-pivot"
import { FILLING_SELECT, readFillingRow } from "@/lib/domain/department-matrix"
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

// Filling Line's monthly pivot: bottles filled, filterable by product. The view,
// month navigation and fetching are shared (pivot-shared.tsx).

type ProductFilter = "All" | "Bitters" | "Ginger"

export function FillingPivotTable({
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
    table: "filling_line_daily_records",
    select: FILLING_SELECT,
    read: readFillingRow,
    department: "Filling Line",
    year: month.year,
    month: month.month,
  })
  const [productFilter, setProductFilter] = useState<ProductFilter>("All")
  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>("")
  const [viewMode, setViewMode] = useState<PivotViewMode>("groups")

  const totals = useMemo(() => {
    let bitters = 0
    let ginger = 0
    for (const r of data.records) {
      if (r.product === "Bitters") bitters += r.total_production
      else if (r.product === "Ginger") ginger += r.total_production
    }
    return { bitters, ginger }
  }, [data.records])

  const matrix = useMemo(
    () =>
      buildProductionPivotMatrix({
        year: month.year,
        month: month.month,
        records: data.records,
        valueExtractor: (r) => r.total_production,
        productFilter,
        shiftFilter,
        unit: "bottles",
      }),
    [month.year, month.month, data.records, productFilter, shiftFilter],
  )

  return (
    <PivotView
      department="Filling line"
      measure="Bottles filled"
      month={month}
      data={data}
      matrix={matrix}
      groupCount={3}
      toggle={{
        label: "Product",
        value: productFilter,
        onChange: (k) => setProductFilter(k as ProductFilter),
        items: [
          { key: "All", label: "All" },
          { key: "Bitters", label: "Bitters", tone: "bitters" },
          { key: "Ginger", label: "Ginger", tone: "ginger" },
        ],
      }}
      shiftFilter={shiftFilter}
      onShiftFilter={setShiftFilter}
      viewMode={viewMode}
      onViewMode={setViewMode}
      onSelectDay={onSelectDay}
      onExport={() =>
        downloadCsv(
          exportProductionPivotCsv(matrix, viewMode, "Bottles Filled"),
          `filling-production-pivot-${month.year}-${String(month.month).padStart(2, "0")}.csv`,
        )
      }
      tiles={
        <>
          <StatTile
            label="Bottles filled"
            value={matrix.summary.totalValue}
            unit="btl"
            sub={`${matrix.summary.operatingDays} active days`}
            accent="brand"
          />
          <StatTile label="Bitters" value={totals.bitters} unit="btl" sub="Bitters filled" accent="bitters" />
          <StatTile label="Ginger" value={totals.ginger} unit="btl" sub="Ginger filled" accent="ginger" />
          <GroupTile label="Group 1" total={matrix.summary.group1Total} share={matrix.summary.group1Share} unit="btl" />
          <GroupTile label="Group 2" total={matrix.summary.group2Total} share={matrix.summary.group2Share} unit="btl" />
          <GroupTile label="Group 3" total={matrix.summary.group3Total} share={matrix.summary.group3Share} unit="btl" />
          <DailyAverageTile matrix={matrix} unit="btl" />
        </>
      }
    />
  )
}
