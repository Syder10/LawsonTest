"use client"

import { useState, useEffect, useCallback } from "react"
import { ChevronDown, ClipboardCheck } from "lucide-react"
import { fmt, fmt1, shortDay } from "./viz"
import type { MaterialStatus } from "./types"
import { MIN_SAMPLE_DAYS, burnLooksImplausible, byUrgency } from "@/lib/domain/stock-status"
import { Card, CardHeader, DataTable, StatusBadge, type Column } from "@/components/primitives"
import { ReconcileModal, ledgerTargetForKey, type ReconcileTarget } from "@/components/features/stock/reconcile-modal"

interface StockCount {
  id: string; date: string; shift: string | null; material: string
  product: string | null; variant: string | null
  counted_qty: number; computed_qty: number; variance: number
  kind: "baseline" | "reconciliation"; note: string | null; counted_by: string | null
}

// Materials keyed on operating-days-left, with a projected run-out date. Status is
// icon + label + colour, never colour alone. Sorted most-urgent first.
//
// Both tables use DataTable, so on a phone each row becomes a card of label/value
// pairs instead of forcing a wide horizontal drag — this one is 8 columns.
export function MaterialsTable({
  materials,
  redDays,
  amberDays,
  onReconciled,
  canCount = false,
}: {
  materials: MaterialStatus[]
  redDays: number
  amberDays: number
  onReconciled?: () => void
  canCount?: boolean
}) {
  const sorted = [...materials].sort(byUrgency)
  const [reconcile, setReconcile] = useState<ReconcileTarget | null>(null)
  const [open, setOpen] = useState(false)
  const [counts, setCounts] = useState<StockCount[]>([])
  const [countsOpen, setCountsOpen] = useState(false)

  const loadCounts = useCallback(async () => {
    try {
      const res = await fetch("/api/stock/reconcile?limit=8")
      if (res.ok) setCounts((await res.json()).counts ?? [])
    } catch { /* silent — the panel simply stays empty */ }
  }, [])
  useEffect(() => { loadCounts() }, [loadCounts])

  const afterReconcile = () => { loadCounts(); onReconciled?.() }

  const materialColumns: Column<MaterialStatus>[] = [
    { key: "label", header: "Material", primary: true, cell: (m) => <span className="font-bold text-ink-primary">{m.label}</span> },
    {
      key: "remaining", header: "Remaining", align: "right", numeric: true,
      cell: (m) => (
        <span className="inline-flex flex-col items-start sm:items-end leading-tight">
          <span className="font-semibold text-ink-primary">
            {fmt(m.remaining)} <span className="text-ink-muted text-xs font-medium">{m.unit}</span>
          </span>
          {/* The container is what the floor counts and what procurement buys, so it
              is the figure. The second line is the same quantity in the unit the
              recipes use — shown together, because one tank of ethanol described as
              both 600 and 150,000 is exactly how a unit mix-up goes unnoticed. */}
          {m.unitEach && m.remaining > 0 && (
            <span className="text-xs font-medium text-ink-muted">
              {fmt(m.remaining * m.unitEach.qty)} {m.unitEach.unit}
            </span>
          )}
        </span>
      ),
    },
    { key: "used", header: "Used", align: "right", numeric: true, cell: (m) => fmt(m.usedInWindow) },
    {
      key: "avg", header: "Avg/op-day", align: "right", numeric: true, hideOnMobile: true,
      cell: (m) => {
        if (m.avgPerDay <= 0) return "—"
        return (
          <span className="inline-flex flex-col items-start sm:items-end leading-tight">
            <span className={burnLooksImplausible(m) ? "text-warning-ink font-semibold" : undefined}>
              {fmt1(m.avgPerDay)}
            </span>
            {/* A known normal rate, shown beside the measured one. This is what turns
                "0.96 drums a day" from a number on a dashboard into an obvious
                data-entry question. */}
            {m.expectedPerDay !== null && burnLooksImplausible(m) && (
              <span className="text-xs font-medium text-ink-muted">expect ~{fmt(m.expectedPerDay)}</span>
            )}
          </span>
        )
      },
    },
    {
      key: "days", header: "Days left", align: "right", numeric: true,
      cell: (m) =>
        m.operatingDaysLeft === null ? (
          <span className="text-ink-muted font-medium">no usage</span>
        ) : (
          <span className="inline-flex flex-col items-start sm:items-end leading-tight">
            <span
              className={`font-bold ${
                m.level === "red" ? "text-critical-ink" : m.level === "yellow" ? "text-warning-ink" : "text-ink-primary"
              }`}
            >
              {fmt1(m.operatingDaysLeft)}d
            </span>
            {/* Says what the projection rests on. One day of records is arithmetic,
                not a burn rate, and presenting it like a month of data is how a
                figure nobody should trust ends up driving an order. */}
            {/* Where the figure came from. A projection from the known normal rate is
                not the same claim as one measured from a month of records, and saying
                which is the difference between a number you can act on and a guess. */}
            {m.basis === "expected" ? (
              <span className="text-xs font-medium text-ink-muted">
                at ~{fmt(m.expectedPerDay ?? 0)}/day expected
              </span>
            ) : m.sampleDays > 0 && m.sampleDays < MIN_SAMPLE_DAYS ? (
              <span className="text-xs font-medium text-ink-muted">
                {m.sampleDays} day{m.sampleDays === 1 ? "" : "s"} of data
              </span>
            ) : null}
          </span>
        ),
    },
    { key: "runout", header: "Runs out", align: "right", hideOnMobile: true, cell: (m) => (m.runOutDate ? shortDay(m.runOutDate) : "—") },
    { key: "status", header: "Status", align: "right", cell: (m) => <StatusBadge level={m.level} /> },
    ...(canCount
      ? [
          {
            key: "action",
            header: "Action",
            align: "right" as const,
            cell: (m: MaterialStatus) => {
              const target = ledgerTargetForKey(m.key)
              if (!target) return <span className="text-ink-muted text-xs">—</span>
              return (
                <button
                  onClick={() => {
                    setReconcile({ ...target, label: m.label, unit: m.unit, currentRemaining: m.remaining })
                    setOpen(true)
                  }}
                  className="h-9 px-2 text-xs font-bold text-brand hover:underline whitespace-nowrap"
                >
                  Count
                </button>
              )
            },
          },
        ]
      : []),
  ]

  const countColumns: Column<StockCount>[] = [
    {
      key: "date", header: "Date", primary: true,
      cell: (c) => (
        <span className="font-semibold text-ink-primary whitespace-nowrap">
          {shortDay(c.date)}{c.shift ? ` · ${c.shift}` : ""}
        </span>
      ),
    },
    {
      key: "material", header: "Material",
      cell: (c) => `${c.material}${c.product ? ` — ${c.product}` : ""}${c.variant ? ` (${c.variant})` : ""}`,
    },
    { key: "counted", header: "Counted", align: "right", numeric: true, cell: (c) => fmt(c.counted_qty) },
    { key: "system", header: "System", align: "right", numeric: true, cell: (c) => fmt(c.computed_qty) },
    {
      key: "variance", header: "Variance", align: "right", numeric: true,
      cell: (c) => (
        <span
          className={`font-bold ${
            c.variance === 0 ? "text-ink-muted" : c.variance > 0 ? "text-good-ink" : "text-critical-ink"
          }`}
        >
          {c.variance > 0 ? "+" : ""}{fmt(c.variance)}
        </span>
      ),
    },
    { key: "by", header: "By", hideOnMobile: true, cell: (c) => c.counted_by ?? "—" },
  ]

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Materials — stock & days left"
          hint={`operating days (Mon–Sat) · critical ≤ ${redDays} · low ≤ ${amberDays}`}
          actions={
            canCount ? (
              <button
                onClick={() => { setReconcile(null); setOpen(true) }}
                className="h-9 px-2.5 flex items-center gap-1.5 rounded-lg bg-brand-solid text-brand-ink text-xs font-bold hover:bg-brand-solid-hover transition-colors active:scale-[0.97]"
              >
                <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" /> New count
              </button>
            ) : undefined
          }
        />
        <DataTable
          columns={materialColumns}
          rows={sorted}
          rowKey={(m) => m.key}
          // Only the aggregated "Herbs" row drills down (to the per-variant hub);
          // every other material is a live status row with its own Count action.
          rowHref={(m) => (m.key === "herb" ? "/dashboard/stock/herbs" : null)}
        />
      </Card>

      {/* Collapsed by default — a reference table, not a headline. The whole header
          row is the toggle (44px tall) so it is easy to hit on a phone. */}
      {counts.length > 0 && (
        <Card>
          <button
            type="button"
            onClick={() => setCountsOpen((o) => !o)}
            aria-expanded={countsOpen}
            aria-controls="recent-counts"
            className="w-full min-h-11 px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-surface-sunken transition-colors rounded-xl"
          >
            <span>
              <span className="block text-sm font-bold text-ink-primary">Recent counts & variances</span>
              <span className="block text-xs text-ink-muted">
                {counts.length} count{counts.length === 1 ? "" : "s"} · counted vs the system balance
              </span>
            </span>
            <span className="flex items-center gap-1 text-xs font-bold text-brand shrink-0">
              {countsOpen ? "Hide" : "Show"}
              <ChevronDown
                className={`w-4 h-4 transition-transform ${countsOpen ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </span>
          </button>
          {countsOpen && (
            <div id="recent-counts" className="border-t border-hairline">
              <DataTable columns={countColumns} rows={counts} rowKey={(c) => c.id} />
            </div>
          )}
        </Card>
      )}

      {canCount && (
        <ReconcileModal open={open} onClose={() => setOpen(false)} onDone={afterReconcile} target={reconcile} />
      )}
    </div>
  )
}
