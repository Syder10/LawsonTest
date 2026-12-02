"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  Loader2,
  RefreshCw,
  Stamp,
  Warehouse,
} from "lucide-react"
import { Card, CardHeader, Chip, EmptyState, Eyebrow, StatTile } from "@/components/primitives"
import { fmt, fmt1, shortDay } from "@/components/features/dashboard/manager/viz"
import {
  REPORT_THRESHOLDS,
  dashboardActions,
  reportDaysLeft,
  reportStatus,
  type ActionUrgency,
  type ProcurementStockSnapshot,
  type ReportStatus,
} from "@/lib/domain/procurement-report"
import type { ProcurementMaterialStatus } from "@/lib/domain/stock-status"

// ============================================================================
// Procurement home — what to buy, and how long the stock will last.
//
// The procurement department reads material stock to decide what to buy. It does
// not record or follow stock movements and does not use the monthly stock report
// (canSeeStockMovements, 2026-12-02), so neither appears here.
//
// Every figure and word comes from the SAME rules as the printed Procurement Stock
// Analysis Report (lib/domain/procurement-report): the status (Stockout / Critical
// / Monitor / Adequate), the days left, and the priority actions. The dashboard
// and the paper therefore cannot disagree. One request, /api/procurement/report,
// over its default usage window (the last 30 days), with a sequence guard so a
// slow response can never overwrite a newer one.
// ============================================================================

interface Receipt {
  id: string
  date: string
  material_type: string
  received_by: string | null
  received_pcs: number
  given_pcs: number
  given_to: string | null
}

type Report = ProcurementStockSnapshot & { receipts: Receipt[] }

const STATUS_TONE: Record<ReportStatus, "critical" | "warning" | "good"> = {
  Stockout: "critical",
  Critical: "critical",
  Monitor: "warning",
  Adequate: "good",
}

const URGENCY_LABEL: Record<ActionUrgency, { text: string; tone: "critical" | "warning" | "neutral" }> = {
  immediate: { text: "Buy now", tone: "critical" },
  advance: { text: "Order ahead", tone: "warning" },
  routine: { text: "Keep watching", tone: "neutral" },
}

const STATUS_RANK: Record<ReportStatus, number> = { Stockout: 0, Critical: 1, Monitor: 2, Adequate: 3 }

/** Most urgent first, then fewest days left — the order the report reads in. */
const byNeed = (a: ProcurementMaterialStatus, b: ProcurementMaterialStatus) =>
  STATUS_RANK[reportStatus(a)] - STATUS_RANK[reportStatus(b)] ||
  (reportDaysLeft(a) ?? Infinity) - (reportDaysLeft(b) ?? Infinity)

const COVER_ROWS = 8
const RECEIPT_ROWS = 6

export function ProcurementDashboard({ userName = null }: { userName?: string | null }) {
  const [report, setReport] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const seqRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++seqRef.current
    setLoading(true)
    try {
      const res = await fetch("/api/procurement/report")
      const data = res.ok ? ((await res.json()) as Report) : null
      if (seq === seqRef.current) setReport(data)
    } catch {
      if (seq === seqRef.current) setReport(null)
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const view = useMemo(() => {
    if (!report) return null
    const materials = report.materials
    const counts: Record<ReportStatus, number> = { Stockout: 0, Critical: 0, Monitor: 0, Adequate: 0 }
    for (const m of materials) counts[reportStatus(m)]++
    const labelOf = new Map(materials.map((m) => [m.key, m]))
    return {
      counts,
      buyNow: counts.Stockout + counts.Critical,
      actions: dashboardActions(materials),
      cover: [...materials].sort(byNeed),
      receipts: report.receipts.filter((r) => r.received_pcs > 0).slice(0, RECEIPT_ROWS),
      labelOf,
    }
  }, [report])

  const hour = new Date().getHours()
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-hairline">
        <div className="min-w-0">
          <Eyebrow>Lawson Limited Company</Eyebrow>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink-primary leading-tight mt-0.5">Procurement</h1>
          <p className="text-sm text-ink-secondary mt-1">
            {greeting}
            {userName ? `, ${userName}` : ""}. Material stock, days of cover and what to buy next.
          </p>
          {report && view && (
            <p className="text-xs font-medium text-ink-muted mt-1 tnum flex items-center flex-wrap gap-x-1.5">
              <span>
                Updated {new Date(report.last_updated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
              <span className="opacity-40" aria-hidden="true">·</span>
              <span>
                Usage {shortDay(report.filters.from)} – {shortDay(report.filters.to)}
              </span>
              <span className="opacity-40" aria-hidden="true">·</span>
              {view.buyNow > 0 ? (
                <span className="text-critical-ink font-bold inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-critical" aria-hidden="true" />
                  {view.buyNow} item{view.buyNow === 1 ? "" : "s"} to buy now
                </span>
              ) : (
                <span className="text-good-ink font-semibold inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-good" aria-hidden="true" />
                  Nothing urgent to buy
                </span>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/stock/procurement-report"
            className="h-11 px-4 flex items-center gap-2 rounded-xl bg-brand-solid text-brand-ink text-sm font-bold hover:bg-brand-solid-hover transition-colors active:scale-[0.97]"
          >
            <ClipboardList className="w-4 h-4" aria-hidden="true" />
            Procurement report
          </Link>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            aria-label="Refresh"
            className="h-11 w-11 flex items-center justify-center rounded-xl border border-hairline bg-surface-card text-ink-secondary hover:border-brand transition-colors disabled:opacity-60"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="w-4 h-4" aria-hidden="true" />}
          </button>
        </div>
      </header>

      {loading && !report && (
        <div className="flex items-center justify-center py-20 text-ink-muted">
          <Loader2 className="w-7 h-7 animate-spin" aria-hidden="true" />
          <span className="sr-only">Loading procurement overview</span>
        </div>
      )}

      {!loading && !report && (
        <Card>
          <EmptyState
            title="Couldn’t load the procurement overview"
            description="The request failed. Check your connection and try again."
            action={
              <button onClick={load} className="h-11 px-4 rounded-xl bg-brand-solid text-brand-ink text-sm font-bold active:scale-[0.97]">
                Retry
              </button>
            }
          />
        </Card>
      )}

      {report && view && (
        <div className={loading ? "space-y-6 opacity-60 transition-opacity" : "space-y-6 transition-opacity"}>
          {/* Key figures */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile
              label="Buy now"
              value={view.buyNow}
              unit={view.buyNow === 1 ? "item" : "items"}
              sub={`stockout or ≤ ${REPORT_THRESHOLDS.criticalDays} days left`}
              icon={<AlertOctagon className="w-5 h-5" />}
              accent={view.buyNow > 0 ? "critical" : "neutral"}
            />
            <StatTile
              label="Order ahead"
              value={view.counts.Monitor}
              unit={view.counts.Monitor === 1 ? "item" : "items"}
              sub={`≤ ${REPORT_THRESHOLDS.monitorDays} days left`}
              icon={<Clock className="w-5 h-5" />}
              accent={view.counts.Monitor > 0 ? "warning" : "neutral"}
            />
            <StatTile
              label="Adequate"
              value={view.counts.Adequate}
              unit={view.counts.Adequate === 1 ? "item" : "items"}
              sub={`of ${report.materials.length} materials`}
              icon={<CheckCircle2 className="w-5 h-5" />}
              accent="good"
            />
            <StatTile
              label="Tax stamps on hand"
              value={report.taxStamps.boxes}
              unit={report.taxStamps.boxes === 1 ? "box" : "boxes"}
              sub={`+ ${fmt(report.taxStamps.pieces)} loose pcs`}
              icon={<Stamp className="w-5 h-5" />}
              accent="brand"
            />
          </div>

          {/* What to do + how long it lasts */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            <Card className="lg:col-span-3 flex flex-col">
              <CardHeader title="Priority actions" hint="the procurement report’s actions, plus PPE" />
              <div className="p-4 pt-3 flex-1 flex flex-col justify-between gap-3">
                {view.actions.length === 0 ? (
                  <div className="py-8 flex flex-col items-center text-center">
                    <div className="w-10 h-10 rounded-full bg-good-subtle text-good-ink flex items-center justify-center mb-2">
                      <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-bold text-ink-primary">Nothing to buy right now</p>
                    <p className="text-xs text-ink-muted mt-1">Every material has more than {REPORT_THRESHOLDS.monitorDays} days of cover.</p>
                  </div>
                ) : (
                  <ol className="divide-y divide-hairline">
                    {view.actions.map((a, i) => (
                      <li key={a.id} className="py-2.5 first:pt-0 flex flex-wrap items-start gap-x-3 gap-y-1">
                        <span className="w-6 h-6 rounded-full bg-surface-sunken text-ink-secondary text-xs font-bold flex items-center justify-center shrink-0 tnum">
                          {i + 1}
                        </span>
                        <p className="flex-1 min-w-[12rem] text-sm text-ink-primary break-words">
                          {a.text}
                          {a.ppe && <span className="ml-1.5 text-xs font-semibold text-ink-muted">(PPE — not on the printed report)</span>}
                        </p>
                        <Chip tone={URGENCY_LABEL[a.urgency].tone}>{URGENCY_LABEL[a.urgency].text}</Chip>
                      </li>
                    ))}
                  </ol>
                )}
                <Link
                  href="/dashboard/stock/procurement-report"
                  className="min-h-11 pt-3 border-t border-hairline text-sm font-bold text-brand hover:underline flex items-center justify-between"
                >
                  <span>Edit and print in the procurement report</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            </Card>

            <Card className="lg:col-span-2 flex flex-col">
              <CardHeader title="Days of cover" hint="operating days (Mon–Sat)" />
              <div className="p-4 pt-3 flex-1 flex flex-col justify-between gap-3">
                <ul className="divide-y divide-hairline">
                  {view.cover.slice(0, COVER_ROWS).map((m) => {
                    const status = reportStatus(m)
                    const days = reportDaysLeft(m)
                    return (
                      <li key={m.key} className="py-2.5 first:pt-0 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-ink-primary break-words">{m.label}</p>
                          <p className="text-xs text-ink-muted tnum">
                            {fmt(m.remaining)} {m.unit} on hand · {days === null ? "no usage recorded" : `${fmt1(days)}d left`}
                          </p>
                        </div>
                        <Chip tone={STATUS_TONE[status]}>{status}</Chip>
                      </li>
                    )
                  })}
                </ul>
                <Link
                  href="/dashboard/stock"
                  className="min-h-11 pt-3 border-t border-hairline text-sm font-bold text-brand hover:underline flex items-center justify-between"
                >
                  <span>All {report.materials.length} materials</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            </Card>
          </div>

          {/* What has come in + where to go */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            <Card className="lg:col-span-3">
              <CardHeader title="Recently received" hint={`${shortDay(report.filters.from)} – ${shortDay(report.filters.to)}`} />
              {view.receipts.length === 0 ? (
                <EmptyState compact title="Nothing received in this period" />
              ) : (
                <ul className="divide-y divide-hairline">
                  {view.receipts.map((r) => {
                    const m = view.labelOf.get(r.material_type)
                    return (
                      <li key={r.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-ink-primary break-words">{m?.label ?? r.material_type}</p>
                          <p className="text-xs text-ink-muted">
                            {shortDay(r.date)}
                            {r.received_by ? ` · received by ${r.received_by}` : ""}
                          </p>
                        </div>
                        <span className="text-sm font-bold text-ink-primary tnum">
                          +{fmt(r.received_pcs)} <span className="text-xs font-medium text-ink-muted">{m?.unit ?? "pcs"}</span>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader title="Go to" />
              <ul className="divide-y divide-hairline">
                {[
                  { href: "/dashboard/stock", Icon: Warehouse, title: "Stock and Material Level", body: "Balances, burn rates and days of cover for every material." },
                  { href: "/dashboard/stock/procurement-report", Icon: ClipboardList, title: "Procurement report", body: "The printable stock analysis with priority actions." },
                ].map(({ href, Icon, title, body }) => (
                  <li key={href}>
                    <Link href={href} className="group flex items-center gap-3 px-4 py-3 min-h-11 hover:bg-surface-sunken transition-colors">
                      <span className="w-9 h-9 rounded-lg bg-surface-sunken text-ink-secondary flex items-center justify-center shrink-0 group-hover:bg-brand-subtle group-hover:text-brand-subtle-ink transition-colors">
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-bold text-ink-primary">{title}</span>
                        <span className="block text-xs text-ink-muted break-words">{body}</span>
                      </span>
                      <ArrowRight className="w-4 h-4 text-ink-muted group-hover:text-brand transition-colors" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}

