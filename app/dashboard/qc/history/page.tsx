import { redirect } from "next/navigation"
import { requireQcAccess } from "@/lib/auth/guards"
import { QcHistoryClient } from "@/components/features/qc/qc-history-client"

// Shared history: every QC officer and the QC Manager see the same records (QC spec
// §3), so the screen takes no role.
export default async function QcHistoryPage() {
  const auth = await requireQcAccess()
  if (!auth.ok) redirect("/dashboard")
  return <QcHistoryClient />
}
