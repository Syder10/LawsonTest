import { redirect } from "next/navigation"
import { requireQcAccess } from "@/lib/auth/guards"
import { validateQcPeriod } from "@/lib/domain/qc-report"
import { QcReportDocument } from "@/components/features/qc/qc-report-document"

export const dynamic = "force-dynamic"

// The official A4 Quality Control Report. QC officers, the QC Manager and admin —
// the same guard as every QC page; the QC Manager's sections print only for the QC
// Manager because the API sends them only then.
//
// Opened from the QC reports page with that page's period (?from=&to=); a missing
// or invalid period falls back to this month so far.
export default async function QcReportPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>
}) {
  const auth = await requireQcAccess()
  if (!auth.ok) {
    if (auth.status === 401) redirect("/login")
    redirect("/dashboard")
  }

  const { from, to } = await searchParams
  const today = new Date().toISOString().slice(0, 10)
  const period = validateQcPeriod(from ?? null, to ?? null)
  const initialFrom = period.ok ? period.from : `${today.slice(0, 8)}01`
  const initialTo = period.ok ? period.to : today

  // "Prepared by" on the printed report is the account printing it.
  return <QcReportDocument preparedBy={auth.ctx.profile.full_name} initialFrom={initialFrom} initialTo={initialTo} />
}
