"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import Link from "next/link"
import {
  AlertCircle,
  Calendar,
  ChevronRight,
  Factory,
  Gift,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Search,
  Sheet,
  Truck,
} from "lucide-react"
import { fmt, fmt1 } from "@/components/features/dashboard/manager/viz"
import { byUrgency } from "@/lib/domain/stock-status"
import type { ProcurementMaterialStatus } from "@/lib/domain/stock-status"
import type { DispatchTotal } from "@/lib/domain/dispatch"
import { ALL_TIME_FROM } from "@/lib/domain/date-window"
import {
  Card,
  CardHeader,
  EmptyState,
  LiveIndicator,
  PageHeader,
  StatTile,
  StatusBadge,
  TextInput,
  ToggleChip,
} from "@/components/primitives"
import { Button } from "@/components/ui/button"

interface Report {
  materials: ProcurementMaterialStatus[]
  finishedGoods: { bitters: number; ginger: number }
  produced: { bitters: number; ginger: number; total: number }
  last_updated: string
}
interface DispatchSummary {
  totals: DispatchTotal[]
}

const iso = (d: Date) => d.toISOString().slice(0, 10)

export function StockDashboard() {
  const [report, setReport] = useState<Report | null>(null)
  const [dispatched, setDispatched] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [urgencyFilter, setUrgencyFilter] = useState<"all" | "critical" | "warning">("all")

  // Live state for the indicator beside "Product stock available".
  const [syncedAt, setSyncedAt] = useState<Date | null>(null)
  const [syncFailed, setSyncFailed] = useState(false)
  const [syncCount, setSyncCount] = useState(0)

  // `silent`: a background refresh. It shows no spinner, and if it fails it keeps
  // the last good figures on screen and flags the indicator "Offline" — rather than
  // swapping the whole page for an error card every time the plant Wi-Fi blinks.
  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) {
      setLoading(true)
      setError(false)
    }
    const today = iso(new Date())
    try {
      const res = await fetch(`/api/procurement/report?from=${ALL_TIME_FROM}&to=${today}`)
      if (!res.ok) throw new Error()
      setReport(await res.json())

      try {
        const dr = await fetch(`/api/dispatch?from=${ALL_TIME_FROM}&to=${today}`)
        if (dr.ok) {
          const d = (await dr.json()) as DispatchSummary
          setDispatched((d.totals ?? []).reduce((s, t) => s + t.cartons, 0))
        }
      } catch {
        /* silent — dispatched stays as it was */
      }
      setSyncedAt(new Date())
      setSyncFailed(false)
      setSyncCount((n) => n + 1)
    } catch {
      if (silent) setSyncFailed(true)
      else setError(true)
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  // Live: refresh every 60s — the stock page's cadence — but only while the tab is
  // visible (no point polling a phone in a pocket), and at once when it comes back,
  // so returning to the screen never shows figures from an hour ago as "live".
  useEffect(() => {
    void load()
    const tick = () => {
      if (document.visibilityState === "visible") void load({ silent: true })
    }
    const iv = setInterval(tick, 60_000)
    document.addEventListener("visibilitychange", tick)
    return () => {
      clearInterval(iv)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [load])

  const materials = useMemo(
    () => (report ? [...report.materials].sort(byUrgency) : []),
    [report],
  )
  const critical = materials.filter((m) => m.level === "red").length
  const low = materials.filter((m) => m.level === "yellow").length
  const attention = useMemo(
    () => materials.filter((m) => m.level === "red" || m.level === "yellow"),
    [materials],
  )

  const filteredAttention = useMemo(() => {
    const q = searchQuery.toLowerCase()
    return attention.filter((m) => {
      const matchesSearch = m.label.toLowerCase().includes(q) || m.unit.toLowerCase().includes(q)
      if (!matchesSearch) return false
      if (urgencyFilter === "critical") return m.level === "red"
      if (urgencyFilter === "warning") return m.level === "yellow"
      return true
    })
  }, [attention, searchQuery, urgencyFilter])

  // The status line IS the summary. It replaced a dark hero banner carrying a
  // time-of-day greeting, a "Stock Operations Hub" pill and a sentence describing the
  // stock officer's own job back to them. The dark gradient is reserved for the
  // supervisor home (.hero-panel in globals.css); copying it here diluted it.
  const status = !report
    ? loading
      ? "Loading stock…"
      : null
    : critical === 0 && low === 0
      ? "Every raw material is above its reorder level."
      : [critical > 0 && `${critical} raw material${critical === 1 ? "" : "s"} to restock now`, low > 0 && `${low} to reorder soon`].filter(Boolean).join(" · ")

  return (
    // No entrance animation. This is the stock office's home screen, opened many
    // times a shift; a staggered fade-in on every visit only delays the figures.
    <div className="space-y-6 pb-12">
      <PageHeader
        title="Stock office"
        description={
          status && (
            <>
              {status}
            </>
          )
        }
        actions={
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      {error && (
        <Card>
          <EmptyState
            icon={<AlertCircle className="h-6 w-6 text-critical" aria-hidden="true" />}
            title="Stock didn’t load"
            description="Check the connection and try again."
            action={<Button onClick={() => void load()}>Try again</Button>}
          />
        </Card>
      )}

      {/* Product stock first, then raw materials (business decision, 2026-12-05). The
          two finished products are what the stock office answers for and dispatches
          from; produced and dispatched sit beside them because they are how the
          available figure is made: available = produced − dispatched + returns
          (migration 0014, PRD §3.3). Was labelled "finished goods", which nobody here
          calls it. Every tile carries the same three lines so a row stays one height. */}
      <section aria-labelledby="product-stock-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="product-stock-heading" className="text-base font-bold text-ink-primary">
            Product stock available
          </h2>
          {/* Honest live state: refreshes every 60s while visible (see the effect
              above); goes "Offline" if a refresh fails. */}
          {report && <LiveIndicator updatedAt={syncedAt} offline={syncFailed} pulseKey={syncCount} />}
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Bitters available" value={report?.finishedGoods.bitters ?? "—"} unit="ctn" sub="Ready to dispatch" accent="bitters" />
          <StatTile label="Ginger available" value={report?.finishedGoods.ginger ?? "—"} unit="ctn" sub="Ready to dispatch" accent="ginger" />
          <StatTile label="Produced" value={report?.produced.total ?? "—"} unit="ctn" sub="All time" accent="neutral" />
          <StatTile label="Dispatched" value={dispatched ?? "—"} unit="ctn" sub="All time" accent="neutral" />
        </div>
      </section>

      {/* Raw materials that need buying. */}
      <Card>
        <CardHeader title="Raw materials to restock" hint="At or below reorder level, by days of cover" />
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
              <ToggleChip pressed={urgencyFilter === "all"} onClick={() => setUrgencyFilter("all")}>
                All ({attention.length})
              </ToggleChip>
              <ToggleChip tone="critical" pressed={urgencyFilter === "critical"} onClick={() => setUrgencyFilter("critical")}>
                Restock now ({critical})
              </ToggleChip>
              <ToggleChip tone="warning" pressed={urgencyFilter === "warning"} onClick={() => setUrgencyFilter("warning")}>
                Reorder soon ({low})
              </ToggleChip>
            </div>
            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
              <TextInput
                type="search"
                aria-label="Search materials"
                placeholder="Search materials"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>

          {loading && !report ? (
            <div className="space-y-2 pt-4" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-surface-sunken" />
              ))}
            </div>
          ) : filteredAttention.length === 0 ? (
            <EmptyState
              compact
              icon={<PackageCheck className="h-6 w-6 text-good" aria-hidden="true" />}
              title={searchQuery ? "No materials match" : "Nothing needs restocking"}
              description={searchQuery ? "Clear the search or pick another filter." : "Every material is above its reorder level."}
            />
          ) : (
            <ul className="mt-3 -mx-2 divide-y divide-hairline">
              {filteredAttention.map((m) => (
                <li key={m.key}>
                  {/* Hover is a fill, not a nudge: the rows used to slide 2px on a
                      per-row framer animation, which moved the figures being read.
                      StatusBadge, not a coloured dot: status is never colour alone. */}
                  {/* Two fixed columns: the material (name, then badge + stock on one
                      wrapping line) and the days of cover. The badge used to lead the
                      row, so "Critical" and "Low" — different widths — pushed names to
                      different starting points; and with flex-wrap the days figure fell
                      onto its own line whenever the stock detail was long, so rows came
                      out different heights on a phone. A grid keeps both steady: the
                      text column wraps inside itself, the figure column never moves. */}
                  <Link
                    href={`/dashboard/stock/material/${m.key}`}
                    className="group grid grid-cols-[1fr_auto_auto] items-center gap-x-3 rounded-xl px-2 py-3 transition-colors hover:bg-surface-sunken"
                  >
                    <div>
                      <span className="block text-sm font-bold text-ink-primary break-words">{m.label}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                        <StatusBadge level={m.level} />
                        <span className="break-words">
                          {fmt(m.remaining)} {m.unit} on hand
                          {m.breakdown ? ` · ${m.breakdown}` : ""}
                        </span>
                      </span>
                    </div>
                    <div className="text-right">
                      <span className={`block whitespace-nowrap text-sm font-bold tnum ${m.level === "red" ? "text-critical-ink" : "text-warning-ink"}`}>
                        {m.operatingDaysLeft === null ? "—" : `${fmt1(m.operatingDaysLeft)} days`}
                      </span>
                      <span className="block text-xs text-ink-muted">of cover</span>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted transition-colors group-hover:text-ink-primary" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {report && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
              <span className="text-xs text-ink-muted">
                {filteredAttention.length} of {attention.length} shown
              </span>
              <Link
                href="/dashboard/stock"
                className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-solid underline-offset-4 hover:underline"
              >
                All materials
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>
      </Card>

      {/* Shortcuts — PHONES ONLY. The phone tab bar has just Home, Receive, Stock and
          Profile, so below `md` this is the stock office's route to everything else;
          from `md` up the sidebar lists all of it and this would only repeat it. It
          replaces an eight-tile "Stock Workflow Center" shown at every width. */}
      <nav aria-label="Stock office" className="md:hidden">
        <h2 className="mb-2 text-sm font-bold text-ink-primary">Record and report</h2>
        <ul className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
          {SHORTCUTS.map(({ href, Icon, label }) => (
            <li key={href}>
              <Link
                href={href}
                className="flex min-h-12 items-center gap-3 rounded-xl border border-hairline bg-surface-card px-3 text-sm font-semibold text-ink-primary transition-[background-color,transform] duration-[var(--dur-press)] ease-[var(--ease-out)] hover:bg-surface-sunken active:scale-[0.97]"
              >
                <Icon className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}

const SHORTCUTS = [
  { href: "/dashboard/stock/dispatch", Icon: Truck, label: "Dispatch" },
  { href: "/dashboard/stock/returns", Icon: RotateCcw, label: "Product returns" },
  { href: "/dashboard/stock/donations", Icon: Gift, label: "Donations" },
  { href: "/dashboard/stock/monthly-report", Icon: Calendar, label: "Monthly stock report" },
  { href: "/dashboard/stock/packaging", Icon: Factory, label: "Packaging analysis" },
  { href: "/dashboard/stock/distribution", Icon: Sheet, label: "Distribution analysis" },
]
