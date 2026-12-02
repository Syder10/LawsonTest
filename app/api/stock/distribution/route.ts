import { NextResponse } from "next/server"
import { requireDistribution } from "@/lib/auth/guards"
import { loadDistributionReport } from "@/lib/db/distribution-report"

// ============================================================================
// GET /api/stock/distribution?from=YYYY-MM-DD&to=YYYY-MM-DD&product=all|Bitters|Ginger
//
// The Stock Office's Daily Distribution Analysis, as JSON (DistributionReport,
// lib/domain/distribution). The stock role only. Assembly lives in
// lib/db/distribution-report so the Excel download reads exactly the same.
// ============================================================================

export async function GET(request: Request) {
  const auth = await requireDistribution()
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const load = await loadDistributionReport(auth.ctx.supabase, new URL(request.url).searchParams)
  if (!load.ok) return NextResponse.json({ error: load.error }, { status: load.status })
  return NextResponse.json(load.report)
}
