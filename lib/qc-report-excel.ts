import ExcelJS from "exceljs"
import { QC_STATUS_LABEL, type QcReport } from "@/lib/domain/qc-report"
import { getQcRecordType } from "@/lib/domain/qc"

// ============================================================================
// The QC report as an Excel workbook — one sheet per section of the page, from the
// same QcReport object the page renders, so the download cannot disagree with the
// screen.
//
// Not an official QC document: the A4 layout, signatures and document numbering
// wait on the QC Manager (QC spec §11). The Summary sheet says so.
//
// The officer and standards-change sheets exist only when the report carries those
// sections — i.e. for the QC Manager. An officer's download never has them, because
// the API never computed them.
// ============================================================================

const HEADER_FILL = "FF047857" // --brand-solid
const pct = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10)

function sheet(wb: ExcelJS.Workbook, name: string, columns: { header: string; key: string; width: number; numFmt?: string }[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] })
  ws.columns = columns.map(({ header, key, width }) => ({ header, key, width }))
  const head = ws.getRow(1)
  head.font = { bold: true, color: { argb: "FFFFFFFF" } }
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } }
  for (const c of columns) if (c.numFmt) ws.getColumn(c.key).numFmt = c.numFmt
  return ws
}

export function buildQcReportWorkbook(report: QcReport, generatedAt: Date = new Date()): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook()
  wb.creator = "Lawson Production Management"
  wb.created = generatedAt

  const t = report.totals
  const summary = sheet(wb, "Summary", [
    { header: "Figure", key: "label", width: 42 },
    { header: "Value", key: "value", width: 22 },
  ])
  summary.addRows([
    { label: "Period", value: `${report.period.from} to ${report.period.to} (${report.period.days} days)` },
    { label: "Generated", value: generatedAt.toISOString().replace("T", " ").slice(0, 16) + " UTC" },
    { label: "Inspections", value: t.inspections },
    { label: "In range", value: t.inRange },
    { label: "Out of range", value: t.outOfRange },
    { label: "No standard set", value: t.notConfigured },
    { label: "Incomplete or not evaluated", value: t.incomplete },
    { label: "% in range (of inspections that could be judged)", value: pct(t.inRangePct) ?? "—" },
    {},
    ...report.byStatus.map((s) => ({ label: `Status: ${QC_STATUS_LABEL[s.status]}`, value: s.count })),
    {},
    { label: "Note", value: "% in range = in range ÷ (in range + out of range). Inspections with no standard set or incomplete data cannot pass or fail, so they are counted separately." },
    { label: "Status", value: "Draft export — not an official QC document. The official report format is still to be agreed with the QC Manager." },
  ])
  summary.getColumn("value").alignment = { wrapText: true, vertical: "top" }

  const types = sheet(wb, "By test type", [
    { header: "Category", key: "category", width: 22 },
    { header: "Test type", key: "label", width: 40 },
    { header: "Inspections", key: "inspections", width: 13 },
    { header: "In range", key: "inRange", width: 11 },
    { header: "Out of range", key: "outOfRange", width: 13 },
    { header: "No standard set", key: "notConfigured", width: 16 },
    { header: "Incomplete", key: "incomplete", width: 12 },
    { header: "% in range", key: "inRangePct", width: 12, numFmt: "0.0" },
  ])
  const catLabel = new Map(report.byCategory.map((c) => [c.category, c.label]))
  types.addRows(report.byType.map((r) => ({ ...r, category: catLabel.get(r.category) ?? r.category, inRangePct: pct(r.inRangePct) })))

  const params = sheet(wb, "Readings out of range", [
    { header: "Test type", key: "recordTypeLabel", width: 40 },
    { header: "Reading", key: "parameterLabel", width: 24 },
    { header: "Unit", key: "unit", width: 10 },
    { header: "Readings taken", key: "readings", width: 15 },
    { header: "Below range", key: "below", width: 12 },
    { header: "Above range", key: "above", width: 12 },
    { header: "Out of range", key: "outOfRange", width: 13 },
    { header: "% out of range", key: "outOfRangePct", width: 15, numFmt: "0.0" },
  ])
  params.addRows(report.parameters.map((p) => ({ ...p, outOfRangePct: pct(p.outOfRangePct) })))

  const attention = sheet(wb, "Needs attention", [
    { header: "Reference", key: "reference", width: 22 },
    { header: "Date", key: "date", width: 12 },
    { header: "Time", key: "time", width: 8 },
    { header: "Test type", key: "recordTypeLabel", width: 40 },
    { header: "Batch", key: "batchNo", width: 14 },
    { header: "Status", key: "status", width: 14 },
    { header: "Readings out of range", key: "flagged", width: 40 },
    { header: "Submitted by", key: "submittedBy", width: 20 },
  ])
  attention.addRows(
    report.attention.map((a) => ({ ...a, status: QC_STATUS_LABEL[a.status], flagged: a.flaggedReadings.join(", ") })),
  )

  const trend = sheet(wb, "Daily trend", [
    { header: "Date", key: "date", width: 12 },
    { header: "Inspections", key: "inspections", width: 13 },
    { header: "Out of range", key: "outOfRange", width: 13 },
  ])
  trend.addRows(report.trend)

  if (report.byOfficer) {
    const officers = sheet(wb, "By officer", [
      { header: "Officer", key: "officer", width: 26 },
      { header: "Inspections", key: "inspections", width: 13 },
      { header: "Out of range found", key: "outOfRange", width: 18 },
    ])
    officers.addRows(report.byOfficer)
  }

  if (report.standardChanges) {
    const changes = sheet(wb, "Standard changes", [
      { header: "Changed", key: "when", width: 18 },
      { header: "Test type", key: "recordType", width: 26 },
      { header: "Reading", key: "parameter", width: 20 },
      { header: "Before", key: "before", width: 30 },
      { header: "After", key: "after", width: 30 },
      { header: "Reason", key: "reason", width: 40 },
      { header: "Changed by", key: "by", width: 20 },
    ])
    const limits = (v: Record<string, unknown> | null) => {
      if (!v) return "—"
      const lo = v.lower_limit ?? v.lowerLimit
      const hi = v.upper_limit ?? v.upperLimit
      if (lo == null && hi == null) return JSON.stringify(v)
      return `${lo ?? "—"} to ${hi ?? "—"}`
    }
    changes.addRows(
      report.standardChanges.map((c) => ({
        when: c.created_at.replace("T", " ").slice(0, 16),
        recordType: c.record_type ? (getQcRecordType(c.record_type)?.label ?? c.record_type) : "—",
        parameter: c.parameter_label ?? "—",
        before: limits(c.previous_values),
        after: limits(c.new_values),
        reason: c.reason,
        by: c.changed_by_name ?? "—",
      })),
    )
  }

  return wb
}
