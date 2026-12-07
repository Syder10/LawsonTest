import { redirect } from "next/navigation"
import { requireQcAccess } from "@/lib/auth/guards"
import { QcReportsClient } from "@/components/features/qc/qc-reports-client"

// QC officers, the QC Manager and admin — the same guard as every QC page. Which
// sections appear is decided by the API (the QC Manager's extra sections are never
// sent to an officer), so the page needs no role prop.
export default async function QcReportsPage() {
  const auth = await requireQcAccess()
  if (!auth.ok) redirect("/dashboard")
  return <QcReportsClient />
}
