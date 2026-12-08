import type { QcCategory, QcStatus } from "@/lib/db/types"
import { QC_CATEGORIES, getQcRecordType } from "@/lib/domain/qc"

// ============================================================================
// QC report — every figure on the QC reports page, its Excel download and its
// official A4 document, computed in ONE place from the persisted records and their
// evaluated results (QC spec §10: "computed from persisted QC records and evaluated
// statuses, not hard-coded sample values").
//
// Pure: no I/O. The API (/api/qc/report) reads the rows — all of them, paged past
// PostgREST's row cap — and hands them here; the page and the export render what
// comes back, so the screen and the spreadsheet cannot disagree.
//
// TWO DEFINITIONS THE NUMBERS DEPEND ON
//
// "Out of range" (an inspection): its record status is below_range, above_range or
//   out_of_range — the same set deriveOverallRecordStatus treats as flagged (any
//   flagged parameter flags the record). Parameter-level counts use the results'
//   own evaluated statuses.
//
// "% in range": in range ÷ inspections that COULD be judged (in range + out of
//   range). An inspection with no standard set, or an incomplete one, can neither
//   pass nor fail; counting it in the denominator would read as a quality problem
//   when it is a configuration or data-entry gap. Those are reported as their own
//   figures, never folded in. Null (shown "—"), not 0, when nothing could be judged.
// ============================================================================

/** Record statuses that make an inspection "out of range" (needs attention). */
export const FLAGGED_STATUSES: ReadonlySet<QcStatus> = new Set<QcStatus>(["below_range", "above_range", "out_of_range"])

/** Statuses that mean "could not be judged" for want of data. */
const INCOMPLETE_STATUSES: ReadonlySet<QcStatus> = new Set<QcStatus>(["incomplete", "not_evaluated"])

/** Every status, in the order the report lists them. */
export const QC_STATUS_ORDER: readonly QcStatus[] = [
  "in_range",
  "below_range",
  "above_range",
  "out_of_range",
  "standard_not_configured",
  "incomplete",
  "not_evaluated",
]

/** How each status reads in the report, its Excel download and its print view. */
export const QC_STATUS_LABEL: Record<QcStatus, string> = {
  in_range: "In range",
  below_range: "Below range",
  above_range: "Above range",
  out_of_range: "Out of range",
  standard_not_configured: "No standard set",
  incomplete: "Incomplete",
  not_evaluated: "Not evaluated",
}

/** Longest period one report may cover — a year of daily trend points. */
export const QC_REPORT_MAX_DAYS = 366

// ── Inputs (the columns the API selects) ────────────────────────────────────

export interface QcReportRecord {
  id: string
  record_reference: string
  category: QcCategory
  record_type: string
  test_date: string
  test_time: string | null
  batch_no: string | null
  record_status: QcStatus
  submitted_by: string
  user_id: string | null
}

export interface QcReportResult {
  qc_record_id: string
  parameter_key: string
  parameter_label: string
  unit: string | null
  evaluated_status: QcStatus
}

export interface QcReportStandardChange {
  standard_id: string
  record_type: string | null
  parameter_label: string | null
  previous_values: Record<string, unknown> | null
  new_values: Record<string, unknown>
  reason: string
  changed_by_name: string | null
  created_at: string
}

// ── Output ──────────────────────────────────────────────────────────────────

export interface QcTally {
  inspections: number
  inRange: number
  outOfRange: number
  notConfigured: number
  incomplete: number
  /** in range ÷ (in range + out of range) × 100; null when nothing could be judged. */
  inRangePct: number | null
  /** out of range ÷ (in range + out of range) × 100; null when nothing could be judged. */
  outOfRangePct: number | null
}

export interface QcTypeRow extends QcTally {
  recordType: string
  label: string
  category: QcCategory
}

export interface QcCategoryRow extends QcTally {
  category: QcCategory
  label: string
}

export interface QcParameterRow {
  recordType: string
  recordTypeLabel: string
  parameterKey: string
  parameterLabel: string
  unit: string | null
  readings: number
  below: number
  above: number
  /** below + above + out_of_range. */
  outOfRange: number
  /** outOfRange ÷ readings judged (in range + out of range) × 100. */
  outOfRangePct: number | null
}

export interface QcTrendPoint {
  date: string
  inspections: number
  outOfRange: number
}

export interface QcAttentionRow {
  id: string
  reference: string
  date: string
  time: string | null
  recordType: string
  recordTypeLabel: string
  batchNo: string | null
  status: QcStatus
  submittedBy: string
  /** "pH 8.9 above", for the readings that flagged this inspection. */
  flaggedReadings: string[]
}

export interface QcOfficerRow {
  officer: string
  inspections: number
  outOfRange: number
}

export interface QcReport {
  period: { from: string; to: string; days: number }
  totals: QcTally
  byStatus: { status: QcStatus; count: number }[]
  byCategory: QcCategoryRow[]
  byType: QcTypeRow[]
  parameters: QcParameterRow[]
  trend: QcTrendPoint[]
  attention: QcAttentionRow[]
  /** QC Manager only — omitted (null) for officers, by the API. */
  byOfficer: QcOfficerRow[] | null
  /** QC Manager only — omitted (null) for officers, by the API. */
  standardChanges: QcReportStandardChange[] | null
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const pct = (n: number, d: number): number | null => (d > 0 ? (n / d) * 100 : null)

function emptyTally(): QcTally {
  return { inspections: 0, inRange: 0, outOfRange: 0, notConfigured: 0, incomplete: 0, inRangePct: null, outOfRangePct: null }
}

function addTo(t: QcTally, status: QcStatus) {
  t.inspections++
  if (status === "in_range") t.inRange++
  else if (FLAGGED_STATUSES.has(status)) t.outOfRange++
  else if (status === "standard_not_configured") t.notConfigured++
  else if (INCOMPLETE_STATUSES.has(status)) t.incomplete++
}

function finish<T extends QcTally>(t: T): T {
  const judged = t.inRange + t.outOfRange
  t.inRangePct = pct(t.inRange, judged)
  t.outOfRangePct = pct(t.outOfRange, judged)
  return t
}

const typeLabel = (key: string) => getQcRecordType(key)?.label ?? key
const categoryLabel = (key: QcCategory) => QC_CATEGORIES.find((c) => c.key === key)?.label ?? key

/** Every date from `from` to `to`, inclusive (YYYY-MM-DD, UTC). */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = []
  const d = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || Number.isNaN(end.getTime())) return out
  while (d <= end && out.length <= QC_REPORT_MAX_DAYS) {
    out.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

/**
 * Validates a requested period. Dates must be YYYY-MM-DD, `from` ≤ `to`, and the
 * span at most QC_REPORT_MAX_DAYS — a daily trend over ten years is not a report.
 */
export function validateQcPeriod(from: string | null, to: string | null): { ok: true; from: string; to: string } | { ok: false; error: string } {
  const iso = /^\d{4}-\d{2}-\d{2}$/
  if (!from || !to || !iso.test(from) || !iso.test(to)) return { ok: false, error: "from and to must be dates (YYYY-MM-DD)" }
  if (Number.isNaN(Date.parse(`${from}T00:00:00Z`)) || Number.isNaN(Date.parse(`${to}T00:00:00Z`))) {
    return { ok: false, error: "from and to must be real dates" }
  }
  if (from > to) return { ok: false, error: "from must not be after to" }
  if (datesBetween(from, to).length > QC_REPORT_MAX_DAYS) return { ok: false, error: `a report covers at most ${QC_REPORT_MAX_DAYS} days` }
  return { ok: true, from, to }
}

// ── Build ───────────────────────────────────────────────────────────────────

export function buildQcReport(input: {
  from: string
  to: string
  records: ReadonlyArray<QcReportRecord>
  results: ReadonlyArray<QcReportResult>
  /** Pass for the QC Manager; omit for officers. */
  includeManagerSections?: boolean
  standardChanges?: ReadonlyArray<QcReportStandardChange>
}): QcReport {
  const { from, to, includeManagerSections = false } = input
  // Only records inside the period count, whatever the caller passed.
  const records = input.records.filter((r) => r.test_date >= from && r.test_date <= to)
  const recordIds = new Set(records.map((r) => r.id))
  const results = input.results.filter((r) => recordIds.has(r.qc_record_id))

  const totals = emptyTally()
  const statusCounts = new Map<QcStatus, number>()
  const byCategory = new Map<QcCategory, QcCategoryRow>()
  const byType = new Map<string, QcTypeRow>()
  const byOfficer = new Map<string, QcOfficerRow>()
  const days = datesBetween(from, to)
  const trend = new Map<string, QcTrendPoint>(days.map((d) => [d, { date: d, inspections: 0, outOfRange: 0 }]))

  for (const r of records) {
    addTo(totals, r.record_status)
    statusCounts.set(r.record_status, (statusCounts.get(r.record_status) ?? 0) + 1)

    const cat = byCategory.get(r.category) ?? { ...emptyTally(), category: r.category, label: categoryLabel(r.category) }
    addTo(cat, r.record_status)
    byCategory.set(r.category, cat)

    const type = byType.get(r.record_type) ?? { ...emptyTally(), recordType: r.record_type, label: typeLabel(r.record_type), category: r.category }
    addTo(type, r.record_status)
    byType.set(r.record_type, type)

    const flagged = FLAGGED_STATUSES.has(r.record_status)
    const day = trend.get(r.test_date)
    if (day) {
      day.inspections++
      if (flagged) day.outOfRange++
    }

    if (includeManagerSections) {
      // Keyed by the stored name: the officer's name as submitted is what the
      // record itself shows; user_id would merge two people only if renamed.
      const name = r.submitted_by || "Unknown"
      const o = byOfficer.get(name) ?? { officer: name, inspections: 0, outOfRange: 0 }
      o.inspections++
      if (flagged) o.outOfRange++
      byOfficer.set(name, o)
    }
  }

  // Parameter level — which readings go out of range, and which way.
  const recordById = new Map(records.map((r) => [r.id, r]))
  const params = new Map<string, QcParameterRow & { judged: number }>()
  const flaggedReadings = new Map<string, string[]>()
  for (const res of results) {
    const rec = recordById.get(res.qc_record_id)
    if (!rec) continue
    const key = `${rec.record_type}|${res.parameter_key}`
    const p = params.get(key) ?? {
      recordType: rec.record_type,
      recordTypeLabel: typeLabel(rec.record_type),
      parameterKey: res.parameter_key,
      parameterLabel: res.parameter_label,
      unit: res.unit,
      readings: 0,
      below: 0,
      above: 0,
      outOfRange: 0,
      outOfRangePct: null,
      judged: 0,
    }
    p.readings++
    const s = res.evaluated_status
    if (s === "below_range") p.below++
    if (s === "above_range") p.above++
    if (FLAGGED_STATUSES.has(s)) {
      p.outOfRange++
      const word = s === "below_range" ? "below" : s === "above_range" ? "above" : "out of range"
      const list = flaggedReadings.get(res.qc_record_id) ?? []
      list.push(`${res.parameter_label} ${word}`)
      flaggedReadings.set(res.qc_record_id, list)
    }
    if (s === "in_range" || FLAGGED_STATUSES.has(s)) p.judged++
    params.set(key, p)
  }

  const parameters: QcParameterRow[] = [...params.values()]
    .map(({ judged, ...p }) => ({ ...p, outOfRangePct: pct(p.outOfRange, judged) }))
    .filter((p) => p.outOfRange > 0)
    .sort((a, b) => b.outOfRange - a.outOfRange || (b.outOfRangePct ?? 0) - (a.outOfRangePct ?? 0) || a.parameterLabel.localeCompare(b.parameterLabel))

  const attention: QcAttentionRow[] = records
    .filter((r) => FLAGGED_STATUSES.has(r.record_status))
    .sort((a, b) => b.test_date.localeCompare(a.test_date) || (b.test_time ?? "").localeCompare(a.test_time ?? ""))
    .map((r) => ({
      id: r.id,
      reference: r.record_reference,
      date: r.test_date,
      time: r.test_time,
      recordType: r.record_type,
      recordTypeLabel: typeLabel(r.record_type),
      batchNo: r.batch_no,
      status: r.record_status,
      submittedBy: r.submitted_by,
      flaggedReadings: flaggedReadings.get(r.id) ?? [],
    }))

  const byTally = <T extends QcTally & { label: string }>(a: T, b: T) => b.inspections - a.inspections || a.label.localeCompare(b.label)

  return {
    period: { from, to, days: days.length },
    totals: finish(totals),
    byStatus: QC_STATUS_ORDER.map((status) => ({ status, count: statusCounts.get(status) ?? 0 })),
    byCategory: [...byCategory.values()].map(finish).sort(byTally),
    byType: [...byType.values()].map(finish).sort(byTally),
    parameters,
    trend: days.map((d) => trend.get(d)!),
    attention,
    byOfficer: includeManagerSections
      ? [...byOfficer.values()].sort((a, b) => b.inspections - a.inspections || a.officer.localeCompare(b.officer))
      : null,
    standardChanges: includeManagerSections ? [...(input.standardChanges ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)) : null,
  }
}
