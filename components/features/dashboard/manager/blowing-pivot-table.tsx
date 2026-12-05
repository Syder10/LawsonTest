"use client"

import { useMemo, useState } from "react"
import { buildProductionPivotMatrix, exportProductionPivotCsv, fmtNum } from "@/lib/domain/production-pivot"
import { BLOWING_SELECT, readBlowingRow } from "@/lib/domain/department-matrix"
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

// Blowing's monthly pivot. The view, month navigation and fetching are shared
// (pivot-shared.tsx); this file is what is particular to Blowing — its table, its
// two measures and its tiles.

type Measure = "used" | "net_output"

export function BlowingPivotTable({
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
    table: "blowing_daily_records",
    select: BLOWING_SELECT,
    read: readBlowingRow,
    department: "Blowing",
    year: month.year,
    month: month.month,
  })
  const [measure, setMeasure] = useState<Measure>("used")
  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>("")
  const [viewMode, setViewMode] = useState<PivotViewMode>("groups")

  const totals = useMemo(() => {
    let preforms = 0
    let netOutput = 0
    let waste = 0
    for (const r of data.records) {
      preforms += r.preforms_used_bags
      netOutput += r.final_production
      waste += r.waste_pcs
    }
    return { preforms, netOutput, waste }
  }, [data.records])

  const isUsed = measure === "used"
  const matrix = useMemo(
    () =>
      buildProductionPivotMatrix({
        year: month.year,
        month: month.month,
        records: data.records,
        valueExtractor: (r) => (isUsed ? r.preforms_used_bags : r.final_production),
        shiftFilter,
        unit: isUsed ? "bags" : "bottles",
      }),
    [month.year, month.month, data.records, isUsed, shiftFilter],
  )

  return (
    <PivotView
      department="Blowing"
      measure={isUsed ? "Preforms used (bags)" : "Net output (bottles)"}
      month={month}
      data={data}
      matrix={matrix}
      groupCount={3}
      toggle={{
        label: "Measure",
        value: measure,
        onChange: (k) => setMeasure(k as Measure),
        items: [
          { key: "used", label: "Preforms used" },
          { key: "net_output", label: "Net output" },
        ],
      }}
      shiftFilter={shiftFilter}
      onShiftFilter={setShiftFilter}
      viewMode={viewMode}
      onViewMode={setViewMode}
      onSelectDay={onSelectDay}
      onExport={() =>
        downloadCsv(
          exportProductionPivotCsv(matrix, viewMode, isUsed ? "Preforms Used" : "Net Output"),
          `blowing-${measure}-pivot-${month.year}-${String(month.month).padStart(2, "0")}.csv`,
        )
      }
      tiles={
        <>
          <StatTile
            label={isUsed ? "Preforms used" : "Net output"}
            value={matrix.summary.totalValue}
            unit={matrix.unit}
            sub={`${matrix.summary.operatingDays} active days`}
            accent="brand"
          />
          <StatTile
            label={isUsed ? "Net bottles blown" : "Preforms used"}
            value={isUsed ? totals.netOutput : totals.preforms}
            unit={isUsed ? "bottles" : "bags"}
            sub={isUsed ? `Waste ${fmtNum(totals.waste)} pcs` : `Net output ${fmtNum(totals.netOutput)}`}
            accent="neutral"
          />
          <GroupTile label="Group 1" total={matrix.summary.group1Total} share={matrix.summary.group1Share} unit={matrix.unit} />
          <GroupTile label="Group 2" total={matrix.summary.group2Total} share={matrix.summary.group2Share} unit={matrix.unit} />
          <GroupTile label="Group 3" total={matrix.summary.group3Total} share={matrix.summary.group3Share} unit={matrix.unit} />
          <DailyAverageTile matrix={matrix} unit={matrix.unit} />
        </>
      }
    />
  )
}
