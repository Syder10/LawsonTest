import { Suspense } from "react"
import { redirect } from "next/navigation"
import { Loader2 } from "lucide-react"
import { requireRole } from "@/lib/auth/guards"
import { STOCK_ANALYSIS_DEPARTMENT } from "@/lib/domain/roles"
import { ProductionClient } from "@/app/dashboard/production/production-client"

export const dynamic = "force-dynamic"

// The stock office's Packaging analysis — the manager's Production analysis,
// pinned to Packaging (analysisScopeFor, 2026-12-03). The manager keeps the full
// page at /dashboard/production; the analytics routes enforce the same scope.
export default async function StockPackagingAnalysisPage() {
  const auth = await requireRole(["stock"])
  if (!auth.ok) redirect(auth.status === 401 ? "/login" : "/dashboard")

  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-20 text-ink-muted">
          <Loader2 className="w-7 h-7 animate-spin" aria-hidden="true" />
          <span className="sr-only">Loading packaging analysis</span>
        </div>
      }
    >
      <ProductionClient lockedDepartment={STOCK_ANALYSIS_DEPARTMENT} />
    </Suspense>
  )
}
