"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import Link from "next/link"
import { motion } from "framer-motion"
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Gauge,
  Loader2,
  Package,
  RefreshCw,
  Table2,
  Warehouse,
} from "lucide-react"
import { Card, CardHeader, EmptyState, Eyebrow, StatTile, StatusBadge } from "@/components/primitives"
import { GroupBreakdown } from "./manager/charts"
import { PeriodFilter, ProductionHistoryTrend, periodLabel } from "./manager/production-history"
import { DayDetailDrawer } from "./manager/day-detail-drawer"
import { fmt, fmt1 } from "./manager/viz"
import type { OverviewReport, ProductionHistoryReport } from "@/lib/domain/analytics-contract"
import { burnLooksImplausible } from "@/lib/domain/stock-status"

// ============================================================================
// Manager landing — office style, beside the ERP sidebar.
//
// TWO REQUESTS, deliberately:
//
//   • /api/analytics/report, last 7 days — the stock side only: finished goods
//     on hand and the "Needs attention" materials, whose burn rates are measured
//     over that recent window. Widening it would average burn over the plant's
//     whole history and hide a material being used fast right now.
//   • /api/analytics/production?year=&month= — the production side: all-time
//     cartons produced (with the product split and the average per day), and the
//     trend and shift/group split for the chosen year or month. Summed in
//     Postgres (migration 0016), so it stays correct however much history builds.
//
// Each has its own request-sequence guard, so a slow response for an old
// selection can never overwrite a newer one. The Year/Month filter drives only
// the production request; nothing it does can move a stock alert.
// ============================================================================

const daysAgo = (n: number) => {
  const d = new Date(Date.now() - n * 86_400_000)
  return d.toISOString().slice(0, 10)
}

/** "2026-04-01" → "1 Apr 2026" (UTC, no timezone drift). */
const longDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number)
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`
}

const PRINTABLE = [
  { href: "/dashboard/reports/matrix", Icon: Table2, title: "Department matrices", body: "Monthly production by day, group and shift." },
  { href: "/dashboard/stock/monthly-report", Icon: FileText, title: "Monthly stock report", body: "End-of-month stock reconciliation." },
] as const

type Selection = { year: number; month: number | null } | null

export function ManagerDashboard({ userName = null }: { userName?: string | null }) {
  const [report, setReport] = useState<OverviewReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [history, setHistory] = useState<ProductionHistoryReport | null>(null)
  const [historyLoading, setHistoryLoading] = useState(true)
  // null until the first response: the server picks the default year (the
  // current one, or the latest with records) so the client holds no copy of it.
  const [selection, setSelection] = useState<Selection>(null)
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const requestRef = useRef(0)
  const historyRef = useRef(0)

  const load = useCallback(async () => {
    const seq = ++requestRef.current
    setLoading(true)
    try {
      const today = new Date().toISOString().slice(0, 10)
      const from = daysAgo(6)
      const res = await fetch(`/api/analytics/report?from=${from}&to=${today}`)
      const data = res.ok ? await res.json() : null
      if (seq === requestRef.current) {
        if (data && data.scope === "overview") {
          setReport(data as OverviewReport)
        } else {
          setReport(null)
        }
      }
    } catch {
      if (seq === requestRef.current) setReport(null)
    } finally {
      if (seq === requestRef.current) setLoading(false)
    }
  }, [])

  const loadHistory = useCallback(async (sel: Selection) => {
    const seq = ++historyRef.current
    setHistoryLoading(true)
    try {
      const params = new URLSearchParams()
      if (sel) {
        params.set("year", String(sel.year))
        if (sel.month !== null) params.set("month", String(sel.month))
      }
      const res = await fetch(`/api/analytics/production?${params}`)
      const data = res.ok ? ((await res.json()) as ProductionHistoryReport) : null
      if (seq === historyRef.current) setHistory(data)
    } catch {
      if (seq === historyRef.current) setHistory(null)
    } finally {
      if (seq === historyRef.current) setHistoryLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    loadHistory(selection)
  }, [loadHistory, selection])

  const refresh = () => {
    load()
    loadHistory(selection)
  }

  // What the filter shows: the explicit choice, else what the server resolved.
  const shown = selection ?? (history ? { year: history.period.year, month: history.period.month } : null)

  const criticalMaterials = report?.materials.filter((m) => m.level === "red") ?? []
  const attentionMaterials =
    report?.materials.filter((m) => m.level === "red" || m.level === "yellow" || burnLooksImplausible(m)) ?? []
  const criticalCount = criticalMaterials.length
  const allTime = history?.allTime

  const containerVariants = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { staggerChildren: 0.06 } } }
  const itemVariants = { hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.25 } } }

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-hairline">
        <div className="min-w-0">
          <Eyebrow>Lawson Limited Company</Eyebrow>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink-primary leading-tight mt-0.5">Operations Overview</h1>
          <p className="text-sm text-ink-secondary mt-1">
            {userName ? `Welcome back, ${userName}. ` : ""}Plant throughput, warehouse balances and inventory attention
            items.
          </p>
          {report && (
            <p className="text-xs font-medium text-ink-muted mt-1 tnum flex items-center flex-wrap gap-x-1.5">
              <span>
                Updated {new Date(report.last_updated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
              <span className="opacity-40" aria-hidden="true">·</span>
              {criticalCount > 0 ? (
                <span className="text-critical-ink font-bold inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-critical" aria-hidden="true" />
                  {criticalCount} material{criticalCount > 1 ? "s" : ""} critical
                </span>
              ) : (
                <span className="text-good-ink font-semibold inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-good" aria-hidden="true" />
                  All materials healthy
                </span>
              )}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={loading || historyLoading}
          className="h-11 px-4 flex items-center gap-2 rounded-xl bg-brand-solid text-brand-ink text-sm font-bold hover:bg-brand-solid-hover transition-colors disabled:opacity-60 active:scale-[0.97]"
        >
          {loading || historyLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
          )}
          Refresh
        </button>
      </header>

      {/* Hold the previous render at reduced opacity while refetching. */}
      <div className={loading && report ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {report && (
          <motion.div variants={containerVariants} initial="hidden" animate="show" className="space-y-6">
            {/* Key figures. Produced and the average are ALL TIME — the Year/Month
                filter below does not change them. */}
            <motion.div variants={itemVariants} className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <StatTile
                className="col-span-2 lg:col-span-1"
                label="Produced (all time)"
                value={allTime ? allTime.total : "—"}
                unit="ctn"
                sub={
                  allTime ? (
                    <span className="flex flex-col tnum">
                      <span>Bitters {fmt(allTime.bitters)} ctn</span>
                      <span>Ginger {fmt(allTime.ginger)} ctn</span>
                    </span>
                  ) : historyLoading ? (
                    "loading…"
                  ) : (
                    "couldn’t load"
                  )
                }
                icon={<Package className="w-5 h-5" />}
                accent="brand"
              />
              <StatTile
                label="Average per day"
                value={allTime?.averagePerDay != null ? fmt1(allTime.averagePerDay) : "—"}
                unit="ctn"
                sub={
                  allTime?.firstDate
                    ? `${fmt(allTime.calendarDays)} days since ${longDate(allTime.firstDate)}`
                    : allTime
                      ? "nothing recorded yet"
                      : undefined
                }
                icon={<Gauge className="w-5 h-5" />}
                accent="brand"
              />
              <StatTile
                label="Critical materials"
                value={criticalCount}
                unit={criticalCount === 1 ? "item" : "items"}
                sub={criticalCount > 0 ? "urgent replenishment needed" : "all materials healthy"}
                icon={<AlertTriangle className="w-5 h-5" />}
                accent={criticalCount > 0 ? "critical" : "brand"}
              />
              <StatTile
                label="Bitters on hand"
                value={report.finishedGoods.bitters}
                unit="ctn"
                sub="warehouse stock balance"
                icon={<Warehouse className="w-5 h-5" />}
                accent="bitters"
              />
              <StatTile
                label="Ginger on hand"
                value={report.finishedGoods.ginger}
                unit="ctn"
                sub="warehouse stock balance"
                icon={<Warehouse className="w-5 h-5" />}
                accent="ginger"
              />
            </motion.div>

            {/* Production — one Year/Month filter drives both charts. */}
            <motion.section variants={itemVariants} aria-labelledby="production-heading" className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 id="production-heading" className="text-lg font-bold text-ink-primary">
                    Production
                  </h2>
                  <p className="text-xs text-ink-muted">
                    {shown ? periodLabel(shown) : "Loading…"} · cartons produced, by month or by day
                  </p>
                </div>
                {shown && (
                  <PeriodFilter
                    years={history?.years ?? []}
                    year={shown.year}
                    month={shown.month}
                    onChange={setSelection}
                  />
                )}
              </div>

              {history ? (
                <div
                  className={`grid grid-cols-1 lg:grid-cols-3 gap-5 ${historyLoading ? "opacity-60 transition-opacity" : "transition-opacity"}`}
                >
                  <div className="lg:col-span-2">
                    <ProductionHistoryTrend
                      report={history}
                      onSelectMonth={(month) => setSelection({ year: history.period.year, month })}
                      onSelectDay={setSelectedDay}
                      onBackToYear={() => setSelection({ year: history.period.year, month: null })}
                    />
                  </div>
                  <GroupBreakdown
                    data={history.byGroup}
                    shiftData={history.byShift}
                    label={`Cartons produced · ${periodLabel(history.period)}`}
                  />
                </div>
              ) : historyLoading ? (
                <Card>
                  <div className="flex items-center justify-center py-16 text-ink-muted">
                    <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
                    <span className="sr-only">Loading production</span>
                  </div>
                </Card>
              ) : (
                <Card>
                  <EmptyState
                    title="Couldn’t load production"
                    description="The request failed. Check your connection and try again."
                    action={
                      <button
                        onClick={() => loadHistory(selection)}
                        className="h-11 px-4 rounded-xl bg-brand-solid text-brand-ink text-sm font-bold active:scale-[0.97]"
                      >
                        Retry
                      </button>
                    }
                  />
                </Card>
              )}
            </motion.section>

            {/* Stock attention + printable reports */}
            <motion.div variants={itemVariants} className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <Card className="flex flex-col lg:col-span-2">
                <CardHeader
                  title="Needs attention"
                  hint={
                    attentionMaterials.length > 0
                      ? `${attentionMaterials.length} material${attentionMaterials.length > 1 ? "s" : ""} flagged · usage over the last 7 days`
                      : "Stock health · usage over the last 7 days"
                  }
                />
                <div className="p-4 pt-3 flex-1 flex flex-col justify-between gap-3">
                  {attentionMaterials.length === 0 ? (
                    <div className="py-8 flex flex-col items-center justify-center text-center">
                      <div className="w-10 h-10 rounded-full bg-brand-subtle text-brand flex items-center justify-center mb-2">
                        <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <p className="text-sm font-bold text-ink-primary">All materials healthy</p>
                      <p className="text-xs text-ink-muted mt-1 max-w-[220px]">
                        Operating stock is above the critical threshold and burn rates are within expected parameters.
                      </p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-hairline">
                      {attentionMaterials.slice(0, 5).map((m) => (
                        <li key={m.key} className="py-2.5 first:pt-0 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-ink-primary break-words">{m.label}</p>
                            <p className="text-xs text-ink-muted tnum">
                              {fmt(m.remaining)} {m.unit} on hand ·{" "}
                              {m.operatingDaysLeft !== null ? `${fmt1(m.operatingDaysLeft)}d left` : "no usage"}
                            </p>
                          </div>
                          <StatusBadge level={m.level} />
                        </li>
                      ))}
                    </ul>
                  )}
                  <Link
                    href="/dashboard/production"
                    className="min-h-11 pt-3 border-t border-hairline text-sm font-bold text-brand hover:underline flex items-center justify-between"
                  >
                    <span>View complete material status</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                </div>
              </Card>
              <Card>
                <CardHeader title="Printable reports" />
                <ul className="divide-y divide-hairline">
                  {PRINTABLE.map(({ href, Icon, title, body }) => (
                    <li key={href}>
                      <Link
                        href={href}
                        className="group flex items-center gap-3 px-4 py-3 min-h-11 hover:bg-surface-sunken transition-colors"
                      >
                        <span className="w-9 h-9 rounded-lg bg-surface-sunken text-ink-secondary flex items-center justify-center shrink-0 group-hover:bg-brand-subtle group-hover:text-brand-subtle-ink transition-colors">
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <span className="flex-1">
                          <span className="block text-sm font-bold text-ink-primary">{title}</span>
                          <span className="block text-xs text-ink-muted">{body}</span>
                        </span>
                        <ArrowRight className="w-4 h-4 text-ink-muted group-hover:text-brand transition-colors" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            </motion.div>
          </motion.div>
        )}
      </div>

      {loading && !report && (
        <div className="flex items-center justify-center py-20 text-ink-muted">
          <Loader2 className="w-7 h-7 animate-spin" aria-hidden="true" />
          <span className="sr-only">Loading overview</span>
        </div>
      )}

      {!loading && !report && (
        <Card>
          <EmptyState
            title="Couldn’t load the overview"
            description="The request failed. Check your connection and try again."
            action={
              <button onClick={load} className="h-11 px-4 rounded-xl bg-brand-solid text-brand-ink text-sm font-bold active:scale-[0.97]">
                Retry
              </button>
            }
          />
        </Card>
      )}

      <DayDetailDrawer date={selectedDay} shift="" department="" onClose={() => setSelectedDay(null)} />
    </div>
  )
}
