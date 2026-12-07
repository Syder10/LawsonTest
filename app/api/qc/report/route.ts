import { type NextRequest, NextResponse } from "next/server"
import { requireQcAccess } from "@/lib/auth/guards"
import { canManageQc } from "@/lib/domain/roles"
import { validateQcPeriod } from "@/lib/domain/qc-report"
import { loadQcReport } from "@/lib/qc-report-data"

// ============================================================================
// GET /api/qc/report?from=YYYY-MM-DD&to=YYYY-MM-DD
//
// The QC reports page's data (QC spec §10). QC officers, the QC Manager and admin
// only — the same roles as every QC endpoint (requireQcAccess), and RLS enforces it
// again on the tables underneath.
//
// The by-officer breakdown and recently changed standards are the QC Manager's
// (spec §3: "view officer activity"). For an officer they are not computed at all,
// so they never leave the server — hiding them in the UI alone would still have
// sent them.
// ============================================================================

export async function GET(request: NextRequest) {
  const auth = await requireQcAccess()
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const { supabase, profile } = auth.ctx

  const url = new URL(request.url)
  const period = validateQcPeriod(url.searchParams.get("from"), url.searchParams.get("to"))
  if (!period.ok) return NextResponse.json({ error: period.error }, { status: 400 })

  const loaded = await loadQcReport(supabase, {
    from: period.from,
    to: period.to,
    includeManagerSections: canManageQc(profile.role),
  })
  if ("error" in loaded) return NextResponse.json({ error: loaded.error }, { status: 500 })

  return NextResponse.json(loaded.report)
}
