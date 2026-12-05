"use client"

import Link from "next/link"
import { ChevronRight, Download, FileSpreadsheet, History, Table2 } from "lucide-react"
import { Card, PageHeader } from "@/components/primitives"

// ============================================================================
// Reports index — four destinations, so it is a list, not a card grid.
//
// What it replaced, and why each piece went:
//   • a "Lawson Limited Company" eyebrow over the title — the user knows where
//     they work;
//   • a badge on every card ("Official Reconciliation", "Continuous Audit Trail",
//     "Direct Download") restating the title in other words;
//   • an "Audit Governance & Read Integrity" box of reassurance copy;
//   • an entrance stagger plus a hover lift-and-scale on each card (framer), and an
//     arrow that slid in on hover beside a second "Open Report →" link on the same
//     card. One row, one action, one hover fill.
// Descriptions now say what is IN the report, in a line.
// ============================================================================

const REPORTS = [
  {
    title: "Department matrices",
    description: "Each department's month by day and rotation group, with totals and no-work remarks. One A4 sheet each.",
    href: "/dashboard/reports/matrix",
    icon: Table2,
    action: "Open",
  },
  {
    title: "Monthly stock report",
    description: "Opening balance, packaging, dispatches, returns, spoilage, donations and closing count for the month.",
    href: "/dashboard/stock/monthly-report",
    icon: FileSpreadsheet,
    action: "Open",
  },
  {
    title: "Submission history",
    description: "Every shift record, receipt and stock count, filterable by date, shift, department and material.",
    href: "/dashboard/history",
    icon: History,
    action: "Open",
  },
  {
    title: "Production records export",
    description: "All shift records as an Excel workbook, for offline analysis and archiving.",
    href: "/api/records/export",
    icon: Download,
    action: "Download Excel",
    download: true,
  },
] as const

export function ReportsClient() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Reports" description="Printable reports, history and exports." />

      <Card as="section">
        <ul className="divide-y divide-hairline">
          {REPORTS.map((r) => {
            const Icon = r.icon
            const row = (
              <>
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-ink-muted" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-bold text-ink-primary">{r.title}</h2>
                  <p className="mt-0.5 text-sm text-ink-secondary">{r.description}</p>
                </div>
                <span className="flex shrink-0 items-center gap-0.5 self-center text-sm font-semibold text-brand-solid">
                  {r.action}
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </>
            )
            const cls =
              "flex items-start gap-4 px-4 py-4 sm:px-5 transition-colors hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/40"
            return (
              <li key={r.href}>
                {"download" in r ? (
                  <a href={r.href} download className={cls}>
                    {row}
                  </a>
                ) : (
                  <Link href={r.href} className={cls}>
                    {row}
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      </Card>
    </div>
  )
}
