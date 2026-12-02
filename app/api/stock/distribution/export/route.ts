import { NextResponse } from "next/server"
import { requireDistribution } from "@/lib/auth/guards"
import { loadDistributionReport } from "@/lib/db/distribution-report"
import { buildDistributionWorkbook } from "@/lib/distribution-excel"
import { ALL_TIME_FROM } from "@/lib/domain/date-window"
import { distributionPeriodLabel } from "@/lib/domain/distribution"

// GET /api/stock/distribution/export?from=&to=&product= — the same sheet as
// /api/stock/distribution, as an .xlsx in the template's layout. Stock role only.
export async function GET(request: Request) {
  const auth = await requireDistribution()
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const load = await loadDistributionReport(auth.ctx.supabase, new URL(request.url).searchParams)
  if (!load.ok) return NextResponse.json({ error: load.error }, { status: load.status })

  const { from, to, product } = load.report.filters
  const period = distributionPeriodLabel(from, to, ALL_TIME_FROM)
  const buffer = await buildDistributionWorkbook(load.report, period)
  const productPart = product === "all" ? "All products" : product
  const fileName = `Daily Distribution Analysis - ${productPart} - ${period}.xlsx`.replace(/[^\w .&-]/g, "")

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  })
}
