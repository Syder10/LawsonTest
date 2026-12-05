"use client"

import { useMemo, useState } from "react"
import { buildPackagingPivotMatrix, exportPackagingPivotCsv, type PackagingDailyRow } from "@/lib/domain/packaging-pivot"
import { PACKAGING_SELECT, readPackagingRow } from "@/lib/domain/department-matrix"
import { StatTile } from "@/components/primitives"
import {
  DailyAverageTile,
  GroupTile,
  PivotView,
  downloadCsv,
  packagingAsPivot,
  useDepartmentMonth,
  usePivotMonth,
  type PivotViewMode,
  type ShiftFilter,
} from "./pivot-shared"

// Packaging's monthly pivot: cartons produced, filterable by product. Packaging keeps
// its own matrix builder and CSV export (lib/domain/packaging-pivot); the view is
// handed the same figures through packagingAsPivot, which only renames fields.

type ProductFilter = "All" | "Bitters" | "Ginger"

const readRow = (r: Record<string, unknown>): PackagingDailyRow => readPackagingRow(r)

export function PackagingPivotTable({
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
    table: "packaging_daily_records",
    select: PACKAGING_SELECT,
    read: readRow,
    department: "Packaging",
    year: month.year,
    month: month.month,
  })
  const [productFilter, setProductFilter] = useState<ProductFilter>("All")
  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>("")
  const [viewMode, setViewMode] = useState<PivotViewMode>("groups")

  const packaging = useMemo(
    () => buildPackagingPivotMatrix({ year: month.year, month: month.month, records: data.records, productFilter, shiftFilter }),
    [month.year, month.month, data.records, productFilter, shiftFilter],
  )
  const matrix = useMemo(() => packagingAsPivot(packaging), [packaging])

  return (
    <PivotView
      department="Packaging"
      measure="Cartons produced"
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
          exportPackagingPivotCsv(packaging, viewMode),
          `packaging-production-pivot-${month.year}-${String(month.month).padStart(2, "0")}.csv`,
        )
      }
      tiles={
        <>
          <StatTile
            label="Total cartons"
            value={matrix.summary.totalValue}
            unit="ctn"
            sub={`${matrix.summary.operatingDays} active days`}
            accent="brand"
          />
          <GroupTile label="Group 1" total={matrix.summary.group1Total} share={matrix.summary.group1Share} unit="ctn" />
          <GroupTile label="Group 2" total={matrix.summary.group2Total} share={matrix.summary.group2Share} unit="ctn" />
          <GroupTile label="Group 3" total={matrix.summary.group3Total} share={matrix.summary.group3Share} unit="ctn" />
          <GroupTile label="Part time" total={matrix.summary.partTimeTotal} share={matrix.summary.partTimeShare} unit="ctn" />
          <DailyAverageTile matrix={matrix} unit="ctn" />
        </>
      }
    />
  )
}
