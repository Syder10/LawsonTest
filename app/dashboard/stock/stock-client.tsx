"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import Link from "next/link"
import {
  RefreshCw,
  Loader2,
  AlertCircle,
  AlertTriangle,
  Send,
  ClipboardCheck,
  Truck,
  RotateCcw,
  Calendar,
  Gift,
  Boxes,
  Search,
} from "lucide-react"
import { fmt, fmt1, shortDay } from "@/components/features/dashboard/manager/viz"
import { MIN_SAMPLE_DAYS, byUrgency } from "@/lib/domain/stock-status"
import type { ProcurementMaterialStatus } from "@/lib/domain/stock-status"
import { ALL_TIME, isAllTime, requestFrom, ALL_TIME_LABEL } from "@/lib/domain/date-window"
import { monthWindow } from "@/lib/domain/period"
import type { DispatchBreakdownRow, DispatchTotal } from "@/lib/domain/dispatch"
import type { Product } from "@/lib/db/types"
import {
  Card,
  CardHeader,
  Chip,
  DataTable,
  EmptyState,
  PageHeader,
  StatTile,
  StatusBadge,
  Tabs,
  TextInput,
  ToggleChip,
  tabPanelProps,
  type Column,
} from "@/components/primitives"
import { DispatchBreakdownCards } from "@/components/features/dispatch/breakdown-cards"
import { ReconcileModal, ledgerTargetForKey, type ReconcileTarget } from "@/components/features/stock/reconcile-modal"
import { Button } from "@/components/ui/button"

type MaterialRow = ProcurementMaterialStatus

interface Receipt {
  date: string
  material_type: string
  received_by: string | null
  received_pcs: number
  given_pcs: number
  given_to: string | null
  remarks: string | null
}

interface Report {
  filters: { from: string; to: string }
  materials: MaterialRow[]
  receipts: Receipt[]
  thresholds: { redDays: number; amberDays: number }
  last_updated: string
}

interface DispatchSummary {
  totals: DispatchTotal[]
  byVehicle: DispatchBreakdownRow[]
  byDriver: DispatchBreakdownRow[]
  byDestination: DispatchBreakdownRow[]
}

interface StockCount {
  id: string
  date: string
  shift: string | null
  material: string
  product: string | null
  variant: string | null
  counted_qty: number
  computed_qty: number
  variance: number
  kind: "baseline" | "reconciliation"
  note: string | null
  counted_by: string | null
  created_at: string
}

const iso = (d: Date) => d.toISOString().slice(0, 10)

// All time and This month only, plus the custom range (2026-11-25). The month
// start comes from lib/domain/period so it matches the monthly stock report.
const PRESETS = [
  { label: "All Time", from: () => ALL_TIME },
  { label: "This Month", from: () => monthWindow(new Date()).start },
]

const MAT_LABEL: Record<string, string> = {
  tax_stamp: "Tax Stamps",
  carton_bitters: "Cartons — Bitters",
  carton_ginger: "Cartons — Ginger",
  seal_tape: "Seal Tape",
  hair_net: "Hair Nets",
  nose_mask: "Nose Masks",
  gloves: "Gloves",
}

// Finished goods & production were removed from this page (2026-11-25): it is the
// stock and material view; production lives on the manager's Production analysis.
type StockTab = "materials" | "dispatch" | "receipts" | "counts"

export function StockClient({
  canWrite,
  showMovements = true,
}: {
  canWrite: boolean
  /** Movement links and the dispatches tab (canSeeStockMovements — not procurement). */
  showMovements?: boolean
}) {
  const [from, setFrom] = useState(ALL_TIME)
  const [to, setTo] = useState(iso(new Date()))
  const [data, setData] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [counts, setCounts] = useState<StockCount[]>([])
  const [dispatch, setDispatch] = useState<DispatchSummary | null>(null)
  const [reconcile, setReconcile] = useState<ReconcileTarget | null>(null)
  const [showReconcile, setShowReconcile] = useState(false)

  // Sub-tab & filter state
  const [activeTab, setActiveTab] = useState<StockTab>("materials")
  const [materialSearch, setMaterialSearch] = useState("")
  const [materialUrgency, setMaterialUrgency] = useState<"all" | "critical" | "warning" | "ok">("all")

  const loadCounts = useCallback(async () => {
    try {
      const res = await fetch("/api/stock/reconcile?limit=50")
      if (res.ok) setCounts((await res.json()).counts ?? [])
    } catch {
      /* silent */
    }
  }, [])

  const loadDispatch = useCallback(async () => {
    try {
      const res = await fetch(`/api/dispatch?from=${requestFrom(from)}&to=${to}`)
      if (res.ok) setDispatch(await res.json())
    } catch {
      /* silent */
    }
  }, [from, to])

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const res = await fetch(`/api/procurement/report?from=${requestFrom(from)}&to=${to}`)
      if (!res.ok) throw new Error()
      setData(await res.json())
      loadCounts()
      if (showMovements) loadDispatch()
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [from, to, loadCounts, loadDispatch, showMovements])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const iv = setInterval(load, 60_000)
    return () => clearInterval(iv)
  }, [load])

  const sortedMaterials = useMemo(
    () => (data ? [...data.materials].sort(byUrgency) : []),
    [data],
  )
  const criticalCount = sortedMaterials.filter((m) => m.level === "red").length
  const lowCount = sortedMaterials.filter((m) => m.level === "yellow").length

  const filteredMaterials = useMemo(() => {
    return sortedMaterials.filter((m) => {
      const matchesSearch =
        m.label.toLowerCase().includes(materialSearch.toLowerCase()) ||
        m.unit.toLowerCase().includes(materialSearch.toLowerCase())
      if (!matchesSearch) return false
      if (materialUrgency === "critical") return m.level === "red"
      if (materialUrgency === "warning") return m.level === "yellow"
      if (materialUrgency === "ok") return m.level === "none"
      return true
    })
  }, [sortedMaterials, materialSearch, materialUrgency])

  const windowLabel = isAllTime(from)
    ? ALL_TIME_LABEL
    : data
      ? `${shortDay(data.filters.from)} – ${shortDay(data.filters.to)}`
      : ""

  const dispatchedOf = (p: Product) => dispatch?.totals.find((t) => t.product === p)?.cartons ?? 0
  const dispatchedTotal = (dispatch?.totals ?? []).reduce((s, t) => s + t.cartons, 0)

  // Table Columns
  const materialColumns: Column<MaterialRow>[] = [
    {
      key: "label",
      header: "Material",
      primary: true,
      cell: (m) => (
        <div className="flex flex-col">
          <span className="font-bold text-ink-primary">{m.label}</span>
          {m.breakdown && (
            <span className="text-xs font-medium text-ink-muted">{m.breakdown}</span>
          )}
        </div>
      ),
    },
    {
      key: "remaining",
      header: "On hand",
      align: "right",
      numeric: true,
      cell: (m) => (
        <div className="flex flex-col items-end">
          <span className="font-bold text-ink-primary">
            {fmt(m.remaining)} <span className="font-normal text-ink-muted text-xs">{m.unit}</span>
          </span>
          {m.unitEach && (
            <span className="text-xs text-ink-muted">
              ~{fmt(m.remaining * m.unitEach.qty)} {m.unitEach.unit}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "days",
      header: "Days left",
      align: "right",
      numeric: true,
      cell: (m) => (
        <div className="flex flex-col items-end">
          <span
            className={`font-bold ${
              m.level === "red"
                ? "text-critical-ink"
                : m.level === "yellow"
                  ? "text-warning-ink"
                  : "text-good-ink"
            }`}
          >
            {m.operatingDaysLeft === null ? "—" : `${fmt1(m.operatingDaysLeft)} d`}
          </span>
          {m.basis === "expected" ? (
            <span className="text-xs text-ink-muted">~{fmt(m.expectedPerDay ?? 0)}/d exp</span>
          ) : m.sampleDays > 0 && m.sampleDays < MIN_SAMPLE_DAYS ? (
            <span className="text-xs text-ink-muted">{m.sampleDays}d history</span>
          ) : null}
        </div>
      ),
    },
    {
      key: "runout",
      header: "Runs out",
      align: "right",
      hideOnMobile: true,
      cell: (m) => (m.runOutDate ? shortDay(m.runOutDate) : "—"),
    },
    {
      key: "status",
      header: "Status",
      align: "right",
      cell: (m) => <StatusBadge level={m.level} />,
    },
  ]

  if (canWrite) {
    materialColumns.push({
      key: "action",
      header: "Action",
      align: "right",
      interactive: true,
      cell: (m) => {
        const target = ledgerTargetForKey(m.key)
        if (!target) return <span className="text-ink-muted text-xs">—</span>
        return (
          <button
            onClick={() => {
              setReconcile({
                ...target,
                label: m.label,
                unit: m.unit,
                currentRemaining: m.remaining,
              })
              setShowReconcile(true)
            }}
            className="min-h-9 rounded-lg border border-brand/30 bg-brand-subtle px-3 text-xs font-bold text-brand-subtle-ink transition-[background-color,color,transform] hover:bg-brand-solid hover:text-brand-ink active:scale-[0.97]"
          >
            Count
          </button>
        )
      },
    })
  }

  const receiptColumns: Column<Receipt>[] = [
    {
      key: "date",
      header: "Date",
      primary: true,
      cell: (r) => <span className="font-semibold text-ink-primary whitespace-nowrap">{shortDay(r.date)}</span>,
    },
    {
      key: "material",
      header: "Material",
      cell: (r) => MAT_LABEL[r.material_type] ?? r.material_type,
    },
    {
      key: "received",
      header: "Received",
      align: "right",
      numeric: true,
      cell: (r) =>
        r.received_pcs > 0 ? (
          <span className="text-good-ink font-semibold">+{fmt(r.received_pcs)}</span>
        ) : (
          "—"
        ),
    },
    {
      key: "issued",
      header: "Issued",
      align: "right",
      numeric: true,
      cell: (r) => (r.given_pcs > 0 ? fmt(r.given_pcs) : "—"),
    },
    {
      key: "to",
      header: "Issued to",
      hideOnMobile: true,
      cell: (r) => r.given_to ?? "—",
    },
    {
      key: "by",
      header: "Recorded by",
      hideOnMobile: true,
      cell: (r) => r.received_by ?? "—",
    },
  ]

  const countColumns: Column<StockCount>[] = [
    {
      key: "date",
      header: "Date",
      primary: true,
      cell: (c) => (
        <span className="font-semibold text-ink-primary whitespace-nowrap">
          {shortDay(c.date)}
          {c.shift ? ` (${c.shift})` : ""}
        </span>
      ),
    },
    {
      key: "material",
      header: "Material",
      cell: (c) => (
        <div className="flex flex-col">
          <span className="font-semibold text-ink-primary">
            {c.material.charAt(0).toUpperCase() + c.material.slice(1)}
          </span>
          <span className="text-xs text-ink-muted">
            {c.variant ?? (c.product ? `(${c.product})` : "")}
          </span>
        </div>
      ),
    },
    {
      key: "counted",
      header: "Counted",
      align: "right",
      numeric: true,
      cell: (c) => <span className="font-bold text-ink-primary">{fmt(c.counted_qty)}</span>,
    },
    {
      key: "variance",
      header: "Variance",
      align: "right",
      numeric: true,
      cell: (c) =>
        c.variance === 0 ? (
          <span className="text-ink-muted font-medium">0 (match)</span>
        ) : c.variance > 0 ? (
          <span className="text-good-ink font-bold">+{fmt(c.variance)}</span>
        ) : (
          <span className="text-critical-ink font-bold">{fmt(c.variance)}</span>
        ),
    },
    {
      key: "kind",
      header: "Type",
      hideOnMobile: true,
      cell: (c) => (
        <Chip tone={c.kind === "baseline" ? "brand" : "neutral"}>
          {c.kind === "baseline" ? "Baseline" : "Reconciliation"}
        </Chip>
      ),
    },
    {
      key: "auditor",
      header: "Counted by",
      hideOnMobile: true,
      cell: (c) => c.counted_by ?? "—",
    },
  ]

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        title="Stock and Material Level"
        description="Balances, days of cover, receipts and issues, and physical counts."
        actions={
          <>
            {canWrite && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setReconcile(null)
                    setShowReconcile(true)
                  }}
                >
                  <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                  New count
                </Button>
                {/* asChild: a <button> inside an <a> is invalid HTML. */}
                <Button asChild size="sm">
                  <Link href="/dashboard/stock/receipts">
                    <Send className="h-4 w-4" aria-hidden="true" />
                    Log receipt
                  </Link>
                </Button>
              </>
            )}
            <Button variant="outline" size="sm" onClick={load} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Refresh
            </Button>
          </>
        }
      />

      {/* Movement shortcuts — PHONES ONLY. From `md` up the sidebar lists every one of
          these, so the strip only repeated it; but the phone tab bar has just Home,
          Receive, Stock and Profile, so below `md` this is the route to them. Not for
          procurement (canSeeStockMovements). */}
      {showMovements && (
        <nav aria-label="Stock movements" className="md:hidden grid grid-cols-2 gap-2">
          {[
            { href: "/dashboard/stock/dispatch", Icon: Truck, label: "Dispatch" },
            { href: "/dashboard/stock/returns", Icon: RotateCcw, label: "Returns" },
            { href: "/dashboard/stock/donations", Icon: Gift, label: "Donations" },
            { href: "/dashboard/stock/monthly-report", Icon: Calendar, label: "Monthly report" },
          ].map(({ href, Icon, label }) => (
            <Link
              key={href}
              href={href}
              className="flex min-h-11 items-center gap-2 rounded-xl border border-hairline bg-surface-card px-3 text-sm font-semibold text-ink-secondary transition-colors active:scale-[0.97] hover:bg-surface-sunken"
            >
              <Icon className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
      )}

      {/* Date window */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-hairline bg-surface-card p-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Date range">
          {PRESETS.map((p) => (
            <ToggleChip
              key={p.label}
              pressed={p.from() === from && to === iso(new Date())}
              onClick={() => {
                setFrom(p.from())
                setTo(iso(new Date()))
              }}
            >
              {p.label}
            </ToggleChip>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <TextInput
            type="date"
            aria-label="From"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
            className="w-auto"
          />
          <span className="text-ink-muted" aria-hidden="true">–</span>
          <TextInput
            type="date"
            aria-label="To"
            value={to}
            min={from}
            max={iso(new Date())}
            onChange={(e) => setTo(e.target.value)}
            className="w-auto"
          />
        </div>
      </div>

      {error && (
        <Card>
          <EmptyState
            icon={<AlertCircle className="h-6 w-6 text-critical" aria-hidden="true" />}
            title="Stock didn’t load"
            description="Check the connection and try again."
            action={<Button onClick={load}>Try again</Button>}
          />
        </Card>
      )}

      {loading && !data && (
        <div className="flex items-center justify-center py-24 text-ink-muted">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      )}

      {data && (
        <div className="space-y-6">
          {/* Key Metric Tiles */}
          <div className="grid grid-cols-2 gap-3">
            <StatTile
              label="Restock now"
              value={criticalCount}
              unit="items"
              icon={<AlertCircle className="h-5 w-5" aria-hidden="true" />}
              accent={criticalCount > 0 ? "critical" : "neutral"}
            />
            <StatTile
              label="Reorder soon"
              value={lowCount}
              unit="items"
              icon={<AlertTriangle className="h-5 w-5" aria-hidden="true" />}
              accent={lowCount > 0 ? "warning" : "neutral"}
            />
          </div>

          <Tabs
            label="Stock views"
            idBase="stock"
            value={activeTab}
            onChange={setActiveTab}
            items={[
              { key: "materials" as const, label: "Materials", icon: <Boxes />, count: sortedMaterials.length },
              ...(showMovements
                ? [{ key: "dispatch" as const, label: "Dispatches", icon: <Truck />, count: `${fmt(dispatchedTotal)} ctn` }]
                : []),
              { key: "receipts" as const, label: "Receipts and issues", icon: <Send />, count: data.receipts.length },
              { key: "counts" as const, label: "Counts", icon: <ClipboardCheck />, count: counts.length },
            ]}
          />

          {/* Panels switch instantly — see Tabs for why there is no transition. */}
          {activeTab === "materials" && (
              <div {...tabPanelProps("stock", "materials")} className="space-y-4 focus-visible:outline-none">
                <Card>
                  <div className="p-4 sm:p-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
                      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
                        <ToggleChip pressed={materialUrgency === "all"} onClick={() => setMaterialUrgency("all")}>
                          All ({sortedMaterials.length})
                        </ToggleChip>
                        <ToggleChip tone="critical" pressed={materialUrgency === "critical"} onClick={() => setMaterialUrgency("critical")}>
                          Restock now ({criticalCount})
                        </ToggleChip>
                        <ToggleChip tone="warning" pressed={materialUrgency === "warning"} onClick={() => setMaterialUrgency("warning")}>
                          Reorder soon ({lowCount})
                        </ToggleChip>
                        <ToggleChip tone="good" pressed={materialUrgency === "ok"} onClick={() => setMaterialUrgency("ok")}>
                          Adequate ({sortedMaterials.filter((m) => m.level === "none").length})
                        </ToggleChip>
                      </div>

                      <div className="relative w-full sm:w-64">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
                        <TextInput
                          type="search"
                          aria-label="Search materials"
                          placeholder="Search materials"
                          value={materialSearch}
                          onChange={(e) => setMaterialSearch(e.target.value)}
                          className="pl-9"
                        />
                      </div>
                    </div>

                    <DataTable
                      columns={materialColumns}
                      rows={filteredMaterials}
                      rowKey={(m) => m.key}
                      rowHref={(m) =>
                        // The stock report carries no herb rows (herbs are confidential
                        // to the Production Manager), so every row opens its own ledger.
                        `/dashboard/stock/material/${m.key}`
                      }
                      empty={
                        <EmptyState
                          compact
                          title="No materials match"
                          description="Clear the search or pick another filter."
                        />
                      }
                    />
                  </div>
                </Card>
              </div>
            )}

            {activeTab === "dispatch" && (
              <div {...tabPanelProps("stock", "dispatch")} className="space-y-4 focus-visible:outline-none">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <StatTile label="Bitters dispatched" value={dispatchedOf("Bitters")} unit="ctn" accent="bitters" />
                  <StatTile label="Ginger dispatched" value={dispatchedOf("Ginger")} unit="ctn" accent="ginger" />
                  <StatTile label="Total dispatched" value={dispatchedTotal} unit="ctn" accent="neutral" />
                </div>

                <DispatchBreakdownCards
                  byVehicle={dispatch?.byVehicle ?? []}
                  byDriver={dispatch?.byDriver ?? []}
                  byDestination={dispatch?.byDestination ?? []}
                />
              </div>
            )}

            {activeTab === "receipts" && (
              <div {...tabPanelProps("stock", "receipts")} className="space-y-4 focus-visible:outline-none">
                <Card>
                  <CardHeader title="Received and issued to the floor" hint={windowLabel} />
                  <DataTable
                    columns={receiptColumns}
                    rows={data.receipts}
                    rowKey={(r) => `${r.date}-${r.material_type}-${r.received_pcs}-${r.given_pcs}`}
                    empty={<EmptyState compact title="Nothing received or issued in this range" />}
                  />
                </Card>
              </div>
            )}

            {activeTab === "counts" && (
              <div {...tabPanelProps("stock", "counts")} className="space-y-4 focus-visible:outline-none">
                <Card>
                  <CardHeader
                    title="Physical counts"
                    hint="Baselines and reconciliations"
                    actions={
                      canWrite ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            setReconcile(null)
                            setShowReconcile(true)
                          }}
                        >
                          <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                          New count
                        </Button>
                      ) : undefined
                    }
                  />
                  <DataTable
                    columns={countColumns}
                    rows={counts}
                    rowKey={(c) => c.id}
                    empty={<EmptyState compact title="No counts recorded yet" />}
                  />
                </Card>
              </div>
            )}
        </div>
      )}

      {/* Reconcile Modal for Physical Counts */}
      {showReconcile && (
        <ReconcileModal
          open={showReconcile}
          onClose={() => {
            setShowReconcile(false)
            setReconcile(null)
          }}
          target={reconcile}
          onDone={() => {
            load()
            loadCounts()
          }}
        />
      )}
    </div>
  )
}
