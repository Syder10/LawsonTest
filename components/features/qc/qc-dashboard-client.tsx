"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import {
  AlertCircle,
  AlertTriangle,
  ChevronRight,
  FileBarChart,
  FileSpreadsheet,
  FlaskConical,
  Loader2,
  Plus,
  RefreshCw,
  Settings2,
  ShieldAlert,
} from "lucide-react"
import {
  getQcRecordType,
  QC_STATUS_CONFIG,
  type QcStatus,
} from "@/lib/domain/qc"
import type { QcRecordRow } from "@/lib/db/types"
import { Card, Chip, DataTable, EmptyState, PageHeader, StatTile, type Column } from "@/components/primitives"

export function QcDashboardClient({ isManager }: { isManager: boolean }) {
  const [records, setRecords] = useState<QcRecordRow[]>([])
  const [statusCounts, setStatusCounts] = useState<{
    total: number
    in_range: number
    below_range: number
    above_range: number
    out_of_range: number
  }>({ total: 0, in_range: 0, below_range: 0, above_range: 0, out_of_range: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const res = await fetch("/api/qc/records?limit=10")
      if (!res.ok) throw new Error()
      const json = await res.json()
      setRecords(json.records || [])
      setStatusCounts(json.statusCounts || {})
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const exceptions = records.filter(
    (r) => r.record_status === "out_of_range" || r.record_status === "above_range" || r.record_status === "below_range",
  )

  const exceptionColumns: Column<QcRecordRow>[] = [
    {
      key: "ref",
      header: "Reference",
      primary: true,
      cell: (r) => (
        <Link href={`/dashboard/qc/${r.id}`} className="font-bold text-brand-solid hover:underline">
          {r.record_reference}
        </Link>
      ),
    },
    {
      key: "type",
      header: "Inspection",
      cell: (r) => {
        const def = getQcRecordType(r.record_type)
        return <span className="font-semibold text-ink-primary">{def?.label || r.record_type}</span>
      },
    },
    {
      key: "date",
      header: "Date & Time",
      cell: (r) => <span className="text-xs text-ink-secondary">{r.test_date} · {r.test_time}</span>,
    },
    {
      key: "status",
      header: "Status",
      cell: (r) => {
        const cfg = QC_STATUS_CONFIG[r.record_status as QcStatus]
        return (
          <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-bold border ${cfg?.badgeClass}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${cfg?.dotClass}`} />
            {cfg?.label || r.record_status}
          </span>
        )
      },
    },
    {
      key: "action",
      header: "",
      align: "right",
      cell: (r) => (
        <Link href={`/dashboard/qc/${r.id}`} className="text-xs font-bold text-brand-solid hover:underline inline-flex items-center gap-1">
          Review <ChevronRight className="w-3.5 h-3.5" />
        </Link>
      ),
    },
  ]

  return (
    <div className="space-y-6 pb-16">
      <PageHeader
        title={isManager ? "QC overview" : "Quality control"}
        description={
          isManager
            ? "Out-of-range results, recent inspections and the standards they are checked against."
            : "Inspection records for water, products and raw materials."
        }
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/dashboard/qc/new"
              className="min-h-11 sm:min-h-9 px-3 flex items-center gap-1.5 rounded-xl bg-brand-solid text-brand-ink text-sm font-semibold hover:bg-brand-solid-hover transition-[background-color,transform] duration-[var(--dur-press)] active:scale-[0.97]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New inspection
            </Link>
            {/* History and standards are linked once, in the row of cards below — they
                were also here, so each appeared twice on the same screen. */}
            <button
              onClick={load}
              disabled={loading}
              aria-label="Refresh"
              className="min-h-11 sm:min-h-9 px-3 flex items-center gap-1.5 rounded-xl border border-hairline bg-surface-card text-xs font-bold text-ink-secondary hover:border-brand transition-colors"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            </button>
          </div>
        }
      />

      {/* A failed load used to set the error state and show nothing about it: the tiles read 0
          and the out-of-range list was empty — the screen said "all clear" when it meant
          "couldn't check". Now the failure is stated and the figures are withheld. */}
      {error && (
        <Card>
          <EmptyState
            icon={<AlertCircle className="w-6 h-6 text-critical" aria-hidden="true" />}
            title="QC results didn’t load"
            description="The figures could not be fetched, so none are shown. Check the connection and try again."
            action={
              <button onClick={load} className="min-h-11 px-4 rounded-xl bg-brand-solid text-brand-ink text-sm font-semibold">
                Try again
              </button>
            }
          />
        </Card>
      )}

      {/* KPI Tiles */}
      {!error && (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile
          label="Records"
          value={statusCounts.total}
          unit="inspections"
          icon={<FlaskConical className="w-5 h-5" />}
          accent="brand"
        />
        <StatTile
          label="In range"
          value={statusCounts.in_range}
          unit="passed"
          accent="neutral"
        />
        <StatTile
          label="Out of range"
          value={statusCounts.out_of_range + statusCounts.above_range + statusCounts.below_range}
          unit="results"
          icon={<ShieldAlert className="w-5 h-5" aria-hidden="true" />}
          // Red only when there is something out of range — a permanently red tile
          // reading 0 trains people to ignore the colour.
          accent={exceptions.length > 0 ? "critical" : "neutral"}
        />
        <StatTile
          label="Recent activity"
          value={records.length}
          unit="recent"
          accent="neutral"
        />
      </div>

      )}

      {/* The QC destinations. Reports is here for officers, who have no sidebar. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Link
          href="/dashboard/qc/new"
          className="p-4 rounded-2xl border border-hairline bg-surface-card hover:border-brand transition-[border-color,transform] duration-[var(--dur-press)] active:scale-[0.98] group flex flex-col justify-between"
        >
          <p className="flex items-center gap-2 text-base font-bold text-ink-primary">
            <Plus className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />
            New inspection
          </p>
          <p className="text-xs text-ink-muted mt-1">Water, products, preforms, bottles and ethanol</p>
        </Link>

        <Link
          href="/dashboard/qc/history"
          className="p-4 rounded-2xl border border-hairline bg-surface-card hover:border-brand transition-[border-color,transform] duration-[var(--dur-press)] active:scale-[0.98] group flex flex-col justify-between"
        >
          <p className="flex items-center gap-2 text-base font-bold text-ink-primary">
            <FileSpreadsheet className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />
            Inspection history
          </p>
          <p className="text-xs text-ink-muted mt-1">Every result, searchable by batch and date</p>
        </Link>

        <Link
          href="/dashboard/qc/standards"
          className="p-4 rounded-2xl border border-hairline bg-surface-card hover:border-brand transition-[border-color,transform] duration-[var(--dur-press)] active:scale-[0.98] group flex flex-col justify-between"
        >
          <p className="flex items-center gap-2 text-base font-bold text-ink-primary">
            <Settings2 className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />
            QC standards
          </p>
          <p className="text-xs text-ink-muted mt-1">The limits each reading is checked against</p>
        </Link>

        <Link
          href="/dashboard/qc/reports"
          className="p-4 rounded-2xl border border-hairline bg-surface-card hover:border-brand transition-[border-color,transform] duration-[var(--dur-press)] active:scale-[0.98] group flex flex-col justify-between"
        >
          <p className="flex items-center gap-2 text-base font-bold text-ink-primary">
            <FileBarChart className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />
            QC reports
          </p>
          <p className="text-xs text-ink-muted mt-1">Results by period, test type and reading, with Excel download</p>
        </Link>
      </div>

      {!error && (
      <>
      {/* Exception Attention Queue */}
      {exceptions.length > 0 && (
        <Card padded className="space-y-4 border-critical/30 bg-critical-subtle/10">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-critical" />
              <div>
                <h3 className="text-sm font-bold text-ink-primary">Out of range</h3>
                <p className="text-xs text-ink-secondary">
                  Recent readings outside their QC standard.
                </p>
              </div>
            </div>
            <Chip tone="critical">{exceptions.length} Flagged</Chip>
          </div>

          <DataTable
            columns={exceptionColumns}
            rows={exceptions}
            rowKey={(r) => r.id}
          />
        </Card>
      )}

      {/* Recent Inspections Table */}
      <Card padded className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-ink-primary">Recent inspections</h3>
            <p className="text-xs text-ink-secondary">Latest QC test records across the plant.</p>
          </div>
          <Link href="/dashboard/qc/history" className="text-xs font-bold text-brand-solid hover:underline">
            View all records →
          </Link>
        </div>

        <DataTable
          columns={exceptionColumns}
          rows={records.slice(0, 5)}
          rowKey={(r) => r.id}
          empty={
            <EmptyState
              compact
              title="No inspection records filed yet"
              description="Use New inspection above to log the first QC test."
            />
          }
        />
      </Card>
      </>
      )}
    </div>
  )
}
