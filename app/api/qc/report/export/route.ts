import { type NextRequest, NextResponse } from "next/server"
import { requireQcAccess } from "@/lib/auth/guards"
import { canManageQc } from "@/lib/domain/roles"
import { validateQcPeriod } from "@/lib/domain/qc-report"
import { loadQcReport } from "@/lib/qc-report-data"
import { buildQcReportWorkbook } from "@/lib/qc-report-excel"

// ============================================================================
// GET /api/qc/report/export?from=YYYY-MM-DD&to=YYYY-MM-DD → .xlsx
//
// The QC report as a workbook. Same guard and same loader as /api/qc/report (QC
// spec §11: "print/export endpoints must enforce the same QC permissions as the
// module itself"), so an officer's file has no officer or standards sheets.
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

  const buffer = await buildQcReportWorkbook(loaded.report).xlsx.writeBuffer()
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="lawson_qc_report_${period.from}_to_${period.to}.xlsx"`,
      // QC data: never cached by a shared proxy.
      "Cache-Control": "private, no-store",
    },
  })
}
