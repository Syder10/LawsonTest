"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { AlertTriangle, ChevronRight, Download, Printer, RefreshCw } from "lucide-react"
import {
  Card,
  CardHeader,
  Chip,
  DataTable,
  EmptyState,
  PageHeader,
  StatTile,
  TextInput,
  ToggleChip,
  type Column,
} from "@/components/primitives"
import { Button } from "@/components/ui/button"
import { AXIS, GRID, SERIES, fmt, fmt1, shortDay } from "@/components/features/dashboard/manager/viz"
import {
  QC_STATUS_LABEL,
  type QcOfficerRow,
  type QcParameterRow,
  type QcReport,
  type QcTypeRow,
} from "@/lib/domain/qc-report"
import type { QcStatus } from "@/lib/db/types"
import { getQcRecordType } from "@/lib/domain/qc"

// ============================================================================
// QC reports (QC spec §10) — a period's inspection results for QC officers and the
// QC Manager. Every figure comes from /api/qc/report, which computes it from the
// saved records (lib/domain/qc-report); this screen only lays it out.
//
// Order follows the spec's priority — "operational visibility and exceptions
// rather than decorative charts": the headline figures, then what needs attention,
// then where problems come from (test types, readings), then the trend. The QC
// Manager's sections (officers, standard changes) are present only when the API
// sent them; an officer's response does not contain them at all.
//
// Print is a DRAFT: the official A4 format waits on the QC Manager (spec §11), so
// the printout is this page with the controls hidden and a draft banner on top —
// deliberately not the house letterhead and sign-off, which would make it look
// official.
// ============================================================================

const isoUTC = (d: Date) => d.toISOString().slice(0, 10)
const todayISO = () => isoUTC(new Date())
const daysAgo = (n: number) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - n)
  return isoUTC(d)
}
const monthStart = (offset = 0) => {
  const d = new Date()
  return isoUTC(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1)))
}
const monthEnd = (offset = 0) => {
  const d = new Date()
  return isoUTC(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset + 1, 0)))
}

const PRESETS = [
  { key: "today", label: "Today", range: () => [todayISO(), todayISO()] },
  { key: "7d", label: "Last 7 days", range: () => [daysAgo(6), todayISO()] },
  { key: "month", label: "This month", range: () => [monthStart(), todayISO()] },
  { key: "last-month", label: "Last month", range: () => [monthStart(-1), monthEnd(-1)] },
] as const

const pct = (v: number | null) => (v == null ? "—" : `${fmt1(v)}%`)

const ATTENTION_SHOWN = 30

// A tooltip that renders NOTHING when inactive. With only contentStyle, recharts
// kept an empty bordered box in the page while nothing was hovered — it showed as a
// stray line beside the cards in a screenshot. Same pattern as the manager charts.
function TrendTooltip({ active, payload, label }: { active?: boolean; payload?: { payload: { outOfRange: number; other: number } }[]; label?: string }) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return (
    <div className="rounded-xl border border-hairline bg-surface-raised px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-bold text-ink-primary">{label}</p>
      <p className="text-ink-secondary tnum">{fmt(p.other + p.outOfRange)} inspections</p>
      <p className="font-semibold text-critical-ink tnum">{fmt(p.outOfRange)} out of range</p>
    </div>
  )
}

function StatusText({ status }: { status: QcStatus }) {
  const flagged = status === "below_range" || status === "above_range" || status === "out_of_range"
  return (
    <Chip tone={flagged ? "critical" : status === "in_range" ? "good" : "neutral"} icon={flagged ? <AlertTriangle className="h-3 w-3" aria-hidden="true" /> : undefined}>
      {QC_STATUS_LABEL[status]}
    </Chip>
  )
}

export function QcReportsClient() {
  const [from, setFrom] = useState(() => monthStart())
  const [to, setTo] = useState(() => todayISO())
  const [report, setReport] = useState<QcReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Set when Print is pressed, not during render: a clock read in render differs
  // between the server and the browser and broke hydration (caught on screenshot).
  const [printedAt, setPrintedAt] = useState<string | null>(null)

  const query = `from=${from}&to=${to}`

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/qc/report?${query}`)
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || "The report didn’t load")
      setReport(json as QcReport)
    } catch (e) {
      setError(e instanceof Error ? e.message : "The report didn’t load")
    } finally {
      setLoading(false)
    }
  }, [query])

  useEffect(() => {
    void load()
  }, [load])

  const activePreset = PRESETS.find((p) => {
    const [f, t] = p.range()
    return f === from && t === to
  })?.key

  const t = report?.totals
  const periodLabel = report ? `${shortDay(report.period.from)} – ${shortDay(report.period.to)} (${report.period.days} day${report.period.days === 1 ? "" : "s"})` : ""

  const print = () => {
    // The browser uses the document title as the "Save as PDF" name.
    const prev = document.title
    document.title = `QC report (draft) ${from} to ${to}`
    setPrintedAt(new Date().toLocaleString())
    // Next frame, so the banner carries the time before the print snapshot.
    requestAnimationFrame(() => {
      window.print()
      document.title = prev
    })
  }

  const typeColumns: Column<QcTypeRow>[] = [
    { key: "label", header: "Test type", primary: true, cell: (r) => <span className="font-semibold text-ink-primary">{r.label}</span> },
    { key: "inspections", header: "Inspections", align: "right", numeric: true, cell: (r) => fmt(r.inspections) },
    {
      key: "out",
      header: "Out of range",
      align: "right",
      numeric: true,
      cell: (r) => <span className={r.outOfRange > 0 ? "font-bold text-critical-ink" : ""}>{fmt(r.outOfRange)}</span>,
    },
    { key: "nostd", header: "No standard", align: "right", numeric: true, hideOnMobile: true, cell: (r) => fmt(r.notConfigured) },
    { key: "pct", header: "% in range", align: "right", numeric: true, cell: (r) => pct(r.inRangePct) },
  ]

  const paramColumns: Column<QcParameterRow>[] = [
    {
      key: "reading",
      header: "Reading",
      primary: true,
      cell: (p) => (
        <span className="flex flex-col">
          <span className="font-semibold text-ink-primary">
            {p.parameterLabel}
            {p.unit ? <span className="font-normal text-ink-muted"> ({p.unit})</span> : null}
          </span>
          <span className="text-xs text-ink-muted">{p.recordTypeLabel}</span>
        </span>
      ),
    },
    { key: "below", header: "Below", align: "right", numeric: true, cell: (p) => fmt(p.below) },
    { key: "above", header: "Above", align: "right", numeric: true, cell: (p) => fmt(p.above) },
    {
      key: "out",
      header: "Out of range",
      align: "right",
      numeric: true,
      cell: (p) => (
        <span>
          <span className="font-bold text-critical-ink">{fmt(p.outOfRange)}</span>
          <span className="text-ink-muted"> of {fmt(p.readings)}</span>
        </span>
      ),
    },
    { key: "pct", header: "% out", align: "right", numeric: true, cell: (p) => pct(p.outOfRangePct) },
  ]

  const officerColumns: Column<QcOfficerRow>[] = [
    { key: "officer", header: "Officer", primary: true, cell: (o) => <span className="font-semibold text-ink-primary">{o.officer}</span> },
    { key: "inspections", header: "Inspections", align: "right", numeric: true, cell: (o) => fmt(o.inspections) },
    { key: "out", header: "Out of range found", align: "right", numeric: true, cell: (o) => fmt(o.outOfRange) },
  ]

  const trendData = useMemo(
    () => (report?.trend ?? []).map((d) => ({ day: shortDay(d.date), outOfRange: d.outOfRange, other: d.inspections - d.outOfRange })),
    [report],
  )

  return (
    <div className="space-y-6 pb-16">
      {/* Print only: says plainly what the paper is not. */}
      <div className="hidden print:block border-2 border-ink-primary p-3 text-sm">
        <p className="font-bold">DRAFT — not an official QC document</p>
        <p>
          QC report · {periodLabel}{printedAt ? ` · printed ${printedAt}` : ""}. The official QC report format is still to be agreed
          with the QC Manager.
        </p>
      </div>

      <PageHeader
        title="QC reports"
        description="Inspection results for a period, worked out from the saved QC records."
        className="print:hidden"
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <a href={`/api/qc/report/export?${query}`} download>
                <Download className="h-4 w-4" aria-hidden="true" />
                Download Excel
              </a>
            </Button>
            <Button variant="outline" size="sm" onClick={print} disabled={!report || loading}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print draft
            </Button>
          </>
        }
      />

      {/* Period */}
      <Card className="print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Period">
            {PRESETS.map((p) => (
              <ToggleChip
                key={p.key}
                pressed={activePreset === p.key}
                onClick={() => {
                  const [f, tt] = p.range()
                  setFrom(f)
                  setTo(tt)
                }}
              >
                {p.label}
              </ToggleChip>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <TextInput type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-auto" />
            <span className="text-ink-muted" aria-hidden="true">–</span>
            <TextInput type="date" aria-label="To" value={to} min={from} max={todayISO()} onChange={(e) => e.target.value && setTo(e.target.value)} className="w-auto" />
          </div>
        </div>
      </Card>

      {error ? (
        <Card>
          <EmptyState
            title="The report didn’t load"
            description={error}
            action={
              <Button onClick={() => void load()}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Try again
              </Button>
            }
          />
        </Card>
      ) : !report || loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" aria-busy="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-surface-sunken" />
          ))}
        </div>
      ) : t && t.inspections === 0 ? (
        <Card>
          <EmptyState title="No inspections in this period" description={`Nothing was recorded ${periodLabel}. Pick another period.`} />
        </Card>
      ) : (
        <>
          {/* Headline figures */}
          <section aria-labelledby="qc-totals" className="space-y-3">
            <h2 id="qc-totals" className="text-base font-bold text-ink-primary">
              {periodLabel}
            </h2>
            {/* max-sm: the fifth tile spans the phone row rather than sitting alone at half width. */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 max-sm:[&>*:last-child:nth-child(odd)]:col-span-2">
              <StatTile label="Inspections" value={t!.inspections} sub="Recorded in the period" accent="neutral" />
              <StatTile
                label="In range"
                value={pct(t!.inRangePct)}
                sub={`${fmt(t!.inRange)} of ${fmt(t!.inRange + t!.outOfRange)} judged`}
                accent={t!.inRangePct != null ? "good" : "neutral"}
              />
              <StatTile label="Out of range" value={t!.outOfRange} sub="Need attention" accent={t!.outOfRange > 0 ? "critical" : "neutral"} />
              <StatTile label="No standard set" value={t!.notConfigured} sub="Could not be judged" accent="neutral" />
              <StatTile label="Incomplete" value={t!.incomplete} sub="Missing readings" accent="neutral" />
            </div>
            <p className="text-xs text-ink-muted">
              % in range counts only inspections that could be judged (in range or out of range). Inspections with no standard set
              or missing readings can neither pass nor fail, so they are shown on their own.
            </p>
          </section>

          {/* Needs attention */}
          <Card>
            <CardHeader title="Needs attention" hint="Out-of-range inspections, newest first" />
            {report.attention.length === 0 ? (
              <EmptyState compact title="Nothing out of range" description="Every inspection that could be judged was in range." />
            ) : (
              <ul className="divide-y divide-hairline">
                {report.attention.slice(0, ATTENTION_SHOWN).map((a) => (
                  <li key={a.id}>
                    <Link
                      href={`/dashboard/qc/${a.id}`}
                      className="group grid grid-cols-[1fr_auto] items-center gap-x-3 px-4 py-3 transition-colors hover:bg-surface-sunken print:py-1.5"
                    >
                      <span>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-bold text-ink-primary">{a.reference}</span>
                          <StatusText status={a.status} />
                        </span>
                        <span className="mt-0.5 block text-sm text-ink-secondary">
                          {a.recordTypeLabel}
                          {a.batchNo ? ` · Batch ${a.batchNo}` : ""}
                        </span>
                        {a.flaggedReadings.length > 0 && (
                          <span className="mt-0.5 block text-sm font-semibold text-critical-ink">{a.flaggedReadings.join(", ")}</span>
                        )}
                        <span className="mt-0.5 block text-xs text-ink-muted">
                          {shortDay(a.date)}
                          {a.time ? ` ${a.time}` : ""} · {a.submittedBy}
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted group-hover:text-ink-primary print:hidden" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {report.attention.length > ATTENTION_SHOWN && (
              <p className="border-t border-hairline px-4 py-3 text-xs text-ink-muted">
                Showing the newest {ATTENTION_SHOWN} of {fmt(report.attention.length)}. Download Excel for the full list.
              </p>
            )}
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* By test type */}
            <Card>
              <CardHeader title="By test type" />
              <DataTable columns={typeColumns} rows={report.byType} rowKey={(r) => r.recordType} />
            </Card>

            {/* Readings most often out of range */}
            <Card>
              <CardHeader title="Readings most often out of range" />
              <DataTable
                columns={paramColumns}
                rows={report.parameters}
                rowKey={(p) => `${p.recordType}|${p.parameterKey}`}
                empty={<EmptyState compact title="No readings out of range" />}
              />
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Trend */}
            <Card className="lg:col-span-2">
              <CardHeader title="Inspections per day" hint="Out of range shown on top" />
              <div className="h-64 px-2 pb-3 pt-4 print:h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trendData} margin={{ top: 4, right: 8, bottom: 0, left: -16 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="day" stroke={AXIS} tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={16} />
                    <YAxis allowDecimals={false} stroke={AXIS} tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={false} />
                    <Tooltip cursor={{ fill: "var(--surface-sunken)" }} content={<TrendTooltip />} />
                    <Bar dataKey="other" name="Other inspections" stackId="d" fill={SERIES.total} isAnimationActive={false} />
                    <Bar dataKey="outOfRange" name="Out of range" stackId="d" fill="var(--status-critical)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            {/* Every status */}
            <Card>
              <CardHeader title="By status" />
              <dl className="divide-y divide-hairline">
                {report.byStatus.map((s) => (
                  <div key={s.status} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <dt className="text-ink-secondary">{QC_STATUS_LABEL[s.status]}</dt>
                    <dd className="font-bold text-ink-primary tnum">{fmt(s.count)}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          </div>

          {/* QC Manager only — present only when the API sent them. */}
          {(report.byOfficer || report.standardChanges) && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {report.byOfficer && (
                <Card>
                  <CardHeader title="By officer" hint="Inspections recorded and out-of-range results found" />
                  <DataTable columns={officerColumns} rows={report.byOfficer} rowKey={(o) => o.officer} />
                </Card>
              )}
              {report.standardChanges && (
                <Card>
                  <CardHeader title="Standard changes in this period" />
                  {report.standardChanges.length === 0 ? (
                    <EmptyState compact title="No standards changed" />
                  ) : (
                    <ul className="divide-y divide-hairline">
                      {report.standardChanges.map((c, i) => (
                        <li key={`${c.standard_id}-${i}`} className="px-4 py-3 text-sm">
                          <p className="font-semibold text-ink-primary">
                            {c.parameter_label ?? "Standard"}
                            {c.record_type ? <span className="font-normal text-ink-muted"> · {getQcRecordType(c.record_type)?.label ?? c.record_type}</span> : null}
                          </p>
                          <p className="text-ink-secondary">{c.reason}</p>
                          <p className="text-xs text-ink-muted">
                            {new Date(c.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {c.changed_by_name ?? "—"}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}
            </div>
          )}
        </>
      )}

      {/* A4 for the draft print; app chrome is already hidden in print by the layout. */}
      <style>{`@media print { @page { size: A4 portrait; margin: 12mm; } }`}</style>
    </div>
  )
}
